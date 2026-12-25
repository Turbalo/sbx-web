# Sound BlasterX G6 protocol

English · [Русский](README-ru.md) · [TypeScript API](../docs/extensions.md) · [Linux setup](../docs/linux.md)

This codec targets the G6 control HID interface (`041e:3256`). Rust builds and parses reports. TypeScript passes them between WebAssembly and the transport. The codec has no network or audio access and provides no firmware update commands. It can be tested without hardware.

## Build and verify

The repository includes [public/g6.wasm](../public/g6.wasm). Rebuilding requires Rust and the `wasm32-unknown-unknown` target. The build was tested with rustc 1.95.0 and requires no third-party Rust crates. After installing frontend dependencies, run these commands from the repository root.

```sh
rustup target add wasm32-unknown-unknown
node protocol/build.mjs
npm test -- src/codec
```

The [build script](build.mjs) runs local `rustc`. Standard rustup installations need no overrides. A separately installed toolchain can set `G6_WASM_SYSROOT` to the directory containing `lib/rustlib/wasm32-unknown-unknown` and `G6_WASM_LINKER` to the `rust-lld` executable.

The [codec tests](../src/codec/codec.test.ts) instantiate the compiled WASM and compare command bytes, single and grouped replies, rejections and invalid values. Two independent reference sets help distinguish codec regressions from transport failures.

- The Voice Morph digest covers 144 complete 64-byte reports in [mdmix capture order](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/payloads/raw/g6-sbc-mit-e.pcap), from Male to Neutral. Each starts with `5a 12 07 01 95` followed by an address from `0b` to `12`.
- The [status fixture](fixtures/status.json) contains 53 query/reply pairs from [mdmix status_live.json](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/tests/vectors/status_live.json). The upstream author manually corrected the recording. There are 44 replies and nine later Voice Morph queries with `null` replies. Both sides are hex strings with trailing zeros removed. Tests restore padding to 64 bytes before decoding.

Matching the reference data verifies packet handling. Physical WebHID tests are still needed for each hardware and firmware combination.

## Call the codec

The [Codec interface](../src/contracts.ts) separates transport from the [TypeScript wrapper](../src/codec/index.ts). `loadCodec()` loads the bundled WASM from Vite's base URL. Its methods are synchronous and use temporary storage for the current call.

| Member | Result |
| --- | --- |
| `query(key)` | One read request, sent as a HID output report |
| `write(key, value)` | Validates a number and produces one write report, or two for static color. The transport requests readback separately. |
| `decode(bytes)` | Values, an acknowledgment or an empty object. A missing key is unknown. A reported zero is meaningful. |
| `readable`, `writable` | Codec capabilities. Actual availability depends on replies, mode and firmware. |

The [transport](../src/device/hid.ts) subscribes to `inputreport` before the first request. In `sendReport(0, bytes)` the report ID is a separate argument. The byte array is exactly 64 bytes long. Each frame begins with `5a`, followed by the command, payload length and payload. Unused outgoing bytes are zero-filled.

The protocol has no transaction ID. Serialize operations. A nonzero `STATUS` in `5a 02 0a CMD STATUS …` indicates rejection. Button and headphone-jack notifications can precede the acknowledgment. Read back the same field and match both bank and address for DSP values. Never automatically resend a write after a timeout.

## Commands and units

Command bytes, flags, banks and addresses are hexadecimal. The tables show command prefixes after `5a`. Application values are numeric except for firmware. Switches accept 0 and 1.

| Key | Query | Write | Application value |
| --- | --- | --- | --- |
| `firmware` | `07 01 02` | Read-only | Printable ASCII |
| `output` | `2c 01 01` | `2c 05 00` | 2 for speakers, 4 for headphones |
| `direct`, `spdifDirect`, `virtualization` | `39 01 01` | `39 03 00` | Flags 05, 0d and 0a respectively |
| `sbx`, `scout` | `26 03 08 ff ff` | `26 05 07` | Masks 01 and 02 |
| Effects, EQ, mic, decoder | `11 03 01` | `12 07 01` | Bank and address below |
| `micBoost` | `3c 02 01 00` | `3c 04 00 00 02` | 0, 10, 20 or 30 dB |
| `filter` | `6c 01 01` | `6c 03 00` | 1/2 minimum phase and 4/5 linear phase. Fast roll-off comes first in each pair. 3 (NOS) is read-only. |
| `lighting` | `3a 01 07` | `3a 02 06` | Logo light enabled |
| `ring` | `39 01 01` | `39 03 00 0e` | Inverted bit 14. A cleared bit enables the ring on both read and write. |
| `color` | `3a 06 0b 01 00 01 01 01` | `3a 06 04` then `3a 09 0a` | Integer `0xRRGGBB` sent as `ff B G R`. Enable lighting separately. |

### Ring status

Use `5a 39 01 01` at connection and after every ring write. In `5a 39 05 01 A B C D`, mask `0x40` of byte B is bit 14. When the bit is clear, the app reports `ring = 1`. A physical G6 returned conflicting replies `5a 39 05 01 00 00 00 00` and `5a 3a 02 10 00`. The codec ignores all `3a 02 10` replies regardless of value. A [Sound Blaster Command ring capture](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/payloads/raw/g6-sbc-session-c.pcap) also shows a `39 01 01` query after both `39 03 00 0e` writes.

### DSP values

