import type { Codec, Key, Values } from '../contracts'
import { t } from '../i18n'
import { reenumerates, type Setting } from './model'

const filter = { vendorId: 0x041e, productId: 0x3256, usagePage: 0xff00, usage: 1 }
const lockName = 'sbx-web:041e:3256'
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const gone = () => new Error(t('The G6 connection is closed', 'Соединение с G6 закрыто'))
class CommandRejected extends Error {}
export class ReconciledError extends Error {}

function packet64(reports?: HIDReportInfo[]) {
  return reports?.some(report => report.reportId === 0 &&
    report.items?.reduce((bits, item) => bits + (item.reportCount ?? 0) * (item.reportSize ?? 0), 0) === 512)
}

export function isControlDevice(device: HIDDevice) {
  return device.vendorId === filter.vendorId && device.productId === filter.productId &&
    device.collections.some(c => c.usagePage === filter.usagePage && c.usage === filter.usage &&
      packet64(c.inputReports) && packet64(c.outputReports))
}

function unique(devices: HIDDevice[]) {
  const matches = devices.filter(isControlDevice)
  if (matches.length > 1) throw new Error(t(
    'Multiple G6 devices detected. Keep only one connected.',
    'Обнаружено несколько G6. Оставьте подключённой одну карту',
  ))
  return matches[0]
}

// getDevices() only enumerates grants for this origin. Never call requestDevice
// as a fallback, even if a device vanishes between the probe and the lock.
export async function grantedControl() {
  if (!globalThis.isSecureContext || !globalThis.navigator?.hid) return undefined
  return unique(await navigator.hid.getDevices())
}

// Keep the origin-scoped lock for the entire hardware session, including Direct re-enumeration.
function acquire(locks: LockManager) {
  return new Promise<() => void>((resolve, reject) => {
    locks.request(lockName, { ifAvailable: true }, lock => {
      if (!lock) throw new Error(t('The G6 is already open in another tab on this site', 'G6 уже открыта на другой вкладке этого сайта'))
      return new Promise<void>(release => resolve(release))
    }).catch(reject)
  })
}

type Pending = {
  report: Uint8Array
  key?: Key
  finish: (error?: Error, value?: string | number) => void
}

interface Callbacks {
  values: (values: Values) => void
  lost: (reason: string) => void
  reconnecting: () => void
  autoReconnect: () => boolean
}

export class HidLink {
  private target?: HIDDevice
  private release?: () => void
  private pending?: Pending
  private closed = false
  private switching = false
  private hid?: HID
  private writing?: number

  constructor(private codec: Codec, private events: Callbacks) {}

  async connect(granted?: HIDDevice) {
    if (!globalThis.isSecureContext || !globalThis.navigator?.hid) {
      throw new Error(t(
        'Use a browser with WebHID over HTTPS or on localhost.',
        'Нужен браузер с WebHID и защищённое соединение или localhost',
      ))
    }
    if (!navigator.locks) throw new Error(t('Web Locks are unavailable in this browser', 'В браузере недоступна блокировка Web Locks'))
    this.hid = navigator.hid
    // This call must stay before the first await to preserve user activation.
    const chosen = granted ?? unique(await this.hid.requestDevice({ filters: [filter] }))
    if (this.closed) throw gone()
    if (!chosen) throw new Error(t('No G6 HID control interface selected', 'Не выбран управляющий HID-интерфейс G6'))
    const release = await acquire(navigator.locks)
    if (this.closed) {
      release()
      throw gone()
    }
    this.release = release
    this.hid.addEventListener('disconnect', this.detached)
    this.hid.addEventListener('connect', this.attached)
    if (unique(await this.hid.getDevices()) !== chosen) throw new Error(t(
      'The device list changed. Select the G6 again.',
      'Список устройств изменился. Выберите G6 ещё раз',
    ))
    await this.open(chosen)
  }

  private async open(target: HIDDevice) {
    if (this.closed) throw gone()
    if (target.opened) throw new Error(t('The G6 interface is already in use', 'Интерфейс G6 уже занят'))
    this.target = target
    try {
      await target.open()
    } catch {
      if (this.target === target) this.target = undefined
      throw new Error(t(
        'Could not open the G6. Check HID permissions and close other apps that control the device.',
        'Не удалось открыть G6. Проверьте права на HID и закройте другие приложения управления',
      ))
    }
    if (this.closed || this.target !== target) {
      await target.close().catch(() => {})
      throw gone()
    }
    target.addEventListener('inputreport', this.input)
  }

