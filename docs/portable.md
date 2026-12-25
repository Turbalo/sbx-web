# SBX Web for Sound BlasterX G6

English · [Русский](portable-ru.md)

This ZIP includes a prebuilt control panel for Creative Sound BlasterX G6 (`041e:3256`). You need Python 3.9 or later and desktop Chrome with WebHID. You can try the controls in demo mode without a G6. The archive includes no personal profiles or Creative backups.

The interface starts in English (`en`). You can switch to Russian (`ru`), Spanish (`es`), German (`de`), French (`fr`), Brazilian Portuguese (`pt-BR`) or Simplified Chinese (`zh-CN`) without reloading.

## Start the panel

1. Extract the **entire ZIP**. Keep `start.py` next to the `web` folder.
2. Open a terminal in the extracted folder. Run the command for your system as your regular user.

| System | Command |
| --- | --- |
| Linux | `python3 start.py` |
| Windows | `py -3 start.py` or `python start.py` if that runs Python 3 |

The launcher tries to open Chrome or Chromium. If no tab opens, navigate to [http://127.0.0.1:5186/](http://127.0.0.1:5186/) in Chrome. To start the server alone, add `--no-browser`. Keep the terminal open while using the panel. To stop, close the tab and press `Ctrl+C` in the terminal.

If the port is busy, check for a running copy. The fixed address lets the same browser profile find its saved library on your next visit.

## Connect and verify

**Live writes are on by default.** Moving a slider, switching a control or choosing a preset can immediately change the connected card. To review edits first, turn off **Device → Apply instantly** or switch **Write** to **Manual**. Importing a library leaves the card unchanged.

1. Close other G6 controllers. Connect one G6 directly, choose **Connect G6** and select it in the browser dialog. If Linux cannot find or open the device, follow the [Ubuntu and GNOME guide](linux.md). Leave the system audio driver attached. Run the browser and server without administrator privileges.
2. Open **Device**. Check the firmware and received settings against the card. Save a **JSON snapshot** before editing. This is a diagnostic record of the hardware state. Export the library separately to transfer presets.
3. Pause playback and lower the volume. For the first reversible test, toggle the logo light. In manual mode, click **Apply**, review and confirm. Check the light and readback. Choose **Restore previous**, confirm again if in manual mode and re-read the setting.
4. Change one setting at a time. When switching Direct Mode, wait for verification. If audio moves to HDMI, check your OS output and application routing. **Device** includes the session log and separate **Auto-connect** and **Reconnect after Direct Mode** controls. The browser can reopen a previously authorized G6.

## Connection and write preferences

The three **Device** preferences are independent, initially enabled and saved for this site in the current browser profile.

- **Apply instantly** sends the most recent slider value at intervals of at least 60 ms during a drag. The panel reads back changes. **Restore previous** covers the entire gesture.
- **Auto-connect** uses [previously authorized WebHID devices](https://developer.mozilla.org/en-US/docs/Web/API/HID/getDevices) when exactly one eligible G6 is available. Disconnecting manually or entering demo mode pauses automatic selection in that tab, including across reloads. Connect manually or re-enable auto-connect to resume.
- **Reconnect after Direct Mode** allows up to 18 seconds for the HID interface to return. The panel sends the mode switch once, verifies it and reads the settings again. If permission was lost, select the G6 again.

The **Device** log shows the last 20 events in this tab, including readback, HID reconnection and system device list changes. Logging requires no microphone permission. Connecting or rediscovering a G6 reads settings without applying a preset.

On Windows, physical checks covered Chrome connection, reads, selected EQ, SBX and lighting writes and both Direct Mode transitions. Reopening a missing HID interface was tested in simulation. Physical Linux testing is pending. Feature availability depends on firmware, audio mode and system configuration. Use the OS for routing, system mixing and global shortcuts.

## Presets and privacy

The server listens only on `127.0.0.1:5186` and serves assets from `web`. Keep private data outside that folder. Use **Presets** to import a Command profile or an SBX Web backup. Before clearing site data, reinstalling your browser or switching profiles, export the library to a separate private file.

See [Moving G6 presets](presets.md) for supported formats and backup contents. The optional collector and automated tests described there belong to the source repository. They are unnecessary for running this ZIP.

Third-party notices are in `web/THIRD-PARTY.txt`.
