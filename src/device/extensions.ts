import type { Device, Params, Snapshot } from '../contracts'

/** In-process API. Hand the instance only to code included in a trusted build. */
export interface ExtensionApiV1 {
  readonly version: 1
  snapshot(): Snapshot
  subscribe(listener: (state: Snapshot) => void): () => void
  refresh(): Promise<void>
  apply(params: Params): Promise<void>
}

export function createExtensionApi(device: Device): ExtensionApiV1 {
  const api: ExtensionApiV1 = {
    version: 1,
    snapshot() {
      let latest!: Snapshot
      const unsubscribe = device.subscribe(snapshot => { latest = snapshot })
      unsubscribe()
      return latest
    },
    subscribe: fn => device.subscribe(fn),
    refresh: () => device.refresh(),
    apply: params => device.apply(params),
  }
  return Object.freeze(api)
}
