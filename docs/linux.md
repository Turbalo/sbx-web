# Sound BlasterX G6 on Ubuntu 26.04 GNOME

English · [Русский](linux-ru.md) · [Open SBX Web](https://sbx-web.pages.dev/)

Use one Creative G6 (`041e:3256`) in a local GNOME session. The reference browser for this procedure is Chrome Stable from [Google's Ubuntu package](https://support.google.com/chrome/answer/95346?hl=en-GB). Physical testing on Ubuntu 26.04 GNOME is still pending.

Audio uses the standard `snd-usb-audio` driver, ALSA and PipeWire. The browser controls the G6 through a separate HID interface. Leave the audio driver attached, avoid USB resets and run the browser as your regular user. Demo mode needs neither a G6 nor USB access.

Try **Connect G6** first. If the card opens and **Device** shows actual settings, skip the permission changes below. **Live writes are enabled by default.** Turn off **Apply instantly** to review edits before sending them.

## 1. Identify the control interface

These commands inspect the system from a terminal in the active GNOME session.

```sh
loginctl show-session auto -p Active -p Remote -p Seat
lsusb -d 041e:3256
lsusb -t
grep -ilx '041e:3256' /proc/asound/card*/usbid
wpctl status -n
for d in /sys/class/hidraw/hidraw*; do
    [ -r "$d/device/uevent" ] || continue
    grep -iq '^HID_ID=0003:0000041E:00003256$' "$d/device/uevent" || continue
    printf '\n/dev/%s\n' "${d##*/}"
    udevadm info --attribute-walk --path="$d" |
        grep -E 'ATTRS\{(idVendor|idProduct|bInterfaceNumber|bInterfaceClass)\}'
done
```

Check for `Active=yes` and `Remote=no`. If the card is absent from `lsusb`, check the cable, try a direct connection and check [GNOME USBGuard policy](https://ubuntu.com/docs/adsys/stable/reference/policies/User%20Policies/Ubuntu/Desktop/Shell/Privacy/usb-protection/) if installed. Disconnect extra G6 units for the first test.

The expected control interface has `bInterfaceNumber=04` and `bInterfaceClass=03` (HID). The system assigns `/dev/hidrawN` independently of the interface number. Interface 03 carries media keys. The panel does not need access to it. If the layout differs, stop and verify the descriptors before continuing.

Replace `N` with the actual number of each matching node and inspect its access control list (ACL). Skip to section 3 if you already have read and write access on the control interface.

```sh
getfacl /dev/hidrawN
test -r /dev/hidrawN && test -w /dev/hidrawN && echo 'rw'
```

## 2. Grant the active user access only if necessary

This optional rule requires systemd-logind and uaccess support. Read it first. It grants **all processes of the active local user** access to interface 04 of every device with the matching VID and PID. Any existing permissions remain in effect. The browser requires a separate grant for the site.

Choose **one** unused path. Create the file with administrator privileges.

| Purpose | Path |
| --- | --- |
| Temporary test or live session | `/run/udev/rules.d/70-sbx-g6.rules` |
| Persistent installation | `/etc/udev/rules.d/70-sbx-g6.rules` |

```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="041e", ATTRS{idProduct}=="3256", ENV{.SBX_G6}="1"
SUBSYSTEM=="hidraw", ENV{.SBX_G6}=="1", ATTRS{bInterfaceNumber}=="04", ATTRS{bInterfaceClass}=="03", TAG+="uaccess"
```

Keep the two lines separate. [udev](https://www.freedesktop.org/software/systemd/man/latest/udev.html) must match all parent attributes on a single rule line against the same parent. VID and PID belong to the USB device. Class and number belong to its interface. The local variable lasts for one event. [73-seat-late.rules](https://github.com/systemd/systemd/blob/v259/rules.d/73-seat-late.rules.in) handles the tag for the [active seat user](https://github.com/systemd/systemd/blob/v259/src/udev/udev-builtin-uaccess.c).

1. Run `udevadm verify /run/udev/rules.d/70-sbx-g6.rules`, substituting the persistent path if applicable. Resolve any errors first.
2. Run `sudo udevadm control --reload-rules`. Stop playback and recording, reconnect the card and repeat section 1. Compare the ACLs. Only interface 04 should gain access.
3. To undo the change, remove only the file you created, reload the rules and reconnect. Rebooting clears the temporary file under `/run`.

## 3. Check the browser and card

1. Open the app in a top-level tab over HTTPS or at a loopback address such as `http://localhost`. In that page's console, `window.isSecureContext`, `'hid' in navigator` and `'locks' in navigator` should all return `true`.
2. Close other G6 controllers. Select **Connect G6** and choose the card in the browser. [WebHID](https://developer.chrome.com/docs/capabilities/hid) may list multiple interfaces for one device. The control signature is usage page `0xff00`, usage `1`, 64-byte input and output reports and report ID `0`.
3. Check the firmware and settings. A successful `open()` alone is inconclusive. [Chromium on Linux](https://github.com/chromium/chromium/blob/main/services/device/hid/hid_service_linux.cc#L413-L443) can fall back to read-only access when writing is denied. Even a settings query starts with a HID output report. Check `chrome://device-log/` for access errors.
4. Save a **JSON snapshot**. If the logo light was successfully read, toggle it, confirm the physical result, then restore its original state. When using hardware buttons, compare the indicators with refreshed panel values. Pause playback and lower the volume before changing outputs.
5. Test Direct Mode separately with playback stopped. The card may reconnect and the audio endpoint may temporarily disappear. [Creative documents](https://support.creative.com/kb/ShowArticle.aspx?sid=200071) that microphone recording is unavailable in this mode even though monitoring remains available. If access is lost, select the card again and read back the previous action before trying anything else.

## Ubuntu browser packages

On Ubuntu 26.04, [chromium-browser installs the Snap](https://packages.ubuntu.com/resolute/chromium-browser). Compare the same site in Chrome .deb and Chromium Snap. For a diagnosis record `snap version`, `snap list chromium`, `snap connections chromium` and `snap interface hidraw`. Redact personal data before sharing results.

[Snap confinement](https://documentation.ubuntu.com/core/explanation/security-and-sandboxing/index.html) may block access even when the device appears in the chooser. See the [snapd report](https://bugs.launchpad.net/snapd/+bug/2148141) and [proposed fix](https://github.com/canonical/snapd/pull/17337). Applicability depends on the installed versions. [raw-usb](https://github.com/canonical/snapd/blob/master/interfaces/builtin/raw_usb.go) does not grant access to `/dev/hidrawN`. [hidraw](https://snapcraft.io/docs/reference/interfaces/hidraw-interface/) requires a compatible plug and slot. Keep the sandbox enabled and avoid system-wide USB grants.

## Check audio independently

Use the ALSA `cardN` found via `usbid` in section 1. The ALSA number is independent of `hidrawN`. Run `cat /proc/asound/cardN/stream0` and `amixer -c N contents` with the actual number. Check supported rates, channel counts, `PCM Capture Source` and `Speaker Clock Source`.

The [G6 ALSA UCM profile](https://github.com/alsa-project/alsa-ucm-conf/commit/c818e50095906d374dba53567e7b20eaf34c2fba) describes a shared output and selection of a single recording source. Your distribution package may lack this profile. [WirePlumber](https://pipewire.pages.freedesktop.org/wireplumber/daemon/configuration/alsa.html) may choose a new route when the device connects. Check the system mixer and formats independently of the browser's DSP settings.

**Playback → Channel layout → Check channels** silently reports the browser output's maximum channel count. That output may be another device, such as HDMI. An imported Command setting describes a saved layout. Neither result verifies the active G6 layout. Use the available OS audio profiles for multichannel output. There is no confirmed WebHID command for selecting Stereo, Virtual 5.1 or Virtual 7.1.
