"""Turns the block document into compilable C++ for a native Windows DLL."""
from __future__ import annotations

import base64
import json
import re

from forge_meta import BLOCK_MAP


class GenError(Exception):
    pass


IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
TOKEN = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*)\}")
SHOW_SET = {"SW_HIDE", "SW_SHOWNORMAL", "SW_SHOWMINIMIZED", "SW_SHOWMAXIMIZED"}
ICON_SET = {"MB_ICONINFORMATION", "MB_ICONWARNING", "MB_ICONERROR", "MB_ICONQUESTION", "0"}
BUTTON_SET = {"MB_OK", "MB_OKCANCEL", "MB_YESNO", "MB_RETRYCANCEL"}
ROOT_SET = {"HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE", "HKEY_CLASSES_ROOT"}
VERB_SET = {"open", "runas", "print", "edit", "explore"}

HELPER_ORDER = [
    "widen", "narrow", "env", "ps_quote", "write", "read",
    "reg_write", "reg_read", "getenv",
]
HELPER_DEPS = {
    "env": {"widen", "narrow"},
    "write": {"widen", "narrow", "env"},
    "read": {"widen", "narrow", "env"},
    "reg_write": {"widen"},
    "reg_read": {"widen", "narrow"},
    "getenv": {"widen", "narrow"},
}
HELPERS = {
    "widen": r"""static std::wstring df_w(const std::string& s) {
    if (s.empty()) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
    if (n <= 0) return std::wstring();
    std::wstring out((size_t)n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), &out[0], n);
    return out;
}""",
    "narrow": r"""static std::string df_narrow(const std::wstring& w) {
    if (w.empty()) return std::string();
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    if (n <= 0) return std::string();
    std::string out((size_t)n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &out[0], n, nullptr, nullptr);
    return out;
}""",
    "env": r"""static std::string df_env(const std::string& src) {
    if (src.find('%') == std::string::npos) return src;
    std::wstring in = df_w(src);
    DWORD n = ExpandEnvironmentStringsW(in.c_str(), nullptr, 0);
    if (n == 0) return src;
    std::wstring out((size_t)n, L'\0');
    if (ExpandEnvironmentStringsW(in.c_str(), &out[0], n) == 0) return src;
    while (!out.empty() && out.back() == L'\0') out.pop_back();
    return df_narrow(out);
}""",
    "ps_quote": r"""static std::string df_ps_quote(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        out.push_back(c);
        if (c == '\'') out.push_back('\'');
    }
    return out;
}""",
    "write": r"""static bool df_write(const std::string& path, const std::string& text, bool append) {
    std::wstring wpath = df_w(df_env(path));
    DWORD access = append ? FILE_APPEND_DATA : GENERIC_WRITE;
    DWORD disposition = append ? OPEN_ALWAYS : CREATE_ALWAYS;
    HANDLE h = CreateFileW(wpath.c_str(), access, FILE_SHARE_READ, nullptr,
                           disposition, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    BOOL ok = WriteFile(h, text.data(), (DWORD)text.size(), &written, nullptr);
    CloseHandle(h);
    return ok != FALSE;
}""",
    "read": r"""static std::string df_read(const std::string& path) {
    std::wstring wpath = df_w(df_env(path));
    HANDLE h = CreateFileW(wpath.c_str(), GENERIC_READ,
                           FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return std::string();
    LARGE_INTEGER size{};
    if (!GetFileSizeEx(h, &size) || size.QuadPart <= 0 || size.QuadPart > (8 * 1024 * 1024)) {
        CloseHandle(h);
        return std::string();
    }
    std::string out((size_t)size.QuadPart, '\0');
    DWORD read = 0;
    BOOL ok = ReadFile(h, &out[0], (DWORD)out.size(), &read, nullptr);
    CloseHandle(h);
    if (!ok) return std::string();
    out.resize((size_t)read);
    return out;
}""",
    "reg_write": r"""static bool df_reg_write(HKEY root, const std::string& key, const std::string& name, const std::string& value) {
    HKEY h = nullptr;
    std::wstring wkey = df_w(key);
    if (RegCreateKeyExW(root, wkey.c_str(), 0, nullptr, 0, KEY_WRITE,
                        nullptr, &h, nullptr) != ERROR_SUCCESS) return false;
    std::wstring wname = df_w(name);
    std::wstring wvalue = df_w(value);
    LONG rc = RegSetValueExW(h, wname.c_str(), 0, REG_SZ,
        reinterpret_cast<const BYTE*>(wvalue.c_str()),
        (DWORD)((wvalue.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(h);
    return rc == ERROR_SUCCESS;
}""",
    "reg_read": r"""static std::string df_reg_read(HKEY root, const std::string& key, const std::string& name) {
    std::wstring wkey = df_w(key);
    std::wstring wname = df_w(name);
    DWORD bytes = 0;
    if (RegGetValueW(root, wkey.c_str(), wname.c_str(), RRF_RT_REG_SZ,
                     nullptr, nullptr, &bytes) != ERROR_SUCCESS || bytes == 0)
        return std::string();
    std::wstring value((size_t)(bytes / sizeof(wchar_t)), L'\0');
    if (RegGetValueW(root, wkey.c_str(), wname.c_str(), RRF_RT_REG_SZ,
                     nullptr, &value[0], &bytes) != ERROR_SUCCESS)
        return std::string();
    while (!value.empty() && value.back() == L'\0') value.pop_back();
    return df_narrow(value);
}""",
    "getenv": r"""static std::string df_getenv(const std::string& name) {
    std::wstring wname = df_w(name);
    DWORD n = GetEnvironmentVariableW(wname.c_str(), nullptr, 0);
    if (n == 0) return std::string();
    std::wstring value((size_t)n, L'\0');
    DWORD got = GetEnvironmentVariableW(wname.c_str(), &value[0], n);
    if (got == 0 || got >= n) return std::string();
    value.resize((size_t)got);
    return df_narrow(value);
}""",
}


