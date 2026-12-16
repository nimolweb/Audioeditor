"""Run the native-smoke binary, requiring the bundled webview to finish its checks."""
from pathlib import Path
import subprocess
import sys

app = Path(__file__).resolve().parent / "target/debug/wavecut-desktop"
if sys.platform == "win32":
    app = app.with_suffix(".exe")
run = subprocess.run([str(app)], timeout=100, stdout=subprocess.PIPE,
                     stderr=subprocess.STDOUT, encoding="utf8", errors="replace")
print(run.stdout[-4000:])
if run.returncode != 0 or "WAVECUT-TEST-PASS" not in run.stdout.splitlines():
    raise SystemExit(f"Webview checks failed (exit {run.returncode})")
