"""Generator and artifact tests for ACWA // DLL FORGE."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import detect_compiler, safe_stem, split_extra_flags  # noqa: E402
from forge_codegen import (  # noqa: E402
    GenError,
    Generator,
    def_source,
    header_source,
)
from forge_meta import EXAMPLES, make_function, make_node, make_project  # noqa: E402


class GeneratorTests(unittest.TestCase):
    def test_all_examples_generate(self):
        for example in EXAMPLES:
            with self.subTest(example=example["id"]):
                generated = Generator(example["project"]).generate()
                self.assertIn("extern \"C\" __declspec(dllexport)", generated["code"])
                self.assertGreaterEqual(generated["functionCount"], 1)
                self.assertEqual(len(generated["exports"]), generated["functionCount"])

    def test_header_and_def_match_exports(self):
        project = EXAMPLES[0]["project"]
        generated = Generator(project).generate()
        header = header_source(generated, "demo")
        definition = def_source(generated, "demo")
        self.assertIn("#include <windows.h>", header)
        self.assertIn("DF_API", header)
        self.assertIn("LIBRARY demo", definition)
        for export in generated["exports"]:
            self.assertIn(export["name"] + "(", header)
            self.assertIn(export["name"], definition)

    def test_stdlib_calling_convention_adds_no_windows_suffix(self):
        fn = make_function("StdCallExport", "int", "int value", [], "0")
        fn["cc"] = "__stdcall"
        project = make_project("Calling convention", "cc_demo", "", [fn])
        generated = Generator(project).generate()
        self.assertIn("__stdcall StdCallExport(int value)", header_source(generated, "cc_demo"))
        self.assertIn(" __stdcall StdCallExport(int value) {", generated["code"])

    def test_void_return_block_is_rejected_even_when_nested(self):
        inner = make_node("return", value="0")
        gate = make_node("if", condition="1", body=[inner])
        fn = make_function("Wrong", "void", "", [gate], "")
        project = make_project("Wrong void", "wrong_void", "", [fn])
        with self.assertRaisesRegex(GenError, "void function"):
            Generator(project).generate()

    def test_duplicate_export_names_are_rejected(self):
        project = make_project(
            "Duplicates",
            "dupes",
            "",
            [make_function("Same", "int", "", []), make_function("Same", "int", "", [])],
        )
        with self.assertRaisesRegex(GenError, "Duplicate export name"):
            Generator(project).generate()

    def test_invalid_export_name_is_rejected(self):
        project = make_project("Bad name", "bad", "", [make_function("1 nope", "int", "", [])])
        with self.assertRaisesRegex(GenError, "valid C\\+\\+ name"):
            Generator(project).generate()

    def test_new_file_and_environment_blocks(self):
        fn = make_function(
            "Demo",
            "int",
            "",
            [
                make_node("read_file", path="%TEMP%\\in.txt", var="body"),
                make_node("copy_file", **{"from": "%TEMP%\\in.txt", "to": "%TEMP%\\out.txt"}),
                make_node("move_file", **{"from": "%TEMP%\\out.txt", "to": "%TEMP%\\moved.txt"}),
                make_node("env_read", name="USERNAME", var="who"),
                make_node("env_write", name="FORGE_DEMO", value="1"),
                make_node("return", value="0"),
            ],
        )
        generated = Generator(make_project("Blocks", "blocks", "", [fn])).generate()
        code = generated["code"]
        self.assertIn("df_read(", code)
        self.assertIn("CopyFileW(", code)
        self.assertIn("MoveFileExW(", code)
        self.assertIn("df_getenv(", code)
        self.assertIn("SetEnvironmentVariableW(", code)
        self.assertIn("std::string body =", code)
        self.assertIn("std::string who =", code)


class WindowsFlagTests(unittest.TestCase):
    def test_backslashes_are_preserved(self):
        self.assertEqual(
            split_extra_flags(r"-IC:\Users\RJ\libs -DVALUE=1"),
            [r"-IC:\Users\RJ\libs", "-DVALUE=1"],
        )

    def test_quoted_value_is_one_token(self):
        self.assertEqual(
            split_extra_flags(r'-DVALUE="a b" -DNAME=hello'),
            ["-DVALUE=a b", "-DNAME=hello"],
        )

    def test_escaped_quotes(self):
        self.assertEqual(split_extra_flags(r'-DMSG="say \"hi\""'), ['-DMSG=say "hi"'])

    def test_unterminated_quote_fails(self):
        with self.assertRaises(ValueError):
            split_extra_flags('-DVALUE="oops')

    def test_safe_stem(self):
        self.assertEqual(safe_stem("My Library.dll"), "My_Library")
        self.assertEqual(safe_stem(""), "my_library")


@unittest.skipUnless(sys.platform == "win32", "DLL builds require Windows")
class CompilerSmokeTests(unittest.TestCase):
    def test_examples_build_and_export_header(self):
        compiler = detect_compiler()
        if not compiler.get("found"):
            self.skipTest("No C++ compiler installed")
        work = Path(tempfile.mkdtemp(prefix="forge-tests-"))
        try:
            for example in EXAMPLES:
                with self.subTest(example=example["id"]):
                    project = example["project"]
                    generated = Generator(project).generate()
                    stem = project["dllName"]
                    cpp = work / (stem + ".cpp")
                    dll = work / (stem + ".dll")
                    cpp.write_text(generated["code"], encoding="utf-8")
                    command = [
                        compiler["path"], "-std=c++17", "-shared", "-O2", "-Wall",
                        "-finput-charset=UTF-8", "-fexec-charset=UTF-8",
                        "-static-libgcc", "-static-libstdc++",
                        str(cpp), "-o", str(dll),
                    ]
                    if any(export["cc"] == "__stdcall" for export in generated["exports"]):
                        command.append("-Wl,--kill-at")
                    for lib in generated["libs"]:
                        command.append("-l" + lib)
                    result = subprocess.run(
                        command, capture_output=True, text=True,
                        encoding="utf-8", errors="replace", timeout=180,
                    )
                    self.assertEqual(
                        result.returncode, 0,
                        "Build failed for " + example["id"] + ":\n" + result.stdout + result.stderr,
                    )
                    self.assertTrue(dll.exists())
                    header = work / (stem + ".h")
                    header.write_text(header_source(generated, stem), encoding="utf-8")
                    self.assertIn("DF_API", header.read_text(encoding="utf-8"))
        finally:
            shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
