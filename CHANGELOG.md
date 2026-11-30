# Changelog

All notable changes to ACWA // DLL FORGE are documented here. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-11-30

### Added

- **New blocks** — `Read text file`, `Copy file`, `Move file`,
  `Read environment` and `Set environment`, bringing the catalogue to 30
  blocks.
- **New examples** — *File lab* and *Environment probe*.
- **Undo / redo history** — structural edits create checkpoints and rapid tying
  is coalesced into a single step. Shortcuts: `Ctrl+Z`, `Ctrl+Y`,
  `Ctrl+Shift+Z`. Toolbar buttons reflect availability.
- **Project Check** — validates the whole project and reports generator errors
  and notes without compiling (`/api/validate`).
- **Project JSON import / export** — back up, share or diff projects in Git.
- **Generated host header and `.def` file** — every build now writes a matching
  `<dll-name>.h` and `<dll-name>.def` beside the DLL.
- **Health endpoint** — `/api/health` reports version, paths, Python and
  compiler details.
- **`--version` flag** and dynamic version display in the UI.
- **Release tooling** — `tools/package_release.py`, a portable launcher and CI
  workflows.
- **Test suite** — `tests/` covering codegen, catalogue integrity and the
  end-to-end API (23 tests).

### Fixed

- **Windows extra-flag parsing** — a custom `CommandLineToArgvW`-style splitter
  now preserves backslashes and correctly handles quoted values.
- **Recursive Return-block validation** — a `Return` block inside nested
  containers of a `void` export is now rejected.
- **Build cache location** — the cache now resolves to
  `%TEMP%\ACWA-DLLForge\cache`, avoiding folders that vanished after process
  exit in some environments.
- **`__stdcall` exports** — the linker now receives `-Wl,--kill-at` so
  decorated names are exported correctly.
- **Data-root safety** — relative cache candidates are rejected.
- **Source-write and artifact error handling** — clearer failures when a build
  cannot write its output.
- **Security headers** — `X-Frame-Options`, `X-Content-Type-Options` and
  `Referrer-Policy` are sent with every response.

## [1.0.0]

- Initial block-to-DLL release: visual canvas, C++17 generator, bundled
  MinGW-w64 toolchain installer, live source preview, examples and project
  library.
