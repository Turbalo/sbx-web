import { keys, type Key, type Params, type Values } from '../contracts'
import { t } from '../i18n'
import { validVoiceGroup, validVoiceParam, voiceKeys, voices } from '../codec/voices'

export type Setting = Exclude<Key, 'firmware'>
export type Change = readonly [Setting, number]

export const settings = keys.filter((key): key is Setting => key !== 'firmware')
const directModes = ['direct', 'spdifDirect']
export const reenumerates = (key: Key) => directModes.includes(key)
export const sbxEffects = ['surround', 'crystalizer', 'bass', 'smartVolume', 'dialog', 'eq'] as const
export const sbxSwitch = (key: Key) => key === 'sbx' || sbxEffects.some(effect => effect === key)

// Avoid switching off the last effect while replacing it with another.
// A master SET may also restore Surround, so every explicit OFF must come
// after it. Preserve the positions of levels, EQ bands and unrelated fields.
export function orderSbx(changes: Change[]): Change[] {
  const switches = changes.filter(([key]) => sbxSwitch(key))
  if (switches.length < 2) return changes
  if (switches.some(([key, value]) => key === 'sbx' && !value) &&
      switches.some(([, value]) => value === 1)) {
    throw new Error(t(
      'You cannot turn off SBX and enable an effect or the equalizer at the same time.',
      'Нельзя одновременно выключить SBX и включить эффект или эквалайзер',
    ))
  }
  const priority = ([key, value]: Change) => key === 'sbx' || value === 1 ? 0 : 1
  switches.sort((left, right) => priority(left) - priority(right))
  let next = 0
  return changes.map(change => sbxSwitch(change[0]) ? switches[next++] : change)
}

const choices: Partial<Record<Setting, readonly number[]>> = {
  output: [2, 4], decoder: [1, 2, 3], micBoost: [0, 10, 20, 30],
  smartVolumeMode: [0, 1, 2], filter: [1, 2, 4, 5],
}

function valid(key: Setting, value: number) {
  if (!Number.isFinite(value)) return false
  if (key.startsWith('voiceParam')) return validVoiceParam(key, value)
  if (choices[key]) return choices[key]!.includes(value)
  if (key === 'preamp' || /^(eq|micBand)\d+$/.test(key)) return Math.abs(value) <= 12
  if (key.endsWith('Level')) return Number.isInteger(value) && value >= 0 && value <= 100
  if (key === 'color') return Number.isInteger(value) && value >= 0 && value <= 0xffffff
  return value === 0 || value === 1
}

// Snapshot each command before any await. Reject the entire batch before its first write.
export function validate(params: Params): Change[] {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error(t('Expected a settings object', 'Ожидался набор настроек'))
  const changes = Object.entries(params) as Change[]
  for (const [key, value] of changes) {
    if (!settings.includes(key) || !valid(key, value)) throw new Error(t('Invalid value for ', 'Недопустимое значение для ') + key)
  }
  if (changes.length > 1 && changes.some(([key]) => reenumerates(key))) {
    throw new Error(t('Change Direct Mode separately', 'Режим Direct необходимо менять отдельно'))
  }
  if (changes.some(([key]) => key.startsWith('voiceParam'))) {
    const batch: Params = Object.fromEntries(changes)
    if (!validVoiceGroup(batch)) throw new Error(t(
      'Provide all eight values from one Voice Morph preset',
      'Нужны все восемь параметров одного пресета Voice Morph',
    ))
    const ordered = changes.filter(([key]) => !key.startsWith('voiceParam') && key !== 'voiceMorph')
    for (const key of voiceKeys) ordered.push([key, Math.fround(batch[key]!)])
    if (batch.voiceMorph !== undefined) ordered.push(['voiceMorph', batch.voiceMorph])
    return ordered
  }
  return changes
}

// Leave stored EQ/effect levels intact when bypassed. Never infer their values on a real device.
export function allows(key: Key, values: Values) {
  if (key === 'filter') return values.direct === 1
  if (key === 'spdifDirect') return values.output === 2
  if (key === 'output' || key === 'direct' || key === 'ring' || key === 'color' ||
      key === 'lighting' || key === 'decoder') return true
  if (values.direct !== 0) return false
  if (key === 'scout') return true
  if (key.startsWith('mic') || key.startsWith('noise') ||
      key === 'echoCancellation' || key.startsWith('voice')) return true
  return values.scout === 0
}

export class Simulator {
  readonly values: Required<Values> = {
    firmware: 'DEMO', output: 4, direct: 0, spdifDirect: 0, sbx: 1, scout: 0,
    surround: 1, surroundLevel: 50, crystalizer: 1, crystalizerLevel: 45,
    bass: 0, bassLevel: 30, smartVolume: 0, smartVolumeLevel: 50, smartVolumeMode: 0,
    dialog: 0, dialogLevel: 50, eq: 1, preamp: -3, eq31: 4, eq62: 5, eq125: 2,
    eq250: -1.5, eq500: -3, eq1000: -1, eq2000: 2, eq4000: 4, eq8000: 2.5, eq16000: 1.5,
    micBoost: 0, noiseReduction: 0, noiseReductionLevel: 50, micEq: 0, micSmartVolume: 0,
    echoCancellation: 0, decoder: 1, filter: 1, lighting: 1, ring: 1, color: 0xeb4433,
    virtualization: 0, voiceMorph: 0,
    micBand1: 0, micBand2: 0, micBand3: 0, micBand4: 0,
    micBand5: 0, micBand6: 0, micBand7: 0, micBand8: 0,
    ...voices[0].params,
  }

  private beforeBypass?: Pick<Values, 'sbx' | 'eq' | 'scout'>

  apply(key: Setting, value: number) {
    const state = this.values
    if (state[key] === value) return
    if (key === 'direct' || key === 'scout') {
      if (value) {
        this.beforeBypass ??= { sbx: state.sbx, eq: state.eq, scout: 0 }
        state.sbx = state.eq = state.scout = 0
      } else {
        Object.assign(state, this.beforeBypass)
        this.beforeBypass = undefined
      }
    }
    state[key] = value
    if (key === 'sbx') {
      if (!value) for (const effect of sbxEffects) state[effect] = 0
      else if (!sbxEffects.some(effect => state[effect])) state.surround = 1
    } else if (sbxSwitch(key)) {
      state.sbx = Number(sbxEffects.some(effect => state[effect]))
    }
  }
}
