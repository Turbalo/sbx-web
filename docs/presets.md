# Moving Sound BlasterX G6 presets

English · [Русский](presets-ru.md) · [Library schema](sbx-library.schema.json)

SBX Web includes 34 Creative playback EQ curves, 22 SBX profiles, 11 microphone EQ curves and eight SBX Web examples. Import your own settings to carry over edits, saved selections or additional profiles.

## Move an existing library

1. On the source computer, select **Presets → Export → Download JSON**. Keep the file private.
2. On the target computer, choose **Presets → Import → Choose files**. Select the exported file, check the preview and click **Save library**. The archive supplies its own source labels.
3. Check headphones and speakers separately. Importing files leaves the G6 unchanged. **Selecting a preset can write to a connected card immediately.** To review changes first, switch **Write** to **Manual**.

The library lives in IndexedDB for your browser profile and the site's origin (scheme, host and port). Tabs at that origin in the same profile share the library. Other computers, profiles and origins need a separate import. Keep a backup before clearing site data. **Device → JSON snapshot** records hardware values for diagnostics. Use **Presets → Export** for a portable library including your web presets.

**Keep archives private.** Original Creative files may contain names, author fields and local paths. The archive also contains selected application settings. Base64 is reversible. Anyone with the file can read these data. Keep it outside the project, web root and public bug reports.

## Collect Sound Blaster Command settings on Windows

With the source repository and Python 3.10 or later, run this command in PowerShell from the project root. Choose a new filename for each backup. The script reads local files and verifies its output. The G6 can be disconnected.

```powershell
python scripts/collect-presets.py --output "$env:LOCALAPPDATA\SBX-Web\G6-backup.json" --preview "$env:LOCALAPPDATA\SBX-Web\G6-preview.json"
```

Transfer **G6-backup.json** privately and import it as a single file using the steps above. Keep an independent copy. Command's saved selection can differ from the card's current state.

The optional `--preview` creates a reduced file for local development. It retains preset names and values, removes paths and author details, and replaces IDs with aliases. It cannot restore the full library. The Windows Vite development server can load `%LOCALAPPDATA%\SBX-Web\G6-preview.json` on the same computer. The production build and portable ZIP omit this preview and its development endpoint.

### Multiple installations or manual imports

When several versions or folders match, pass the source explicitly.

| Argument | Source |
| --- | --- |
| `--factory` | `%ProgramData%\Creative\SBCommand\Product\G6` |
| `--local` | `%LOCALAPPDATA%\Creative\<GUID>\Product\G6` |
| `--config` | `%LOCALAPPDATA%\Creative_Technology_Ltd\Creative.SBCommand.exe_Url_*\<version>\user.config` |

For manual import, load factory and working files separately with the appropriate source. The same ID can occur in both sets. For example, the working copy of Flat may have edited values. Individual JSON files and UTF-8 `user.config` are also supported.

## What the library preserves

| Source | Contents and use |
| --- | --- |
| `Profiles/*.json` | SBX, five effects, Scout and related settings. Command output type 0 means headphones and 1 means speakers. The app converts effect levels to integer percentages for control. |
| `Presets/EQ/*.json` | PreAmp and ten gains in dB for each output. The importer matches bands by frequency, including 31 and 62 Hz. The source retains its original decimal precision. |
| `Profiles/Lighting/*.json` | RGB, speed, mode and color groups in the original file. The panel uses the first color when available. |
| `PresetConfig.json` | VoiceFX, VoiceEq and Eax3. VoiceFX requires a supported group of eight coefficients. VoiceEq uses recognized frequencies only. Eax3 is archived without enabling the effect. |
| `SpeakerEqConfigs/*.cfg` | Original compensation file bytes, preserved without execution or conversion. |
| `user.config` | Only selected G6 and common preset fields, including HP/SP selections, sync, channel masks, effect history and certain lighting settings. .NET binary fields remain strings. The collector excludes the XML itself, account details, tokens and update history. |

The archive excludes program binaries, firmware and drivers. Preserving original bytes and reproducing the effects on hardware are separate checks. The format was tested against Command 3.4.98.0. Keep originals if another version fails validation.

### Gain controls and microphone Preset 4

