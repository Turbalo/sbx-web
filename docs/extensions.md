# SBX Web device API v1

English · [Русский](extensions-ru.md) · [Entry point](../src/device/index.ts) · [Types and keys](../src/contracts.ts) · [System audio API](system-api.md)

The main app owns one G6 connection. A trusted module included at build time receives `createExtensionApi(device)` from the app. The API excludes raw HID bytes, device selection and firmware updates. The main page handles the browser permission prompt in response to a user action. This release has no remote JavaScript installer or OS service.

## Try an idea without hardware

Place this example in a TypeScript module in `src/` or run it in Vitest. It creates a separate G6 in memory and sends no USB traffic.

```ts
import { createExtensionApi, createSimulator, type ExtensionApiV1 } from './device'

async function setLogo(api: ExtensionApiV1, enabled: boolean) {
  if (api.version !== 1) throw new Error('API v1 required')
  const s = api.snapshot()
  if (s.status !== 'ready' || s.busy || !s.writable.includes('lighting')) {
    throw new Error('Lighting control unavailable')
  }
  await api.apply({ lighting: enabled ? 1 : 0 })
  return api.snapshot().values.lighting
}

const simulator = await createSimulator()
const api = createExtensionApi(simulator)
const unsubscribe = api.subscribe(({ demo, status, values }) => {
  console.log({ demo, status, logo: values.lighting })
})
try {
  console.assert(await setLogo(api, false) === 0)
  await api.refresh()
  console.assert(api.snapshot().values.lighting === 0)
} finally {
  unsubscribe()
  await simulator.disconnect()
}
```

For a real card, pass the main panel's API to `setLogo` from the button handler. Reuse that connection. Run `npm test -- src/device` from the repository root.

## API contract

| Member | Behavior |
| --- | --- |
| `version` | Integer `1`. Check compatibility before use. |
| `snapshot()` | Returns the current immutable snapshot. Its `values` and `writable` are frozen too. Replace cached state when a new event arrives. |
| `subscribe(fn)` | Calls the listener immediately, then on changes including hardware button reports. Returns an unsubscribe function. Keep callbacks short. |
| `refresh()` | Requests settings again. It succeeds when at least one setting is available. Missing fields remain unknown. |
| `apply(params)` | Validates the batch before writing, applies changes sequentially and stops on the first error. It requests readback for each changed setting on a real G6. |

Treat an absent value as unknown and preserve zero as a real value. Request a write only when `status === 'ready'`, `busy === false` and the key appears in `writable`. Handle rejected promises even then. A mode change or physical disconnect can interrupt a batch. Earlier writes can remain on the device. Refresh the state before deciding what to do next. Never retry a write automatically.

## Values and dependencies

- Switches accept `0` or `1`. Effect levels use whole percentages from 0 to 100. Both EQs and the playback preamp accept −12 to +12 dB. The UI uses a 0.1 dB step for manual adjustments. Static color is an integer `0xRRGGBB`. See the [protocol reference](../protocol/README.md) for units and register details.
- Send all eight Voice Morph coefficients together, even if only one changed. For example, use `await api.apply({ ...voices[1].params, voiceMorph: 1 })` with `voices` from [src/codec/voices.ts](../src/codec/voices.ts). The app validates the complete group before comparing it with current values. Changes run from `voiceParam1` to `voiceParam8`, followed by the `voiceMorph` switch. You can toggle this switch independently.
- `output` is 4 for headphones or 2 for speakers. `micBoost` accepts 0, 10, 20 or 30 dB. Recording source and system volume belong to the OS.
- Send each mode change (`output`, `scout`, `direct` or `spdifDirect`) separately. After a reconnect, wait for `ready` and check flags and levels in the new snapshot. If the browser loses permission, the user must select the card again.
- `demo` identifies the simulator. It models switch interactions without sound or USB. Audio quality, hardware timing and persistence require physical testing.

## OS integration and access boundaries

Keep GNOME, Windows or macOS integration separate from device control. A GNOME adapter could read PipeWire volume and display it alongside `snapshot()`. The browser has no direct access to PipeWire. Such a bridge would need a separately installed component with narrowly defined actions and explicit user selection. No native bridge ships here. The [system audio API](system-api.md) includes a simulator.

Keep the device API out of `window`, public network ports and unrestricted cross-origin message handlers. Review trusted modules at build time because they run with the app's privileges. [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) coordinates tabs in the same browser profile and origin. Native apps, other browsers, profiles and origins do not share that lock. Test with one controller and one connected G6.

## Verification checklist

1. Start in demo mode. Verify that closing the UI unsubscribes its listeners.
2. Test a missing key and an invalid value. A hardware button report should update the UI without writing back.
3. On authorized hardware, read the current settings. Make one reversible logo-light change, verify it on the card and restore the original value.
4. Test a disconnect during a batch, a second tab and device reselection. Discard pending actions when the session changes.
