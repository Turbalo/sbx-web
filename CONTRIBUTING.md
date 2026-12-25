# Contributing to SBX Web

Start with a change that can be reviewed and tested independently. A discovery test, a read-only decoder and a verified write are useful contributions at different stages. The shipping hardware target is the Sound BlasterX G6.

| Goal | Start here |
| --- | --- |
| Add another card or USB variant | [Adding a device](docs/adding-a-device.md) |
| Check G6 reports or rebuild the codec | [Protocol notes](protocol/README.md) and [codec tests](src/codec/codec.test.ts) |
| Integrate a trusted control surface | [Device API](docs/extensions.md) and [the in-process wrapper](src/device/extensions.ts) |
| Work on host audio settings | [System API](docs/system-api.md) |
| Change preset import, export or history | [Preset guide](docs/presets.md), [v1 schema](docs/sbx-library.schema.json) and [library tests](src/library/library.test.ts) |
| Investigate a Linux connection problem | [Linux guide](docs/linux.md) |
| Run a coding agent | [Repository instructions](AGENTS.md) |

## Translations and hosting

The embedded demo clip in `src/sample.b64` is supplied by the project owner. The MIT license for the code does not cover the recording or video. Replace it with your own authorized media when redistributing the panel.

Use `t(en, ru)` for interface labels and add each English message to every [translation catalog](src/locales). For variable content use numbered placeholders such as `t('Band {0}', 'Полоса {0}', index + 1)`. Keep presets and protocol identifiers independent of the display language. Check both desktop and mobile layouts after changing a label.

[Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/headers/), the production preview and the portable launcher use the [same Content Security Policy](public/_headers). If you host the build elsewhere, configure your server to send the same HTTP header. Browser tests check for policy violations.

## Set up

Use Node.js compatible with the pinned Vite version, npm and an installed Chrome for the browser suite. Run commands in the repository root. [package.json](package.json) defines the scripts and [package-lock.json](package-lock.json) pins dependencies.

```sh
npm ci
npm run check
npm test
```

The included WASM is sufficient for frontend work. For changes in [protocol/src](protocol/src), install Rust with the WebAssembly target and rebuild the binary before running tests.

```sh
rustup target add wasm32-unknown-unknown
node protocol/build.mjs
npm test -- src/codec
```

For interactive development, `npm run dev` starts a loopback server. A browser profile with an existing G6 permission may connect immediately. Use an isolated browser profile without grants for manual demo work. The dev server can supply a local G6 preview on Windows. Use the production test path below to exclude that preview.

## Verify the result

```sh
npm test
npm run build
npm run test:browser
```

- Vitest accepts paths, for example `npm test -- src/device`, `npm test -- src/live.test.ts` and `npm test -- src/library`. Leave `SBX_TEST_LOCAL` unset to exclude optional tests of private data. Record any skipped checks.
- The browser suite serves the current `dist/` through Vite preview. Rebuild after each source change. [scripts/smoke.mjs](scripts/smoke.mjs) uses Playwright Core, a temporary browser context and an in-memory HID implementation. It exercises the compiled UI, WASM, live and manual writes, connection grants, archive round trips and responsive layouts.
- If you change distributed assets, run `python3 scripts/package.py` after the build. [The packager](scripts/package.py) checks the asset allowlist and creates a versioned ZIP under `artifacts/`. Keep generated archives and local data out of source changes.

## Report a bug or propose a change

Give the smallest reproducible sequence and the expected and observed results. For hardware issues, include the model, firmware if known, public USB IDs, browser and OS versions, active output and relevant modes. Say whether the problem occurred before device selection, while reading, during a change or after reconnecting.

Share only the minimal redacted evidence needed to reproduce the issue. A complete library can contain original settings and revision history. USB traces can contain unrelated devices or audio. Omit both from public reports. Keep existing attribution and document the origin and redistribution terms of any new third-party material.

For a pull request, include the scope, a regression test, exact verification commands and results, and a short list of untested configurations. Describe any storage migration, hardware side effect or compatibility limitation. For another model, include the capability table from [the device guide](docs/adding-a-device.md). Clearly mark work that has only been tested offline.
