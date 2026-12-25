import { readFile } from 'node:fs/promises'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { codecFromBytes } from '../codec'
import { matchingVoice, voiceKeys, voices } from '../codec/voices'
import { keys, type Codec, type Snapshot } from '../contracts'
import { setLanguage } from '../i18n'
import { createDevice, createExtensionApi, createSimulator } from './index'

let codec: Codec
beforeAll(async () => {
  const bytes = Uint8Array.from(await readFile('public/g6.wasm'))
  const wasm = await codecFromBytes(bytes.buffer)
  codec = { ...wasm, readable: ['output', 'direct', 'sbx', 'eq', 'eq31', 'eq62', 'lighting', 'color', ...voiceKeys, 'voiceMorph'] }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

class Peripheral extends EventTarget {
  vendorId = 0x041e
  productId = 0x3256
  opened = false
  reports = [{ reportId: 0, items: [{ reportCount: 64, reportSize: 8 }] }]
  collections = [{ usagePage: 0xff00, usage: 1, inputReports: this.reports, outputReports: this.reports }]
  writes: Uint8Array[] = []
  queries: number[] = []
  eq = [3, 4]
  effects: Record<number, number> = { 0: 0, 2: 0, 4: 0, 7: 0, 9: 1, 0x18: 0 }
  bassLevel = 0.25
  set eqEnabled(value: number) { this.effects[9] = value }
  sbx = 1
  openFailures = 0
  openCalls = 0
  spdif = false
  voice = [0, ...voiceKeys.map(key => voices[0].params[key])]
  direct = false
  output = 4
  afterSet?: () => void
  ignoreSet = false
  rejectSet = false
  rejectQuery?: number
  dropQuery = 0
  modeSwitch?: () => void
  beforeDspReply?: (report: Uint8Array) => void

  async open() {
    this.openCalls++
    if (this.openCalls <= this.openFailures) throw new Error('Device not ready')
    this.opened = true
  }
  async close() { this.opened = false }

  input(cmd: number, ...data: number[]) {
    // Non-zero offset catches accidental reads of the entire backing ArrayBuffer.
    const buffer = new Uint8Array(68)
    buffer.set([0x5a, cmd, data.length, ...data], 2)
    this.dispatchEvent(Object.assign(new Event('inputreport'), {
      device: this, reportId: 0, data: new DataView(buffer.buffer, 2, 64),
    }))
  }

  async sendReport(id: number, report: Uint8Array) {
    expect(id).toBe(0)
    expect(report).toHaveLength(64)
    const command = report[1]
    if (command === 0x12 || (command === 0x39 && report[3] === 0) || (command === 0x26 && report[3] === 7) ||
        (command === 0x3a && (report[3] === 4 || report[3] === 10))) {
      this.writes.push(report)
      if (this.rejectSet) {
        this.input(2, command, 6, ...Array(8).fill(0))
        return
      }
      if (command === 0x39 && this.modeSwitch) {
        this.modeSwitch()
        return
      }
      const value = new DataView(report.buffer).getFloat32(6, true)
      if (command === 0x26) {
        this.sbx = report[6]
        if (!this.sbx) for (const address of Object.keys(this.effects)) this.effects[+address] = 0
        else this.effects[0] = 1
      } else if (command === 0x12 && report[4] === 0x96 && report[5] in this.effects) {
        this.effects[report[5]] = value
        this.sbx = Number(Object.values(this.effects).some(Boolean))
      } else if (command === 0x12 && report[4] === 0x96 && report[5] === 0x19) {
        this.bassLevel = value
      } else if (!this.ignoreSet && report[4] === 0x95) this.voice[report[5] - 10] = value
      else if (!this.ignoreSet && command === 0x12) this.eq[report[5] - 11] = value
      this.afterSet?.()
      this.input(2, command, ...Array(9).fill(0))
      return
    }
    this.queries.push(command)
    if (command === this.rejectQuery) {
      this.input(2, command, 3, ...Array(8).fill(0))
      return
    }
    if (this.dropQuery > 0) { this.dropQuery--; return }
    if (command === 0x2c) this.input(command, 1, this.output, 0, 0, 0)
    if (command === 0x39) this.input(command, 1, this.direct ? 32 : 0, this.spdif ? 32 : 0, 0, 0)
    if (command === 0x26) this.input(command, 8, 255, 255, this.sbx, ...Array(7).fill(0))
    if (command === 0x3a && report[3] === 7) this.input(command, 7, 1)
    if (command === 0x3a && report[3] === 11) this.input(command, 11, 1, 0, 1, 1, 255, 0, 0, 255)
    if (command === 0x11) {
      this.beforeDspReply?.(report)
      const data = new Uint8Array(4)
      const value = report[4] === 0x95 ? this.voice[report[5] - 10] :
        report[5] === 0x19 ? this.bassLevel : this.effects[report[5]] ?? this.eq[report[5] - 11]
      new DataView(data.buffer).setFloat32(0, value, true)
      this.input(command, 1, 0, report[4], report[5], ...data)
    }
  }
}

function rig(includeEffects = false) {
  const card = new Peripheral()
  const multimedia = new Peripheral()
  multimedia.collections[0].usagePage = 0x0c
  const hid = Object.assign(new EventTarget(), {
    granted: [card], requestDevice: vi.fn(async () => [multimedia, card]), getDevices: async () => hid.granted,
  }) as EventTarget & { granted: Peripheral[], requestDevice: () => Promise<Peripheral[]>, getDevices: () => Promise<Peripheral[]> }
  let held = false
  const locks = {
    async request(_: string, __: unknown, grant: (lock: unknown) => Promise<void>) {
      if (held) return grant(null)
      held = true
      try { await grant({}) } finally { held = false }
    },
  }
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', { hid, locks })
  const device = createDevice(includeEffects ? { ...codec, readable: [
    ...codec.readable, 'surround', 'crystalizer', 'smartVolume', 'dialog', 'bass', 'bassLevel',
  ] } : codec)
  const api = createExtensionApi(device)
  const detach = () => {
    card.opened = false
    hid.granted = []
    hid.dispatchEvent(Object.assign(new Event('disconnect'), { device: card }))
  }
  return { card, hid, api, device, detach, multimedia, held: () => held }
}

describe('API v1 · автономный режим', () => {
  it('работает без браузера, сохраняет EQ при временном обходе эффектов и отзыве подписки', async () => {
    const device = await createSimulator()
    const api = createExtensionApi(device)
    const events: Snapshot[] = []
    const stop = api.subscribe(s => events.push(s))
    expect(api.version).toBe(1)
    expect(Object.keys(api.snapshot().values).sort()).toEqual([...keys].sort())
    expect(api.snapshot().values).toMatchObject({ preamp: -3, eq31: 4, eq62: 5, eq16000: 1.5 })
    expect(Object.isFrozen(api.snapshot().values)).toBe(true)
    await api.apply({ eq31: -0.125, micBoost: 20, color: 0xabcdef })
    await api.apply({ scout: 1 })
    expect(api.snapshot().values).toMatchObject({ scout: 1, eq: 0, sbx: 0 })
    await expect(api.apply({ eq: 1 })).rejects.toThrow()
    await api.apply({ scout: 0 })
    await api.apply({ direct: 1 })
    await api.apply({ filter: 5 })
    await expect(api.apply({ micBoost: 10 })).rejects.toThrow()
    await api.apply({ direct: 0 })
    stop()
    const previous = events.length
    await api.refresh()
    expect(events.length).toBe(previous)
    expect(api.snapshot().values).toMatchObject({ eq31: -0.125, micBoost: 20, color: 0xabcdef, filter: 5, eq: 1, sbx: 1 })
    await device.disconnect()
    await expect(device.connect(false)).rejects.toThrow()
  })

  it('отвергает пакет целиком до записи, включая неизвестные команды', async () => {
    const api = createExtensionApi(await createSimulator())
    for (const params of [{ eq31: 7, eq62: Infinity }, { noiseReductionLevel: -1 },
      { eq31: 7, bogus: 1 }, { micBoost: 7 }, { output: 3 }, { eq31: 7, direct: 1 }]) {
      await expect(api.apply(params)).rejects.toThrow()
    }
    expect(api.snapshot().values.eq31).toBe(4)
  })

  it('моделирует связанные переключатели SBX и сохраняет уровни выключенных эффектов', async () => {
    const api = createExtensionApi(await createSimulator())
    await api.apply({ sbx: 0 })
    expect(api.snapshot().values).toMatchObject({ surround: 0, crystalizer: 0, eq: 0, surroundLevel: 50 })
    await api.apply({ surround: 0, sbx: 1, bass: 1 })
    expect(api.snapshot().values).toMatchObject({ surround: 0, sbx: 1, bass: 1 })
    await api.apply({ bass: 0 })
    expect(api.snapshot().values).toMatchObject({ sbx: 0, bassLevel: 30 })
  })

  it('переключает все заводские голоса и восемь полос микрофона без оборудования', async () => {
    const api = createExtensionApi(await createSimulator())
    for (const { params, name } of voices) {
      await api.apply({ ...params, voiceMorph: 1 })
      expect(matchingVoice(api.snapshot().values)).toBe(name)
    }
    await api.apply({ micBand1: -12, micBand8: 11.25, micEq: 1 })
    expect(api.snapshot().values).toMatchObject({ micBand1: -12, micBand8: 11.25, micEq: 1 })
    await expect(api.apply({ micBand7: 12.5 })).rejects.toThrow()
  })
})

describe('WebHID с реальным WASM и имитацией G6', () => {
  it('reports device errors in the selected language without reopening the connection', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    card.rejectSet = true
    try {
      await expect(device.apply({ eq31: 7 })).rejects.toThrow('The device rejected the command, code 6')
      expect(api.snapshot().error).toBe('The device rejected the command, code 6')
      setLanguage('ru')
      await device.refresh()
      await expect(device.apply({ eq31: 7 })).rejects.toThrow('Карта отклонила команду, код 6')
      expect(api.snapshot().error).toBe('Карта отклонила команду, код 6')
      expect(card.openCalls).toBe(1)
    } finally {
      setLanguage('en')
      await device.disconnect()
    }
  })

  it('бесшумная проверка без разрешения или WebHID не затрагивает демо', async () => {
    const { device, api, hid, multimedia } = rig()
    await device.connect(true)
    await device.apply({ eq31: -2 })
    const demo = api.snapshot()
    hid.granted = [multimedia]
    expect(await device.connectGranted()).toBe(false)
    vi.stubGlobal('navigator', {})
    expect(await device.connectGranted()).toBe(false)
    expect(api.snapshot()).toBe(demo)
    expect(hid.requestDevice).not.toHaveBeenCalled()
  })

  it('выбирает только одну ранее разрешённую G6 и не открывает диалог', async () => {
    const { device, api, card, hid, multimedia } = rig()
    hid.granted = [multimedia, card, new Peripheral()]
    await expect(device.connectGranted()).rejects.toThrow(/Multiple G6/)
    expect(card.opened).toBe(false)
    hid.granted.pop()
    expect(await device.connectGranted()).toBe(true)
    expect(api.snapshot()).toMatchObject({ demo: false, status: 'ready', values: { eq31: 3 } })
    expect(await device.connectGranted()).toBe(true)
    expect(card.openCalls).toBe(1)
    expect(hid.requestDevice).not.toHaveBeenCalled()
    expect(card.writes.length).toBe(0)
    await device.disconnect()
  })

  it('явное отключение отменяет незавершённую проверку разрешений', async () => {
    const { device, api, card, hid } = rig()
    let arrive!: (cards: Peripheral[]) => void
    hid.getDevices = () => new Promise(resolve => { arrive = resolve })
    const checking = device.connectGranted()
    await device.disconnect()
    arrive([card])
    expect(await checking).toBe(false)
    expect(api.snapshot().status).toBe('disconnected')
    expect(card.openCalls).toBe(0)
  })

  it('одиночная регулировка обнаруживает устаревшее значение до записи', async () => {
    const { device, card } = rig()
    await device.connect(false)
    card.eq[0] = -1
    await expect(device.apply({ eq31: 7 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes).toHaveLength(0)
    await device.disconnect()
  })

  it('групповой 0x11 обновляет кэш, но даже с нужным значением не подтверждает одиночный GET', async () => {
    const { device, card, api } = rig()
    await device.connect(false)
    card.ignoreSet = true
    const f32 = (value: number) => [...new Uint8Array(new Float32Array([value]).buffer)]
    card.beforeDspReply = request => {
      if (card.writes.length && request[5] === 11) {
        card.input(0x11, 2, 0, 0x96, 11, ...f32(7), 0x96, 12, ...f32(-4))
      }
    }
    await expect(device.apply({ eq31: 7 })).rejects.toThrow(/did not confirm/)
    expect(card.writes).toHaveLength(1)
    expect(api.snapshot().values.eq62).toBe(-4)
    await device.disconnect()
  })

  it('учитывает связанную смену EQ и SBX по результату сканирования без скрытых SET', async () => {
    const { device, api, card } = rig()
    card.sbx = card.eqEnabled = 0
    await device.connect(false)
    await expect(device.apply({ eq31: 7, sbx: 0, eq: 1 })).rejects.toThrow(/at the same time/)
    expect(card.writes).toHaveLength(0)
    await device.apply({ eq: 1 })
    expect(api.snapshot().values).toMatchObject({ eq: 1, sbx: 1 })
    await device.apply({ sbx: 0 })
    expect(api.snapshot().values).toMatchObject({ eq: 0, sbx: 0 })
    expect(card.writes.map(p => p[1])).toEqual([0x12, 0x26])
    await device.apply({ eq: 1, sbx: 1, eq31: 1.25 })
    expect(card.writes.slice(2).map(p => p[1])).toEqual([0x12, 0x12])
    expect(api.snapshot().values).toMatchObject({ eq: 1, sbx: 1, eq31: 1.25 })
    await device.disconnect()
  })

  it('сохраняет снимок при отключении последнего эффекта и возврате Surround вместо Bass', async () => {
    const { device, api, card } = rig(true)
    card.eqEnabled = 0
    card.effects[0x18] = 1
    card.afterSet = () => card.input(0x26, 8, 255, 255, card.sbx, ...Array(7).fill(0))
    await device.connect(false)
    await device.apply({ sbx: 0 })
    expect(api.snapshot().values).toMatchObject({ sbx: 0, bass: 0, surround: 0, eq: 0 })
    await device.apply({ eq: 1 })
    expect(api.snapshot().values).toMatchObject({ sbx: 1, eq: 1 })
    await device.apply({ eq: 0 })
    expect(api.snapshot().values).toMatchObject({ sbx: 0, eq: 0 })
    await device.apply({ sbx: 1 })
    expect(api.snapshot().values).toMatchObject({ sbx: 1, bass: 0, surround: 1 })
    await device.apply({ surround: 0 })
    expect(api.snapshot()).toMatchObject({ status: 'ready', values: { sbx: 0, surround: 0, bassLevel: 25 } })
    expect(api.snapshot().writable).toContain('bass')
    expect(card.writes.map(p => p[1])).toEqual([0x26, 0x12, 0x12, 0x26, 0x12])
    await device.disconnect()
  })

  it('после SBX проверяет каждый флаг одиночным GET, даже если пришёл групповой push', async () => {
    const { device, api, card } = rig(true)
    card.eqEnabled = card.sbx = 0
    await device.connect(false)
    const queries: number[] = []
    card.beforeDspReply = report => {
      if (!card.writes.length || report[4] !== 0x96) return
      queries.push(report[5])
      if (report[5] === 9) card.input(0x11, 2, 0, 0x96, 0, 0, 0, 0, 0, 0x96, 0x18, 0, 0, 128, 63)
    }
    await device.apply({ sbx: 1 })
    expect(queries).toEqual(expect.arrayContaining([0, 2, 4, 7, 9, 0x18]))
    expect(api.snapshot().values).toMatchObject({ sbx: 1, bass: 0, surround: 1 })
    await device.disconnect()
  })

  it('применяет совпадающие до SET флаги пресета после автоматического включения Surround', async () => {
    const { device, api, card } = rig(true)
    card.eqEnabled = card.sbx = 0
    await device.connect(false)
    await expect(device.apply({ bassLevel: 50, sbx: 0, bass: 1 })).rejects.toThrow(/at the same time/)
    expect(card.writes).toHaveLength(0)
    const preset = { surround: 0, bassLevel: 50, sbx: 1, bass: 1, dialog: 0 }
    await device.apply(preset)
    expect(api.snapshot().values).toMatchObject(preset)
    expect(card.writes.map(p => p[1] === 0x26 ? 'sbx' : p[5])).toEqual(['sbx', 0x19, 0x18, 0])
    await device.apply({ bass: 0, dialog: 1, sbx: 1 })
    expect(card.writes.slice(4).map(p => p[5])).toEqual([2, 0x18])
    expect(api.snapshot().values).toMatchObject({ sbx: 1, bass: 0, dialog: 1 })
    await device.disconnect()
  })

  it('не выдаёт за применённый пресет несовместимую комбинацию, хранит результат чтения', async () => {
    const { device, api, card } = rig(true)
    await device.connect(false)
    await expect(device.apply({ sbx: 1, eq: 0 })).rejects.toThrow(/linked SBX switches/)
    expect(api.snapshot()).toMatchObject({ status: 'ready', values: { eq: 0, sbx: 0, eq31: 3 } })
    expect(card.writes).toHaveLength(1)
    await device.disconnect()
  })

  it.each(['direct', 'level', 'sibling'])('во время связанного SET останавливает внешнюю смену %s', async kind => {
    const { device, api, card } = rig(true)
    await device.connect(false)
    card.afterSet = () => {
      if (kind === 'direct') card.direct = true
      if (kind === 'level') card.bassLevel = 0.75
      if (kind === 'sibling') card.effects[0x18] = 1
    }
    const command = kind === 'sibling' ? { eq: 0 } : { sbx: 0 }
    await expect(device.apply({ ...command, bassLevel: 50 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes).toHaveLength(1)
    expect(api.snapshot().writable).toEqual([])
    await device.disconnect()
  })

  it('требует вручную выключить противоположный Direct перед переключением', async () => {
    const { device, card } = rig()
    card.output = 2
    card.spdif = true
    await device.connect(false)
    await expect(device.apply({ direct: 1 })).rejects.toThrow(/turn off S\/PDIF Direct/)
    card.direct = true
    card.spdif = false
    await device.refresh()
    await expect(device.apply({ spdifDirect: 1 })).rejects.toThrow(/turn off Direct Mode/)
    expect(card.writes).toHaveLength(0)
    await device.disconnect()
  })

  it('проверяет дескриптор, принимает уведомления кнопки и освобождает блокировку', async () => {
    const { device, api, hid, card, multimedia, held } = rig()
    const first = device.connect(false)
    expect(hid.requestDevice).toHaveBeenCalledOnce()
    await first
    expect(multimedia.opened).toBe(false)
    expect(api.snapshot().values).toMatchObject({ output: 4, eq31: 3, eq62: 4, scout: 0, ring: 1 })
    const second = createDevice(codec)
    await expect(second.connect(false)).rejects.toThrow(/another tab/)
    card.input(0x26, 8, 255, 255, 2, ...Array(7).fill(0))
    expect(api.snapshot().values).toMatchObject({ sbx: 0, scout: 1 })
    expect(api.snapshot().writable).not.toContain('eq31')
    await device.disconnect()
    card.input(0x26, 8, 255, 255, 1, ...Array(7).fill(0))
    expect(api.snapshot().values).toEqual({})
    expect(held()).toBe(false)
  })

  it('отказывается от неоднозначного или неверного интерфейса', async () => {
    const { device, hid, card, held } = rig()
    hid.granted.push(new Peripheral())
    await expect(device.connect(false)).rejects.toThrow(/Multiple G6/)
    expect(held()).toBe(false)
    card.reports[0].items[0].reportCount = 63
    await expect(device.connect(false)).rejects.toThrow(/HID control interface/)
    expect(card.queries).toHaveLength(0)
  })

  it('не сохраняет устаревшее значение недоступного поля при обновлении', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    expect(api.snapshot().values.lighting).toBe(1)
    card.rejectQuery = 0x3a
    await device.refresh()
    expect(api.snapshot().values.lighting).toBeUndefined()
    expect(api.snapshot().writable).not.toContain('lighting')
    await expect(device.apply({ eq31: 8, lighting: 0 })).rejects.toThrow()
    expect(card.writes.length).toBe(0)
    expect(api.snapshot().values.eq31).toBe(3)
    await device.disconnect()
  })

  it('отменённый диалог выбора не заменяет новый сеанс и не открывает карту', async () => {
    const { device, api, card, hid, held } = rig()
    let choose!: (value: Peripheral[]) => void
    hid.requestDevice = () => new Promise(resolve => { choose = resolve })
    const pending = expect(device.connect(false)).rejects.toThrow()
    await device.disconnect()
    await device.connect(true)
    choose([card])
    await pending
    expect(api.snapshot()).toMatchObject({ status: 'ready', demo: true })
    expect(card.opened).toBe(false)
    expect(held()).toBe(false)
  })

  it('при зависании sendReport закрывает сеанс без повторной отправки', async () => {
    vi.useFakeTimers()
    const { device, api, card, held } = rig()
    await device.connect(false)
    const send = vi.fn(() => new Promise<void>(() => {}))
    card.sendReport = send
    const pending = expect(device.apply({ eq31: -5 })).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1900)
    await pending
    expect(send).toHaveBeenCalledOnce()
    expect(api.snapshot().status).toBe('error')
    expect(held()).toBe(false)
    expect(card.opened).toBe(false)
  })

  it('не допускает одновременные операции и подтверждает запись повторным чтением', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    const batch = device.apply({ eq31: 4.1, eq62: -1.25 })
    await expect(device.apply({ eq31: 1 })).rejects.toThrow(/previous operation/)
    await batch
    expect(card.writes.map(report => report[5])).toEqual([11, 12])
    expect(api.snapshot().values).toMatchObject({ eq31: 4.1, eq62: -1.25 })
    // Initial scan, two preflight GETs, two confirmations, a new check of the
    // second field between SETs, and a final read of both destination values.
    expect(card.queries.filter(id => id === 0x11)).toHaveLength(3 + voiceKeys.length + 1 + 2 + 2 + 1 + 2)
    await device.disconnect()
  })

  it('отклоняет смену выхода, Direct или Scout вместе с обработкой в обоих режимах', async () => {
    const { device, card } = rig()
    for (const demo of [true, false]) {
      await device.connect(demo)
      for (const change of [{ output: 2, eq31: 5 }, { eq31: -1, output: 4 }, { eq31: 5, scout: 1 },
        { direct: 1, eq31: 5 }, { spdifDirect: 1, eq31: 5 }]) {
        await expect(device.apply(change)).rejects.toThrow(/separately/)
      }
    }
    expect(card.writes).toHaveLength(0)
    await device.disconnect()
  })

  it('до первого SET перечитывает все поля и режим, при расхождении требует обновления', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    card.eq[1] = 7
    await expect(device.apply({ eq31: 5, eq62: 6 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes).toHaveLength(0)
    card.input(0x3a, 7, 1)
    expect(api.snapshot().writable).toEqual([])
    await expect(device.apply({ lighting: 0 })).rejects.toThrow(/Refresh the G6 settings/)
    await device.refresh()
    expect(api.snapshot().values.eq62).toBe(7)
    expect(api.snapshot().writable).toContain('lighting')
    card.rejectQuery = 0x2c
    await expect(device.apply({ eq31: 5, eq62: 6 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes).toHaveLength(0)
    await device.disconnect()
  })

  it.each(['output', 'direct', 'eq62', 'transient'])('останавливает пакет после внешнего изменения %s', async kind => {
    const { device, api, card } = rig()
    await device.connect(false)
    card.afterSet = () => {
      if (kind === 'output') card.output = 2
      if (kind === 'direct') card.direct = true
      if (kind === 'eq62') card.eq[1] = 7
      if (kind === 'transient') {
        card.input(0x2c, 1, 2, 0, 0, 0)
        card.input(0x2c, 1, 4, 0, 0, 0)
      }
    }
    await expect(device.apply({ eq31: 5, eq62: 6 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes).toHaveLength(1)
    expect(card.eq).toEqual([5, kind === 'eq62' ? 7 : 4])
    expect(api.snapshot().writable).toEqual([])
    await device.refresh()
    expect(api.snapshot().values).toMatchObject({ output: card.output, direct: +card.direct, eq31: 5 })
    await device.disconnect()
  })

  it('останавливает даже вторую часть двойного SET цвета при уведомлении о смене выхода', async () => {
    const { device, card } = rig()
    await device.connect(false)
    card.afterSet = () => card.input(0x2c, 1, 2, 0, 0, 0)
    await expect(device.apply({ color: 0x123456, eq31: 6 })).rejects.toThrow(/Batch stopped/)
    expect(card.writes.map(r => r[3])).toEqual([4])
    await device.disconnect()
  })

  it('проверяет весь голос до SET, меняет отличающиеся поля по порядку и включает эффект последним', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    await expect(device.apply({ eq31: 3.25, voiceParam4: 0.6 })).rejects.toThrow()
    await expect(device.apply({ ...voices[1].params, voiceParam3: 2220 })).rejects.toThrow()
    expect(card.writes.length).toBe(0)
    const reversed = Object.fromEntries(Object.entries(voices[1].params).reverse())
    await device.apply({ voiceMorph: 1, ...reversed })
    expect(card.writes.map(r => r[5])).toEqual([0x0e, 0x0f, 0x0a])
    expect(matchingVoice(api.snapshot().values)).toBe(voices[1].name)
    await device.disconnect()
  })

  it('ACK без нового значения не подтверждает запись, не повторяет SET и прекращает пакет', async () => {
    const { device, api, card } = rig()
    await device.connect(false)
    card.ignoreSet = true
    await expect(device.apply({ eq31: 8, eq62: 9 })).rejects.toThrow(/did not confirm/)
    expect(card.writes).toHaveLength(1)
    expect(api.snapshot().values.eq31).toBeUndefined()
    await device.refresh()
    expect(api.snapshot().values.eq31).toBe(3)
    card.rejectSet = true
    await expect(device.apply({ eq31: 8 })).rejects.toThrow(/code 6/)
    await device.disconnect()
  })

  it('повторяет только пропущенное чтение и обрывает транзакцию при отключении', async () => {
    vi.useFakeTimers()
    const { device, api, card, detach } = rig()
    card.dropQuery = 1
    const connecting = device.connect(false)
    await vi.advanceTimersByTimeAsync(400)
    await connecting
    expect(card.queries.slice(0, 2)).toEqual([0x2c, 0x2c])
    card.dropQuery = 2
    const reading = expect(device.refresh()).rejects.toThrow()
    detach()
    await reading
    expect(api.snapshot()).toMatchObject({ status: 'error', values: {}, busy: false })
    await device.connect(true)
    card.input(0x2c, 1, 2, 0, 0, 0)
    expect(api.snapshot().values.output).toBe(4)
  })

  it('после Direct открывает единственную разрешённую G6 и сверяет режим без повторного SET', async () => {
    vi.useFakeTimers()
    const { device, api, card, hid, detach } = rig()
    await device.connect(false)
    const replacement = new Peripheral()
    replacement.direct = true
    replacement.eq[0] = -2
    card.modeSwitch = () => {
      detach()
      hid.granted = [replacement]
    }
    const states: string[] = []
    api.subscribe(state => states.push(state.status))
    const switching = device.apply({ direct: 1 })
    await vi.advanceTimersByTimeAsync(500)
    await switching
    expect(states).toContain('reconnecting')
    expect(card.writes.length).toBe(1)
    expect(replacement.writes.length).toBe(0)
    expect(api.snapshot().values).toMatchObject({ direct: 1, eq31: -2 })
    expect(hid.requestDevice).toHaveBeenCalledOnce()
    await device.disconnect()
  })

  it('после Direct при двух разрешённых картах прекращает операцию без выбора или записи', async () => {
    vi.useFakeTimers()
    const { device, api, card, hid, detach, held } = rig()
    await device.connect(false)
    card.modeSwitch = () => {
      detach()
      hid.granted = [new Peripheral(), new Peripheral()]
    }
    const pending = expect(device.apply({ direct: 1 })).rejects.toThrow(/Multiple G6/)
    await vi.advanceTimersByTimeAsync(500)
    await pending
    expect(api.snapshot().status).toBe('error')
    expect(held()).toBe(false)
    expect(hid.granted.every(d => !d.opened && !d.writes.length)).toBe(true)
    expect(hid.requestDevice).toHaveBeenCalledOnce()
  })

  it('при отключённом автоподключении ждёт ручного выбора после потери связи во время Direct', async () => {
    const { device, api, card, hid, detach, held } = rig()
    const replacement = new Peripheral()
    replacement.direct = true
    device.setAutoReconnect(false)
    await device.connect(false)
    card.modeSwitch = () => {
      detach()
      hid.granted = [replacement]
    }
    await expect(device.apply({ direct: 1 })).rejects.toThrow(/manually/)
    expect(replacement.openCalls).toBe(0)
    expect(card.writes.length).toBe(1)
    expect(held()).toBe(false)
    hid.requestDevice = async () => [replacement]
    await device.connect(false)
    expect(api.snapshot().values.direct).toBe(1)
    expect(replacement.writes).toHaveLength(0)
    await device.disconnect()
  })

  it('после ошибки SET ждёт позднее отключение, медленное появление карты и доступность интерфейса', async () => {
    vi.useFakeTimers()
    const { device, api, card, hid, detach } = rig()
    await device.connect(false)
    const replacement = new Peripheral()
    replacement.direct = true
    replacement.openFailures = 2
    replacement.eq[1] = -6
    card.modeSwitch = () => {
      setTimeout(detach, 1300)
      setTimeout(() => { hid.granted = [replacement] }, 9000)
      throw new Error('USB transfer failed')
    }
    const switching = device.apply({ direct: 1 })
    await vi.advanceTimersByTimeAsync(8200)
    expect(api.snapshot().status).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(3000)
    await switching
    expect(card.writes).toHaveLength(1)
    expect(replacement.writes).toHaveLength(0)
    expect(replacement.openCalls).toBe(3)
    expect(replacement.queries.filter(cmd => cmd === 0x39).length).toBeGreaterThanOrEqual(2)
    expect(api.snapshot().values).toMatchObject({ direct: 1, eq62: -6 })
    await device.disconnect()
  })

  it('ожидает запаздывающий флаг Direct при рабочем USB и отключённом переоткрытии', async () => {
    vi.useFakeTimers()
    const { device, api, card } = rig()
    device.setAutoReconnect(false)
    await device.connect(false)
    card.modeSwitch = () => {
      setTimeout(() => {
        card.direct = true
        card.eq[1] = 5.25
      }, 2250)
    }
    const switching = device.apply({ direct: 1 })
    await vi.advanceTimersByTimeAsync(3300)
    await switching
    expect(card.openCalls).toBe(1)
    expect(card.writes).toHaveLength(1)
    expect(card.queries.filter(cmd => cmd === 0x39).length).toBeGreaterThan(4)
    expect(api.snapshot().values).toMatchObject({ direct: 1, eq62: 5.25 })
    await device.disconnect()
  })

  it('показывает результат полной проверки даже если по итогам Direct не изменился', async () => {
    vi.useFakeTimers()
    const { device, api, card } = rig()
    await device.connect(false)
    card.modeSwitch = () => { card.eq[0] = -1 }
    const switching = expect(device.apply({ direct: 1 })).rejects.toThrow(/did not confirm/)
    await vi.advanceTimersByTimeAsync(3300)
    await switching
    expect(card.writes).toHaveLength(1)
    expect(api.snapshot()).toMatchObject({ status: 'ready', values: { direct: 0, eq31: -1 } })
    await device.disconnect()
  })
})