  private attached = ({ device }: HIDConnectionEvent) => {
    if (!this.closed && !this.switching && this.target && device !== this.target && isControlDevice(device)) {
      this.events.lost(t('A second G6 was connected. Select a single device again.', 'Подключена вторая G6. Выберите одну карту заново'))
    }
  }

  private detached = ({ device }: HIDConnectionEvent) => {
    if (device !== this.target) return
    device.removeEventListener('inputreport', this.input)
    this.target = undefined
    this.pending?.finish(gone())
    if (this.switching) this.events.reconnecting()
    else this.events.lost(t('The G6 was disconnected. Reconnect the device.', 'G6 отключена. Подключите карту заново'))
  }

  private input = ({ device, reportId, data }: HIDInputReportEvent) => {
    if (this.closed || device !== this.target || reportId !== 0 || data.byteLength !== 64) return
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    let decoded: ReturnType<Codec['decode']>
    try {
      decoded = this.codec.decode(bytes)
    } catch {
      return // A malformed unsolicited report must never complete a transaction.
    }
    const { ack, values } = decoded
    const pending = this.pending
    if (ack && pending) {
      if (ack.status !== 0 && (ack.cmd === pending.report[1] || ack.cmd === this.writing)) {
        pending.finish(new CommandRejected(t('The device rejected the command, code ', 'Карта отклонила команду, код ') + ack.status))
      } else if (ack.cmd === pending.report[1] && !pending.key) pending.finish()
    }
    if (!values) return
    // Pushes from the SBX/Scout buttons can change several settings in one report.
    this.events.values(values)
    if (!pending?.key || values[pending.key] === undefined) return
    // Multi-field 0x11 notifications can arrive before the requested DSP
    // reply. Only one entry matching this exact bank/register confirms a GET.
    const request = pending.report
    if (request[1] === 0x11 && (bytes[1] !== 0x11 || bytes[2] !== 8 || bytes[3] !== 1 ||
      bytes[4] !== 0 || bytes[5] !== request[4] || bytes[6] !== request[5])) return
    pending.finish(undefined, values[pending.key])
  }

