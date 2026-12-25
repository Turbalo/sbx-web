# Creative G6 factory settings

[Open the panel](https://sbx-web.pages.dev/) · [Reference values](../src/g6-factory.ts) · [Projection code](../src/presets.ts) · [Tests](../src/g6-factory.test.ts)

The catalogue is a set of numeric settings from the G6 product module in Sound Blaster Command 3.4.98.00. The app can read the G6's current values. This does not establish that the full preset catalogue or preset names are stored in firmware. UI names are readable labels derived from the product IDs. Original vendor files, user profiles and captures are excluded.

| Source in the G6 installation | Entries shown | Interpretation |
| --- | ---: | --- |
| `Presets/EQ` | 34 | Ten playback gains in dB and 0 dB preamp. Eighteen entries have distinct curves for headphones and speakers. |
| `Profiles` | 22 | The five SBX effects and their levels, SBX master and Smart Volume mode. Movie and Fortnite differ across outputs. The generic BaseProfile has no G6 product ID and is excluded. |
| `PresetConfig.json` → VoiceEq | 11 | Eight microphone bands per curve except for the unmapped entry in Preset 4. The common settings apply to both outputs. |

Eight additional presets belong to SBX Web. The existing 18 Voice Morph choices are separate from the microphone equalizer. Unsupported bass crossover and subwoofer flags are not sent to the device. Choosing a preset does not change the physical output, Scout Mode, Direct Mode or microphone EQ enable switch.

## Curve versus band

![G6 microphone EQ with a preset curve and eight gain controls](microphone-eq.png)

A **curve** connects gain settings across the eight microphone bands. A **band** is one frequency range. Positive gain boosts that range, negative gain attenuates it and 0 dB is neutral. Choosing a curve replaces its recognized gains. Drag a point on the interactive graph or move its vertical slider to adjust one band and preserve the other seven. The graph shows gain settings. For precise edits in either EQ, select a frequency and use **−** or **+** to adjust its gain by **0.1 dB** per click.

The microphone labels **31, 62, 125, 250, 500 Hz, 1, 2 and 4 kHz** follow the factory VoiceEq presets. The [G6 protocol](../protocol/README.md) exposes eight registers. Their physical frequency response and the correspondence between frequencies and register addresses still need independent verification.

The fifth frequency in VoiceEq Preset 4 is listed as 5000 Hz, while the other presets use 500 Hz. The projection leaves this band undefined and identifies the curve as **7/8**. Test by choosing Preset 1, then Preset 4. The second band should move to −5 dB while the fifth remains at +3 dB. A different starting value on band 5 must also survive.

## Verification for contributors

- Run `npm test -- src/g6-factory.test.ts` for count, identity, range, output selection and simulator checks. Run `npm run build` followed by `npm run test:browser` for an isolated browser test with a fake HID bus.
- With an existing G6 installation, the optional Windows test in [library.test.ts](../src/library/library.test.ts) collects a temporary backup and compares both branches of every built-in Creative profile with the independent import parser. Set `SBX_TEST_LOCAL=1` for this local test only. Do not commit its inputs.
- Keep the model, kind and preset ID together. A name or a matching gain vector is insufficient. Several speaker profiles share a flat curve. Imported factory settings supersede identical built-ins in the picker only when their identity and both output branches match. The imported files remain in the private archive.
- When contributing new settings, document the product module version, units, omitted fields and missing bands. Verify a reversible change with the owner of the hardware before claiming physical support. Compare readback independently of the UI.
