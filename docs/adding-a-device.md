# Adding a device to SBX Web

**Current support is limited to the Sound BlasterX G6, USB `041e:3256`.** The first useful deliverable for another model is a repeatable offline identification test and one decoded, read-only setting. Model selection and a registry of device implementations are proposed work. Adding a product ID to the current filter would send G6 queries to the new device.

## 1. Trace the current G6 implementation

| Layer | What exists today | What to review for another model |
| --- | --- | --- |
| Startup | [main.tsx](../src/main.tsx) loads `loadCodec()` and passes `createDevice(codec)` into the app. USB attach and detach handlers check the G6 IDs and usage page. [Preferences](../src/preferences.ts) enable auto-connect, Direct reconnect and live editing by default. | Select the model before creating its controller. Match the same identity on startup, attachment and reconnect. |
| WebHID | [hid.ts](../src/device/hid.ts) filters by VID, PID, usage page `0xff00` and usage `1`. `isControlDevice` requires 512-bit input and output reports with ID 0 in that collection. `HidLink` owns the lock, open handle, input listener, transaction and Direct recovery. | Report IDs, lengths, directions, ACK handling and response matching are G6-specific. |
| Codec | [contracts.ts](../src/contracts.ts) defines `Key`, `Params`, `Values`, `Codec`, `Snapshot` and `Device`. [The TS wrapper](../src/codec/index.ts) checks ABI v1 and matches every logical key to [Rust FIELDS](../protocol/src/lib.rs) through [the ABI](../protocol/src/wasm.rs). | The wrapper requires the full G6 key set. The exchange area holds two 64-byte reports. Adding an unrelated global key can break G6 startup. |
| State | [Controller](../src/device/index.ts) runs scans and applies commands. [Model rules](../src/device/model.ts) define validation, mode gates, linked effects and simulation. [BatchGuard](../src/device/batch.ts) checks values, mode changes and unsolicited reports. | The guard expects G6 output and Direct state. A controller for a card without those controls needs its own guards. |
| Editing | [LiveWriter](../src/live.ts) coalesces continuous edits and checks readback. [Panels](../src/Panels.tsx), [EQ](../src/Equalizer.tsx) and [presets](../src/presets.ts) assume G6 labels, units, band layout and outputs. | Derive controls, ranges, dependencies and undo behavior from the selected model. |
| Data | [Library](../src/library/index.ts), [profile parsing](../src/library/profiles.ts) and [library UI](../src/LibraryView.tsx) implement the [G6 v1 archive](sbx-library.schema.json). | Isolate data and preserve existing archives across upgrades. |

[ExtensionApiV1](../src/device/extensions.ts) wraps an existing `Device` for trusted code in the same build. It cannot register another transport. [System API v1](system-api.md) is a separate optional boundary for host audio settings. The web app does not install drivers or load third-party modules from a profile.

## 2. Define the evidence before implementing I/O

Record the exact variant, firmware, USB mode and control collection. Similar marketing names, shared vendor IDs and matching report lengths are insufficient to infer protocol compatibility. Keep a small matrix in the proposed change.

| Control | Firmware and mode | Read evidence | Write and fresh readback | Units, range, dependencies | Status |
| --- | --- | --- | --- | --- | --- |
| Example setting | Unknown | No fixture yet | None | Unknown | Disabled |

Use evidence from the intended hardware or a documented source with traceable provenance. Label a synthetic expectation, replay of recorded traffic and a hardware observation separately. Record negative results. A successful parse verifies the parser against those bytes. It cannot establish that sending those bytes is safe.

### Minimal fixture template

This is a **proposed test record**, illustrated with a G6 flag exchange. The values are synthetic and suitable for an offline parser test. Replace them with evidence for the target model. Never replay this example on a different card.

```json
{
  "source": "synthetic",
  "model": "g6",
  "firmware": null,
  "mode": "example",
  "collection": {
    "vid": "041e",
    "pid": "3256",
    "usagePage": "ff00",
    "usage": "0001",
    "input": { "reportId": 0, "bytes": 64 },
    "output": { "reportId": 0, "bytes": 64 }
  },
  "operation": "read",
  "key": "ring",
  "requestHex": "5a390101",
  "inputHex": ["5a39050100000000"],
  "trailingZeroPadding": true,
  "expected": { "ring": 1 },
  "expectedMutations": 0
}
```

