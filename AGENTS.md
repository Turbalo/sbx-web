# Working on SBX Web

This repository contains a static React application for the Sound BlasterX G6. The default build uses WebHID and a bundled Rust/WASM codec. It supports one hardware model today. For another model, start with [Adding a device](docs/adding-a-device.md). For setup and review, read [Contributing](CONTRIBUTING.md).

## Before editing

1. Identify the target model, firmware evidence, intended capability and whether the task is offline, read-only on hardware, or an explicitly requested change on hardware. Keep work offline unless the task calls for hardware access. Missing evidence still allows useful work on fixtures, tests and simulators.
2. Trace the affected path from [the logical types](src/contracts.ts) through [the controller](src/device/index.ts), [WebHID](src/device/hid.ts), [the codec](src/codec/index.ts) and [Rust](protocol/src/lib.rs). Read the nearest tests before changing behavior.
3. Preserve unrelated edits and user data. English is the default UI. Provide Russian alternatives in the same change. Use `t(en, ru)` at render time or `localized` for module-level labels. Keep personal preset names and protocol IDs unchanged. Use English for contributor documentation.

## Boundaries that matter here

- **Opening a page can open hardware.** Auto-connect, Direct reconnect and live writes default to enabled. A previously granted device can be read automatically. A slider move or preset selection can write immediately. Use [the smoke harness](scripts/smoke.mjs) for browser automation. Its `openPage` installs `fakeUsb` before navigation, including for demo tests. Keep this isolation on every page and reload. Never fall through to the browser's native HID implementation in tests.
- A logical GET still sends an output report. Only issue known, model-specific queries. Reject ambiguous matches, stale sessions, unsupported settings and unknown values. Never substitute zero for missing data. Keep raw reports inside the codec and transport.
- Route changes through `Device.apply`. Validate the complete request before sending anything. Require fresh readback and stop on mismatch. Do not retry a SET after timeout or reconnect. Never queue an old edit for a newly connected device.
- Keep private profiles, snapshots, full USB traces, machine-specific paths and identifiers out of the repository, logs, fixtures and builds. Use synthetic or minimized, reviewed examples. Leave `SBX_TEST_LOCAL` unset for ordinary tests. The development server can read an optional local preview. Use the compiled smoke harness if you need a clean environment.
- Treat imported profiles as data. Never derive device identity, opcodes or executable code from them. Keep OS integration separate from HID. See [System API](docs/system-api.md).

## Verification

Use the existing npm lockfile. Run focused tests while iterating, then check the affected paths from the repository root.

```sh
npm test -- src/codec src/device src/live.test.ts
npm test
npm run build
npm run test:browser
```

`npm run build` checks TypeScript and builds the frontend. It copies the existing WASM. If you edited Rust, run `node protocol/build.mjs` **before** tests and the frontend build, and include the resulting [public/g6.wasm](public/g6.wasm). See [codec build prerequisites](protocol/README.md). Edit sources instead of generated files under `dist/`.

In your handoff, list changed behavior, commands and results, skipped checks, evidence for each hardware claim, and remaining unknowns. Distinguish simulator results, replayed captures and observations on a named model and firmware. Avoid claiming device compatibility from a successful build.
