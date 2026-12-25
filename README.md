# SBX Web · Sound BlasterX G6

**Control your Creative Sound BlasterX G6 in a desktop browser on Linux or Windows.** SBX Web is an independent, experimental alternative to the Sound Blaster Command control panel. It uses WebHID to communicate with the DAC while the OS handles audio. No account, background service or audio upload. English is the default. Choose **RU** or **EN** beside the SBX Web logo to switch languages without disconnecting. On small screens, open the menu first.

**Live site — [https://sbx-web.pages.dev/](https://sbx-web.pages.dev/)**

[По-русски](#sbx-web-020-на-русском) · [Contribute](CONTRIBUTING.md) · [Add your sound card](docs/adding-a-device.md) · [AI agent instructions](AGENTS.md) · [MIT license](LICENSE)

![Sound BlasterX G6 control panel with the editable 10-band equalizer in demo mode](docs/sbx-web.png)

## Get started

1. Open [sbx-web.pages.dev](https://sbx-web.pages.dev/) in desktop Chrome. To run locally, install Node.js 24 and run `npm ci`, `npm run build` and `npm run preview`. Open the displayed loopback URL. The compiled Rust/WASM codec is in the repository.
2. Explore demo mode or close other G6 controllers, click **Connect G6** and select the device. Only the G6 (`041e:3256`) is supported. Windows hardware has been tested. Linux hardware testing is still needed. See [USB permissions on Linux](docs/linux-en.md).
3. **Live writes are on by default.** Select **Write → Manual** to review changes before applying them. Lower the volume before testing Direct Mode, which may briefly interrupt playback or change the system output.
4. Adjust the 10-band EQ, SBX effects, Scout Mode, mic processing or lighting. Use **Presets → Export** before changing sites or browser profiles. Imported profiles stay in this browser. Keep backups and raw device logs private.

## Creative G6 presets

The site includes 34 playback EQ curves, 22 SBX profiles and 11 microphone EQ curves from the G6 factory settings supplied with Sound Blaster Command 3.4.98.00. Look for **Creative G6** in the preset picker. Eight SBX Web presets are also included. The device reports current settings. It does not identify a unique preset when multiple profiles share these values.

**Microphone → Voice & EQ** lets you select a curve (a group of gains) or adjust a single band (one gain in dB). Preset 4 leaves band 5 untouched because the factory data lists a different frequency there. See [factory settings and verification](docs/g6-factory.md).

## What works today

| Area | Scope |
| --- | --- |
| Sound | Ten EQ bands and preamp, SBX, Scout Mode, Direct Mode, output selection and DAC filters |
| Voice and lighting | Microphone effects and EQ, Voice Morph, logo and dial illumination |
| Presets | Import and export local archives, compare versions and keep separate speaker and headphone settings |
| Hardware | Windows G6 tests covered 58 fields, live and manual writes, EQ, SBX and Direct Mode. The simulator also exercises USB disconnects. |
| Limits | OS routing, mixer settings, firmware updates and global hotkeys are outside the WebHID panel. Demo mode cannot confirm audio quality. |

### Stereo, Virtual 5.1 and Virtual 7.1

Open **Playback → Channel layout**. **Check channels** reads the [browser output's maximum channel count](https://developer.mozilla.org/en-US/docs/Web/API/AudioDestinationNode/maxChannelCount) without playing a sound. The browser may be using HDMI or another device. An eight-channel limit alone cannot confirm that the G6 is processing virtual 7.1. If you import Command settings, the panel also shows the saved layout for the selected output and Direct Mode when available.

To switch layouts on Windows, use the gear next to Headphones or Speakers in [Sound Blaster Command](https://support.creative.com/kb/ShowArticle.aspx?sid=200385). In [GNOME](https://help.gnome.org/gnome-help/sound-usespeakers.html), check which output profiles the system offers for the G6. [USB captures](https://github.com/Kaan88/mdmix/blob/9feb9043b9df3e4f6469c48812df6587c396fd48/doc/protocol.md#L274-L275) have yet to establish a G6 HID command to change the layout. The SBX Surround control and headphone virtualization on Line Out are separate settings.

## Development

Run `npm test`, then `npm run build` and `npm run test:browser` with desktop Chrome installed. The browser suite uses a simulated HID device. For local development use `npm run dev`. A private Windows preset preview is available only in the local development server. Keep personal archives outside the repository.

[Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/headers/), the production preview and the portable launcher use the same [Content Security Policy](public/_headers). The browser tests check the response header and fail on policy violations. The panel loads scripts, styles, fonts, images and the G6 codec from its own origin. [WebAssembly compilation](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src#unsafe_webassembly_execution) is enabled separately from JavaScript string evaluation. If you host the build elsewhere, configure your server to send the same HTTP header.

The project is independent of Creative. The MIT license covers the project's own code. See [third-party notices](protocol/NOTICE) and the generated `THIRD-PARTY.txt` for third-party components.

## SBX Web 0.2.0 на русском

**Сайт — [https://sbx-web.pages.dev/](https://sbx-web.pages.dev/)**

Интерфейс по умолчанию на английском. Нажмите **RU** у логотипа в боковом меню. Выбор языка сохранится в этом браузере. Язык можно сменить без переподключения карты.

Веб-панель для **Creative Sound BlasterX G6** с USB ID `041e:3256`. Это экспериментальная версия для проверки на оборудовании. Звуковой поток обслуживает штатная аудиосистема ОС. Панель отправляет команды процессору G6 через WebHID. Для работы не нужны учётная запись, сервер в интернете и фоновая служба.

## Быстрый старт

1. Для запуска из исходников выполните `npm ci`, `npm run build` и `npm run preview`, затем откройте адрес из терминала и переходите к шагу 3. Для переносного варианта соберите ZIP по [инструкции ниже](#разработка) и распакуйте его.
2. В распакованной папке выполните `python3 start.py` в Linux или `python start.py` в Windows. Подробности есть в [инструкции к архиву](docs/portable.md). Адрес панели — [127.0.0.1:5186](http://127.0.0.1:5186/). Подойдёт также статический сервер HTTPS с поддержкой WASM.
3. Откройте панель в настольном Chrome. Без разрешения на карту включается деморежим. При сохранённом разрешении проверьте индикатор подключения. **По умолчанию изменения и выбор пресета сразу передаются на подключённую карту.** Для предварительного просмотра переключите «Запись» на «Вручную».
4. Для переноса сохранённых настроек нажмите **Пресеты → Импорт → Выбрать файлы**, выберите `G6-backup.json` и нажмите **Сохранить библиотеку**. Правила переноса и создания архива описаны в [документации](docs/presets.md). Перенесите приватную копию отдельно от приложения.
5. Для чтения реального устройства закройте другие панели управления G6, нажмите **Подключить G6** и выберите карту в диалоге браузера. В Linux может потребоваться [настройка прав для активной сессии](docs/linux.md). Не запускайте браузер от root.
6. В разделе **Устройство** проверьте прошивку и число полученных параметров. **Снимок JSON** сохраняет значения с устройства без редактируемого черновика. Снимок служит для диагностики. Для переноса библиотеки используйте **Пресеты → Экспорт**.

Приложение хранит библиотеку в IndexedDB конкретного адреса, порта и профиля браузера. Между профилями или компьютерами данные переносятся через экспорт. Архив может содержать локальные пути и авторские поля. Не добавляйте его в репозиторий.

## Заводские настройки Creative G6

В приложении доступны 34 кривые эквалайзера воспроизведения, 22 профиля SBX и 11 кривых микрофона из заводской поставки Sound Blaster Command 3.4.98.00 для G6. Их источник обозначен **Creative G6**. Ещё восемь пресетов предлагает SBX Web. Для запуска импорт не нужен.

В разделе **Микрофон → Голос и EQ** кривая задаёт форму эквалайзера сразу для нескольких полос. Ползунок отдельной полосы меняет только её усиление в дБ. Пресет 4 оставляет пятую полосу без изменения из-за несовпадения частоты в заводских данных.

## Запись и автоподключение

В разделе **Устройство → Управление панелью** три независимых переключателя. Все изначально включены и запоминаются в этом браузере для данного адреса.

- **Мгновенная запись** передаёт изменения переключателей, ползунков и выбранных пресетов. Во время перетаскивания используется последнее значение с интервалом от 60 мс между отправками. Каждая операция завершается повторным чтением. «Вернуть прежние» отменяет жест целиком. В ручном режиме сначала нажмите «Применить», затем проверьте изменения и подтвердите запись на G6. Импорт файлов сам по себе никогда не меняет звук.
- **Автоподключение** использует [ранее разрешённые устройства WebHID](https://developer.mozilla.org/en-US/docs/Web/API/HID/getDevices). Подключение допускается только к одной подходящей G6. Ручное отключение или переход в демо ставит автовыбор на паузу до следующего ручного подключения в этой вкладке, включая перезагрузку страницы.
- **Переподключение после Direct** даёт карте время на перезапуск USB. Приложение ожидает доступный интерфейс до 18 секунд, снова проверяет режим и считывает все параметры. Команда переключения отправляется один раз. При потере разрешения потребуется выбрать G6 заново.

В разделе «Устройство» доступен журнал последних 20 событий вкладки. Он помогает отличить подтверждение записи, повторное чтение, перезапуск HID и изменение списка системных устройств. Панель не запрашивает доступ к микрофону для работы журнала. Если звук перенаправился на HDMI, проверьте вывод по умолчанию и маршрут приложения в ОС. WebHID не управляет этими маршрутами.

## Возможности и ограничения

| Раздел | В этой версии |
| --- | --- |
| Эквалайзер | Десять полос, предусилитель, график с перетаскиванием точек, двойной щелчок для сброса одной полосы, пресеты |
| SBX и Scout | Surround, Crystalizer, Bass, Smart Volume, Dialog+, мастер SBX и Scout. В Direct обработка заблокирована |
| Воспроизведение | Наушники и линейный выход, Direct, фильтры ЦАП, S/PDIF Direct и виртуализация для линейного выхода. При переключении режима возможно переподключение USB |
| Микрофон | Усиление, подавление шума, Smart Volume, эхоподавление, восемь полос EQ и 18 наборов Voice Morph |
| Декодер и свет | Три режима динамического диапазона Dolby Digital, логотип, кольцо, статический цвет |
| Библиотека | Версии из Command и заводские оригиналы, отдельные ветки для наушников и колонок, сравнение, история конфликтующих версий и собственные профили |
| Архивное хранение | Сценарии подсветки, Eax3, компенсационные CFG и неизвестные поля Creative сохраняются в исходных файлах. Воспроизведение анимаций и применение этих эффектов не подтверждены |
| Зависит от системы | Микшер ОС, маршрутизация, источники записи, мониторинг, частота, тактирование и глобальные клавиши. Есть API и симулятор дополнения. Реальной интеграции с GNOME пока нет |

**Воспроизведение → Конфигурация каналов** показывает схемы стерео, Virtual 5.1 и Virtual 7.1. Если в импортированных настройках Command есть сохранённый режим для выбранного выхода и состояния Direct, он указан отдельно. «Проверить каналы» без звука определяет максимум для аудиовыхода браузера. Он может отличаться от G6. Для смены конфигурации используйте Command или доступные профили ОС. Подтверждённой команды WebHID для этого пока нет.

Проверка звучания отдельных каналов и записи, фирменные сервисы, обновление драйвера и прошивки пока недоступны.

## Что проверено

- В Windows на G6 с прошивкой `2.1.250903.1324` получены и сопоставлены **58 полей**. Финальный кодек получает их за 54 разных запроса. Состояние кольца читается вместе с флагами Direct.
- На стенде с Command 3.4.98.00 и драйвером 1.16.4.26 проверен перенос 159 файлов и 27 настроек. Тест сравнивает байты при экспорте после импорта в чистый браузер. Счётчики файлов и пресетов отличаются, поскольку некоторые файлы содержат группы пресетов, а другие хранят служебные данные.
- На физической карте проверены подключение и автоподключение в Chrome, ручная и мгновенная запись, логотип, изменение полосы 31 Гц, связанные переключатели EQ и SBX, Bass, Surround и переходы Direct в обе стороны. Во встроенном браузере дополнительно проверены кольцо, Scout и возврат эффектов. После испытания все 58 полей совпали с исходным снимком. Оценка качества звучания в тест не входит.
- При проверке Direct в Windows интерфейс HID оставался доступным. Фактическое исчезновение, переоткрытие и отказы при повторном обнаружении воспроизводятся на симуляторе. На Ubuntu 26.04 GNOME испытания физической карты ещё нужны. Проверку микрофонных эффектов, S/PDIF, декодера, аппаратной смены выходов и цветовых режимов на реальном оборудовании пока не завершали.

## Проверка физической карты

Сначала прочитайте карту в обеих системах и сохраните снимки с одной и той же прошивкой и в одинаковом режиме. Сравните выход, Direct, состояние SBX, EQ и отсутствующие поля. Проверьте отклик на аппаратные кнопки. Если карта перестала отвечать, прекратите проверку записи и переподключитесь.

Первое обратимое изменение лучше проверить на выключателе логотипа. Зафиксируйте исходное состояние, поменяйте один параметр и сравните показания с картой. Затем выберите **Вернуть прежние** и перечитайте состояние. В ручном режиме подтвердите обе операции. При подключении и повторном обнаружении карты запись настроек не выполняется.

Перед проверкой звука остановите воспроизведение и уменьшите громкость. Выход, Scout, Direct и S/PDIF Direct переключаются отдельно. В случае конфликта пакет останавливается. Уже подтверждённые изменения могут остаться на устройстве. До новой попытки перечитайте состояние. Для Direct после переподключения отдельно сверьте доступные форматы и тактирование ОС.

## Разработка

Нужны Node.js с поддержкой Vite 8 и npm. В репозитории уже есть собранный `public/g6.wasm`. Сборка и тесты проверены с Node.js 25.8.1.

```sh
npm ci
npm run dev
```

По умолчанию адрес разработки — [127.0.0.1:5173](http://127.0.0.1:5173/). На Windows сервер разработки может подставить сокращённую копию `%LOCALAPPDATA%/SBX-Web/G6-preview.json`, пока не импортирована другая библиотека. В готовую сборку копия не входит. Для переноса оригиналов используйте полный архив.

```sh
npm test
npm run build
npm run test:browser
python3 scripts/package.py
```

Браузерные тесты запускаются после сборки, используют установленный Chrome и временные профили. В PowerShell для дополнительной проверки местной установки Command и отдельного файла `%LOCALAPPDATA%/SBX-Web/G6-backup.json` задайте `$env:SBX_TEST_LOCAL='1'` в текущем процессе перед тестами. Для чисто автономной проверки эта переменная не нужна.

- [Как добавить свою звуковую карту](docs/adding-a-device.md) · [Инструкция для ИИ-агентов](AGENTS.md)
- [Кодек Rust и сборка WASM](protocol/README.md)
- [API управления картой v1](docs/extensions.md)
- [API системного дополнения v1](docs/system-api.md)
- [Схема библиотеки JSON](docs/sbx-library.schema.json)
- [Данные протокола и лицензия mdmix](protocol/NOTICE)

SBX Web — независимый проект. В сборке нет программных файлов Creative. Уведомления сторонних компонентов включены в `THIRD-PARTY.txt`.
