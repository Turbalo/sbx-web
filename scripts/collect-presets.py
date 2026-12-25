"""Offline G6 backup. Only preset data and explicitly allowed XML fields are read."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import xml.etree.ElementTree as ET

PRODUCT = "Creative.Platform.Storage.ProductSettings.G6"
GLOBAL = "Creative.Platform.Storage.UserSettings.UserSettings"
SELECTIONS = {
    "SelectedProfile", "HPSelectedProfileId", "SPSelectedProfileId",
    "SelectedEQPreset", "HPSelectedPresetId", "SPSelectedPresetId",
}
ALLOWED = {
    PRODUCT: SELECTIONS | {
        "LastAEStates", "DefaultProfile", "SelectedHpEq", "SelectedSpeakerType",
        "IsUnSynSPHPProfile", "IsUnSynSPHPEQPreset", "SelectedSpeakerChannelMask",
        "SelectedHeadphoneChannelMask", "SelectedDirectSpeakerChannelMask",
        "SelectedDirectHeadphoneChannelMask", "HpLastSelectedAudioFormat",
        "SpLastSelectedAudioFormat", "IsHotKeyEnabled", "HotKeys",
        "LastEchoCancellationEnabled", "LastSmartVolumeEnabled", "LastNoiseReductionEnabled",
        "LastMicEqEnabled", "LastVoiceFocusEnabled",
        *(f"EQSlot{i}SelectedPresetId" for i in range(4)),
    },
    GLOBAL: {"LightingPresetId", "LightingSubPresetId", "LightingEnabled", "CustomPresets", "SelectedEQPreset"},
}
FOLDERS = {"Profiles": ".json", "Presets/EQ": ".json", "Profiles/Lighting": ".json", "SpeakerEqConfigs": ".cfg"}
LIMIT = 4 * 1024 * 1024


def read(path):
    if path.lstat().st_size > LIMIT or not path.is_file() or path.is_symlink():
        raise ValueError(f"Необычный файл либо размер больше 4 МиБ: {path.name}")
    with path.open("rb") as f:
        data = f.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("Файл больше 4 МиБ")
    return data


def settings_from(path):
    # No .NET object deserialization. Reject DTDs before the XML parser sees them.
    xml = read(path).decode("utf-8-sig")
    if re.search(r"<!DOCTYPE|<!ENTITY", xml, re.I):
        raise ValueError("Внешние определения в user.config запрещены")
    settings = {}
    for group in ET.fromstring(xml).findall("./userSettings/*"):
        for item in group.findall("setting"):
            name = item.get("name")
            if name not in ALLOWED.get(group.tag, set()):
                continue
            value = item.find("value")
            if value is None or len(value) or item.get("serializeAs") not in ("String", "Binary"):
                raise ValueError(f"Неизвестный формат поля {name}")
            key = ("global." if group.tag == GLOBAL else "") + name
            if key in settings:
                raise ValueError(f"Повтор поля {key}")
            settings[key] = value.text or ""
    return settings


def discover(roots, option):
    found = list(roots)
    if len(found) != 1:
        raise ValueError(f"Найдено источников: {len(found)}. Укажите {option} явно.")
    return found[0]


def source_files(root):
    root = root.resolve(strict=True)
    for folder, suffix in FOLDERS.items():
        directory = root / folder
        if not directory.exists():
            continue
        if directory.resolve() != directory:
            raise ValueError(f"Ссылка на каталог {folder} не поддерживается")
        for path in sorted(directory.iterdir()):
            if path.suffix.lower() == suffix:
                yield path
    if (root / "PresetConfig.json").exists():
        yield root / "PresetConfig.json"


def entry(origin, path, data):
    return {"origin": origin, "path": path, "data": base64.b64encode(data).decode("ascii"),
            "sha256": hashlib.sha256(data).hexdigest()}


def collect(factory, local, config):
    files = []
    size = 0
    for origin, root in (("factory", factory), ("local", local)):
        root = root.resolve(strict=True)
        count = len(files)
        for path in source_files(root):
            data = read(path)
            size += len(data)
            if len(files) >= 4096 or size > 32 * 1024 * 1024:
                raise ValueError("Слишком большая коллекция")
            if path.suffix.lower() == ".json":
                obj = json.loads(data.decode("utf-8-sig"))
                if not isinstance(obj, dict) or obj.get("Product") not in ("", "G6", None):
                    raise ValueError(f"Неизвестный формат: {path.name}")
                if path.name != "PresetConfig.json" and not isinstance(obj.get("Settings"), list):
                    raise ValueError(f"Отсутствуют настройки: {path.name}")
            files.append(entry(origin, path.relative_to(root).as_posix(), data))
        if count == len(files):
            raise ValueError(f"Нет профилей в {origin}")
    return {"format": "sbx-library", "version": 1, "preview": False, "files": files,
            "settings": settings_from(config), "users": []}


def clean_name(name):
    text = str(name or "").strip()
    username = os.environ.get("USERNAME")
    if username:
        text = re.sub(re.escape(username), "…", text, flags=re.I)
    if re.search(r"[/\\:@\x00-\x1f]", text):
        return "G6"
    return text[:160]


def clean_values(x):
    """Keep numbers, booleans and explicitly recognised string values in Settings."""
    if isinstance(x, str):
        if x in ("dB", "db", "Headphone", "Speaker") or re.fullmatch(r"#[0-9A-Fa-f]{6,8}", x):
            return x
        return None
    if isinstance(x, dict):
        return {k: clean_values(v) for k, v in x.items() if re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", k)}
    if isinstance(x, list):
        return [clean_values(v) for v in x]
    return x


def alias(identifier):
    return hashlib.sha256(str(identifier).encode("utf-8")).hexdigest()[:24]


def preview(backup):
    files = []
    for f in backup["files"]:
        name = f["path"]
        if not name.endswith(".json"):
            continue
        obj = json.loads(base64.b64decode(f["data"]).decode("utf-8-sig"))
        if name == "PresetConfig.json":
            out = {}
            for key in ("VoiceFx", "VoiceEq", "Eax3"):
                rows = obj.get(key, {}).get("Presets", [])
                out[key] = {"Presets": [{"Id": clean_name(p["Id"]), "Settings": clean_values(p["Settings"])}
                                        for p in rows]}
        else:
            out = {"Id": alias(obj["Id"]), "Name": clean_name(obj.get("Name") or obj["Id"]),
                   "Settings": clean_values(obj["Settings"]), "Product": "G6"}
            for key in ("Type", "Order", "SubId"):
                if isinstance(obj.get(key), int):
                    out[key] = obj[key]
            name = name.rsplit("/", 1)[0] + "/" + alias(name) + ".json"
        files.append(entry(f["origin"], name, json.dumps(out, ensure_ascii=False).encode("utf-8")))
    selectors = {k: alias(v) for k, v in backup["settings"].items() if k in SELECTIONS and v}
    return {**backup, "preview": True, "files": files, "settings": selectors}


def write_new(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    with path.open("xb") as out:
        if os.name != "nt":
            os.fchmod(out.fileno(), stat.S_IRUSR | stat.S_IWUSR)
        out.write(content)
    if path.read_bytes() != content:
        raise OSError("Ошибка проверки записи")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="New private backup file")
    parser.add_argument("--preview", type=Path, help="New preview file, without paths and user.config binaries")
    parser.add_argument("--factory", type=Path, help="ProgramData Product/G6 directory")
    parser.add_argument("--local", type=Path, help="LocalAppData Product/G6 directory")
    parser.add_argument("--config", type=Path, help="Sound Blaster Command user.config")
    args = parser.parse_args()
    if args.output.exists() or (args.preview and (args.preview.exists() or args.output.resolve() == args.preview.resolve())):
        raise ValueError("Выберите новые имена файлов. Существующие резервные копии не заменяются.")
    app = Path(os.environ.get("LOCALAPPDATA", "."))
    factory = args.factory or Path(os.environ["PROGRAMDATA"]) / "Creative/SBCommand/Product/G6"
    local = args.local or discover(app.glob("Creative/*/Product/G6"), "--local")
    config = args.config or discover(app.glob("Creative_Technology_Ltd/Creative.SBCommand.exe_Url_*/*/user.config"), "--config")
    for target in (args.output, args.preview):
        if target and any(target.resolve().is_relative_to(folder.resolve()) for folder in (factory, local, config.parent)):
            raise ValueError("Сохраняйте архив за пределами каталогов Command")
    backup = collect(factory, local, config)
    write_new(args.output, backup)
    if args.preview:
        write_new(args.preview, preview(backup))
    print(f"OK: {len(backup['files'])} files, {len(backup['settings'])} settings")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, ET.ParseError) as exc:
        sys.exit(str(exc))
