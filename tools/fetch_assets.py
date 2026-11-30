"""One-off helper: download the UI fonts and favicon for offline use."""
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "ui" / "fonts"
FONTS.mkdir(parents=True, exist_ok=True)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def fetch_face(css: str, starts: str, out: Path) -> None:
    faces = re.findall(r"@font-face\s*\{(.*?)\}", css, re.S)
    for body in faces:
        if "unicode-range" not in body or starts not in body:
            continue
        m = re.search(r"url\((https://[^)]+\.woff2)\)", body)
        if not m:
            continue
        data = get(m.group(1))
        out.write_bytes(data)
        print(f"{out.name}: {len(data)} bytes")
        return
    raise SystemExit(f"no face matching {starts} for {out.name}")


mont = get(
    "https://fonts.googleapis.com/css2?family=Montserrat:wght@300..900&display=swap"
).decode("utf-8")
fetch_face(mont, "U+0000-00FF", FONTS / "montserrat-latin.woff2")
fetch_face(mont, "U+0100-02BA", FONTS / "montserrat-latin-ext.woff2")

mono = get(
    "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&display=swap"
).decode("utf-8")
fetch_face(mono, "U+0000-00FF", FONTS / "jetbrains-mono-latin.woff2")
fetch_face(mono, "U+0100-02BA", FONTS / "jetbrains-mono-latin-ext.woff2")

for name, url in {
    "favicon.png": "https://www.acwa.pl/assets/favicon-96x96.png",
    "favicon.svg": "https://www.acwa.pl/assets/favicon.svg",
}.items():
    try:
        (ROOT / "ui" / name).write_bytes(get(url))
        print(f"{name}: ok")
    except Exception as exc:  # noqa: BLE001
        print(f"{name}: skipped ({exc})")
