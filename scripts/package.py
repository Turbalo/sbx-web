#!/usr/bin/env python3
"""Package a prebuilt dist directory. Never read the local Creative profile folders."""

import argparse
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
REQUIRED = {"index.html", "g6.svg", "g6.wasm", "mark.svg", "_headers"}
ASSET = re.compile(r"assets/[\w.-]+-[\w-]{8}\.(?:css|js|woff2)")
NOTICE = re.compile(r"(?:licen[sc]es?/)?(?:[\w.-]*licen[sc]e|[\w.-]*notice|copying|attribution|third[-_]party)[\w.-]*", re.I)


def collect():
    if not DIST.is_dir() or DIST.resolve() != DIST:
        raise SystemExit("Сначала выполните npm run build.")
    files = {
        "start.py": ROOT / "scripts/start.py",
        "README.md": ROOT / "docs/portable.md",
        "README-ru.md": ROOT / "docs/portable-ru.md",
        "docs/linux.md": ROOT / "docs/linux.md",
        "docs/linux-ru.md": ROOT / "docs/linux-ru.md",
        "docs/presets.md": ROOT / "docs/presets.md",
        "docs/presets-ru.md": ROOT / "docs/presets-ru.md",
        "docs/sbx-library.schema.json": ROOT / "docs/sbx-library.schema.json",
    }
    names = set()
    for path in sorted(DIST.rglob("*")):
        if path.resolve() != path:
            raise SystemExit("Ссылки в dist не поддерживаются.")
        if not path.is_file():
            continue
        name = path.relative_to(DIST).as_posix()
        notice = NOTICE.fullmatch(name) and path.suffix.lower() in ("", ".txt", ".md")
        if not (name in REQUIRED or ASSET.fullmatch(name) or notice):
            raise SystemExit(f"Посторонний файл в dist: {name}. Проверьте содержимое сборки.")
        names.add(name)
        files["web/" + name] = path
    if not REQUIRED <= names or not all(any(n.endswith(ext) for n in names) for ext in (".js", ".css")):
        raise SystemExit("Сборка неполная. Выполните npm run build.")
    if "THIRD-PARTY.txt" not in names:
        raise SystemExit("Добавьте сведения о лицензиях в dist/THIRD-PARTY.txt перед упаковкой.")
    for path in files.values():
        if not path.is_file() or path.resolve() != path:
            raise SystemExit(f"Отсутствует обязательный файл {path.name}")
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "artifacts")
    args = parser.parse_args()
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit("Ожидалась числовая версия x.y.z")
    name = "SBX-Web-" + version
    files = collect()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    output = args.output_dir / (name + ".zip")
    with tempfile.TemporaryDirectory(dir=args.output_dir) as temp:
        work = Path(temp) / output.name
        with ZipFile(work, "w") as archive:
            for member, path in sorted(files.items()):
                info = ZipInfo(name + "/" + member)  # fixed timestamp, no source paths
                info.create_system = 3
                info.external_attr = (0o100755 if member == "start.py" else 0o100644) << 16
                payload = path.read_bytes()
                if member in ("README.md", "README-ru.md"):
                    # Both portable guides move to the ZIP root. Resolve their sibling links there.
                    for target, source in files.items():
                        if source.parent == ROOT / "docs":
                            payload = payload.replace(f"]({source.name})".encode(), f"]({target})".encode())
                archive.writestr(info, payload, compress_type=ZIP_DEFLATED, compresslevel=9)
        with ZipFile(work) as archive:
            if archive.testzip() is not None or len(archive.namelist()) != len(files):
                raise SystemExit("Не удалось проверить ZIP")
        work.replace(output)
    print(f"{output} ({len(files)} files, {output.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