  // The protocol has no sequence number. One outstanding transaction, one input listener.
  private async exchange(report: Uint8Array, key?: Key) {
    const device = this.target
    if (this.closed || !device?.opened) throw gone()
    if (report.byteLength !== 64 || this.pending) throw new Error(t('Invalid HID transaction', 'Некорректная HID-транзакция'))
    let timer: ReturnType<typeof setTimeout>
    let pending: Pending
    const answer = new Promise<string | number | undefined>((resolve, reject) => {
      pending = {
        key, report,
        finish: (error, value) => error ? reject(error) : resolve(value),
      }
      this.pending = pending
    })
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(t('The G6 transfer timed out. Reconnect the device.', 'G6 не завершила отправку. Подключите карту заново'))
        if (!this.switching) this.events.lost(error.message)
        else void this.unbind()
        reject(error)
      }, 1800)
    })
    try {
      // WebHID receives the report ID separately. Never prepend the hidapi zero byte.
      const sent = device.sendReport(0, new Uint8Array(report)).then(() => {
        if (pending !== this.pending) return
        clearTimeout(timer)
        timer = setTimeout(() => pending.finish(), key ? 320 : 65)
      })
      const [, response] = await Promise.race([Promise.all([sent, answer]), timeout])
      return response
    } finally {
      clearTimeout(timer!)
      this.pending = undefined
    }
  }

  async read(key: Key, expected?: number) {
    const report = this.codec.query(key)
    const settling = this.switching && reenumerates(key) && expected !== undefined
    for (let attempt = 0; attempt < (settling ? 11 : 2); attempt++) {
      if (attempt) await delay(settling ? 100 : 65)
      const value = await this.exchange(report, key).catch(error => {
        // A firmware that rejects one optional GET must not lose the rest of its panel.
        if (expected === undefined && error instanceof CommandRejected) return null
        throw error
      })
      if (value === null) return false
      if (value === undefined) {
        if (attempt > 0) return false
        continue
      }
      if (expected === undefined) return true
      if (typeof value === 'number' && (key.startsWith('voiceParam')
        ? Math.fround(value) === Math.fround(expected)
        : Math.abs(value - expected) < 0.0001)) return true
    }
    return false
  }

  private async unbind() {
    const target = this.target
    this.target = undefined
    target?.removeEventListener('inputreport', this.input)
    if (target?.opened) await target.close().catch(() => {})
  }

  // A Direct SET can succeed even when the OS reports a failed transfer.
  // Wait for a late USB restart, then retry enumeration/open/GET only. The
  // original Web Lock is held until the full scan succeeds or the session ends.
  private async settleDirect(key: Setting, expected: number, scan: () => Promise<boolean>, rejected?: Error) {
    const until = Date.now() + 18_000
    if (this.closed) throw gone()
    this.events.reconnecting()
    if (this.target) await delay(1800)
    let trouble: unknown
    while (!this.closed && Date.now() < until) {
      const candidate = unique(await this.hid!.getDevices())
      if (this.closed) throw gone()
      if (!this.target?.opened || this.target !== candidate) {
        await this.unbind()
        if (!this.events.autoReconnect()) {
          throw new Error(t(
            'Connection lost after switching Direct Mode. Reconnect the G6 manually and check the mode.',
            'Связь после Direct прервана. Подключите G6 вручную и проверьте режим',
          ))
        }
        if (!candidate) {
          await delay(350)
          continue
        }
        try {
          await this.open(candidate)
        } catch (error) {
          trouble = error
          await delay(500)
          continue
        }
      }
      try {
        const confirmed = await this.read(key, expected).catch(error => {
          if (this.closed || this.target !== candidate || !candidate?.opened) throw error
          return false // Still collect a complete snapshot if the endpoint is live.
        })
        const refreshed = await scan()
        if (this.closed) throw gone()
        if (!candidate?.opened || candidate !== this.target) continue
        if (rejected || !confirmed || !refreshed) {
          throw new ReconciledError(rejected?.message ?? t(
            'The device did not confirm the mode. Showing the settings read from the device.',
            'Карта не подтвердила режим. Показано состояние после чтения',
          ))
        }
      } catch (error) {
        if (this.closed || error instanceof ReconciledError) throw error
        trouble = error
        this.events.reconnecting()
        await delay(400)
        continue
      }
      // The browser may fire connect for the new interface before its old
      // disconnect event. Refuse ambiguity, even if the previous scan worked.
      const final = unique(await this.hid!.getDevices())
      if (candidate === final && final === this.target && final.opened) return
    }
    if (this.closed) throw gone()
    throw new Error(t('Select the G6 again after switching Direct Mode. ', 'После Direct выберите G6 заново. ') +
      (trouble instanceof Error ? trouble.message : t('The authorized device did not reappear.', 'Разрешённое устройство не появилось')))
  }

  async write(key: Setting, expected: number, reports: Uint8Array[], scan?: () => Promise<boolean>, beforeReport?: () => void) {
    this.switching = reenumerates(key)
    try {
      if (this.switching) {
        if (reports.length !== 1 || !scan) throw new Error(t(
          'Direct Mode requires a single command followed by a fresh read.',
          'Для Direct требуется одна команда и повторное чтение',
        ))
        beforeReport?.()
        let rejected: Error | undefined
        try {
          await this.exchange(reports[0])
        } catch (error) {
          if (this.closed) throw error
          if (error instanceof CommandRejected) rejected = error
        }
        await this.settleDirect(key, expected, scan, rejected)
        return
      }
      for (const report of reports) {
        beforeReport?.()
        this.writing = report[1]
        await this.exchange(report)
      }
      const confirmed = await this.read(key, expected)
      this.writing = undefined
      if (scan && (!await scan() || !confirmed)) {
        throw new ReconciledError(t(
          'The device did not confirm the change. Showing the settings read from the device.',
          'Карта не подтвердила изменение. Показано состояние после чтения',
        ))
      }
      if (!confirmed) throw new Error(t(
        `The G6 did not confirm the change to ${key}. Refresh the device settings.`,
        `G6 не подтвердила изменение ${key}. Обновите состояние`,
      ))
    } finally {
      this.writing = undefined
      this.switching = false
    }
  }

  async close() {
    this.closed = true
    this.hid?.removeEventListener('disconnect', this.detached)
    this.hid?.removeEventListener('connect', this.attached)
    this.pending?.finish(gone())
    try {
      await this.unbind()
    } finally {
      this.release?.()
      this.release = undefined
    }
  }
}
