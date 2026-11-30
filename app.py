#!/usr/bin/env python3
"""ACWA // DLL FORGE - local backend, compiler driver and window launcher."""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import uuid
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from forge_codegen import GenError, Generator, def_source, header_source
from forge_meta import BLOCK_MAP, BLOCKS, CATEGORIES, EXAMPLES

APP_NAME = "ACWA // DLL FORGE"
VERSION = "1.2.0"
WATCHDOG_SECONDS = 300
ROOT = Path(__file__).resolve().parent
UI_DIR = ROOT / "ui"
BUILD_DIR = ROOT / "build"
PROJECTS_DIR = ROOT / "projects"
TOOLS_DIR = ROOT / "tools"
LOGS_DIR = ROOT / "logs"
PORT_FILE = ROOT / "forge-port.txt"


def _data_root() -> Path:
    candidates = []
    local = str(os.environ.get("LOCALAPPDATA", "") or "").strip()
    if local:
        candidates.append(Path(local) / "ACWA" / "DLLForge")
    candidates += [
        Path("C:/ProgramData/ACWA/DLLForge"),
        Path("C:/ACWA/DLLForge"),
    ]
    for candidate in candidates:
        if not candidate.is_absolute() or not str(candidate).isascii():
            continue
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            return candidate
        except OSError:
            continue
    return ROOT / ".data"


DATA_ROOT = _data_root()
CACHE_ROOT = DATA_ROOT / "cache"
DOWNLOAD_DIR = DATA_ROOT / "downloads"
COMPILER_HOME = DATA_ROOT / "w64devkit"
BUNDLED_GPP = COMPILER_HOME / "bin" / "g++.exe"
LEGACY_COMPILER_HOME = TOOLS_DIR / "w64devkit"
LEGACY_GPP = LEGACY_COMPILER_HOME / "bin" / "g++.exe"
W64DEVKIT_URL = (
    "https://github.com/skeeto/w64devkit/releases/download/v2.11.0/"
    "w64devkit-x64-2.11.0.7z.exe"
)
CREATE_NO_WINDOW = 0x08000000
LAST_PING = time.time()
SERVER = None
_PORT = 8765
_COMPILER_CACHE: dict[str, dict] = {}
_INSTALL_STATE = {
    "status": "idle",
    "progress": 0,
    "message": "Compiler installer is idle.",
    "path": "",
}
_INSTALL_LOCK = threading.Lock()


def log(message: str) -> None:
    try:
        LOGS_DIR.mkdir(parents=True, exist_ok=True)
        with open(LOGS_DIR / "forge.log", "a", encoding="utf-8") as handle:
            handle.write(time.strftime("[%Y-%m-%d %H:%M:%S] ") + message.strip() + "\n")
    except Exception:
        pass


def ensure_dirs() -> None:
    for folder in (BUILD_DIR, PROJECTS_DIR, TOOLS_DIR, DATA_ROOT, CACHE_ROOT,
                   DOWNLOAD_DIR, LOGS_DIR, UI_DIR):
        folder.mkdir(parents=True, exist_ok=True)
    migrate_legacy_compiler()


def migrate_legacy_compiler() -> None:
    if BUNDLED_GPP.exists() or not LEGACY_GPP.exists() or COMPILER_HOME.exists():
        return
    try:
        shutil.move(str(LEGACY_COMPILER_HOME), str(COMPILER_HOME))
        log("COMPILER migrated to " + str(COMPILER_HOME))
    except OSError as exc:
        try:
            shutil.copytree(LEGACY_COMPILER_HOME, COMPILER_HOME, dirs_exist_ok=True)
            shutil.rmtree(LEGACY_COMPILER_HOME, ignore_errors=True)
            log("COMPILER copied to " + str(COMPILER_HOME))
        except OSError:
            log("COMPILER migration failed: " + str(exc))


def run_hidden(args, **kwargs):
    kwargs.setdefault("creationflags", CREATE_NO_WINDOW)
    return subprocess.run(args, **kwargs)


