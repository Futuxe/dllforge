"""Block catalogue and starter projects for ACWA // DLL FORGE."""
from __future__ import annotations

import uuid


def opt(value: str, label: str) -> dict:
    return {"value": value, "label": label}


SHOW_OPTS = [
    opt("SW_HIDE", "hidden"),
    opt("SW_SHOWNORMAL", "normal"),
    opt("SW_SHOWMINIMIZED", "minimized"),
    opt("SW_SHOWMAXIMIZED", "maximized"),
]
SHOW_TWO = [opt("SW_HIDE", "hidden"), opt("SW_SHOWNORMAL", "normal")]

CATEGORIES = [
    {
        "id": "execution",
        "label": "Execution",
        "color": "#ff154c",
        "glyph": ">_",
        "desc": "Launch apps, URLs, scripts and commands",
    },
    {
        "id": "windows",
        "label": "Windows",
        "color": "#d92b52",
        "glyph": "[]",
        "desc": "Dialogs, timing and system feedback",
    },
    {
        "id": "files",
        "label": "Files & Web",
        "color": "#b03a56",
        "glyph": "/",
        "desc": "Download, write and manage files",
    },
    {
        "id": "registry",
        "label": "Registry",
        "color": "#8f2d45",
        "glyph": "{}",
        "desc": "Read and write registry values",
    },
    {
        "id": "flow",
        "label": "Flow",
        "color": "#ff6b86",
        "glyph": "?",
        "desc": "Conditions, loops, variables and returns",
    },
    {
        "id": "advanced",
        "label": "Advanced",
        "color": "#6c5b61",
        "glyph": "</>",
        "desc": "Raw C++ escape hatches",
    },
]


def F(
    key: str,
    label: str,
    default: str = "",
    kind: str = "text",
    options: list | None = None,
    placeholder: str = "",
    env: bool = False,
    wide: bool = False,
    raw: bool = False,
    rows: int = 0,
    hint: str = "",
) -> dict:
    field = {"key": key, "label": label, "type": kind, "default": default}
    if options:
        field["options"] = options
    if placeholder:
        field["placeholder"] = placeholder
    if env:
        field["env"] = True
    if wide:
        field["wide"] = True
    if raw:
        field["raw"] = True
    if rows:
        field["rows"] = rows
    if hint:
        field["hint"] = hint
    return field


def B(
    key: str,
    label: str,
    glyph: str,
    cat: str,
    desc: str,
    fields: list,
    container: bool = False,
) -> dict:
    block = {
        "key": key,
        "label": label,
        "glyph": glyph,
        "cat": cat,
        "desc": desc,
        "fields": fields,
    }
    if container:
        block["container"] = True
    return block


