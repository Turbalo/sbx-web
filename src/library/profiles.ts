import type { Params, Preset, PresetKind } from '../contracts'
import { validate } from '../device/model'
import { bands as eqKeys, sbxKeys } from '../presets'

export type Origin = 'factory' | 'local'
export type Entry = {origin: Origin; path: string; sha256: string; data: string}
export type Settings = Record<string, string>
type Obj = Record<string, unknown>
type NumericKey = keyof Params
type Indexed = {preset: Preset; creativeId: string}

export const maxFile = 4 * 1024 * 1024
const bands = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
const decoder = new TextDecoder('utf-8', {fatal: true})
export const decode = (bytes: Uint8Array) => decoder.decode(bytes)
export const parse = (data: string) => object(JSON.parse(data))
export const unpack = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))

export function check(ok: unknown, message = 'Некорректный профиль G6'): asserts ok {
  if (!ok) throw new Error(message)
}

export function object(value: unknown): Obj {
  check(typeof value === 'object' && value !== null && !Array.isArray(value))
  return value as Obj
}

function range(value: unknown, min: number, max: number) {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max,
    'Значение вне допустимого диапазона')
  return value
}

export function checkedPath(path: unknown): string {
  check(typeof path === 'string' && path.length <= 320, 'Недопустимый путь')
  check(/^(?:(?:Profiles(?:\/Lighting)?|Presets\/EQ)\/[^/]+\.json|PresetConfig\.json|SpeakerEqConfigs\/[^/]+\.cfg)$/i.test(path)
    && !/[\\:*?"<>|\x00-\x1f]/.test(path) && !path.includes('/..'), 'Недопустимый путь профиля')
  return path
}

function idOf(value: unknown) {
  check(typeof value === 'string' || typeof value === 'number' && Number.isSafeInteger(value))
  const id = String(value)
  check(id.length > 0 && id.length <= 256)
  return id
}

function safeName(name: unknown, fallback: string) {
  const label = typeof name === 'string' && name.trim() ? name.trim() : fallback
  return label.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f]/g, '').slice(0, 160) || 'G6'
}

function eq(s: Obj): Params {
  check((s.Unit === 'dB' || s.Unit === 'db' || s.Unit == null) && Array.isArray(s.Bands) && s.Bands.length === 10,
    'Требуется десятиполосный EQ G6 в дБ')
  const values: Params = {preamp: range(s.PreAmp, -12, 12)}
  for (const band of s.Bands) {
    const b = object(band)
    check(typeof b.Frequency === 'number' && bands.includes(b.Frequency), 'Неизвестная полоса EQ')
    const key = ('eq' + b.Frequency) as NumericKey
    check(values[key] === undefined, 'Повтор полосы EQ')
    values[key] = range(b.Value, -12, 12)
  }
  return values
}

function sbx(s: Obj): Params {
  const params: Params = {}
  for (const [field, toggle, level] of [
    ['SBXMaster', 'sbx'], ['Scout', 'scout'],
    ['Surround', 'surround', 'surroundLevel'],
    ['Crystalizer', 'crystalizer', 'crystalizerLevel'],
    ['Bass', 'bass', 'bassLevel'], ['SVM', 'smartVolume', 'smartVolumeLevel'],
    ['DialogPlus', 'dialog', 'dialogLevel'],
  ] as const) {
    if (s[field] == null) continue
    const item = object(s[field])
    if (item.Enable != null) {
      check(typeof item.Enable === 'boolean')
      params[toggle] = Number(item.Enable)
    }
    if (level && item.Level != null) {
      params[level] = Math.round(range(item.Level, 0, 1) * 100)
    }
    if (field === 'SVM' && item.Mode != null) {
      check(Number.isInteger(item.Mode))
      params.smartVolumeMode = range(item.Mode, 0, 2)
    }
  }
  check(Object.keys(params).length > 0, 'Нет параметров SBX')
  return params
}