def detect_compiler(preferred: str = "") -> dict:
    candidates: list[tuple[str, str, bool]] = []
    preferred = str(preferred or "").strip().strip('"')
    if preferred:
        path = Path(os.path.expandvars(os.path.expanduser(preferred)))
        if path.is_file():
            candidates.append((str(path), "Custom GCC", False))
    if BUNDLED_GPP.exists():
        candidates.append((str(BUNDLED_GPP), "MinGW-w64 (bundled)", True))
    for name in ("g++", "clang++"):
        found = shutil.which(name)
        if found and all(found.lower() != c[0].lower() for c in candidates):
            candidates.append((found, name, False))
    for path, label, bundled in candidates:
        try:
            stat = Path(path).stat()
            cache_key = f"{path}|{stat.st_mtime_ns}|{stat.st_size}"
        except OSError:
            cache_key = path
        cached = _COMPILER_CACHE.get(cache_key)
        if cached:
            return dict(cached)
        try:
            result = run_hidden(
                [path, "--version"], capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=15,
            )
            if result.returncode != 0:
                continue
            first = (result.stdout or "").splitlines()[0].strip() if result.stdout else label
            info = {
                "found": True,
                "name": label,
                "path": path,
                "version": first,
                "bundled": bundled,
            }
            _COMPILER_CACHE[cache_key] = info
            return dict(info)
        except (OSError, subprocess.SubprocessError):
            continue
    return {"found": False, "name": "No compiler", "path": "", "version": "", "bundled": False}


def safe_stem(value, fallback: str = "my_library") -> str:
    text = str(value or "").strip()
    if text.lower().endswith(".dll"):
        text = text[:-4]
    text = re.sub(r"[^A-Za-z0-9._-]+", "_", text).strip("._-")
    return text[:80] or fallback