BLOCKS = [
    B(
        "shell_execute",
        "ShellExecute",
        "↗",
        "execution",
        "Open a file, folder or URL with ShellExecuteW",
        [
            F("verb", "verb", "open", "select",
              [opt("open", "open"), opt("runas", "run as admin"),
               opt("print", "print"), opt("edit", "edit"), opt("explore", "explore")]),
            F("target", "target", "https://www.acwa.pl", placeholder="file, folder or URL", env=True, wide=True),
            F("params", "params", "", placeholder="arguments"),
            F("dir", "folder", "", placeholder="working folder", env=True),
            F("show", "window", "SW_SHOWNORMAL", "select", SHOW_OPTS),
        ],
    ),
    B(
        "open_url", "Open URL", "◈", "execution",
        "Open a website in the default browser",
        [
            F("url", "url", "https://www.acwa.pl", placeholder="https://...", env=True, wide=True),
            F("show", "window", "SW_SHOWNORMAL", "select", SHOW_OPTS),
        ],
    ),
    B(
        "open_path", "Open file / folder", "▸", "execution",
        "Ask Windows to open a file, folder or document",
        [F("path", "path", "%USERPROFILE%", placeholder="%TEMP% or C:\\path", env=True, wide=True)],
    ),
    B(
        "run_program", "Run program", "▶", "execution",
        "Start an executable with optional arguments",
        [
            F("program", "program", "notepad.exe", placeholder="app.exe", env=True, wide=True),
            F("args", "arguments", "", placeholder="optional", wide=True),
            F("show", "window", "SW_SHOWNORMAL", "select", SHOW_OPTS),
        ],
    ),
    B(
        "run_elevated", "Run as admin", "▲", "execution",
        "Launch a program through the UAC prompt",
        [
            F("program", "program", "cmd.exe", placeholder="app.exe", env=True, wide=True),
            F("args", "arguments", "/k echo hello", placeholder="optional", wide=True),
        ],
    ),
    B(
        "powershell", "PowerShell", "$>", "execution",
        "Run a PowerShell command, hidden by default",
        [
            F("command", "command", "Get-Date | Out-File -Append $env:TEMP\\forge.txt",
              placeholder="PowerShell command", kind="textarea", wide=True, rows=3),
            F("show", "window", "SW_HIDE", "select", SHOW_TWO),
        ],
    ),
    B(
        "cmd", "Command prompt", "C:\\>", "execution",
        "Run a cmd.exe command line",
        [
            F("command", "command", "echo hello from DLL Forge", placeholder="cmd command",
              kind="textarea", wide=True, rows=2),
            F("show", "window", "SW_HIDE", "select", SHOW_OPTS),
        ],
    ),
    B(
        "message_box", "Message box", "!", "windows",
        "Show a native Windows message box",
        [
            F("text", "text", "Hello from your DLL!", placeholder="message", kind="textarea", wide=True, rows=2),
            F("title", "title", "ACWA DLL Forge"),
            F("icon", "icon", "MB_ICONINFORMATION", "select",
              [opt("MB_ICONINFORMATION", "info"), opt("MB_ICONWARNING", "warning"),
               opt("MB_ICONERROR", "error"), opt("MB_ICONQUESTION", "question"),
               opt("0", "none")]),
            F("buttons", "buttons", "MB_OK", "select",
              [opt("MB_OK", "OK"), opt("MB_OKCANCEL", "OK / cancel"),
               opt("MB_YESNO", "yes / no"), opt("MB_RETRYCANCEL", "retry / cancel")]),
            F("store", "store result in", "", placeholder="optional variable", hint="Creates an int variable with the IDYES / IDOK result"),
        ],
    ),
    B(
        "sleep", "Sleep", "z", "windows",
        "Pause the current thread",
        [F("ms", "milliseconds", "1000", placeholder="1000", raw=True)],
    ),
    B(
        "beep", "Beep", "♪", "windows",
        "Play a tone through the system speaker",
        [
            F("freq", "frequency", "800", placeholder="800"),
            F("dur", "duration ms", "200", placeholder="200"),
        ],
    ),
    B(
        "env_read", "Read environment", "env", "windows",
        "Read an environment variable into a new text variable",
        [
            F("name", "variable", "USERPROFILE", placeholder="USERPROFILE",
              hint="The variable name without percent signs"),
            F("var", "store in", "envValue", placeholder="variable name",
              hint="Must be a C++ identifier"),
        ],
    ),
    B(
        "env_write", "Set environment", "env", "windows",
        "Set an environment variable for this process and its child processes",
        [
            F("name", "variable", "FORGE_READY", placeholder="VARIABLE_NAME"),
            F("value", "value", "1", placeholder="value", wide=True),
        ],
    ),
    B(
        "download_file", "Download file", "⇣", "files",
        "Download a URL to a local path with URLDownloadToFileW",
        [
            F("url", "url", "https://www.acwa.pl", placeholder="https://...", env=True, wide=True),
            F("path", "save to", "%TEMP%\\acwa-download.bin", placeholder="%TEMP%\\file.bin", env=True, wide=True),
        ],
    ),
    B(
        "write_file", "Write text file", "▤", "files",
        "Write text to a file, overwriting or appending",
        [
            F("path", "path", "%TEMP%\\acwa\\note.txt", placeholder="%TEMP%\\note.txt", env=True, wide=True),
            F("mode", "mode", "append", "select", [opt("append", "append"), opt("overwrite", "overwrite")]),
            F("text", "text", "Hello from DLL Forge", placeholder="file contents", kind="textarea", wide=True, rows=3),
        ],
    ),
    B(
        "read_file", "Read text file", "▥", "files",
        "Read a UTF-8 text file into a new text variable",
        [
            F("path", "path", "%TEMP%\\acwa\\note.txt", placeholder="%TEMP%\\note.txt", env=True, wide=True),
            F("var", "store in", "fileText", placeholder="variable name",
              hint="Creates a std::string with the file contents (up to 8 MB)"),
        ],
    ),
    B(
        "copy_file", "Copy file", "⧉", "files",
        "Copy a file, replacing the destination when it exists",
        [
            F("from", "from", "%TEMP%\\source.bin", placeholder="source file", env=True, wide=True),
            F("to", "to", "%TEMP%\\copy.bin", placeholder="destination file", env=True, wide=True),
        ],
    ),
    B(
        "move_file", "Move file", "↦", "files",
        "Move or rename a file, replacing the destination when it exists",
        [
            F("from", "from", "%TEMP%\\source.bin", placeholder="source file", env=True, wide=True),
            F("to", "to", "%TEMP%\\moved.bin", placeholder="destination file", env=True, wide=True),
        ],
    ),
    B(
        "create_folder", "Create folder", "+", "files",
        "Create a directory if it does not exist",
        [F("path", "path", "%TEMP%\\acwa", placeholder="%TEMP%\\folder", env=True, wide=True)],
    ),
    B(
        "delete_file", "Delete file", "×", "files",
        "Delete a file",
        [F("path", "path", "%TEMP%\\acwa-download.bin", placeholder="%TEMP%\\file", env=True, wide=True)],
    ),
    B(
        "set_cwd", "Set working folder", "…", "files",
        "Change the current directory of the host process",
        [F("path", "path", "%TEMP%", placeholder="%TEMP%", env=True, wide=True)],
    ),
    B(
        "registry_write", "Write registry", "{}", "registry",
        "Create a string value under a registry key",
        [
            F("root", "root", "HKEY_CURRENT_USER", "select",
              [opt("HKEY_CURRENT_USER", "HKCU"), opt("HKEY_LOCAL_MACHINE", "HKLM"),
               opt("HKEY_CLASSES_ROOT", "HKCR")]),
            F("key", "key", "Software\\ACWA", placeholder="Software\\ACWA", wide=True),
            F("name", "value name", "Installed", placeholder="value name"),
            F("value", "value", "1", placeholder="string value", wide=True),
        ],
    ),
    B(
        "registry_read", "Read registry", "{}", "registry",
        "Read a string value into a new text variable",
        [
            F("root", "root", "HKEY_CURRENT_USER", "select",
              [opt("HKEY_CURRENT_USER", "HKCU"), opt("HKEY_LOCAL_MACHINE", "HKLM"),
               opt("HKEY_CLASSES_ROOT", "HKCR")]),
            F("key", "key", "Software\\ACWA", placeholder="Software\\ACWA", wide=True),
            F("name", "value name", "Installed", placeholder="value name"),
            F("var", "store in", "stamp", placeholder="variable name", hint="Must be a C++ identifier"),
        ],
    ),
    B(
        "if", "If", "?", "flow",
        "Run the blocks below only when a C++ condition is true",
        [F("condition", "condition", "1", placeholder="e.g. choice == IDYES", raw=True, wide=True,
           hint="Raw C++ expression")],
        container=True,
    ),
    B(
        "repeat", "Repeat", "↻", "flow",
        "Run the blocks below a set number of times",
        [F("times", "times", "3", placeholder="3 or count", raw=True,
           hint="Integer or C++ expression")],
        container=True,
    ),
    B(
        "while", "While", "∞", "flow",
        "Repeat while a C++ condition stays true",
        [F("condition", "condition", "1", placeholder="e.g. attempts < 3", raw=True, wide=True,
           hint="Raw C++ expression")],
        container=True,
    ),
    B(
        "declare_var", "New text variable", "var", "flow",
        "Declare a std::string variable",
        [
            F("name", "name", "result", placeholder="variable name", hint="Must be a C++ identifier"),
            F("value", "value", "hello", placeholder="text, supports {param}", wide=True),
        ],
    ),
    B(
        "set_var", "Set text variable", "=", "flow",
        "Assign a new value to an existing std::string variable",
        [
            F("name", "name", "result", placeholder="variable name"),
            F("value", "value", "", placeholder="text, supports {param}", wide=True),
        ],
    ),
    B(
        "return", "Return", "⏎", "flow",
        "Return a value from the exported function",
        [F("value", "value", "0", placeholder="0", raw=True, hint="Raw C++ expression")],
    ),
    B(
        "custom", "Custom C++", "</>", "advanced",
        "Inject raw C++ statements into the function",
        [F("code", "code", "// your code here", placeholder="std::string x = \"y\";", kind="textarea",
           raw=True, wide=True, rows=4)],
    ),
    B(
        "comment", "Comment", "//", "advanced",
        "Leave a note in the generated source",
        [F("text", "text", "note", placeholder="comment", wide=True)],
    ),
]

