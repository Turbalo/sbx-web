# Sound BlasterX G6 в Ubuntu 26.04 GNOME

[English](linux.md) · Русский

Первый стенд рассчитан на локальный сеанс GNOME, Chrome Stable из [пакета Google для Ubuntu](https://support.google.com/chrome/answer/95346?hl=en-GB) и USB-карту Creative `041e:3256`. Это инструкция для проверки. Работа с конкретной картой в этой системе требует испытания на оборудовании.

Звук идёт через стандартный `snd-usb-audio`, ALSA и PipeWire. Веб-приложение использует отдельный HID-интерфейс для управления G6. Не отсоединяйте звуковой драйвер, не сбрасывайте USB и не запускайте браузер через sudo. В режиме демонстрации не нужны ни права на USB, ни подключённая карта.

## 1. Определить устройство

Откройте терминал в активном сеансе GNOME. Эти команды читают состояние системы.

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

Проверьте `Active=yes` и `Remote=no`. Если USB-устройство вообще не появилось, проверьте кабель, подключение напрямую к компьютеру и разрешение [USBGuard в GNOME](https://ubuntu.com/docs/adsys/stable/reference/policies/User%20Policies/Ubuntu/Desktop/Shell/Privacy/usb-protection/), если служба установлена. При двух G6 оставьте для первого теста одну.

Управляющий интерфейс проверяемой модели имеет `bInterfaceNumber=04`, `bInterfaceClass=03` (HID). Номер `/dev/hidrawN` назначается динамически независимо от номера интерфейса. Интерфейс 03 с мультимедийными кнопками для работы панели открывать не требуется. Если дерево отличается, остановитесь до проверки дескрипторов.

Для каждого найденного узла сверьте ACL, подставив его имя вместо `N`. Если у вашего пользователя уже есть чтение и запись на управляющем узле, переходите к разделу 3.

```sh
getfacl /dev/hidrawN
test -r /dev/hidrawN && test -w /dev/hidrawN && echo 'rw'
```

## 2. При необходимости разрешить доступ активному пользователю

Сначала прочитайте правило. Оно добавляет право доступа **всем процессам активного локального пользователя** к интерфейсу 04 всех устройств с указанными VID/PID. Отдельно браузер запросит разрешение для сайта. Правило не ограничивает уже выданные системой права.

Для временной проверки в Live-системе используйте новый файл `/run/udev/rules.d/70-sbx-g6.rules`. Для постоянного применения путь — `/etc/udev/rules.d/70-sbx-g6.rules`. Создайте только один из этих файлов с правами администратора, убедившись, что имя свободно.

```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="041e", ATTRS{idProduct}=="3256", ENV{.SBX_G6}="1"
SUBSYSTEM=="hidraw", ENV{.SBX_G6}=="1", ATTRS{bInterfaceNumber}=="04", ATTRS{bInterfaceClass}=="03", TAG+="uaccess"
```

Две строки нужны, поскольку [udev](https://www.freedesktop.org/software/systemd/man/latest/udev.html) ищет все родительские атрибуты одной строки на одном уровне. VID/PID находятся у USB-устройства, а номер и класс у интерфейса. Локальная переменная действует только в данном событии. Тег обрабатывается в [73-seat-late.rules](https://github.com/systemd/systemd/blob/v259/rules.d/73-seat-late.rules.in) для [активного пользователя](https://github.com/systemd/systemd/blob/v259/src/udev/udev-builtin-uaccess.c).

Проверьте синтаксис командой `udevadm verify /run/udev/rules.d/70-sbx-g6.rules` (для постоянного файла замените путь). Если ошибок нет, выполните `sudo udevadm control --reload-rules`. Остановите воспроизведение и запись, переподключите карту и повторите раздел 1. Сравните ACL до и после. Дополнительное право должно появиться только у интерфейса 04. Чтобы отменить изменение, удалите только созданный вами файл, перезагрузите правила и переподключите карту. Временный файл в `/run` исчезнет при перезагрузке.

## 3. Провести проверку браузера и карты

1. Откройте приложение верхней вкладкой по HTTPS или на `http://localhost`. В консоли этой страницы проверьте `window.isSecureContext`, `'hid' in navigator` и `'locks' in navigator`. Все три результата должны быть `true`.
2. Закройте другие приложения управления G6. Нажмите подключение и выберите карту в диалоге браузера. [WebHID](https://developer.chrome.com/docs/capabilities/hid) может показать несколько интерфейсов одного устройства. Сигнатура для управления — страница `0xff00`, usage `1`, по 64 байта входа и выхода, report ID `0`.
3. Проверьте, что реальные значения прочитаны. Одного успешного `open()` недостаточно. [Chromium под Linux](https://github.com/chromium/chromium/blob/main/services/device/hid/hid_service_linux.cc#L413-L443) при отказе в записи может повторить открытие только на чтение. Ошибки доступа смотрите в `chrome://device-log/`. Для получения состояния приложение отправляет запросы чтения через HID Output Report.
4. Запишите исходное состояние. Для первого теста записи используйте уже прочитанный параметр подсветки. Измените его, сверьте с логотипом на корпусе и верните обратно. При нажатии физических кнопок сверяйте индикацию и результат обновления панели. Не проверяйте смену выходов на высокой громкости.
5. Direct тестируйте отдельно с остановленным звуком. Он может вызвать переподключение карты и временную потерю аудиоустройства. [Creative предупреждает](https://support.creative.com/kb/ShowArticle.aspx?sid=200071), что в этом режиме микрофон не записывает, хотя мониторинг доступен. Если доступ утрачен, заново выберите карту и сначала прочитайте результат предыдущего действия.

## Особенности Ubuntu и диагностика звука

В Ubuntu 26.04 [chromium-browser устанавливает Snap](https://packages.ubuntu.com/resolute/chromium-browser). Сравните тот же сайт в Chrome .deb и Chromium Snap. Для отчёта нужны `snap version`, `snap list chromium`, `snap connections chromium` и `snap interface hidraw`. Бывает, что карта видна в списке, но доступ блокирует [изоляция Snap](https://documentation.ubuntu.com/core/explanation/security-and-sandboxing/index.html). Такой случай описан в [ошибке snapd](https://bugs.launchpad.net/snapd/+bug/2148141) и [предложении исправления](https://github.com/canonical/snapd/pull/17337). Применимость зависит от конкретных версий. Интерфейс [raw-usb](https://github.com/canonical/snapd/blob/master/interfaces/builtin/raw_usb.go) не решает доступ к `/dev/hidrawN`, а [hidraw](https://snapcraft.io/docs/reference/interfaces/hidraw-interface/) требует совместимой пары plug и slot. Не отключайте песочницу и не выдавайте глобальные права на USB.

Для карты `cardN`, найденной через `usbid`, используйте `cat /proc/asound/cardN/stream0` и `amixer -c N contents`. Это другой номер, чем у `hidraw`. Проверьте реальные частоты, количество каналов, `PCM Capture Source` и `Speaker Clock Source`. В [профиле G6 для ALSA UCM](https://github.com/alsa-project/alsa-ucm-conf/commit/c818e50095906d374dba53567e7b20eaf34c2fba) описаны общий выход и выбор одного источника записи. Пакет дистрибутива может ещё не содержать этот профиль. [WirePlumber](https://pipewire.pages.freedesktop.org/wireplumber/daemon/configuration/alsa.html) может сам выбирать маршрут при подключении. Системный микшер и доступные форматы проверяются отдельно от состояния DSP в браузере.