Keep the report ID separate from the data bytes. Only strip trailing padding if the format defines it. For a missing answer, use an empty input list and omit unknown fields from the expected result. For multi-frame cases, preserve order and identify which input is a notification and which confirms the request. Keep exact timestamps, serial numbers, account names, private paths, original profiles, audio and unrelated USB traffic out of fixtures. Review the remaining bytes for identifiers before sharing.

The existing [G6 transcript](../protocol/fixtures/status.json) has a different, compact format. It stores pairs of request and response hex strings, with `null` for unavailable responses. Preserve it so the [replay test](../src/codec/codec.test.ts) stays independent of new work.

## 3. Isolate model selection

The following design is a recommendation for the first multi-model change. No registry or model loader exists yet. One possible layout puts selection and ambiguity tests in `src/models/registry.ts` and `src/models/registry.test.ts`, with `src/models/<id>/` holding each model's definition and tests. Keep the current G6 source files in place and wrap them first to minimize unrelated changes.

1. Introduce a build-time list of model definitions. Each definition owns a stable model ID, display name, specific WebHID filters, an exact collection matcher, a device factory, a simulator and a capability description. Keep each implementation in its own module. Move G6 behavior behind its definition first and run the existing tests.
2. Resolve a selected model and exactly one matching control interface **before the first report**. Deny zero matches, competing definitions, ambiguous grants, unsupported variants and descriptor mismatches. Validate the report IDs and sizes in both directions in the same collection. A model that needs a different report type requires explicit transport support.
3. Keep the chooser in a user action. The silent path may inspect grants using `getDevices()` only. Recheck the chosen object after obtaining the origin-scoped Web Lock. Hold the lock until cleanup finishes. Keep the current G6 lock name `sbx-web:041e:3256` so old and new builds coordinate. Web Locks do not exclude native programs or other origins.
4. Bind the controller, codec and outstanding responses to that session. On detach or model change, cancel queued edits, discard drafts and undo state, release listeners and close the old handle. Ignore late events from the previous generation. If device identity is ambiguous on reconnect, return to selection. A shared VID/PID cannot prove physical identity.
5. Handle the case where two models share an identity. Use documented descriptor differences or a query already established as read-only for **all** candidates. If these cannot distinguish them, keep hardware access disabled. Never try a sequence of codecs until one gets an answer.

## 4. Implement one read-only feature

Start with a fixture decoder and a simulator. Keep the new writable list empty and reject writes at the controller boundary, even when called through an extension. The UI alone cannot enforce read-only support.

- Keep transport ownership separate from packet encoding. The current `Codec` returns byte arrays, with ID 0 supplied by `sendReport(0, bytes)`. A nonzero report ID or variable payload needs an explicit report description and matching input checks. Avoid changing the G6 ABI to accommodate a different wire format.
- Reuse logical keys only where units, meaning and range agree. If you extend the shared type vocabulary, first separate the fixed G6 field list used by the WASM loader, tests, simulation and validation. Keep a distinct list of supported fields per model.
- Check lengths, framing, address, count, value type and finite range before publishing an update. Preserve known zeroes. Discard unknown data. Start each scan with a fresh snapshot. A missing setting stays absent and cannot become writable.
- Define how replies are correlated. G6 permits one outstanding transaction. Its grouped DSP updates may update the display, while only a single matching bank and address confirm a DSP read. Derive the new model's rules from its own fixtures.

### Small offline test

This example can run inside the existing `describe` block in [codec.test.ts](../src/codec/codec.test.ts), which supplies `codec`, `packet`, `it` and `expect`. For a new model, create a separate test with its own decoder and independent expected bytes.

```ts
it('keeps the G6 ring flag separate from the lighting reply', () => {
  expect(codec.query('ring')).toEqual(packet('5a 39 01 01'))
  expect(codec.decode(packet('5a 39 05 01 00 00 00 00')).values?.ring).toBe(1)
  expect(codec.decode(packet('5a 39 05 01 00 40 00 00')).values?.ring).toBe(0)
  expect(codec.decode(packet('5a 3a 02 10 00'))).toEqual({})
})
```