BLOCK_MAP = {block["key"]: block for block in BLOCKS}


def make_node(type_key: str, body: list | None = None, **fields) -> dict:
    block = BLOCK_MAP[type_key]
    values = {field["key"]: field.get("default", "") for field in block["fields"]}
    values.update(fields)
    node = {"id": "n_" + uuid.uuid4().hex[:10], "type": type_key, "f": values}
    if block.get("container"):
        node["body"] = body or []
    return node


def make_function(
    name: str = "Export1",
    return_type: str = "int",
    params: str = "",
    stack: list | None = None,
    return_value: str = "0",
) -> dict:
    return {
        "id": "fn_" + uuid.uuid4().hex[:10],
        "name": name,
        "returnType": return_type,
        "params": params,
        "cc": "__cdecl",
        "returnValue": return_value,
        "stack": stack or [],
    }


def make_project(name: str, dll_name: str, description: str, functions: list,
                 startup: bool = False) -> dict:
    return {
        "version": 1,
        "name": name,
        "dllName": dll_name,
        "description": description,
        "functions": functions,
        "startup": {"enabled": startup, "stack": []},
        "settings": {
            "outputDir": "",
            "compilerPath": "",
            "extraFlags": "",
            "openAfterBuild": False,
        },
    }


def _installer() -> dict:
    install_cmd = (
        "winget install --id Microsoft.VisualStudioCode -e --silent "
        "--accept-package-agreements --accept-source-agreements; "
        "winget install --id Python.Python.3.13 -e --silent "
        "--accept-package-agreements --accept-source-agreements; "
        "winget install --id Git.Git -e --silent "
        "--accept-package-agreements --accept-source-agreements"
    )
    ask = make_node(
        "message_box",
        text="Install Python, Git and VS Code with winget?\n\nThe package manager runs silently in the background.",
        title="ACWA Setup",
        icon="MB_ICONQUESTION",
        buttons="MB_YESNO",
        store="choice",
    )
    install = make_node("powershell", command=install_cmd, show="SW_HIDE")
    done = make_node(
        "message_box",
        text="Setup finished. Open a new terminal and run: python --version",
        title="ACWA Setup",
        icon="MB_ICONINFORMATION",
        buttons="MB_OK",
    )
    gate = make_node("if", condition="choice == IDYES", body=[install, done])
    fn = make_function("Install", "int", "", [ask, gate, make_node("return", value="0")])
    return make_project(
        "ACWA Installer",
        "acwa_setup",
        "A silent winget bootstrapper inspired by the ACWA tool on acwa.pl.",
        [fn],
    )


