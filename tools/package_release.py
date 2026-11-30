#!/usr/bin/env python3
"""Build a portable source release of ACWA // DLL FORGE.

Creates ``dist/DLLForge-<version>-source.zip`` containing everything needed to
run the app from source, plus a ``.sha256`` checksum file.

Usage:
    python tools/package_release.py [--version X.Y.Z] [--out DIR]
"""
from __future__ import annotations

import argparse
import hashlib
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

INCLUDE_FILES = [
    "app.py",
    "forge_codegen.py",
    "forge_meta.py",
    "README.md",
    "CHANGELOG.md",
    "LICENSE",
    "requirements.txt",
    "DLLForge.bat",
    ".gitignore",
]
INCLUDE_DIRS = ["ui", "tests", "tools", "docs"]
EXCLUDE_DIR_NAMES = {"__pycache__", "downloads", "w64devkit", ".git"}
EXCLUDE_SUFFIXES = {".pyc", ".pyo"}


def read_version() -> str:
    text = (ROOT / "app.py").read_text(encoding="utf-8")
    match = re.search(r'^VERSION\s*=\s*"([^"]+)"', text, re.MULTILINE)
    if not match:
        raise SystemExit("Could not find VERSION in app.py")
    return match.group(1)


def iter_payload():
    for name in INCLUDE_FILES:
        path = ROOT / name
        if path.is_file():
            yield path, name
    for dirname in INCLUDE_DIRS:
        base = ROOT / dirname
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if not path.is_file():
                continue
            rel_parts = path.relative_to(ROOT).parts
            if any(part in EXCLUDE_DIR_NAMES for part in rel_parts):
                continue
            if path.suffix.lower() in EXCLUDE_SUFFIXES:
                continue
            # Skip the asset downloader's bulky installer if it is present.
            if path.name.lower().endswith(".7z.exe"):
                continue
            yield path, "/".join(rel_parts)


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description="Package a DLL FORGE release.")
    parser.add_argument("--version", default="", help="override the version")
    parser.add_argument("--out", default="", help="output directory (default: dist)")
    options = parser.parse_args()

    version = options.version.strip() or read_version()
    out_dir = Path(options.out) if options.out else ROOT / "dist"
    out_dir.mkdir(parents=True, exist_ok=True)

    archive = out_dir / f"DLLForge-{version}-source.zip"
    files = list(iter_payload())
    if not files:
        raise SystemExit("No files found to package.")

    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
        for path, arcname in files:
            bundle.write(path, arcname=f"DLLForge-{version}/{arcname}")

    checksum = sha256_of(archive)
    checksum_file = archive.with_suffix(archive.suffix + ".sha256")
    checksum_file.write_text(f"{checksum}  {archive.name}\n", encoding="utf-8")

    size_kb = archive.stat().st_size / 1024
    print(f"Packaged {len(files)} files")
    print(f"  archive : {archive}  ({size_kb:.1f} KiB)")
    print(f"  sha256  : {checksum}")
    print(f"  checksum: {checksum_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
