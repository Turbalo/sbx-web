# Sound BlasterX G6 on Linux

[Open SBX Web](https://sbx-web.pages.dev/) · [Full Ubuntu and GNOME guide](linux.md) · [Подробная инструкция на русском](linux-ru.md)

Start with one G6 in a local desktop session. Try desktop Chrome or another Chromium build with WebHID and Web Locks. Use a top-level HTTPS or loopback page. No local server is needed for the hosted app.

The OS handles audio playback. The browser uses a separate USB HID interface. Leave the audio driver attached. Hardware validation on Ubuntu 26.04 GNOME is still pending.

## Try connecting first

1. Close other apps controlling the G6 and select **Connect G6**. Grant access only to the G6 on the site you intended to open.
2. Open **Device** and check the firmware and values. Settings are read on connect. **Live writes are enabled by default.** Turn off **Apply instantly** to review edits before sending them. Changing the interface language leaves the device settings untouched.
3. If your card opens and reports values, skip the permission changes below. If it is missing or cannot be opened, check the USB connection, browser package and file permissions.

## Find the control interface

On a desktop with systemd and PipeWire, these commands inspect the current session and device.

```sh
loginctl show-session auto -p Active -p Remote -p Seat
lsusb -d 041e:3256
wpctl status -n
for d in /sys/class/hidraw/hidraw*; do
    [ -r "$d/device/uevent" ] || continue
    grep -iq '^HID_ID=0003:0000041E:00003256$' "$d/device/uevent" || continue
    printf '\n/dev/%s\n' "${d##*/}"
    udevadm info --attribute-walk --path="$d" |
        grep -E 'ATTRS\{(idVendor|idProduct|bInterfaceNumber|bInterfaceClass)\}'
done
```

Check for an active local session and USB ID `041e:3256`. Identify the HID interface with `bInterfaceNumber` equal to `04` and `bInterfaceClass` equal to `03`. The number in `/dev/hidrawN` changes independently. Interface 03 carries media keys. Stop if the descriptor differs from the expected layout.

Use `getfacl /dev/hidrawN` with the actual node number. Both read and write access are needed because reading a setting starts by sending a query. If you already have access, check browser sandbox restrictions and the site permission. Never run the browser as root.

## Optional udev rule for the active seat

Use this only on systems with systemd-logind and uaccess rules. It allows **all processes of the active local user** to access the matching control interface. Browser site permission is a separate step. Check that the target file is unused. Save the following two lines as an administrator in `/etc/udev/rules.d/70-sbx-g6.rules`. To test temporarily, use `/run/udev/rules.d/70-sbx-g6.rules` instead.

```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="041e", ATTRS{idProduct}=="3256", ENV{.SBX_G6}="1"
SUBSYSTEM=="hidraw", ENV{.SBX_G6}=="1", ATTRS{bInterfaceNumber}=="04", ATTRS{bInterfaceClass}=="03", TAG+="uaccess"
```

The two matches use different USB parents, so keep them on separate lines. See [udev matching](https://www.freedesktop.org/software/systemd/man/latest/udev.html). If supported, run `udevadm verify` on the file, then `sudo udevadm control --reload-rules`. Stop playback and recording before reconnecting the G6. Check the node and ACL again. To revert, remove only the file you created, reload rules and reconnect.

## Report a problem

Start with the OS, browser build, firmware, USB interface, read result and the last action. After switching Direct Mode, check which output the OS selected. Use the [contribution guide](../CONTRIBUTING.md) before sharing any data. Exclude serial numbers, paths, raw logs and profile backups.