Derive expected bytes independently of the encoder being tested. Add a malformed frame and a missing-response case. Then use the [fake peripheral and lock harness](../src/device/device.test.ts) to test the whole interaction. Assert zero calls to `open` and `sendReport` for a rejected interface. On an accepted read-only card, compare every outgoing report to the allowlisted queries. A GET may itself travel in an output report.

## 5. Enable a write only with evidence

Treat write support as a separate change. Identify one reversible control with a verified command, a distinct readback and documented effects. For a new model, keep manual confirmation as the initial policy until live editing has been verified. G6 currently defaults to live editing.

1. Check the exact session, firmware applicability, mode, output, writable capability and current value. Validate all requested values and linked changes before sending the first SET. Reject unsupported combinations as a whole.
2. Re-read the relevant context before changing it. Abort if another application, physical control or device event changed the baseline. Serialize commands. A successful send or ACK alone cannot confirm the value.
3. Read the setting back, compare in documented units and re-read linked fields. If readback is missing or different, show observed values or unknown state and stop. Retry only verified safe reads within a bounded interval. Never resend an uncertain SET.
4. If a mode can restart USB, isolate that operation, discard prior state and verify the selected model again. Reconnect only under the applicable preference and permission. Perform a fresh scan. No pending batch or automatic rollback should cross the disconnect.
5. For an explicitly authorized hardware check, start with one card and no competing control application. Pause audio and lower playback volume. Record the original value, change one reversible setting, check the physical effect and readback, then restore it explicitly and verify again. Stop on any discrepancy. Leave unverified controls disabled.

## 6. Keep data and presentation model-specific

Render the selected device name, image, supported outputs, diagnostic labels and truly available controls. Review [live edits](../src/live.ts), gesture undo, manual drafts and preset application together. Switching models, opening a library, restoring preferences or receiving a notification must never cause a write.

The G6 archive has `format: "sbx-library"`, `version: 1` and no model discriminator. Treat v1 as G6 data. The current IndexedDB database is `sbx-web-library`. Its `snapshots` store keeps the library under `current` and a revision counter under `revision`. Reserve a separate model-specific store or introduce an explicit versioned migration for new models. Keep old originals and history readable. Test that foreign profiles cannot select another device, write unsupported controls or silently clamp values. Scope persisted preferences, paused connections and diagnostics to the selected model.

Keep assets local and paths relative to the Vite base. If adding WASM or device artwork, update [the packager's allowlist](../scripts/package.py), [the portable server](../scripts/start.py) as needed and [build notices](../vite.config.ts). Retain existing G6 files. Never put a personal preset archive under `public/`.

## 7. Review and verify

Run these checks from the repository root after [setup](../CONTRIBUTING.md). If the G6 Rust codec changed, rebuild it with `node protocol/build.mjs` first.

```sh
npm test -- src/codec src/device src/live.test.ts
npm test -- src/library src/os
npm test
npm run build
npm run test:browser
```

Extend [the browser harness](../scripts/smoke.mjs) with the new simulated device. Install the mock before navigation, including when the simulated bus is empty. Exercise the built application without hardware. For changes to distributed assets also run `python3 scripts/package.py`.

| Review gate | Evidence to include |
| --- | --- |
| Identification | Correct device selected. Wrong VID/PID, wrong collection, wrong report ID or length, mixed grants and ambiguous matches produce no traffic to an unintended device. |
| Read-only | One verified setting, an unknown value, a known zero and a malformed input. Startup, refresh, reconnect and import produce zero mutations. |
| Write support, when claimed | Exact outgoing bytes, physical effect and readback on the named firmware. Rejection, timeout, stale state and disconnect stop the operation without repeating it. |
| Session isolation | Old notifications and delayed writes cannot affect a new model. Explicit disconnect remains respected. A foreign archive cannot submit commands. |
| G6 regression | Existing codec replay, ring polarity, grouped DSP, linked SBX/EQ, Voice Morph, Direct reconnect, live undo, archive history and browser tests still pass. |
| Scope | List verified controls, simulation-only behavior, firmware and platforms actually exercised, skipped checks and remaining limitations. |

An offline contribution can be complete with read-only fixtures and tests. Describe the model as hardware-tested only for the operations and firmware actually observed.
