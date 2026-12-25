import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { keys, type Codec, type Key, type Values } from '../contracts'
import { setLanguage } from '../i18n'
import transcript from '../../protocol/fixtures/status.json'
import { codecFromBytes } from './index'
import { matchingVoice, validVoiceGroup, validVoiceParam, voiceKeys, voices } from './voices'

function packet(hex: string): Uint8Array {
  const report = new Uint8Array(64)
  report.set(Buffer.from(hex.replaceAll(' ', ''), 'hex'))
  return report
}

let codec: Codec
beforeAll(async () => {
  const file = await readFile(new URL('../../public/g6.wasm', import.meta.url))
  codec = await codecFromBytes(Uint8Array.from(file).buffer)
})

describe('G6 WebAssembly codec', () => {
  it('localizes codec errors at call time and keeps the same protocol bytes', () => {
    const query = codec.query('eq31')
    expect(() => codec.query('serial' as Key)).toThrow('Unknown G6 setting')
    try {
      setLanguage('ru')
      expect(() => codec.query('serial' as Key)).toThrow('Неизвестный параметр G6')
      expect(codec.query('eq31')).toEqual(query)
    } finally {
      setLanguage('en')
    }
  })

  it('replays the mdmix status transcript and preserves missing responses as unknown', () => {
    const queries = new Map(codec.readable.map(k => [Buffer.from(codec.query(k)).toString('hex'), k]))
    const state: Values = {}
    let answered = 0
    for (const [request, response] of transcript) {
      const key = queries.get(request!.padEnd(128, '0'))
      expect(key).toBeDefined()
      if (!response) continue
      const { values } = codec.decode(packet(response))
      expect(values?.[key!]).toBeDefined()
      Object.assign(state, values)
      answered++
    }
    expect(answered).toBe(44)
    expect(transcript).toHaveLength(53)
    expect(state).toMatchObject({
      firmware: '2.1.250903.1324', output: 2, direct: 1, ring: 0,
      smartVolumeLevel: 74, eq250: 2.5, eq4000: -2.5, micBand8: 5,
    })
    expect(state.voiceMorph).toBeUndefined()
    expect(matchingVoice(state)).toBeUndefined()
  })

  it('exposes exactly the typed fields and excludes firmware writes', () => {
    expect(codec.readable).toEqual(keys)
    expect(codec.writable).toEqual(keys.filter(k => k !== 'firmware'))
    expect(codec.query('firmware')).toEqual(packet('5a 07 01 02'))
    expect(codec.decode(packet('5a 07 10 322e312e3235303930332e31333234'))).toEqual({
      values: { firmware: '2.1.250903.1324' },
    })
    expect(() => codec.write('firmware', 0)).toThrow()
    expect(() => codec.query('serial' as Key)).toThrow()
    expect(() => codec.write('0x12' as Key, 1)).toThrow()
  })

  // Address and scale checks independent of the Rust table. Use a different
  // value per band to catch both copied offsets and cross-band state leakage.
  const dsp: [Key, string, number, number][] = [
    ['surround', '9600', 1, 1], ['surroundLevel', '9601', 12, 0.12],
    ['dialog', '9602', 1, 1], ['dialogLevel', '9603', 23, 0.23],
    ['smartVolume', '9604', 1, 1], ['smartVolumeLevel', '9605', 74, 0.74],
    ['smartVolumeMode', '9606', 2, 2],
    ['crystalizer', '9607', 0, 0], ['crystalizerLevel', '9608', 100, 1],
    ['bass', '9618', 1, 1], ['bassLevel', '9619', 46, 0.46],
    ['eq', '9609', 1, 1], ['preamp', '960a', -8, -8],
    ['eq31', '960b', -12, -12], ['eq62', '960c', 12, 12],
    ['eq125', '960d', 0.7, 0.7], ['eq250', '960e', -1.8, -1.8],
    ['eq500', '960f', 2, 2], ['eq1000', '9610', 2.5, 2.5],
    ['eq2000', '9611', -3.3, -3.3], ['eq4000', '9612', 1.6, 1.6],
    ['eq8000', '9613', 6.1, 6.1], ['eq16000', '9614', -0.5, -0.5],
    ['echoCancellation', '9500', 1, 1], ['noiseReduction', '9504', 0, 0],
    ['noiseReductionLevel', '9505', 60, 0.3], ['voiceMorph', '950a', 1, 1],
    ['micEq', '9513', 1, 1], ['micSmartVolume', '952c', 1, 1],
    ['decoder', '9702', 3, 3],
    ['micBand1', '9514', -3, -3], ['micBand2', '9515', -4, -4],
    ['micBand3', '9516', 0, 0], ['micBand4', '9517', 2, 2],
    ['micBand5', '9518', 3, 3], ['micBand6', '9519', -3, -3],
    ['micBand7', '951a', 4, 4], ['micBand8', '951b', 5, 5],
  ]
  it.each(dsp)('%s addresses %s and handles the f32 readback offset', (key, address, value, raw) => {
    const bytes = Buffer.alloc(4)
    bytes.writeFloatLE(raw)
    const payload = address + bytes.toString('hex')
    expect(codec.query(key)).toEqual(packet('5a 11 03 01 ' + address))
    expect(codec.write(key, value)).toEqual([packet('5a 12 07 01 ' + payload)])
    expect(codec.decode(packet('5a 11 08 01 00 ' + payload))).toEqual({ values: { [key]: value } })
  })

  it('round-trips every 0.1 dB step for playback EQ, preamp and microphone EQ', () => {
    const gains = keys.filter(key => key === 'preamp' || /^(eq|micBand)\d+$/.test(key))
    expect(gains).toHaveLength(19)
    for (const key of gains) {
      for (let n = -120; n <= 120; ++n) {
        const value = n / 10
        const [report] = codec.write(key, value)
        expect(new DataView(report.buffer, report.byteOffset).getFloat32(6, true)).toBe(Math.fround(value))
        const reply = new Uint8Array(64)
        reply.set([0x5a, 0x11, 8, 1, 0, ...report.subarray(4, 10)])
        expect(codec.decode(reply).values?.[key]).toBe(value)
      }
    }
  })

  const other: [Key, number, string, string, string][] = [
    ['output', 4, '2c 01 01', '2c 05 00 04', '2c 05 01 04'],
    ['output', 2, '2c 01 01', '2c 05 00 02', '2c 05 01 02'],
    ['direct', 1, '39 01 01', '39 03 00 05 01', '39 05 01 20 40 00 04'],
    ['spdifDirect', 1, '39 01 01', '39 03 00 0d 01', '39 05 01 00 20'],
    ['virtualization', 1, '39 01 01', '39 03 00 0a 01', '39 05 01 00 04'],
    ['sbx', 1, '26 03 08 ff ff', '26 05 07 01 00 01', '26 0b 08 ff ff 05'],
    ['scout', 1, '26 03 08 ff ff', '26 05 07 02 00 01', '26 0b 08 ff ff 06'],
    ['micBoost', 30, '3c 02 01 00', '3c 04 00 00 02 1e', '3c 04 01 00 02 1e'],
    ['filter', 5, '6c 01 01', '6c 03 00 05 00', '6c 03 01 05 00'],
    ['lighting', 1, '3a 01 07', '3a 02 06 01', '3a 02 07 01'],
    ['ring', 1, '39 01 01', '39 03 00 0e 00', '39 05 01 00 00 00 04'],
    ['ring', 0, '39 01 01', '39 03 00 0e 01', '39 05 01 00 40 00 04'],
  ]
  it.each(other)('%s = %d uses its specific report', (key, value, query, write, reply) => {
    expect(codec.query(key)).toEqual(packet('5a ' + query))
    expect(codec.write(key, value)).toEqual([packet('5a ' + write)])
    expect(codec.decode(packet('5a ' + reply)).values?.[key]).toBe(value)
  })

  it('reads the ring exclusively from inverted flag 14, ignoring contradictory lighting replies', () => {
    expect(codec.query('ring')).toEqual(codec.query('direct'))
    // Observed on a G6. The following 0x3a report must not overwrite the flag.
    expect(codec.decode(packet('5a39050100000000')).values?.ring).toBe(1)
    expect(codec.decode(packet('5a3a021000'))).toEqual({})
    expect(codec.decode(packet('5a39050100400000')).values?.ring).toBe(0)
    expect(codec.decode(packet('5a3a021001'))).toEqual({})
    expect(codec.decode(packet('5a3909022064020400000000'))).toEqual({})
  })

  it('preserves the two independent static color reports across subsequent calls', () => {
    const color = codec.write('color', 0x1ae092)
    const query = codec.query('color')
    expect(codec.decode(packet('5a 3a 09 0b 01 00 01 01 ff 92 e0 1a'))).toEqual({
      values: { color: 0x1ae092 },
    })
    expect(query).toEqual(packet('5a 3a 06 0b 01 00 01 01 01'))
    expect(color).toEqual([
      packet('5a 3a 06 04 00 03 01 00 01'),
      packet('5a 3a 09 0a 00 03 01 01 ff 92 e0 1a'),
    ])
  })

  it('reproduces all 144 captured Voice Morph frames and identifies the returned coefficients', () => {
    const digest = createHash('sha256')
    // g6-sbc-mit-e.pcap starts at Male and ends at Neutral, with eight reports per voice.
    for (const voice of [...voices.slice(1), voices[0]]) {
      expect(validVoiceGroup(voice.params)).toBe(true)
      const decoded = {}
      voiceKeys.forEach((key, i) => {
        const [report] = codec.write(key, voice.params[key])
        digest.update(report)
        const query = packet('5a 11 03 01 95')
        query[5] = 0x0b + i
        expect(codec.query(key)).toEqual(query)
        const answer = packet('5a 11 08 01 00')
        answer.set(report.subarray(4, 10), 5)
        Object.assign(decoded, codec.decode(answer).values)
      })
      expect(matchingVoice(decoded)).toBe(voice.name)
    }
    expect(digest.digest('hex')).toBe('267f48df36a811f2ce87ed586d15eca80b3a907017836eee5b6c3714a86f6e30')
  })

  it('rejects partial or mixed voices even when every individual value exists', () => {
    expect(validVoiceGroup({ voiceMorph: 1 })).toBe(true)
    expect(validVoiceGroup({ voiceParam1: 400 })).toBe(false)
    expect(validVoiceParam('voiceParam1', 713)).toBe(true)
    expect(validVoiceGroup({ ...voices[0].params, voiceParam1: 713 })).toBe(false)
    expect(validVoiceGroup({ ...voices[0].params, voiceParam2: Infinity })).toBe(false)
    expect(validVoiceGroup({ ...voices[0].params, voiceParam3: undefined })).toBe(false)
    expect(() => codec.write('voiceParam1', 444)).toThrow(RangeError)
  })

  it('distinguishes ACKs, error ACKs and asynchronous updates without leaking the previous state', () => {
    expect(codec.decode(packet('5a 02 0a 3c 80'))).toEqual({ ack: { cmd: 0x3c, status: 0x80 } })
    expect(codec.decode(packet('5a 02 0a 12 00'))).toEqual({ ack: { cmd: 0x12, status: 0 } })
    expect(codec.decode(packet('5a 11 14 03 00 9604 0000803f 9504 00000000 9610 000020c0'))).toEqual({
      values: { smartVolume: 1, noiseReduction: 0, eq1000: -2.5 },
    })
    expect(codec.decode(packet('5a 26 0b 08 ff ff 06'))).toEqual({ values: { sbx: 0, scout: 1 } })
    expect(codec.decode(packet('5a 39 05 01 20 44'))).toEqual({
      values: { direct: 1, spdifDirect: 0, virtualization: 1, ring: 0 },
    })
    expect(codec.decode(packet('5a 6c 03 01 03'))).toEqual({ values: { filter: 3 } })
    expect(codec.decode(packet('5a 6e 02 01'))).toEqual({})
  })

  it('uses the final value of each address in the G6 startup-b DSP pushes', () => {
    // Recorded reports from mdmix g6-sbc-startup-b.pcap, in wire order.
    // Surround appears three times (0 → 1 → 1), then EQ appears three times (1 → 0 → 0).
    expect(codec.decode(packet(
      '5a112c070096040000000096020000000096070000000096090000000096000000000096000000803f96000000803f',
    ))).toEqual({ values: { smartVolume: 0, dialog: 0, crystalizer: 0, eq: 0, surround: 1 } })
    expect(codec.decode(packet(
      '5a112c070096090000803f960700000000960900000000960400000000960200000000960000000000960900000000',
    ))).toEqual({ values: { eq: 0, crystalizer: 0, smartVolume: 0, dialog: 0, surround: 0 } })
    // If the latest sample is invalid, an older value is not a safe fallback.
    expect(codec.decode(packet('5a 11 0e 02 00 9609 0000803f 9609 0000c07f'))).toEqual({})
  })

  it('ignores malformed replies, nonfinite floats, reserved selectors and wrong frame lengths', () => {
    const bad = [
      '00 2c 05 01 02', '5a 2c 05 00 02', '5a 2c 05 01 03', '5a 02 01 12',
      '5a 11 08 02 00 9600', '5a 11 08 01 00 9610 0000c07f',
      '5a 11 08 01 00 9610 0000807f', '5a 11 08 01 00 9607 00000040',
      '5a 3c 04 01 00 03 0a', '5a 39 07 02 20 64 02 04', '5a 07 ff 61',
      '5a 07 02 0a ff', '5a 11 08 01 00 9404', '5a 3a 02 07 02',
    ]
    for (const hex of bad) expect(codec.decode(packet(hex))).toEqual({})
    const valid = packet('5a 2c 05 01 04')
    expect(codec.decode(valid.slice(0, 63))).toEqual({})
    expect(codec.decode(new Uint8Array([...valid, 0]))).toEqual({})
  })

  it('rejects unsupported writes before any bytes reach the transport', () => {
    const bad: [Key, number][] = [
      ['output', 0], ['output', 4.1], ['micBoost', 5], ['decoder', 0], ['filter', 3],
      ['smartVolumeMode', 3], ['sbx', -1], ['smartVolumeLevel', 1.5], ['lighting', 2],
      ['noiseReductionLevel', 101], ['color', -1], ['color', 0x1000000], ['color', 1.2],
      ['preamp', 12.01], ['eq125', -12.1], ['ring', 0.5],
      ['micBand1', -12.5], ['micBand8', 12.5],
    ]
    for (const [k, v] of bad) expect(() => codec.write(k, v)).toThrow(RangeError)
    for (const k of keys) {
      for (const value of [NaN, Infinity, -Infinity]) expect(() => codec.write(k, value)).toThrow()
    }
  })
})