DSP uses little-endian IEEE 754 float32. The value starts at zero-based offset 6 in a write and offset 7 in the first reply item. Replies contain one or more six-byte items. The codec checks the item count against the payload length.

A grouped `0x11` notification may repeat an address. The [Sound Blaster Command startup capture](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/payloads/raw/g6-sbc-startup-b.pcap) shows Surround (`96 00`) changing 0 → 1 → 1 within one frame and EQ (`96 09`) changing 1 → 0 → 0 in another. The codec uses the **last occurrence** of each bank/address pair. An invalid final value leaves the field absent. To confirm a write, wait for the response to an individual query for the target address.

| Bank | Address | Controls |
| --- | --- | --- |
| 96 | 00/01, 02/03, 04/05, 07/08, 18/19 | Surround, Dialog+, Smart Volume, Crystalizer and Bass. Each pair holds a switch followed by a 0–100% level. |
| 96 | 06 | Smart Volume mode. 0 Normal, 1 Loud, 2 Night |
| 96 | 09, 0a, 0b–14 | Playback EQ switch, preamp and ten bands from 31 Hz to 16 kHz in dB |
| 95 | 00, 04, 05, 2c | Echo cancellation, noise reduction, noise reduction level and microphone Smart Volume. The 0–100% level maps to 0–0.5 on the device. |
| 95 | 13, 14–1b | Microphone EQ switch and eight gains within ±12 dB |
| 95 | 0a, 0b–12 | Voice Morph switch and eight coefficients from one of 18 presets |
| 97 | 02 | Decoder dynamic range. 1 Full, 2 Normal, 3 Night |

Both EQs use a **0.1 dB** step for manual edits. The microphone EQ graph and eight vertical sliders use the [factory VoiceEq](../docs/g6-factory.md) labels 31, 62, 125, 250, 500 Hz, 1, 2 and 4 kHz. The physical mapping between these frequencies and registers `14–1b` is unverified. The importer skips the unrecognized fifth frequency in Preset 4.

## Limits and coupled settings

- The codec accepts ±12 dB for playback EQ and preamp, including −8 dB preamp. [mdmix](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/doc/protocol.md#L174-L184) and [linuxblaster_control](https://github.com/RizeCrime/linuxblaster_control/blob/116235d47e5a09282511fc161afdb2cf0fa84595/UsbProtocol.md#L588-L605) disagree on the preamp range. The latter lists ±6 dB. If firmware clamps a value, show the actual readback.
- Refresh after changing output. Headphones and speakers can have different EQ and effect settings. Changing SBX or Scout can affect other switches. Review [mode rules and write ordering](../src/device/model.ts) before grouping changes.
- Direct Mode can interrupt playback and trigger USB re-enumeration. Obtain a fresh snapshot after each transition. The OS owns stream formats, clock selection and system mixing. The `virtualization` flag for line out cannot establish the system's Stereo, Virtual 5.1 or Virtual 7.1 layout.
- Validate a complete Voice Morph group with `validVoiceGroup` before the first write. The [voice table](../src/codec/voices.ts) keeps full float32 coefficients to match readback. The app infers names locally and leaves unknown or incomplete groups unnamed. The `voiceMorph` switch can be changed alone.
- Color mode and static color take two sequential writes. The device provides no transactional rollback. Re-read state after an interruption.
- The API excludes unknown commands, arbitrary USB requests, device resets and firmware updates.

## Verification scope

On Windows, firmware `2.1.250903.1324` returned **58 fields**. The current codec needs 54 distinct queries because some settings share a response. Hardware checks covered Chrome connection and auto-connect, manual and live writes, the logo, the 31 Hz playback band, linked EQ/SBX switches, Bass, Surround and both Direct transitions. Additional checks in the embedded browser covered the ring, Scout and restoration of effects. After restoration all 58 fields matched the initial snapshot. These tests did not evaluate audio quality.

The HID interface stayed available during the Windows Direct test. Simulated tests cover disappearance, reopening and discovery failure. Physical testing on Ubuntu 26.04 GNOME and full checks of microphone effects, S/PDIF, decoder, output switching and color modes remain pending.

When comparing systems, use the same firmware and mode. Save a **JSON snapshot** on each system and compare output, Direct, SBX, EQ and missing fields. Verify button events. Start reversible writes with the logo, restore it and read it back. Pause audio and reduce volume before testing output, Scout, Direct or S/PDIF Direct individually. If communication fails, stop writing, reconnect and inspect actual state before continuing. Check OS formats and clocking after a Direct transition.

## Sources

The implementation was written for this project using public protocol descriptions and captures. References include [mdmix 0.8.1 by Kaan, MIT](https://github.com/Kaan88/mdmix/tree/9feb9043b9df3e4f6469c48812df6587c396fd48), [linuxblaster_control v5 by RizeCrime, MIT](https://github.com/RizeCrime/linuxblaster_control/blob/116235d47e5a09282511fc161afdb2cf0fa84595/UsbProtocol.md), [Rusty G6 ranges](https://github.com/jackbrumley/rusty-g6/blob/5a4ca66d1d7d3a18c0a21b6c2d71aed16ea7af88/src-tauri/src/g6_spec.rs#L143-L189) and [Nils Skowasch's original research](https://github.com/nils-skowasch/soundblaster-x-g6-cli/tree/f0faf3a35d945f65f1073305236c3489a8955696). See [NOTICE](NOTICE) for terms covering mdmix materials.