def _hello() -> dict:
    fn = make_function(
        "ShowHello",
        "void",
        "",
        [make_node("message_box", text="Hello from ACWA DLL Forge!", title="Hello DLL",
                   icon="MB_ICONINFORMATION")],
        "",
    )
    return make_project("Hello DLL", "hello_acwa", "The smallest possible exported DLL.", [fn])


def _open_site() -> dict:
    fn = make_function(
        "OpenSite",
        "int",
        "",
        [
            make_node("comment", text="Opens the ACWA portfolio in the default browser"),
            make_node("shell_execute", verb="open", target="https://www.acwa.pl",
                      params="", dir="", show="SW_SHOWNORMAL"),
            make_node("return", value="0"),
        ],
    )
    return make_project("Open ACWA", "open_acwa", "A one-block URL launcher.", [fn])


def _registry() -> dict:
    fn = make_function(
        "MarkInstalled",
        "int",
        "",
        [
            make_node("registry_write", root="HKEY_CURRENT_USER", key="Software\\ACWA",
                      name="Installer", value="1"),
            make_node("registry_read", root="HKEY_CURRENT_USER", key="Software\\ACWA",
                      name="Installer", var="stamp"),
            make_node("message_box", text="Registry now says: {stamp}", title="ACWA marker",
                      icon="MB_ICONINFORMATION"),
            make_node("return", value="0"),
        ],
    )
    return make_project(
        "Registry marker",
        "acwa_marker",
        "Writes a marker to HKCU, reads it back and shows it in a dialog.",
        [fn],
    )


