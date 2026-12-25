import type { Key, Params } from '../contracts'

export const voiceKeys = [
  'voiceParam1', 'voiceParam2', 'voiceParam3', 'voiceParam4',
  'voiceParam5', 'voiceParam6', 'voiceParam7', 'voiceParam8',
] as const satisfies readonly Key[]

type VoiceKey = typeof voiceKeys[number]
type Coefficients = [number, number, number, number, number, number, number, number]

// Recordings of 95:0b..12 in mdmix, payloads/raw/g6-sbc-mit-e.pcap.
// Each decimal becomes the original IEEE-754 binary32 value on the wire.
const table: [string, Coefficients][] = [
  ['Neutral',       [400, 1400, 2000, 1, 1, 1, 0, 0]],
  ['Male',          [400, 1400, 2000, 0.6, 1.05, 1, 0, 0]],
  ['Female',        [400, 1400, 2220, 2.37, 0.92, 1, 0, 0]],
  ['Kid',           [400, 1400, 2000, 3, 0.66, 1, 0, 0]],
  ['Elderly',       [713, 1500, 1800, 1.4, 1.45, 1, 0.1818, 0]],
  ['Deep Voice',    [339.5443115234375, 1362.4959716796875, 2046, 0.4291186034679413, 1.2013180255889893, 1, 0, 0]],
  ['From Up North', [400, 1400, 2000, 1, 1, -0.2066, 0, 0.264461]],
  ['Unstable',      [400, 1400, 2000, 2.37, 0.92, 2.5, 0, 0]],
  ['Emo',           [400, 1400, 2000, 1, 1, 0.2, 0, 0]],
  ['Elf',           [398, 1395, 2451, 1.11, 0.96, 1, 0, 0]],
  ['Dwarf',         [294, 1527, 2055, 0.77, 0.97, 1, 0, 0]],
  ['Demon',         [453, 1544, 2600, 0.69, 2, 1, 0, 0]],
  ['Infiltrator',   [200, 1370, 2000, 1.24, 1.06, 1, 0.13, 0]],
  ['Brute',         [383, 1428, 2550, 0.65, 1.31138, 1, 0.03, 0]],
  ['Orc',           [468, 1321, 2200, 0.66, 1.5, 1, 0, 0]],
  ['Marine',        [388, 1155, 1848, 0.8, 1.08, 0.54, 0, 0]],
  ['Chipmunk',      [400, 1400, 2000, 1, 0.601627, 1, 0, 0]],
  ['Robot',         [400, 1400, 2000, 1.394, 1, -0.00824, 0, 0]],
]

export const voices = Object.freeze(table.map(([name, coefficients]) => {
  const params = {} as Record<VoiceKey, number>
  voiceKeys.forEach((key, i) => { params[key] = Math.fround(coefficients[i]) })
  return Object.freeze({ name, params: Object.freeze(params) })
}))

function sameFloat(value: number | undefined, expected: number) {
  return typeof value === 'number' && Number.isFinite(value) && Math.fround(value) === expected
}

export function validVoiceParam(key: Key, value: number): boolean {
  return voiceKeys.some(k => k === key && voices.some(v => sameFloat(value, v.params[k])))
}

export function matchingVoice(params: Params): string | undefined {
  return voices.find(v => voiceKeys.every(k =>
    Object.hasOwn(params, k) && sameFloat(params[k], v.params[k]),
  ))?.name
}

/** Validate before the first write. Individual parameters cannot be combined freely. */
export function validVoiceGroup(params: Params): boolean {
  const count = Object.keys(params).filter(k => k.startsWith('voiceParam')).length
  return count === 0 || (count === voiceKeys.length && matchingVoice(params) !== undefined)
}