def split_extra_flags(value) -> list[str]:
    """Split compiler flags with Windows command-line quoting rules.

    ``shlex.split`` defaults to POSIX rules, where ``-IC:\\tools`` becomes
    ``-IC:tools`` and quoted values keep their quotes. Compiler flags on
    Windows must keep backslashes, so this follows the same rules as
    ``CommandLineToArgvW`` for double quotes and also accepts single quotes.
    """
    text = str(value or "")
    tokens: list[str] = []
    index = 0
    length = len(text)
    while index < length:
        while index < length and text[index].isspace():
            index += 1
        if index >= length:
            break
        token: list[str] = []
        quote = ""
        while index < length:
            char = text[index]
            if quote == "'":
                if char == "'":
                    quote = ""
                else:
                    token.append(char)
                index += 1
                continue
            if char == '"':
                quote = "" if quote == '"' else '"'
                index += 1
                continue
            if quote == '"':
                if char == "\\":
                    end = index
                    while end < length and text[end] == "\\":
                        end += 1
                    count = end - index
                    if end < length and text[end] == '"':
                        token.append("\\" * (count // 2))
                        if count % 2:
                            token.append('"')
                            end += 1
                        else:
                            quote = ""
                            end += 1
                        index = end
                        continue
                    token.append("\\" * count)
                    index = end
                    continue
                token.append(char)
                index += 1
                continue
            if char == "'":
                quote = "'"
                index += 1
                continue
            if char.isspace():
                break
            token.append(char)
            index += 1
        if quote:
            raise ValueError("Invalid extra compiler flags: unterminated quote.")
        if token:
            tokens.append("".join(token))
    return tokens


def resolve_output_dir(project: dict, stem: str) -> Path:
    settings = project.get("settings") or {}
    raw = str(settings.get("outputDir", "") or "").strip().strip('"')
    if not raw:
        return BUILD_DIR / stem
    expanded = os.path.expandvars(os.path.expanduser(raw))
    target = Path(expanded)
    if not target.is_absolute():
        target = ROOT / target
    return target


def build_cache_dir(stem: str) -> Path:
    """MinGW's linker dislikes non-ASCII paths, so compile from an ASCII cache."""
    candidates = [
        Path(os.environ.get("TEMP", "C:/Temp")) / "ACWA-DLLForge" / "cache",
        CACHE_ROOT,
        Path("C:/ProgramData/ACWA/DLLForge/cache"),
    ]
    for root in candidates:
        try:
            if not str(root).isascii():
                continue
            folder = root / stem
            folder.mkdir(parents=True, exist_ok=True)
            return folder
        except OSError:
            continue
    folder = BUILD_DIR / "cache" / stem
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def build_project(project: dict) -> dict:
    generated = Generator(project).generate()
    code = generated["code"]
    settings = project.get("settings") or {}
    stem = safe_stem(project.get("dllName"))
    source_dir = BUILD_DIR / stem
    source_path = source_dir / (stem + ".cpp")
    work_dir = build_cache_dir(stem)
    work_source = work_dir / (stem + ".cpp")
    work_dll = work_dir / (stem + ".dll")
    try:
        source_dir.mkdir(parents=True, exist_ok=True)
        source_path.write_text(code, encoding="utf-8")
        work_source.write_text(code, encoding="utf-8")
    except OSError as exc:
        return {
            "ok": False, "error": "Cannot write the generated source: " + str(exc),
            "code": code, "log": "", "warnings": generated["warnings"],
            "exports": generated["exports"], "functionCount": generated["functionCount"],
            "blockCount": generated["blockCount"], "sourcePath": str(source_path),
            "compiler": detect_compiler(settings.get("compilerPath", "")),
        }
    try:
        work_dll.unlink()
    except OSError:
        pass

    compiler = detect_compiler(settings.get("compilerPath", ""))
    if not compiler["found"]:
        return {
            "ok": False,
            "error": "No C++ compiler found. Install the bundled MinGW-w64 toolchain and try again.",
            "code": code, "log": "", "needCompiler": True,
            "warnings": generated["warnings"], "exports": generated["exports"],
            "functionCount": generated["functionCount"], "blockCount": generated["blockCount"],
            "sourcePath": str(source_path), "compiler": compiler,
        }

    try:
        output_dir = resolve_output_dir(project, stem)
        output_dir.mkdir(parents=True, exist_ok=True)
        if not output_dir.is_dir():
            raise OSError("The output path is not a folder.")
        dll_path = output_dir / (stem + ".dll")
    except OSError as exc:
        return {
            "ok": False, "error": "Cannot use the output folder: " + str(exc),
            "code": code, "log": "", "warnings": generated["warnings"],
            "exports": generated["exports"], "functionCount": generated["functionCount"],
            "blockCount": generated["blockCount"], "sourcePath": str(source_path),
            "compiler": compiler,
        }

    command = [
        compiler["path"], "-std=c++17", "-shared", "-O2", "-Wall",
        "-finput-charset=UTF-8", "-fexec-charset=UTF-8",
        "-static-libgcc", "-static-libstdc++",
        str(work_source), "-o", str(work_dll),
    ]
    for lib in generated["libs"]:
        command.append("-l" + lib)
    if any(export.get("cc") == "__stdcall" for export in generated["exports"]):
        command.append("-Wl,--kill-at")
    extra = str(settings.get("extraFlags", "") or "").strip()
    if extra:
        try:
            command.extend(split_extra_flags(extra))
        except ValueError as exc:
            return {
                "ok": False, "error": str(exc),
                "code": code, "log": "", "warnings": generated["warnings"],
                "exports": generated["exports"], "sourcePath": str(source_path),
                "compiler": compiler,
            }

    env = os.environ.copy()
    compiler_bin = str(Path(compiler["path"]).parent)
    env["PATH"] = compiler_bin + os.pathsep + env.get("PATH", "")
    env["LC_ALL"] = "C"
    env["LANG"] = "C"
    pretty = subprocess.list2cmdline(command)
    log("BUILD " + pretty)
    started = time.time()
    try:
        result = run_hidden(
            command, cwd=str(work_dir), env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=180,
        )
    except subprocess.TimeoutExpired:
        return {
            "ok": False, "error": "The compiler timed out after 180 seconds.",
            "code": code, "log": "$ " + pretty, "warnings": generated["warnings"],
            "exports": generated["exports"], "compiler": compiler,
            "sourcePath": str(source_path),
        }
    except OSError as exc:
        return {
            "ok": False, "error": "Could not start the compiler: " + str(exc),
            "code": code, "log": "$ " + pretty, "warnings": generated["warnings"],
            "exports": generated["exports"], "compiler": compiler,
            "sourcePath": str(source_path),
        }

    duration_ms = int((time.time() - started) * 1000)
    output = ((result.stdout or "") + (result.stderr or "")).strip()
    log_text = "$ " + pretty + "\n" + (output or "(no compiler output)")
    compiled = result.returncode == 0 and work_dll.exists()
    if compiled:
        try:
            shutil.copy2(work_dll, dll_path)
        except OSError as exc:
            log_text += ("\n\n[forge] Compiled, but the DLL could not be copied to its destination. "
                         "Close the program that is using it and build again.")
            log("COPY FAIL " + str(dll_path) + " :: " + str(exc))
            return {
                "ok": False,
                "error": "Compiled, but the destination DLL is locked or unwritable: " + str(exc),
                "code": code, "log": log_text, "warnings": generated["warnings"],
                "exports": generated["exports"], "functionCount": generated["functionCount"],
                "blockCount": generated["blockCount"], "sourcePath": str(source_path),
                "workDllPath": str(work_dll), "compiler": compiler,
            }
        size = dll_path.stat().st_size
        header_path = output_dir / (stem + ".h")
        def_path = output_dir / (stem + ".def")
        try:
            header_path.write_text(header_source(generated, stem), encoding="utf-8")
            def_path.write_text(def_source(generated, stem), encoding="utf-8")
            log_text += ("\n\n[forge] Wrote " + header_path.name + " and " +
                         def_path.name + " for the host program.")
        except OSError as exc:
            log_text += "\n\n[forge] The DLL built, but the header/.def files could not be written: " + str(exc)
            log("ARTIFACT FAIL " + str(header_path) + " :: " + str(exc))
            header_path = None
            def_path = None
        log_text += f"\n\n[forge] Built {dll_path.name} ({size:,} bytes) in {duration_ms} ms."
        log("OK " + str(dll_path))
        return {
            "ok": True, "code": code, "log": log_text, "warnings": generated["warnings"],
            "exports": generated["exports"], "functionCount": generated["functionCount"],
            "blockCount": generated["blockCount"], "libs": generated["libs"],
            "sourcePath": str(source_path), "dllPath": str(dll_path),
            "headerPath": str(header_path) if header_path else "",
            "defPath": str(def_path) if def_path else "",
            "outputDir": str(output_dir), "sizeBytes": size, "durationMs": duration_ms,
            "compiler": compiler,
        }
    log_text += "\n\n[forge] Build failed. Review the compiler output above."
    log("FAIL build " + stem)
    return {
        "ok": False, "error": "Compilation failed.", "code": code, "log": log_text,
        "warnings": generated["warnings"], "exports": generated["exports"],
        "functionCount": generated["functionCount"], "blockCount": generated["blockCount"],
        "sourcePath": str(source_path), "compiler": compiler,
    }


def preview_project(project: dict) -> dict:
    generated = Generator(project).generate()
    return {
        "ok": True,
        "code": generated["code"],
        "libs": generated["libs"],
        "warnings": generated["warnings"],
        "exports": generated["exports"],
        "functionCount": generated["functionCount"],
        "blockCount": generated["blockCount"],
    }


def validate_project(project: dict) -> dict:
    try:
        generated = Generator(project).generate()
    except GenError as exc:
        return {
            "ok": True, "valid": False, "error": str(exc), "problems": [str(exc)],
            "warnings": [], "exports": [], "functionCount": 0, "blockCount": 0,
        }
    problems = list(generated["warnings"])
    return {
        "ok": True,
        "valid": True,
        "error": "",
        "problems": problems,
        "warnings": generated["warnings"],
        "exports": generated["exports"],
        "libs": generated["libs"],
        "functionCount": generated["functionCount"],
        "blockCount": generated["blockCount"],
    }


def list_projects() -> list[dict]:
    items = []
    for path in PROJECTS_DIR.glob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                continue
            functions = data.get("functions") if isinstance(data.get("functions"), list) else []
            blocks = sum(count for count in (_count_blocks(fn.get("stack", [])) for fn in functions if isinstance(fn, dict)))
            startup = data.get("startup") or {}
            blocks += _count_blocks(startup.get("stack", [])) if isinstance(startup, dict) else 0
            items.append({
                "file": path.name,
                "name": data.get("name") or path.stem,
                "dllName": data.get("dllName") or path.stem,
                "functions": len(functions),
                "blocks": blocks,
                "updated": int(path.stat().st_mtime * 1000),
            })
        except Exception:
            continue
    items.sort(key=lambda item: item["updated"], reverse=True)
    return items


def _count_blocks(nodes) -> int:
    if not isinstance(nodes, list):
        return 0
    total = 0
    for node in nodes:
        if isinstance(node, dict):
            total += 1 + _count_blocks(node.get("body", []))
    return total


def save_project(project: dict) -> dict:
    if not isinstance(project, dict) or not project:
        raise ValueError("Project data is missing.")
    stem = safe_stem(project.get("dllName") or project.get("name"), "project")
    path = PROJECTS_DIR / (stem + ".json")
    path.write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"file": path.name, "path": str(path), "name": project.get("name", ""),
            "updated": int(path.stat().st_mtime * 1000)}


def project_file(file_name: str) -> Path:
    name = Path(str(file_name or "")).name
    if not name.lower().endswith(".json"):
        raise ValueError("Not a project file.")
    path = (PROJECTS_DIR / name).resolve()
    if path.parent != PROJECTS_DIR.resolve():
        raise ValueError("Project path is outside the projects folder.")
    if not path.exists():
        raise FileNotFoundError("Project file not found.")
    return path


def open_target(target: str) -> None:
    path = Path(str(target or "")).expanduser()
    if not path.exists():
        raise FileNotFoundError("That path does not exist.")
    if path.is_file():
        subprocess.Popen(["explorer.exe", "/select,", str(path)])
    else:
        os.startfile(str(path))  # type: ignore[attr-defined]


def _install_snapshot() -> dict:
    snapshot = dict(_INSTALL_STATE)
    snapshot["compiler"] = detect_compiler()
    return snapshot


def install_compiler_worker() -> None:
    try:
        if detect_compiler()["found"]:
            _INSTALL_STATE.update(status="done", progress=100,
                                  message="The bundled compiler is ready.", path=str(BUNDLED_GPP))
            return
        DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)
        dest = DOWNLOAD_DIR / "w64devkit-setup.7z.exe"
        _INSTALL_STATE.update(status="downloading", progress=1,
                              message="Downloading w64devkit (about 66 MB)...", path="")
        request = urllib.request.Request(W64DEVKIT_URL, headers={"User-Agent": "ACWA-DLL-Forge/1.0"})
        with urllib.request.urlopen(request, timeout=60) as response:
            total = int(response.headers.get("Content-Length") or 0)
            downloaded = 0
            with open(dest, "wb") as handle:
                while True:
                    chunk = response.read(262144)
                    if not chunk:
                        break
                    handle.write(chunk)
                    downloaded += len(chunk)
                    if total:
                        _INSTALL_STATE["progress"] = min(90, max(1, int(downloaded * 90 / total)))
                        _INSTALL_STATE["message"] = (
                            f"Downloading w64devkit... {downloaded / 1048576:.1f} / "
                            f"{total / 1048576:.1f} MB"
                        )
        _INSTALL_STATE.update(status="extracting", progress=92,
                              message="Extracting the MinGW-w64 toolchain...")
        extracted = run_hidden(
            [str(dest), "-y", "-o."], cwd=str(DATA_ROOT), capture_output=True,
            text=True, encoding="utf-8", errors="replace", timeout=300,
        )
        if not BUNDLED_GPP.exists():
            detail = ((extracted.stdout or "") + (extracted.stderr or "")).strip()
            raise RuntimeError("Extraction finished without g++.exe. " + detail[:400])
        try:
            dest.unlink()
        except OSError:
            pass
        _COMPILER_CACHE.clear()
        _INSTALL_STATE.update(status="done", progress=100,
                              message="MinGW-w64 is ready. You can build now.",
                              path=str(BUNDLED_GPP))
        log("COMPILER installed " + str(BUNDLED_GPP))
    except Exception as exc:
        _INSTALL_STATE.update(status="error", progress=0,
                              message="Compiler install failed: " + str(exc)[:500])
        log("COMPILER install failed: " + traceback.format_exc())