def cxx_lit(text: str) -> str:
    return json.dumps(str(text), ensure_ascii=False)


def ind(depth: int) -> str:
    return "    " * depth


def count_nodes(nodes) -> int:
    total = 0
    if isinstance(nodes, list):
        for node in nodes:
            if isinstance(node, dict):
                total += 1 + count_nodes(node.get("body", []))
    return total


def has_block(nodes, type_key: str) -> bool:
    if not isinstance(nodes, list):
        return False
    for node in nodes:
        if isinstance(node, dict):
            if node.get("type") == type_key:
                return True
            if has_block(node.get("body", []), type_key):
                return True
    return False


class Generator:
    def __init__(self, project: dict):
        if not isinstance(project, dict):
            raise GenError("Project data is not valid.")
        self.project = project
        self.helpers: set[str] = set()
        self.libs: set[str] = set()
        self.warnings: list[str] = []
        self.loop_counter = 0
        self.used_blocks = 0
        self.exports: list[dict] = []
        self.dllmain = ""
        self.body_parts: list[str] = []

    # -- template helpers ---------------------------------------------------
    def _parts(self, value) -> list[tuple[str, str]]:
        s = str(value if value is not None else "")
        parts: list[tuple[str, str]] = []
        buf: list[str] = []
        i = 0
        while i < len(s):
            if s.startswith("{{", i):
                buf.append("{")
                i += 2
            elif s.startswith("}}", i):
                buf.append("}")
                i += 2
            elif s[i] == "{":
                match = TOKEN.match(s, i)
                if match:
                    if buf:
                        parts.append(("lit", "".join(buf)))
                        buf = []
                    parts.append(("var", match.group(1)))
                    i = match.end()
                else:
                    buf.append("{")
                    i += 1
            else:
                buf.append(s[i])
                i += 1
        if buf:
            parts.append(("lit", "".join(buf)))
        return parts

    def _has_vars(self, value) -> bool:
        return any(kind == "var" for kind, _ in self._parts(value))

    def _static(self, value) -> str:
        parts = self._parts(value)
        return "".join(text for kind, text in parts if kind == "lit")

    def _template(self, value) -> str:
        parts = self._parts(value)
        if not parts:
            return '""'
        terms: list[str] = []
        for kind, text in parts:
            if kind == "lit":
                terms.append(cxx_lit(text))
            else:
                terms.append("std::string(" + text + ")")
        if len(terms) == 1:
            return terms[0]
        return " + ".join(terms)

    def _s_expr(self, value, env: bool = False) -> str:
        expression = self._template(value)
        if env:
            self.helpers.add("env")
            return "df_env(" + expression + ")"
        return expression

    def _w_expr(self, value, env: bool = False) -> str:
        if not env and not self._has_vars(value):
            return "L" + cxx_lit(self._static(value))
        self.helpers.add("widen")
        expression = self._template(value)
        if env:
            self.helpers.add("env")
            expression = "df_env(" + expression + ")"
        return "df_w(" + expression + ")"

    def _w_arg(self, value, env: bool = False) -> str:
        expression = self._w_expr(value, env)
        if expression.startswith('L"'):
            return expression
        return "(" + expression + ").c_str()"

    @staticmethod
    def _text(node: dict, key: str) -> str:
        return str((node.get("f") or {}).get(key, "") or "").strip()

    @staticmethod
    def _raw(node: dict, key: str) -> str:
        value = str((node.get("f") or {}).get(key, "") or "")
        return value.replace("\r\n", "\n").replace("\r", "\n").strip("\n")

    def _one(self, node: dict, key: str, fallback: str = "") -> str:
        value = self._raw(node, key).strip()
        if not value:
            return fallback
        return re.sub(r"\s+", " ", value)

    def _choice(self, node: dict, key: str, allowed: set[str], fallback: str) -> str:
        value = self._text(node, key)
        return value if value in allowed else fallback

    def _ident(self, value: str, what: str) -> str:
        if not IDENT.match(value):
            raise GenError(what + " must be a valid C++ name (letters, numbers, underscore).")
        if value.startswith("df_"):
            raise GenError("Names starting with df_ are reserved for DLL Forge helpers.")
        return value

    # -- block emitters -----------------------------------------------------
    def _shell_call(self, verb: str, target: str, params: str, workdir: str, show: str) -> str:
        self.libs.add("shell32")
        parts = [
            "nullptr",
            "L" + cxx_lit(verb),
            self._w_arg(target, env=True),
            self._w_arg(params) if params.strip() else "nullptr",
            self._w_arg(workdir, env=True) if workdir.strip() else "nullptr",
            show,
        ]
        return "ShellExecuteW(" + ", ".join(parts) + ")"

    def emit_shell_execute(self, node, depth, ctx):
        verb = self._choice(node, "verb", VERB_SET, "open")
        target = self._text(node, "target")
        params = self._text(node, "params")
        workdir = self._text(node, "dir")
        show = self._choice(node, "show", SHOW_SET, "SW_SHOWNORMAL")
        return [ind(depth) + self._shell_call(verb, target, params, workdir, show) + ";"]

    def emit_open_url(self, node, depth, ctx):
        show = self._choice(node, "show", SHOW_SET, "SW_SHOWNORMAL")
        return [ind(depth) + self._shell_call("open", self._text(node, "url"), "", "", show) + ";"]

    def emit_open_path(self, node, depth, ctx):
        return [ind(depth) + self._shell_call("open", self._text(node, "path"), "", "", "SW_SHOWNORMAL") + ";"]

    def emit_run_program(self, node, depth, ctx):
        show = self._choice(node, "show", SHOW_SET, "SW_SHOWNORMAL")
        line = self._shell_call("open", self._text(node, "program"),
                                self._text(node, "args"), "", show)
        return [ind(depth) + line + ";"]

    def emit_run_elevated(self, node, depth, ctx):
        line = self._shell_call("runas", self._text(node, "program"),
                                self._text(node, "args"), "", "SW_SHOWNORMAL")
        return [ind(depth) + line + ";"]

    def emit_powershell(self, node, depth, ctx):
        self.libs.add("shell32")
        command = self._text(node, "command")
        show = self._choice(node, "show", {"SW_HIDE", "SW_SHOWNORMAL"}, "SW_HIDE")
        window = "Hidden" if show == "SW_HIDE" else "Normal"
        if not self._has_vars(command):
            text = self._static(command)
            b64 = base64.b64encode(text.encode("utf-16-le")).decode("ascii")
            args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle " + window
            args += " -EncodedCommand " + b64
            line = "ShellExecuteW(nullptr, L\"open\", L\"powershell.exe\", L" + cxx_lit(args)
            line += ", nullptr, " + show + ");"
            return [ind(depth) + line]
        self.helpers.add("ps_quote")
        self.helpers.add("widen")
        prefix = cxx_lit("-NoProfile -ExecutionPolicy Bypass -WindowStyle " + window + " -Command '")
        expression = "std::string(" + prefix + ") + df_ps_quote("
        expression += self._s_expr(command) + ") + " + cxx_lit("'")
        line = "ShellExecuteW(nullptr, L\"open\", L\"powershell.exe\", df_w("
        line += expression + ").c_str(), nullptr, " + show + ");"
        return [ind(depth) + line]

    def emit_cmd(self, node, depth, ctx):
        self.libs.add("shell32")
        command = self._text(node, "command")
        show = self._choice(node, "show", SHOW_SET, "SW_HIDE")
        if not self._has_vars(command):
            args = "/c " + self._static(command)
            arg = "L" + cxx_lit(args)
        else:
            self.helpers.add("widen")
            expression = 'std::string("/c ") + (' + self._s_expr(command) + ")"
            arg = "df_w(" + expression + ").c_str()"
        return [ind(depth) + "ShellExecuteW(nullptr, L\"open\", L\"cmd.exe\", " + arg +
                ", nullptr, " + show + ");"]

    def emit_message_box(self, node, depth, ctx):
        self.libs.add("user32")
        icon = self._choice(node, "icon", ICON_SET, "MB_ICONINFORMATION")
        buttons = self._choice(node, "buttons", BUTTON_SET, "MB_OK")
        flags = buttons if icon == "0" else buttons + " | " + icon
        text = self._w_arg(self._text(node, "text"))
        title = self._w_arg(self._text(node, "title"))
        call = "MessageBoxW(nullptr, " + text + ", " + title + ", " + flags + ")"
        store = self._text(node, "store")
        if store:
            self._ident(store, "The message-box result variable")
            call = "int " + store + " = " + call
        return [ind(depth) + call + ";"]

    def emit_sleep(self, node, depth, ctx):
        ms = self._one(node, "ms", "0")
        return [ind(depth) + "Sleep((DWORD)(" + ms + "));"]

    def emit_beep(self, node, depth, ctx):
        freq = self._one(node, "freq", "800")
        dur = self._one(node, "dur", "200")
        return [ind(depth) + "Beep((DWORD)(" + freq + "), (DWORD)(" + dur + "));"]

    def emit_download_file(self, node, depth, ctx):
        self.libs.add("urlmon")
        url = self._w_arg(self._text(node, "url"), env=True)
        path = self._w_arg(self._text(node, "path"), env=True)
        return [ind(depth) + "URLDownloadToFileW(nullptr, " + url + ", " + path +
                ", 0, nullptr);"]

    def emit_write_file(self, node, depth, ctx):
        self.helpers.add("write")
        mode = self._text(node, "mode")
        append = "true" if mode != "overwrite" else "false"
        path = self._s_expr(self._text(node, "path"))
        text = self._s_expr(self._text(node, "text"))
        return [ind(depth) + "df_write(" + path + ", " + text + ", " + append + ");"]

    def emit_read_file(self, node, depth, ctx):
        self.helpers.add("read")
        variable = self._ident(self._text(node, "var") or "fileText", "The file variable")
        path = self._s_expr(self._text(node, "path"))
        return [ind(depth) + "std::string " + variable + " = df_read(" + path + ");"]

    def emit_copy_file(self, node, depth, ctx):
        source = self._w_arg(self._text(node, "from"), env=True)
        target = self._w_arg(self._text(node, "to"), env=True)
        return [ind(depth) + "CopyFileW(" + source + ", " + target + ", FALSE);"]

    def emit_move_file(self, node, depth, ctx):
        source = self._w_arg(self._text(node, "from"), env=True)
        target = self._w_arg(self._text(node, "to"), env=True)
        return [ind(depth) + "MoveFileExW(" + source + ", " + target +
                ", MOVEFILE_REPLACE_EXISTING | MOVEFILE_COPY_ALLOWED);"]

    def emit_env_read(self, node, depth, ctx):
        self.helpers.add("getenv")
        variable = self._ident(self._text(node, "var") or "envValue", "The environment variable")
        name = self._s_expr(self._text(node, "name"))
        return [ind(depth) + "std::string " + variable + " = df_getenv(" + name + ");"]

    def emit_env_write(self, node, depth, ctx):
        name = self._w_arg(self._text(node, "name"))
        value = self._w_arg(self._text(node, "value"))
        return [ind(depth) + "SetEnvironmentVariableW(" + name + ", " + value + ");"]

    def emit_create_folder(self, node, depth, ctx):
        path = self._w_arg(self._text(node, "path"), env=True)
        return [ind(depth) + "CreateDirectoryW(" + path + ", nullptr);"]

    def emit_delete_file(self, node, depth, ctx):
        path = self._w_arg(self._text(node, "path"), env=True)
        return [ind(depth) + "DeleteFileW(" + path + ");"]

    def emit_set_cwd(self, node, depth, ctx):
        path = self._w_arg(self._text(node, "path"), env=True)
        return [ind(depth) + "SetCurrentDirectoryW(" + path + ");"]

    def emit_registry_write(self, node, depth, ctx):
        self.helpers.add("reg_write")
        self.libs.add("advapi32")
        root = self._choice(node, "root", ROOT_SET, "HKEY_CURRENT_USER")
        key = self._s_expr(self._text(node, "key"))
        name = self._s_expr(self._text(node, "name"))
        value = self._s_expr(self._text(node, "value"))
        return [ind(depth) + "df_reg_write(" + root + ", " + key + ", " + name +
                ", " + value + ");"]

    def emit_registry_read(self, node, depth, ctx):
        self.helpers.add("reg_read")
        self.libs.add("advapi32")
        root = self._choice(node, "root", ROOT_SET, "HKEY_CURRENT_USER")
        variable = self._ident(self._text(node, "var") or "value", "The registry variable")
        key = self._s_expr(self._text(node, "key"))
        name = self._s_expr(self._text(node, "name"))
        return [ind(depth) + "std::string " + variable + " = df_reg_read(" + root +
                ", " + key + ", " + name + ");"]

    def emit_if(self, node, depth, ctx):
        condition = self._one(node, "condition", "1")
        lines = [ind(depth) + "if (" + condition + ") {"]
        body = self._stack(node.get("body"), depth + 1, ctx)
        lines += body or [ind(depth + 1) + "// empty"]
        lines.append(ind(depth) + "}")
        return lines

    def emit_while(self, node, depth, ctx):
        condition = self._one(node, "condition", "1")
        lines = [ind(depth) + "while (" + condition + ") {"]
        body = self._stack(node.get("body"), depth + 1, ctx)
        lines += body or [ind(depth + 1) + "// empty"]
        lines.append(ind(depth) + "}")
        return lines

    def emit_repeat(self, node, depth, ctx):
        self.loop_counter += 1
        variable = "df_i" + str(self.loop_counter)
        times = self._one(node, "times", "0")
        lines = [ind(depth) + "for (int " + variable + " = 0; " + variable +
                 " < (" + times + "); ++" + variable + ") {"]
        body = self._stack(node.get("body"), depth + 1, ctx)
        lines += body or [ind(depth + 1) + "// empty"]
        lines.append(ind(depth) + "}")
        return lines

    def emit_declare_var(self, node, depth, ctx):
        name = self._ident(self._text(node, "name") or "value", "The variable name")
        value = self._s_expr(self._text(node, "value"))
        return [ind(depth) + "std::string " + name + " = " + value + ";"]

    def emit_set_var(self, node, depth, ctx):
        name = self._ident(self._text(node, "name") or "value", "The variable name")
        value = self._s_expr(self._text(node, "value"))
        return [ind(depth) + name + " = " + value + ";"]

    def emit_return(self, node, depth, ctx):
        if ctx.get("in_startup"):
            raise GenError("Return blocks cannot be used in the DLL startup section.")
        value = self._one(node, "value", "0")
        return [ind(depth) + "return " + value + ";"]

    def emit_custom(self, node, depth, ctx):
        code = self._raw(node, "code")
        if not code:
            return []
        return [ind(depth) + line if line.strip() else "" for line in code.split("\n")]

    def emit_comment(self, node, depth, ctx):
        text = self._raw(node, "text") or "note"
        return [ind(depth) + "// " + line for line in text.split("\n")]

    # -- structure ----------------------------------------------------------
    def _stack(self, nodes, depth: int, ctx: dict) -> list[str]:
        lines: list[str] = []
        if not isinstance(nodes, list):
            return lines
        for node in nodes:
            if not isinstance(node, dict):
                continue
            block_type = str(node.get("type", ""))
            if block_type not in BLOCK_MAP:
                raise GenError("Unknown block type: " + block_type)
            method = getattr(self, "emit_" + block_type, None)
            if not method:
                raise GenError("Block '" + block_type + "' is not supported by this version.")
            self.used_blocks += 1
            lines += method(node, depth, ctx)
        return lines

    def _generate_function(self, fn: dict, index: int) -> str:
        if not isinstance(fn, dict):
            raise GenError("Function data is not valid.")
        name = str(fn.get("name", "")).strip()
        self._ident(name, "The export name")
        if name == "DllMain":
            raise GenError("DllMain is reserved by Windows. Pick another export name.")
        return_type = str(fn.get("returnType", "int")).strip() or "int"
        return_type = re.sub(r"\s+", " ", return_type)
        if any(token in return_type for token in (";", "{", "}")):
            raise GenError("The return type contains invalid characters.")
        params = re.sub(r"\s+", " ", str(fn.get("params", "")).replace("\r", " ").replace("\n", " ")).strip()
        cc = str(fn.get("cc", "__cdecl")).strip()
        if cc not in {"__cdecl", "__stdcall", ""}:
            cc = "__cdecl"
        stack = fn.get("stack", [])
        if not isinstance(stack, list):
            stack = []
        lines = []
        lines.append("// ---- export " + str(index + 1) + ": " + name + " ----")
        head = 'extern "C" __declspec(dllexport) ' + return_type
        if cc:
            head += " " + cc
        head += " " + name + "(" + (params or "void") + ") {"
        lines.append(head)
        body = self._stack(stack, 1, {"in_startup": False})
        lines += body or ["    // no blocks yet"]
        returns_anywhere = has_block(stack, "return")
        top_level_return = any(isinstance(n, dict) and n.get("type") == "return" for n in stack)
        if return_type == "void":
            if returns_anywhere:
                raise GenError("A void function cannot use a Return block. Change the return type or remove it.")
        elif not top_level_return:
            value = str(fn.get("returnValue", "0")).strip() or "0"
            lines.append("    return " + value + ";")
        lines.append("}")
        self.exports.append({
            "name": name,
            "returnType": return_type,
            "params": params,
            "cc": cc,
        })
        return "\n".join(lines)

    def _generate_dllmain(self) -> str:
        startup = self.project.get("startup") or {}
        if not isinstance(startup, dict):
            startup = {}
        stack = startup.get("stack") or []
        enabled = bool(startup.get("enabled"))
        if not enabled:
            if count_nodes(stack):
                self.warnings.append("DLL startup is disabled, so its blocks were skipped.")
            return ""
        body = self._stack(stack, 2, {"in_startup": True})
        lines = [
            "// ---- DLL entry point ----",
            "BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID reserved) {",
            "    switch (reason) {",
            "    case DLL_PROCESS_ATTACH: {",
            "        DisableThreadLibraryCalls(hModule);",
        ]
        lines += body
        lines += [
            "        break;",
            "    }",
            "    default:",
            "        break;",
            "    }",
            "    return TRUE;",
            "}",
        ]
        self.dllmain = "\n".join(lines)
        return self.dllmain

    def _helper_code(self) -> str:
        todo = set(self.helpers)
        needed: set[str] = set()
        while todo:
            name = todo.pop()
            if name in needed:
                continue
            needed.add(name)
            todo |= HELPER_DEPS.get(name, set())
        ordered = [name for name in HELPER_ORDER if name in needed]
        if not ordered:
            return ""
        chunks = ["// ---- runtime helpers ----"]
        for name in ordered:
            chunks.append(HELPERS[name])
        return "\n\n".join(chunks)

    def generate(self) -> dict:
        self.helpers.clear()
        self.libs.clear()
        self.warnings.clear()
        self.used_blocks = 0
        self.exports.clear()
        self.body_parts.clear()
        self.loop_counter = 0
        self.dllmain = ""

        raw_functions = self.project.get("functions")
        functions = raw_functions if isinstance(raw_functions, list) else []
        if not functions:
            raise GenError("Add at least one exported function before building.")
        if len(functions) > 64:
            raise GenError("A project can contain at most 64 exported functions.")
        names: set[str] = set()
        for fn in functions:
            if isinstance(fn, dict):
                name = str(fn.get("name", "")).strip()
                if name in names:
                    raise GenError("Duplicate export name: " + name)
                names.add(name)

        self._generate_dllmain()
        functions_code = [self._generate_function(fn, i) for i, fn in enumerate(functions)]
        helpers = self._helper_code()

        project_name = str(self.project.get("name", "Untitled forge")).replace("\n", " ").strip()
        dll_name = str(self.project.get("dllName", "my_library")).replace("\n", " ").strip()
        description = str(self.project.get("description", "")).replace("\r", "").strip()
        block_total = sum(count_nodes(fn.get("stack", [])) for fn in functions if isinstance(fn, dict))
        block_total += count_nodes((self.project.get("startup") or {}).get("stack", []))

        header = [
            "// ============================================================",
            "//  ACWA // DLL FORGE - generated source",
            "//  Project : " + project_name,
            "//  DLL     : " + dll_name + ("" if dll_name.lower().endswith(".dll") else ".dll"),
            "//  Target  : Windows x64 / C++17",
            "//  Blocks  : " + str(block_total) + " across " + str(len(functions)) + " export(s)",
            "// ============================================================",
            "//  Review this source before running it. Generated blocks can",
            "//  start processes and write files with the host's privileges.",
        ]
        if description:
            for line in description.split("\n"):
                header.append("//  " + line.strip())
        header.append("// ============================================================")

        includes = [
            "",
            "#ifndef _WIN32_WINNT",
            "#define _WIN32_WINNT 0x0601",
            "#endif",
            "#define WIN32_LEAN_AND_MEAN",
            "#include <windows.h>",
        ]
        if "shell32" in self.libs:
            includes.append("#include <shellapi.h>")
        if "urlmon" in self.libs:
            includes.append("#include <urlmon.h>")
        if "advapi32" in self.libs:
            includes.append("#include <winreg.h>")
        includes.append("#include <string>")

        chunks = ["\n".join(header), "\n".join(includes)]
        if helpers:
            chunks.append(helpers)
        if self.dllmain:
            chunks.append(self.dllmain)
        if functions_code:
            chunks.append("\n\n".join(functions_code))
        code = "\n\n".join(chunks).rstrip() + "\n"

        return {
            "code": code,
            "libs": [lib for lib in ("shell32", "user32", "advapi32", "urlmon") if lib in self.libs],
            "helpers": sorted(self.helpers),
            "warnings": self.warnings,
            "functionCount": len(functions),
            "blockCount": block_total,
            "exports": self.exports,
        }


