# ACWA // DLL FORGE

![ACWA // DLL FORGE](docs/screenshot.png)

**Turn a Scratch-style block canvas into a real Windows x64 DLL.**

ACWA // DLL FORGE is a local desktop app that lets you compose native Windows
DLLs from drag-and-drop blocks instead of writing boilerplate C++. Pick an
export, drop in blocks for message boxes, ShellExecute calls, registry writes,
file operations, loops and conditions — then build a genuine C++17 DLL with the
bundled MinGW-w64 toolchain. No cloud, no account, no telemetry.

> **Version 1.2.0** · Windows 10/11 x64 · Python 3.10+ · MIT licensed

---

## Highlights

- **Standalone Executable & Installer** — released as `DLLForge-1.2.0-setup.exe` for instant deployment without Python.
- **Theme Customization** — switch between Crimson, Minimal (light), and Minimal Black themes from the new Settings modal.
- **Accessibility** — toggle reduced motion in settings to disable transitions and animated pulses.
- **30 visual blocks** across Execution, Windows, Files & Web, Registry, Flow
  and Advanced categories.
- **Real native output** — generates C++17 and compiles a Windows x64 DLL with
  GCC 16.2 + static libgcc/libstdc++ (no MinGW runtime DLLs required).
- **Generated header + `.def`** — every build writes a matching `.h` and `.def`
  file beside the DLL so host projects can link or load it.
- **Live C++ preview** — read the exact source before you build.
- **Project Check** — validate the whole project for generator errors and notes
  without compiling.
- **Undo / redo history** — structural edits and coalesced typing, with the
  usual keyboard shortcuts.
- **Project JSON import / export** — back up, share or diff projects in Git.
- **Bundled compiler installer** — one click downloads and extracts
  [w64devkit](https://github.com/skeeto/w64devkit); no admin rights or PATH
  changes.
- **Settings modal** — configure appearance (themes) and accessibility (motion).
- **Offline-first UI** — fonts and assets ship with the app; nothing phones home.

---

## Quick start

### Install and run via executable

1. Download **`DLLForge-1.2.0-setup.exe`** from the [Releases](https://github.com/Futuxe/dllforge/releases) page.
2. Place the executable anywhere on your system (e.g. `C:\Tools\DLLForge.exe`).
3. Run the executable. It starts the local server and opens the desktop workspace in a dedicated native window automatically.

### Run from source

```bat
git clone https://github.com/futuxe/DLLForge.git
cd DLLForge
python app.py
```

`app.py` starts a local server on `127.0.0.1` and opens the app in a dedicated
Chromium/Edge window (or your default browser if neither is found).

No third-party Python packages are required — the backend is standard library
only.

### Install the compiler

On first launch the title bar shows the toolchain status. Click it and choose
**Install compiler**. DLL FORGE downloads w64devkit and extracts it to:

```
%LOCALAPPDATA%\ACWA\DLLForge\w64devkit
```

Already have a compatible `g++`? Point the app at it from the toolchain dialog
instead.

### Build your first DLL

1. Pick an example from the grid, or open **Blank project**.
2. Add blocks to an export body.
3. Press **Check** to validate, then **Build DLL** (`Ctrl+B`).
4. Grab the DLL, header and `.def` from `build\<dll-name>\`.

---

## The five-step flow

1. **Exports** — a function host programs can call. Set its name, return type,
   parameters and calling convention (`__cdecl` by default, `__stdcall`
   supported).
2. **Blocks** — drag blocks into an export body. `If`, `Repeat` and `While`
   hold their own nested stacks.
3. **Check** — generate C++ without compiling and catch generator errors early.
4. **Build** — write C++ to `build\`, invoke `g++`, and emit a matching header
   and `.def` file.
5. **Load** — include the header, use `ctypes`, P/Invoke or any native loader.

---

## Block catalogue

| Category | Blocks |
| --- | --- |
| **Execution** | ShellExecute, Open URL, Open file/folder, Run program, Run as admin, PowerShell, Command prompt |
| **Windows** | Message box, Sleep, Beep |
| **Files & Web** | Download file, Write text file, Read text file, Copy file, Move file, Create folder, Delete file, Set working folder |
| **Registry** | Write registry, Read registry |
| **Flow** | If, Repeat, While, New text variable, Set text variable, Return |
| **Advanced** | Custom C++, Comment |
| **Environment** | Read environment, Set environment |

Text fields support `{name}` tokens that expand to C++ parameters or local
variables. Write `{{` and `}}` for literal braces, and `%TEMP%`-style
environment variables are expanded when the DLL runs.

---

## Generated code

Exports are emitted as `extern "C" __declspec(dllexport)`. The optional startup
section runs inside `DllMain` on `DLL_PROCESS_ATTACH`.

Build output layout:

```
build\<dll-name>\
├── <dll-name>.cpp        generated source
├── <dll-name>.dll        compiled library
├── <dll-name>.h          generated host header
└── <dll-name>.def        export definition file
```

The build command uses:

```
-std=c++17 -shared -O2 -Wall -static-libgcc -static-libstdc++
```

Extra flags are split with Windows backslash rules, so paths such as
`-IC:\libs` survive intact.

### Load it from Python

```python
import ctypes

dll = ctypes.CDLL(r"C:\path\to\hello_acwa.dll")
dll.ShowHello()                       # void export

dll.Add.argtypes = [ctypes.c_int, ctypes.c_int]
dll.Add.restype = ctypes.c_int
print(dll.Add(20, 22))                # 42
```

### Load it from C#

```csharp
using System.Runtime.InteropServices;

[DllImport(@"C:\path\to\hello_acwa.dll",
    CallingConvention = CallingConvention.Cdecl)]
static extern void ShowHello();

ShowHello();
```

Match the calling convention you picked in the export header. Exports default
to `__cdecl`; choose `__stdcall` and declare `CallingConvention.StdCall` on the
host side.

---

## Examples

The app ships with ready-to-run examples:

| Example | What it shows |
| --- | --- |
| **ACWA Installer** | Nested `If`, silent PowerShell and a native yes/no prompt |
| **Hello DLL** | The smallest possible `void` export |
| **Open ACWA** | One-block ShellExecute URL launcher |
| **Registry marker** | Write, read and display an `HKCU` value |
| **File lab** | Create, copy and read a text file |
| **Environment probe** | Read `USERNAME` / `COMPUTERNAME`, set a process variable |
| **Blank project** | Empty export to start from |

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+S` | Save project |
| `Ctrl+B` | Build DLL |
| `Ctrl+O` | Open project library |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` / `Ctrl+Shift+Z` | Redo |
| `F1` | Documentation |
| `Esc` | Close dialog |
| `Del` | Remove selected block |

---

## Architecture

```
DLLForge/
├── app.py              local HTTP server, compiler driver, window launcher
├── forge_codegen.py    block → C++ generator, header/def emitters
├── forge_meta.py       block catalogue, examples, metadata
├── ui/                 offline HTML/CSS/JS front end
│   ├── index.html
│   ├── theme.css
│   ├── workspace.css
│   ├── panels.css
│   ├── core.js         state, history, actions, API client
│   ├── editor.js       canvas rendering and mutations
│   ├── modals.js       dialogs, docs, compiler installer UI
│   └── source.js       source preview and startup
├── tests/              unittest suite (codegen, meta, API)
├── tools/              asset fetcher and release packaging
└── .github/workflows/  CI and release automation
```

The front end talks to the backend over a small local JSON API:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/meta` | Block catalogue, examples, compiler + install status |
| `GET /api/health` | Version, paths, Python and compiler details |
| `GET /api/projects` | List saved projects |
| `POST /api/preview` | Generate C++ without compiling |
| `POST /api/validate` | Run project checks |
| `POST /api/build` | Compile the DLL and emit header/def |
| `POST /api/projects/save` | Save a project |
| `POST /api/projects/open` | Open a saved project |
| `POST /api/compiler` | Detect or switch compiler |
| `POST /api/install-compiler` | Start the w64devkit download |
| `POST /api/open` | Reveal a file/folder in Explorer |
| `POST /api/quit` | Stop the local server |

Requests are restricted to same-origin loopback traffic and protected with
`X-Frame-Options`, `X-Content-Type-Options` and `Referrer-Policy` headers.

---

## Development

```bat
python -m unittest discover -s tests -v
```

The suite covers generator validation, all seven examples, header/def output,
Windows argument splitting and the end-to-end build/validate/preview API.

Run the server without opening a window:

```bat
python app.py --no-window --port 8765
```

Other flags:

```bat
python app.py --version
python app.py --help
```

### Packaging a release

```bat
python tools/package_release.py
```

This produces a portable zip in `dist/` containing the app sources, UI assets,
tests and launcher, plus a `.sha256` checksum file.

---

## Security notes

DLL code runs with the privileges of the host process. A DLL loaded by an
administrator can do anything that administrator can do.

- Builds are unsigned, freshly compiled binaries. Windows Smart App Control or
  application-control policies may block them. Allow the file only if you trust
  its contents.
- Review blocks that start processes, download files or touch the registry
  before loading the DLL into another program.
- Prefer per-user actions, keep UAC prompts explicit, and never download code
  you have not inspected.

---

## License

MIT © 2026 futuxe / rjewi. See [LICENSE](LICENSE).
