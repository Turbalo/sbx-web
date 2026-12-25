# System audio API v1

English · [Русский](system-api-ru.md) · [TypeScript module](../src/os/index.ts) · [Tests](../src/os/os.test.ts)

The system API keeps the computer's audio state separate from [G6 controls](extensions.md). The standard build works without a system adapter. This module has no HID access, makes no network connections and never discovers adapters or loads external code. The only included adapter is an in-memory simulator.

## Try the simulator

Use this example from a TypeScript module in `src/`.

```ts
import { connectSystem, createSystemSimulator } from './os'

const simulator = createSystemSimulator()
const system = connectSystem(simulator)
const stop = system.subscribe(({ connected, values }) => {
  console.log(connected, values.volume ?? 'Unknown')
})

// In the UI, request a change only in response to an explicit user action.
if (system.snapshot().capabilities.volume?.writable) {
  await system.request({ key: 'volume', value: 35 })
}

// Test only. Simulate missing values while the output changes.
simulator.publish({ ...simulator.snapshot(), values: {} })
stop()
system.disconnect()
```

`snapshot()` returns the latest immutable snapshot. `subscribe(fn)` immediately calls the listener with that snapshot and returns an unsubscribe function. Each update replaces the entire snapshot. Disconnecting sets `connected` to `false` and clears values and capabilities. Create a fresh instance for another session.

## Interpret capabilities

A missing key in `capabilities` means the adapter does not support the feature. A supported key missing from `values` has an unknown value. **Zero volume is a valid, known value.** Simulator values are test data.

| Key | Meaning | Allowed request when `writable: true` |
| --- | --- | --- |
| `output` | OS playback endpoint, independent of the G6 jack | String ID in `options` |
| `volume` | System volume for the selected output | Finite percentage from 0 to 100 |
| `sampleRate` | Sample rate in Hz | Positive safe integer in `options` |
| `clockSource` | Audio clock source | String ID in `options` |

IDs are valid only for the current connection. Keep them out of portable presets. After switching output, read capabilities again and leave the new volume untouched until the user requests a change.

## Implement an adapter

In a custom build, pass a trusted `SystemAdapterV1` object explicitly to `connectSystem`. Only `version: 1` is supported. The interface grants the page no additional OS permissions.

1. `snapshot()` synchronously returns a complete immutable snapshot. Create a new object whenever state changes.
2. `onChange(notify)` registers a listener and returns an unsubscribe function. Update the snapshot before calling `notify()`. Report external changes, permission loss and disconnection.
3. `set({key, value})` performs one authorized operation. Recheck permissions and the target just before changing it. Read the actual state from the OS and update the snapshot before resolving. Reject failures without automatic retries.
4. `disconnect()` releases resources. Settle outstanding operations when the connection closes.

Check `SystemError.code` and handle errors thrown by the adapter separately.

| Code | Meaning |
| --- | --- |
| `version`, `adapter` | Unsupported version or incomplete adapter interface |
| `unsupported`, `invalid` | Unavailable write or invalid request |
| `busy`, `disconnected` | Another operation is pending or the session ended |
| `unconfirmed` | The final readback was missing or differed from the request. Show the latest snapshot because the operation may have partially succeeded. |

Run `npm test -- src/os` from the repository root.