def header_source(generated: dict, stem: str) -> str:
    """Return a plain-C header host programs can include next to the DLL."""
    guard = re.sub(r"[^A-Za-z0-9]", "_", str(stem or "library")).upper() or "DLLFORGE"
    lines = [
        "/* ------------------------------------------------------------",
        " *  ACWA // DLL FORGE - generated C header",
        " *  DLL    : " + str(stem) + ".dll",
        " *  Target : Windows x64 / C++17",
        " * ------------------------------------------------------------",
        " *  Include this header from the program that loads the DLL.",
        " *  The DLL itself does not need it.",
        " * ------------------------------------------------------------ */",
        "#ifndef " + guard + "_H",
        "#define " + guard + "_H",
        "",
        "#pragma once",
        "",
        "#include <windows.h>",
        "",
        "#if defined(_WIN32)",
        "#  ifdef DLLFORGE_BUILDING_DLL",
        "#    define DF_API __declspec(dllexport)",
        "#  else",
        "#    define DF_API __declspec(dllimport)",
        "#  endif",
        "#else",
        "#  define DF_API",
        "#endif",
        "",
        "#ifdef __cplusplus",
        'extern "C" {',
        "#endif",
        "",
    ]
    for export in generated.get("exports") or []:
        return_type = str(export.get("returnType", "int")).strip() or "int"
        calling = " __stdcall" if export.get("cc") == "__stdcall" else ""
        params = str(export.get("params", "")).strip() or "void"
        lines.append("DF_API " + return_type + calling + " " +
                     str(export.get("name", "Export")) + "(" + params + ");")
    lines += [
        "",
        "#ifdef __cplusplus",
        "}",
        "#endif",
        "",
        "#endif /* " + guard + "_H */",
        "",
    ]
    return "\n".join(lines)


def def_source(generated: dict, stem: str) -> str:
    """Return a .def file so other toolchains can link against the DLL."""
    lines = [
        "; ACWA // DLL FORGE - generated export definition",
        "LIBRARY " + str(stem),
        "",
        "EXPORTS",
    ]
    for export in generated.get("exports") or []:
        lines.append("    " + str(export.get("name", "Export")))
    lines.append("")
    return "\n".join(lines)