function lighting(s: Obj): Params {
  check(typeof s.Pattern === 'number')
  if (!Array.isArray(s.ColorGroups) || !s.ColorGroups.length) return {}
  const layers = object(s.ColorGroups[0]).ColorLayers
  if (!Array.isArray(layers) || !layers.length) return {}
  const color = object(layers[0]).Color
  check(typeof color === 'string' && /^#(?:[\da-f]{2})?[\da-f]{6}$/i.test(color), 'Формат цвета RGB')
  return {color: parseInt(color.slice(-6), 16)}
}

function render(item: Obj, kind: PresetKind, entry: Entry): Indexed {
  const creativeId = idOf(item.Id)
  check(item.Product == null || item.Product === 'G6' || item.Product === '', 'Профиль другой модели')
  check(Array.isArray(item.Settings) && item.Settings.length >= 1 && item.Settings.length <= 2)
  let headphones: Params | undefined
  let speakers: Params | undefined
  if (kind === 'lighting') {
    headphones = lighting(object(item.Settings[0]))
    speakers = {...headphones}
  } else {
    for (const data of item.Settings) {
      const s = object(data)
      const params = kind === 'eq' ? eq(s) : sbx(s)
      if (s.Type === (kind === 'eq' ? 'Headphone' : 0)) {
        check(!headphones, 'Повтор настроек наушников')
        headphones = params
      } else {
        check(s.Type === (kind === 'eq' ? 'Speaker' : 1) && !speakers, 'Ожидалась отдельная ветка колонок')
        speakers = params
      }
    }
  }
  return {creativeId, preset: {
    id: entry.origin + ':' + entry.path, source: entry.origin, kind,
    name: safeName(item.Name, creativeId), headphones: headphones ?? {}, speakers: speakers ?? {},
  }}
}

function voiceEq(settings: Obj): Params {
  const values: Params = {}
  const list = object(settings.Common).Bands
  check(Array.isArray(list))
  for (const data of list) {
    const band = object(data)
    check(typeof band.Frequency === 'number')
    const i = bands.slice(0,8).indexOf(band.Frequency)
    // Preset4 has 5000 Hz in the 500 Hz slot. Preserve in archive, never invent that gain.
    if (i === -1) continue
    const key = ('micBand' + (i+1)) as NumericKey
    check(values[key] === undefined, 'Повтор полосы микрофона')
    values[key] = range(band.Value,-12,12)
  }
  return values
}

function voiceFx(settings: Obj): Params {
  const list = object(settings.Common).Bands
  check(Array.isArray(list) && list.length === 8, 'Нужно восемь коэффициентов VoiceFX')
  const byIndex = new Map<number, number>()
  for (const row of list) {
    const {Index, Value} = object(row)
    check(typeof Index === 'number' && typeof Value === 'number')
    byIndex.set(Index, Value)
  }
  const values: Params = {}
  for (let i = 0; i < 8; i++) {
    const value = byIndex.get(i)
    check(value !== undefined, 'Неверные индексы VoiceFX')
    values[('voiceParam' + (i + 1)) as NumericKey] = value
  }
  validate(values)
  return values
}

function indexEntry(entry: Entry): Indexed[] {
  if (/\.cfg$/i.test(entry.path)) return [] // vendor compensation data, preserved byte-for-byte
  const obj = parse(decode(unpack(entry.data)))
  if (entry.path.toLowerCase() === 'presetconfig.json') {
    const result: Indexed[] = []
    for (const group of ['VoiceFx', 'Eax3', 'VoiceEq']) {
      if (!obj[group]) continue
      const presets = object(obj[group]).Presets
      check(Array.isArray(presets) && presets.length <= 1024)
      for (const [i, value] of presets.entries()) {
        const row = object(value)
        const creativeId = idOf(row.Id)
        const data = object(row.Settings)
        const params = group === 'VoiceEq' ? voiceEq(data) : group === 'VoiceFx' ? voiceFx(data) : {}
        result.push({creativeId, preset: {
          source: entry.origin, kind: 'other', name: group + ' · ' + safeName(row.Name, creativeId),
          id: [entry.origin, entry.path, group, i].join(':'), headphones: params, speakers: {...params},
        }})
      }
    }
    check(result.length, 'Неизвестная версия PresetConfig')
    return result
  }
  const kind = /^Presets\/EQ\//i.test(entry.path) ? 'eq' : /^Profiles\/Lighting\//i.test(entry.path) ? 'lighting' : 'sbx'
  return [render(obj, kind, entry)]
}

const cache = new WeakMap<Entry, Indexed[]>()

export function index(entry: Entry) {
  let rows = cache.get(entry)
  if (!rows) {
    rows = indexEntry(entry)
    cache.set(entry, rows)
  }
  return rows
}

export function inferPath(name: string, obj: Obj): string {
  if (name.toLowerCase() === 'presetconfig.json') return 'PresetConfig.json'
  check(Array.isArray(obj.Settings) && obj.Settings.length, 'Неизвестный формат файла')
  const s = object(obj.Settings[0])
  const prefix = Array.isArray(s.Bands) ? 'Presets/EQ/' : 'Pattern' in s ? 'Profiles/Lighting/' : 'Profiles/'
  return checkedPath(prefix + name)
}

function checkedParams(value: unknown, kind: PresetKind): Params {
  const params = validate(object(value) as Params)
  const allowed: readonly string[] = kind === 'eq' ? [...eqKeys,'eq']
    : kind === 'sbx' ? sbxKeys : kind === 'lighting' ? ['lighting','color','ring']
    : Array.from({length:8}, (_,i) => ['micBand' + (i+1), 'voiceParam' + (i+1)]).flat()
  check(params.every(([key]) => allowed.includes(key)), 'Параметр не соответствует типу пресета')
  return Object.fromEntries(params)
}

export function checkedUser(value: unknown): Preset {
  const {id, source, name, kind, headphones, speakers} = object(value)
  check(typeof id === 'string' && id.length > 0 && id.length <= 256 && !/^(factory|local|history):/.test(id))
  check(source === 'user' && typeof name === 'string' && name.trim() && name.length <= 160)
  check(kind === 'eq' || kind === 'sbx' || kind === 'lighting' || kind === 'other')
  const preset: Preset = {id, source, name, kind, headphones: checkedParams(headphones, kind), speakers: checkedParams(speakers, kind)}
  check(Object.keys(preset.headphones).length + Object.keys(preset.speakers).length, 'Пустой пресет')
  return preset
}
