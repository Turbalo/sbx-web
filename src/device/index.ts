import type { Codec, Device, Key, Snapshot, Values } from '../contracts'
import { t } from '../i18n'
import { BatchGuard, StaleBatch } from './batch'
import { grantedControl, HidLink, ReconciledError } from './hid'
import { allows, orderSbx, reenumerates, sbxSwitch, settings, Simulator, validate, type Setting } from './model'

type Session = HidLink | Simulator

function describe(error: unknown) {
  return error instanceof Error ? error.message : t('Could not communicate with the G6', 'Ошибка связи с G6')
}

function controller(codec?: Codec): Device {
  const listeners = new Set<(state: Snapshot) => void>()
  let current: Session | undefined
  let needsRefresh = false
  let autoReconnect = true
  let generation = 0
  let state: Snapshot = Object.freeze({
    status: 'disconnected', demo: false, values: Object.freeze({}), busy: false, writable: Object.freeze([]),
  })

  function update(patch: Partial<Snapshot>) {
    const next = { ...state, ...patch }
    const permitted = next.demo ? settings : (codec?.writable ?? [])
    const writable = next.status === 'ready' && !needsRefresh
      ? permitted.filter(key => next.values[key] !== undefined && allows(key, next.values))
      : []
    state = Object.freeze({ ...next, values: Object.freeze({ ...next.values }), writable: Object.freeze(writable) })
    for (const fn of listeners) {
      try { fn(state) } catch (error) { console.error(error) }
    }
  }

  function check(session: Session) {
    if (current !== session) throw new Error(t('The previous G6 session has ended', 'Предыдущий сеанс G6 завершён'))
  }

  function stop(error?: string) {
    ++generation
    const previous = current
    current = undefined
    needsRefresh = false
    const closed = previous instanceof HidLink ? previous.close() : Promise.resolve()
    update({ status: error ? 'error' : 'disconnected', error, busy: false, demo: false, values: {} })
    return closed
  }

  function connection() {
    if (!codec) throw new Error(t('The simulator has no USB access', 'В симуляторе нет доступа к USB'))
    const link: HidLink = new HidLink(codec, {
      values: values => {
        if (link === current) update({ values: { ...state.values, ...values } })
      },
      lost: message => {
        if (link === current) void stop(message)
      },
      reconnecting: () => {
        if (link === current) update({ status: 'reconnecting', values: {} })
      },
      autoReconnect: () => autoReconnect,
    })
    return link
  }

  async function scan(session: Session, confirmSwitches = false) {
    check(session)
    if (session instanceof Simulator) {
      update({ values: session.values })
      return
    }
    update({ status: 'reading', values: {} })
    const readable = codec!.readable
    const order = new Set<Key>(['firmware', 'output', 'direct', 'sbx', ...readable])
    const unconfirmed: Setting[] = []
    let misses = 0
    for (const key of order) {
      check(session)
      // A grouped push during the scan can contain a transitional flag.
      // Confirm each linked switch with its own GET even when already present.
      const confirm = confirmSwitches && key !== 'firmware' && sbxSwitch(key)
      if (!readable.includes(key) || (!confirm && state.values[key] !== undefined)) continue
      if (await session.read(key)) misses = 0
      else {
        if (confirm) unconfirmed.push(key)
        if (++misses >= 4 && !settings.some(k => state.values[k] !== undefined)) break
      }
    }
    check(session)
    if (unconfirmed.length) {
      const values = { ...state.values }
      for (const key of unconfirmed) delete values[key]
      update({ values })
    }
    if (!settings.some(key => state.values[key] !== undefined)) {
      throw new Error(t(
        'The G6 did not respond to settings requests. Check HID permissions and the USB connection.',
        'G6 не ответила на запросы настроек. Проверьте права на HID и подключение',
      ))
    }
    needsRefresh = false
  }

  async function run(session: Session, action: () => Promise<void>, fatal: boolean) {
    update({ busy: true, error: undefined })
    try {
      check(session)
      await action()
      check(session)
      update({ status: 'ready', busy: false })
    } catch (error) {
      if (session === current) {
        if (error instanceof StaleBatch) {
          // The cache can belong to a previous output. Partial button reports
          // cannot restore write access. Only a new scan can do so.
          needsRefresh = true
          update({ status: 'ready', error: describe(error), busy: false, values: {} })
        } else if (error instanceof ReconciledError) {
          update({ status: 'ready', error: describe(error), busy: false })
        } else if (fatal || state.status === 'reconnecting' || state.status === 'reading') await stop(describe(error))
        else update({ status: 'ready', error: describe(error), busy: false })
      }
      throw error
    }
  }

  function ready() {
    if (state.busy) throw new Error(t('Wait for the previous operation to finish', 'Дождитесь завершения предыдущей операции'))
    if (!current || state.status !== 'ready') throw new Error(t('Connect the G6 first', 'Сначала подключите G6'))
    return current
  }

  async function start(demo: boolean, granted?: HIDDevice) {
    ++generation
    if (state.busy) throw new Error(t('Already connecting or applying settings', 'Подключение или настройка уже выполняется'))
    if (current && demo === state.demo) return
    const previous = current
    const session = demo ? new Simulator() : connection()
    current = session
    needsRefresh = false
    update({ status: 'connecting', demo, values: {}, busy: true, error: undefined })
    await run(session, async () => {
      if (previous instanceof HidLink) await previous.close()
      if (session instanceof HidLink) await session.connect(granted)
      await scan(session)
    }, true)
  }

  return {
    subscribe(fn) {
      listeners.add(fn)
      fn(state)
      return () => { listeners.delete(fn) }
    },
    connect: demo => start(demo),
    async connectGranted() {
      if (!codec || state.busy) return false
      if (current instanceof HidLink) return true
      const previous = state
      const probe = ++generation
      const granted = await grantedControl()
      if (!granted || probe !== generation || previous !== state) return false
      await start(false, granted)
      return true
    },
    setAutoReconnect(enabled) {
      autoReconnect = enabled
      if (!enabled) ++generation
    },
    async disconnect() { await stop() },
    async refresh() {
      const session = ready()
      await run(session, () => scan(session), true)
    },
    async apply(params) {
      const session = ready()
      if (needsRefresh) throw new Error(t('Refresh the G6 settings before writing again', 'Обновите настройки G6 перед следующей записью'))
      const changes = orderSbx(validate(params))
      // Preset files may include mode metadata. The UI and add-ons must apply
      // these separately, even if another field happens to be a no-op.
      if (changes.length > 1 && changes.some(([key]) => key === 'output' || key === 'scout')) {
        throw new Error(t('Change the output and Scout Mode separately', 'Выход и режим Scout необходимо менять отдельно'))
      }
      const requested = Object.fromEntries(changes)
      if (requested.direct === 1 && state.values.spdifDirect !== 0) {
        throw new Error(t(
          'Check and turn off S/PDIF Direct before enabling Direct Mode.',
          'Перед включением Direct Mode проверьте и отдельно выключите S/PDIF Direct',
        ))
      }
      if (requested.spdifDirect === 1 && state.values.direct !== 0) {
        throw new Error(t(
          'First turn off Direct Mode, then enable S/PDIF Direct.',
          'Перед включением S/PDIF Direct отдельно выключите Direct Mode',
        ))
      }
      const planned: Values = { ...state.values }
      const commands = changes.map(([key, value]) => {
        if (planned[key] === undefined || !allows(key, planned) ||
           (session instanceof HidLink && !codec!.writable.includes(key))) {
          throw new Error(t('Setting unavailable in the current G6 mode — ', 'Недоступная настройка в текущем режиме G6 — ') + key)
        }
        planned[key] = value
        const reports = session instanceof Simulator ? [] : codec!.write(key, value)
        return { key, value, reports }
      })
      const guard = session instanceof HidLink && commands.length
        ? new BatchGuard(session, () => state.values, commands.map(c => c.key))
        : undefined
      async function execute() {
        if (guard) await guard.verifyAll()
        for (const { key, value, reports } of commands) {
          check(session)
          guard?.check()
          if (state.values[key] === undefined || !allows(key, state.values)) {
            throw new Error(t('The G6 mode changed while applying settings', 'Режим G6 изменился во время настройки'))
          }
          if (state.values[key] === value) continue
          if (session instanceof Simulator) {
            session.apply(key, value)
            update({ values: session.values })
            continue
          }
          const modeChange = reenumerates(key) || key === 'output' || key === 'scout'
          // Isolated mode changes invalidate their own context. The complete
          // rescan below replaces the old one, while normal writes stay guarded.
          const watch = modeChange ? undefined : guard
          try {
            if (watch) await watch.before(key)
            const rescan = modeChange || sbxSwitch(key)
            await session.write(key, value, reports, rescan ? async () => {
              await scan(session, sbxSwitch(key))
              return state.values[key] === value
            } : undefined, watch?.check)
            watch?.confirmed(key, value)
          } catch (error) {
            // Never present the last requested value as confirmed after an uncertain SET.
            if (session === current) {
              watch?.check()
              if (error instanceof ReconciledError) throw error
              const values = { ...state.values }
              delete values[key]
              update({ values })
            }
            throw error
          }
        }
        if (guard && commands.length > 1) await guard.verifyAll()
        // The firmware may have changed an earlier switch, including one
        // already matching the preset before its first SET. Never retry a
        // write or announce success when the final combination doesn't hold.
        if (commands.some(({ key, value }) => sbxSwitch(key) && state.values[key] !== value)) {
          throw new ReconciledError(t(
            'The G6 changed linked SBX switches. Check which effects are enabled.',
            'G6 изменила связанные переключатели SBX. Проверьте итоговые значения эффектов',
          ))
        }
      }
      if (guard) listeners.add(guard.observe)
      try {
        await run(session, execute, false)
      } finally {
        if (guard) listeners.delete(guard.observe)
      }
    },
  }
}

export function createDevice(codec: Codec): Device {
  return controller(codec)
}

export { createExtensionApi, type ExtensionApiV1 } from './extensions'

/** Offline harness for add-on authors. No HID or WASM is required. */
export async function createSimulator(): Promise<Device> {
  const device = controller()
  await device.connect(true)
  return device
}
