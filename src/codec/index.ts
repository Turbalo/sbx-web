import { keys, type Codec, type Key, type Params } from '../contracts'
import { t } from '../i18n'
import { validVoiceParam } from './voices'

/** ABI v1, defined by protocol/src/wasm.rs. No imports and no hardware access. */
interface G6Exports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  abi(): number
  buffer(): number
  field(index: number): number
  read_report(index: number): number
  write_reports(index: number, value: number): number
  parse(): number
  value(index: number): number
}

const SIZE = 64
const text = new TextDecoder()

/** For the offline test harness. The application loads its bundled file via loadCodec. */
export async function codecFromBytes(bytes: ArrayBuffer): Promise<Codec> {
  const { instance } = await WebAssembly.instantiate(bytes)
  const wasm = instance.exports as G6Exports
  if (wasm.abi?.() !== 1) throw new Error(t('Incompatible G6 codec version', 'Несовместимая версия кодека G6'))
  const address = wasm.buffer()
  const view = () => new Uint8Array(wasm.memory.buffer, address, SIZE * 2)
  const fields = new Map<Key, number>()
  for (let i = 0; i < keys.length; ++i) {
    const length = wasm.field(i)
    const name = text.decode(view().subarray(0, length))
    const key = keys.find(k => k === name)
    if (!key || fields.has(key)) throw new Error(t('The G6 settings table is corrupt', 'Таблица настроек G6 повреждена'))
    fields.set(key, i)
  }
  if (wasm.field(keys.length)) throw new Error(t('Reload the page to load the G6 codec', 'Обновите страницу для загрузки кодека G6'))

  function index(key: Key): number {
    const id = fields.get(key)
    if (id === undefined) throw new RangeError(t('Unknown G6 setting', 'Неизвестный параметр G6'))
    return id
  }

  const codec: Codec = {
    readable: Object.freeze([...keys]),
    writable: Object.freeze(keys.filter(k => k !== 'firmware')),
    query(key) {
      if (!wasm.read_report(index(key))) throw new Error(t('This G6 setting is unavailable', 'Параметр G6 недоступен'))
      return view().slice(0, SIZE)
    },
    write(key, value) {
      const id = index(key)
      if (key.startsWith('voiceParam') && !validVoiceParam(key, value)) {
        throw new RangeError(t('Voice Morph only accepts factory preset values', 'Для Voice Morph допускаются только заводские коэффициенты'))
      }
      const count = Number.isFinite(value) ? wasm.write_reports(id, value) : 0
      if (count !== 1 && count !== 2) {
        throw new RangeError(t('Invalid value or write access denied for ', 'Недопустимое значение или запись запрещена для ') + key)
      }
      // Do not expose the shared WASM buffer to asynchronous WebHID operations.
      const buffer = view()
      return Array.from({ length: count }, (_, i) => buffer.slice(i * SIZE, (i + 1) * SIZE))
    },
    decode(data) {
      if (data.byteLength !== SIZE) return {}
      view().set(data)
      const kind = wasm.parse()
      if (kind === -1) return { ack: { cmd: data[3], status: data[4] } }
      if (kind > 0) return { values: { firmware: text.decode(data.subarray(3, 3 + kind)) } }
      if (kind !== -2) return {}
      const values: Params = {}
      for (const [key, i] of fields) {
        const value = wasm.value(i)
        if (key !== 'firmware' && Number.isFinite(value)) values[key] = value
      }
      return { values }
    },
  }
  return Object.freeze(codec)
}

export async function loadCodec(): Promise<Codec> {
  const response = await fetch(import.meta.env.BASE_URL + 'g6.wasm')
  if (!response.ok) throw new Error(t('Could not load the G6 codec', 'Не удалось загрузить кодек G6') + ' (' + response.status + ')')
  return codecFromBytes(await response.arrayBuffer())
}
