# SBX Web · Sound BlasterX G6 control panel for Linux and Windows

**[Open SBX Web → https://sbx-web.pages.dev/](https://sbx-web.pages.dev/)**

SBX Web is an independent, open-source alternative to Sound Blaster Command for the **Creative Sound BlasterX G6** USB DAC (`041e:3256`). Desktop Chrome controls the card over WebHID. Your operating system handles audio playback and recording.

## Connect the Sound BlasterX G6 in Chrome

1. Plug in the G6 over USB and close other G6 control apps.
2. [Open the control panel](https://sbx-web.pages.dev/). Click **Connect G6**, choose the card and grant access. To explore without a card, stay in **Demo**.
3. **Live writes are on by default.** Switch **Write** to **Manual** to review changes before clicking **Apply**.
4. Use the globe beside the SBX Web logo to change the language.

## Linux and Ubuntu USB permissions

If Chrome cannot open the G6, follow the [WebHID setup guide](docs/linux.md). Hardware tests used Windows. Ubuntu 26.04 GNOME still needs testing on a physical G6.

## SBX, equalizer and microphone settings

- **Equalizer** and **Microphone → Voice & EQ** offer 10 playback bands, a preamp and 8 microphone bands. Drag a point or slider, then use **− / +** for 0.1 dB steps.
- **SBX** controls Surround, Crystalizer, Bass, Smart Volume and Dialog+. **Scout Mode** temporarily disables SBX and EQ.
- **Playback** controls the output and Direct Mode. Pause audio and lower the volume before switching. Configure virtual 5.1 or 7.1 in Command or your OS.
- Open **Presets** to find [67 Creative G6 profiles](docs/g6-factory.md). Imports stay in this browser. [Export your library](docs/presets.md) before switching browsers or clearing site data.

## Run SBX Web locally

With Node.js 24 and npm, run these commands from the repository root and open the local URL.

```sh
npm ci
npm run build
npm run preview
```

[Contribute](CONTRIBUTING.md) · [Add another sound card](docs/adding-a-device.md) · [WebHID protocol](protocol/README.md) · [MIT license](LICENSE)