def start_compiler_install() -> dict:
    if detect_compiler()["found"]:
        _INSTALL_STATE.update(status="done", progress=100,
                              message="A C++ compiler is already available.",
                              path=detect_compiler()["path"])
        return _install_snapshot()
    if not _INSTALL_LOCK.acquire(blocking=False):
        return _install_snapshot()
    try:
        _INSTALL_STATE.update(status="downloading", progress=0,
                              message="Starting the compiler download...", path="")
        thread = threading.Thread(target=_install_worker_locked, daemon=True)
        thread.start()
    except Exception:
        _INSTALL_LOCK.release()
        raise
    return _install_snapshot()


def _install_worker_locked() -> None:
    try:
        install_compiler_worker()
    finally:
        _INSTALL_LOCK.release()


def find_browser() -> str:
    candidates = [
        Path(os.environ.get("PROGRAMFILES", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("PROGRAMFILES", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("PROGRAMFILES", "")) / "BraveSoftware/Brave-Browser/Application/brave.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "BraveSoftware/Brave-Browser/Application/brave.exe",
    ]
    for path in candidates:
        if path.is_file():
            return str(path)
    for name in ("chrome", "msedge", "brave"):
        found = shutil.which(name)
        if found:
            return found
    return ""


def open_window(url: str, width: int = 1540, height: int = 980) -> bool:
    browser = find_browser()
    if not browser:
        webbrowser.open(url)
        return False
    profile = ROOT / ".forge-profile"
    profile.mkdir(exist_ok=True)
    args = [
        browser,
        "--app=" + url,
        "--user-data-dir=" + str(profile),
        f"--window-size={width},{height}",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-session-crashed-bubble",
        "--hide-crash-restore-bubble",
    ]
    try:
        subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except OSError:
        webbrowser.open(url)
        return False


def existing_instance() -> int | None:
    try:
        port = int(PORT_FILE.read_text(encoding="utf-8").strip())
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=1.2) as response:
            data = json.loads(response.read().decode("utf-8"))
        if data.get("app") == APP_NAME:
            return port
    except Exception:
        pass
    return None


class ForgeHandler(SimpleHTTPRequestHandler):
    server_version = "DLLForge/" + VERSION

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(UI_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass

    def read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 8 * 1024 * 1024:
            raise ValueError("Request is too large.")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def send_json(self, payload: dict, status: int = 200) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        global LAST_PING
        path = urlparse(self.path).path
        try:
            if path == "/api/ping":
                LAST_PING = time.time()
                compiler = detect_compiler()
                self.send_json({"ok": True, "app": APP_NAME, "version": VERSION,
                                "compiler": compiler["found"], "pid": os.getpid()})
                return
            if path == "/api/health":
                compiler = detect_compiler()
                self.send_json({
                    "ok": True, "app": APP_NAME, "version": VERSION,
                    "pid": os.getpid(), "compiler": compiler,
                    "python": sys.version.split()[0],
                    "dataRoot": str(DATA_ROOT),
                })
                return
            if path in ("/", "/index.html"):
                LAST_PING = time.time()
            if path == "/api/meta":
                compiler = detect_compiler()
                self.send_json({
                    "ok": True, "app": APP_NAME, "version": VERSION,
                    "categories": CATEGORIES, "blocks": BLOCKS,
                    "examples": EXAMPLES, "defaultExample": "installer",
                    "compiler": compiler,
                    "install": _install_snapshot(),
                    "arch": "x64", "standard": "C++17",
                    "site": "https://www.acwa.pl",
                })
                return
            if path == "/api/compiler":
                self.send_json({"ok": True, "compiler": detect_compiler()})
                return
            if path == "/api/install-status":
                self.send_json({"ok": True, "install": _install_snapshot()})
                return
            if path == "/api/projects":
                self.send_json({"ok": True, "projects": list_projects()})
                return
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            self.handle_error(exc)

    def do_POST(self):
        global LAST_PING
        LAST_PING = time.time()
        path = urlparse(self.path).path
        origin = self.headers.get("Origin", "")
        if origin and not re.match(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$", origin, re.I):
            self.send_json({"ok": False, "error": "Cross-origin requests are not allowed."}, 403)
            return
        try:
            body = self.read_json()
            if path == "/api/preview":
                project = body.get("project")
                if not isinstance(project, dict):
                    raise ValueError("No project was supplied.")
                self.send_json(preview_project(project))
                return
            if path == "/api/validate":
                project = body.get("project")
                if not isinstance(project, dict):
                    raise ValueError("No project was supplied.")
                self.send_json(validate_project(project))
                return
            if path == "/api/build":
                project = body.get("project")
                if not isinstance(project, dict):
                    raise ValueError("No project was supplied.")
                self.send_json(build_project(project))
                return
            if path == "/api/compiler":
                self.send_json({"ok": True, "compiler": detect_compiler(body.get("path", ""))})
                return
            if path == "/api/install-compiler":
                self.send_json({"ok": True, "install": start_compiler_install()})
                return
            if path == "/api/projects/save":
                self.send_json({"ok": True, "project": save_project(body.get("project"))})
                return
            if path == "/api/projects/open":
                file_path = project_file(body.get("file", ""))
                self.send_json({"ok": True, "project": json.loads(file_path.read_text(encoding="utf-8")),
                                "file": file_path.name})
                return
            if path == "/api/projects/delete":
                file_path = project_file(body.get("file", ""))
                file_path.unlink()
                self.send_json({"ok": True})
                return
            if path == "/api/open":
                open_target(body.get("path", ""))
                self.send_json({"ok": True})
                return
            if path == "/api/quit":
                self.send_json({"ok": True})
                threading.Thread(target=self._later_shutdown, daemon=True).start()
                return
            self.send_json({"ok": False, "error": "Unknown API endpoint."}, 404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            self.handle_error(exc)

    def _later_shutdown(self):
        time.sleep(0.6)
        if self.server:
            self.server.shutdown()

    def handle_error(self, exc: Exception) -> None:
        if isinstance(exc, (GenError, ValueError, FileNotFoundError)):
            message = str(exc)
        else:
            message = "Server error: " + str(exc)
            log("API ERROR " + traceback.format_exc())
        try:
            self.send_json({"ok": False, "error": message}, 400)
        except Exception:
            pass


def watchdog() -> None:
    while True:
        time.sleep(10)
        if time.time() - LAST_PING > WATCHDOG_SECONDS:
            log("Watchdog shutdown (no UI heartbeat).")
            if SERVER:
                SERVER.shutdown()
            return


def main() -> int:
    global SERVER, _PORT, LAST_PING
    parser = argparse.ArgumentParser(description="ACWA DLL Forge")
    parser.add_argument("--version", action="version", version=APP_NAME + " " + VERSION)
    parser.add_argument("--no-window", action="store_true", help="do not open the app window")
    parser.add_argument("--port", type=int, default=0, help="preferred local port")
    options = parser.parse_args()

    ensure_dirs()
    if not options.no_window:
        existing = existing_instance()
        if existing:
            open_window(f"http://127.0.0.1:{existing}/")
            return 0

    start_port = options.port or 8765
    httpd = None
    for offset in range(40):
        port = start_port + offset
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), ForgeHandler)
            _PORT = port
            break
        except OSError:
            continue
    if httpd is None:
        raise RuntimeError("Could not find a free local port for DLL Forge.")
    SERVER = httpd
    try:
        PORT_FILE.write_text(str(_PORT), encoding="utf-8")
    except OSError:
        pass
    LAST_PING = time.time()
    threading.Thread(target=watchdog, daemon=True).start()
    log(f"SERVER started on http://127.0.0.1:{_PORT}")
    if not options.no_window:
        open_window(f"http://127.0.0.1:{_PORT}/")
    try:
        httpd.serve_forever(poll_interval=0.4)
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        try:
            if PORT_FILE.exists() and PORT_FILE.read_text(encoding="utf-8").strip() == str(_PORT):
                PORT_FILE.unlink()
        except OSError:
            pass
        log("SERVER stopped")
    return 0


def fatal(message: str) -> None:
    log("FATAL " + message)
    try:
        ctypes.windll.user32.MessageBoxW(None, message, APP_NAME, 0x10)
    except Exception:
        pass


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        detail = traceback.format_exc()
        fatal(
            "ACWA DLL Forge could not start.\n\n"
            + detail[-1200:]
            + "\n\nDetails were written to logs\\forge.log."
        )
        raise SystemExit(1)