def _file_lab() -> dict:
    folder = "%TEMP%\\acwa-forge"
    report = folder + "\\report.txt"
    fn = make_function(
        "MakeReport",
        "int",
        "",
        [
            make_node("create_folder", path=folder),
            make_node(
                "write_file",
                path=report,
                mode="overwrite",
                text="ACWA DLL Forge file lab\r\nWritten by MakeReport.",
            ),
            make_node("copy_file", **{"from": report, "to": folder + "\\report-copy.txt"}),
            make_node("read_file", path=folder + "\\report-copy.txt", var="reportText"),
            make_node(
                "message_box",
                text="Copied and re-read the report:\r\n\r\n{reportText}",
                title="File lab",
                icon="MB_ICONINFORMATION",
            ),
            make_node("return", value="0"),
        ],
    )
    return make_project(
        "File lab",
        "file_lab",
        "Creates, copies and reads a text file in the temp folder.",
        [fn],
    )


def _environment() -> dict:
    fn = make_function(
        "ShowEnvironment",
        "int",
        "",
        [
            make_node("env_read", name="USERNAME", var="userName"),
            make_node("env_read", name="COMPUTERNAME", var="computerName"),
            make_node(
                "message_box",
                text="Hello {userName}!\r\nThis DLL is running on {computerName}.",
                title="Environment reader",
                icon="MB_ICONINFORMATION",
            ),
            make_node("env_write", name="ACWA_DLL_FORGE", value="hello"),
            make_node("return", value="0"),
        ],
    )
    return make_project(
        "Environment probe",
        "env_probe",
        "Reads USERNAME and COMPUTERNAME, then sets a process variable.",
        [fn],
    )


def _blank() -> dict:
    return make_project(
        "Untitled forge", "my_library", "A fresh DLL project.",
        [make_function("Export1", "int", "", [])],
    )


EXAMPLES = [
    {"id": "installer", "name": "ACWA Installer", "tag": "WINGET",
     "description": "Nested if, silent PowerShell and a native yes/no prompt.",
     "project": _installer()},
    {"id": "hello", "name": "Hello DLL", "tag": "VOID",
     "description": "A void export that greets the host with MessageBoxW.",
     "project": _hello()},
    {"id": "open", "name": "Open ACWA", "tag": "URL",
     "description": "ShellExecute a URL from a single exported function.",
     "project": _open_site()},
    {"id": "registry", "name": "Registry marker", "tag": "HKCU",
     "description": "Write, read and display a string from the registry.",
     "project": _registry()},
    {"id": "filelab", "name": "File lab", "tag": "FILES",
     "description": "Create, copy and read a text file, then show the result.",
     "project": _file_lab()},
    {"id": "environment", "name": "Environment probe", "tag": "ENV",
     "description": "Read USERNAME and COMPUTERNAME, then set a process variable.",
     "project": _environment()},
    {"id": "blank", "name": "Blank project", "tag": "START",
     "description": "One empty export. Build anything from here.",
     "project": _blank()},
]