Both EQs use **0.1 dB** increments for manual edits. Select a frequency and click **−** or **+** for a single step. The microphone EQ provides an interactive graph and eight vertical sliders. Its labels follow the factory VoiceEq presets, at 31, 62, 125, 250, 500 Hz, 1, 2 and 4 kHz. Their correspondence to physical DSP registers is unverified.

In Command's `PresetConfig.json`, the fifth pair of Preset 4 is 5000 Hz at +4 dB. The other ten presets use 500 Hz at this position. In SoundCore 4.2, `%PUBLIC%\Documents\Creative\KsMalc\VID_041E&PID_3256_Recording.xml` lists the same eight values in order for MicEQ “Preset 04”, including +4 dB at `ParamId=6`. The XML provides parameter IDs alone.

The difference might be a typo. These sources cannot establish that +4 dB belongs to 500 Hz. The archive preserves the complete JSON file. Applying Preset 4 sends only the seven recognized bands and leaves the fifth unchanged. The XML served as a cross-check and is excluded from the archive.

## File format and merging

The version 1 JSON container has `format: "sbx-library"`, a `preview` flag, `files`, a `settings` map and a `users` list. Each source file has an `origin` (`factory` or `local`), a relative `path`, original bytes as Base64 `data` and a hexadecimal `sha256` digest for detecting corruption. Original files retain byte-order marks, line endings, unknown fields, ordering and numeric precision.

Saved selection lookup checks the chosen output and then the common selection. The working copy takes precedence over the factory copy. Lookup considers current versions only. A full library replaces preview files and their history while retaining web presets and all their revisions. A preview cannot overwrite originals.

### Conflicts and history

- **Concurrent tabs.** The panel opens the library with `openLibrary()`. Saving checks its revision in the same IndexedDB transaction. If another tab has saved a newer revision, the stale tab receives a warning and the newer version survives. Preserve any draft values you need before reloading.
- **Creative files.** Identity combines source and case-insensitive relative path. The latest import becomes current. Identical bytes produce no duplicate. Any byte change, including whitespace or an unknown field, retains the entire earlier file with its original path and digest. Earlier presets receive distinct IDs and a label with a SHA-256 prefix. Matching factory and working filenames coexist.
- **Web presets.** Identity is the preset ID. A change to its name, kind or either output keeps both versions. Reordering parameter keys produces no duplicate. Only web presets can be deleted. Deleting a current preset promotes its latest saved revision if available.
- **Restore.** `restoreVersion(library, id)` in `src/library/index.ts` takes a historical ID from `listPresets`. It validates the data again, promotes the selected revision and moves the previous current version into history. Restoring an entry from `PresetConfig.json` restores the **whole file**, including adjacent presets. Persist the returned library with `saveLibrary`. Restoring a version leaves the Creative files and G6 untouched.

Exports may include `history`. Each entry in `history.files` uses the same format as `files`. A `history.users` entry contains `preset` and `sha256`. The web preset digest covers the UTF-8 encoding of `JSON.stringify([id, name, kind, headphones, speakers])`, with each output represented as an array of key/value pairs sorted by key. A revision requires a current entry. Version 1 archives without history remain valid.

See the [JSON schema](sbx-library.schema.json). Each original file is limited to 4 MiB. Including history, the library accepts up to 4,096 files, 32 MiB of original data and 4,096 web presets. The importer checks paths, digests, model, structure and value ranges before saving. A damaged import leaves the current library intact.

## Verify from the source repository

```powershell
npm test -- src/library
```

The optional Windows integration test collects a fresh archive in a temporary directory, compares bytes and SHA-256 digests, checks references to selected profiles and reimports the result. It requires a local Command installation. It writes no personal files to the project.

```powershell
$env:SBX_TEST_LOCAL = '1'
try { npm test -- src/library }
finally { Remove-Item Env:SBX_TEST_LOCAL }
```

For the separate browser round trip, run `npm run build` and then `npm run test:browser` with `SBX_TEST_LOCAL=1` and a private `%LOCALAPPDATA%\SBX-Web\G6-backup.json`. The reference installation of Command 3.4.98.00 with driver 1.16.4.26 yielded 159 files and 27 settings. Counts vary by installation. One file may hold many presets or only metadata.
