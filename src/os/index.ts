/** Optional in-process OS integration. This module does not acquire any devices. */
export const SYSTEM_API_VERSION = 1 as const

export interface SystemValues {
  output: string       // session-local output ID, independent of the G6 jack
  volume: number       // percent
  sampleRate: number   // Hz
  clockSource: string  // session-local clock ID
}
export type SystemKey = keyof SystemValues
export type SystemChange = {
  [K in SystemKey]: Readonly<{ key: K, value: SystemValues[K] }>
}[SystemKey]

interface Access { readonly writable: boolean }
interface Choice<T> extends Access { readonly options: readonly T[] }
export interface SystemCapabilities {
  readonly output?: Choice<string>
  readonly volume?: Access
  readonly sampleRate?: Choice<number>
  readonly clockSource?: Choice<string>
}
export interface SystemSnapshot {
  readonly connected: boolean
  readonly capabilities: SystemCapabilities
  readonly values: Readonly<Partial<SystemValues>>
}

/** Implemented by a trusted, explicitly supplied adapter in a custom build. */
export interface SystemAdapterV1 {
  readonly version: 1
  snapshot(): SystemSnapshot
  onChange(notify: () => void): () => void
  /** Await a fresh OS readback before resolving. Never retry the change. */
  set(change: SystemChange): Promise<void>
  disconnect(): void
}

export interface SystemApiV1 {
  readonly version: 1
  snapshot(): SystemSnapshot
  subscribe(listener: (state: SystemSnapshot) => void): () => void
  request(change: SystemChange): Promise<SystemSnapshot>
  disconnect(): void
}

export class SystemError extends Error {
  constructor(readonly code: 'version' | 'adapter' | 'disconnected' | 'unsupported' |
    'invalid' | 'busy' | 'unconfirmed') {
    super('System API: ' + code)
    this.name = 'SystemError'
  }
}

const offline: SystemSnapshot = Object.freeze({
  connected: false, capabilities: Object.freeze({}), values: Object.freeze({}),
})

function validID(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0
}
function validRate(rate: number) { return Number.isSafeInteger(rate) && rate > 0 }
function validVolume(n: number) { return Number.isFinite(n) && n >= 0 && n <= 100 }

function choices<T>(cap: Choice<T>, valid: (item: T) => boolean): Choice<T> {
  return Object.freeze({
    writable: cap.writable === true,
    options: Object.freeze([...new Set(cap.options.filter(valid))]),
  })
}

// Copy only public fields. Absence means unknown, including during an output switch.
function snapshotOf(source: SystemSnapshot): SystemSnapshot {
  if (source.connected !== true) return offline
  const { capabilities: c, values: v } = source
  const capabilities: SystemCapabilities = Object.freeze({
    ...(c.output && { output: choices(c.output, validID) }),
    ...(c.volume && { volume: Object.freeze({ writable: c.volume.writable === true }) }),
    ...(c.sampleRate && { sampleRate: choices(c.sampleRate, validRate) }),
    ...(c.clockSource && { clockSource: choices(c.clockSource, validID) }),
  })
  const values: Partial<SystemValues> = {}
  if (capabilities.output && validID(v.output)) values.output = v.output
  if (capabilities.volume && v.volume !== undefined && validVolume(v.volume)) values.volume = v.volume
  if (capabilities.sampleRate && v.sampleRate !== undefined && validRate(v.sampleRate)) values.sampleRate = v.sampleRate
  if (capabilities.clockSource && validID(v.clockSource)) values.clockSource = v.clockSource
  return Object.freeze({ connected: true, capabilities, values: Object.freeze(values) })
}

function check(state: SystemSnapshot, change: SystemChange) {
  if (!state.connected) throw new SystemError('disconnected')
  const { capabilities: c } = state
  const { key, value } = change
  if (typeof key !== 'string' || !Object.hasOwn(c, key) || !c[key]?.writable) throw new SystemError('unsupported')
  const valid = key === 'volume' ? validVolume(value)
    : key === 'sampleRate' ? c.sampleRate?.options.includes(value)
    : c[key]?.options.includes(value)
  if (!valid) throw new SystemError('invalid')
}

/** No discovery or code loading. The version gate runs before touching adapter state. */
export function connectSystem(adapter: SystemAdapterV1): SystemApiV1 {
  if (adapter?.version !== SYSTEM_API_VERSION) throw new SystemError('version')
  for (const method of ['snapshot', 'onChange', 'set', 'disconnect'] as const) {
    if (typeof adapter[method] !== 'function') throw new SystemError('adapter')
  }
  const listeners = new Set<(state: SystemSnapshot) => void>()
  let source = adapter.snapshot()
  let state = snapshotOf(source)
  let busy = false
  let closed = false

  function notify() {
    for (const listener of listeners) listener(state)
  }
  function refresh(next = adapter.snapshot()) {
    if (closed || !state.connected) return
    source = next
    state = snapshotOf(source)
    notify()
    if (!state.connected) listeners.clear()
  }
  const unsubscribe = adapter.onChange(() => refresh())
  const api: SystemApiV1 = {
    version: SYSTEM_API_VERSION,
    snapshot: () => state,
    subscribe(listener) {
      listener(state)
      if (state.connected) listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async request(change) {
      if (!state.connected) throw new SystemError('disconnected')
      if (busy) throw new SystemError('busy')
      if (!change || typeof change !== 'object' || Object.keys(change).length !== 2 ||
          !Object.hasOwn(change, 'key') || !Object.hasOwn(change, 'value')) {
        throw new SystemError('invalid')
      }
      const command = Object.freeze({ ...change })
      check(state, command)
      busy = true
      try {
        const before = state
        await adapter.set(command)
        if (!state.connected) throw new SystemError('disconnected')
        // A notification during set() can be provisional. Always check its final readback.
        const final = adapter.snapshot()
        if (state === before || final !== source) refresh(final)
        if (!state.connected) throw new SystemError('disconnected')
        if (state.values[command.key] !== command.value) throw new SystemError('unconfirmed')
        return state
      } finally {
        busy = false
      }
    },
    disconnect() {
      if (closed) return
      closed = true
      unsubscribe()
      if (state.connected) {
        state = offline
        notify()
      }
      listeners.clear()
      adapter.disconnect()
    },
  }
  return Object.freeze(api)
}

/** In-memory test double. publish() replaces the complete snapshot, never merges it. */
export function createSystemSimulator(initial: SystemSnapshot = {
  connected: true,
  capabilities: {
    output: { writable: true, options: ['usb', 'internal'] },
    volume: { writable: true },
    sampleRate: { writable: true, options: [44100, 48000, 96000] },
    clockSource: { writable: false, options: ['dsp', 'direct'] },
  },
  values: { output: 'usb', volume: 25, sampleRate: 48000, clockSource: 'dsp' },
}): SystemAdapterV1 & { publish(next: SystemSnapshot): void } {
  let state = snapshotOf(initial)
  const listeners = new Set<() => void>()
  function publish(next: SystemSnapshot) {
    if (!state.connected) throw new SystemError('disconnected')
    state = snapshotOf(next)
    for (const listener of listeners) listener()
    if (!state.connected) listeners.clear()
  }
  return {
    version: SYSTEM_API_VERSION,
    snapshot: () => state,
    onChange(notify) {
      if (state.connected) listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
    async set(change) {
      check(state, change)
      publish({ ...state, values: { ...state.values, [change.key]: change.value } })
    },
    disconnect() {
      if (state.connected) publish(offline)
    },
    publish,
  }
}
