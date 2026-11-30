"""End-to-end tests for the local DLL Forge HTTP API."""
from __future__ import annotations

import json
import socket
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import APP_NAME, VERSION, detect_compiler  # noqa: E402
from forge_meta import EXAMPLES, make_function, make_project  # noqa: E402

CREATE_NO_WINDOW = 0x08000000


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def call(port: int, path: str, body=None, timeout: float = 20.0):
    url = f"http://127.0.0.1:{port}{path}"
    data = None
    headers = {"Origin": f"http://127.0.0.1:{port}"}
    method = "GET"
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
        method = "POST"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.process = subprocess.Popen(
            [sys.executable, str(ROOT / "app.py"), "--no-window", "--port", str(cls.port)],
            cwd=str(ROOT),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=CREATE_NO_WINDOW if sys.platform == "win32" else 0,
        )
        deadline = time.time() + 20
        last_error = None
        while time.time() < deadline:
            try:
                status, data = call(cls.port, "/api/ping", timeout=1.5)
                if status == 200 and data.get("app") == APP_NAME:
                    break
            except Exception as exc:  # noqa: BLE001 - startup races are expected
                last_error = exc
                time.sleep(0.15)
        else:
            cls.process.terminate()
            raise RuntimeError("The test server did not start: " + str(last_error))

    @classmethod
    def tearDownClass(cls):
        try:
            call(cls.port, "/api/quit", {}, timeout=2)
        except Exception:
            pass
        try:
            cls.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.process.terminate()
            cls.process.wait(timeout=5)

    def test_ping_and_meta(self):
        status, data = call(self.port, "/api/ping")
        self.assertEqual(status, 200)
        self.assertEqual(data["version"], VERSION)
        status, meta = call(self.port, "/api/meta")
        self.assertEqual(status, 200)
        self.assertEqual(meta["version"], VERSION)
        self.assertGreater(len(meta["blocks"]), 20)
        self.assertGreaterEqual(len(meta["examples"]), 7)

    def test_health_reports_paths(self):
        status, data = call(self.port, "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(data["dataRoot"])
        self.assertIn("compiler", data)

    def test_validate_reports_bad_name(self):
        bad = make_project("Bad", "bad_project", "", [make_function("1 nope", "int", "", [])])
        status, data = call(self.port, "/api/validate", {"project": bad})
        self.assertEqual(status, 200)
        self.assertFalse(data["valid"])
        self.assertIn("C++ name", data["error"])

    def test_preview_returns_source(self):
        project = next(example["project"] for example in EXAMPLES if example["id"] == "hello")
        status, data = call(self.port, "/api/preview", {"project": project})
        self.assertEqual(status, 200)
        self.assertIn("extern \"C\" __declspec(dllexport)", data["code"])

    def test_build_writes_dll_header_and_def(self):
        if not detect_compiler().get("found"):
            self.skipTest("No C++ compiler installed")
        project = next(example["project"] for example in EXAMPLES if example["id"] == "hello")
        status, data = call(self.port, "/api/build", {"project": project}, timeout=180)
        self.assertEqual(status, 200)
        self.assertTrue(data["ok"], data.get("log") or data.get("error"))
        for key in ("dllPath", "headerPath", "defPath"):
            path = Path(data[key])
            self.assertTrue(path.exists(), key + " missing: " + str(path))
        header = Path(data["headerPath"]).read_text(encoding="utf-8")
        self.assertIn("ShowHello", header)
        definition = Path(data["defPath"]).read_text(encoding="utf-8")
        self.assertIn("ShowHello", definition)


if __name__ == "__main__":
    unittest.main()
