"""Require an explicit smoke pass marker and normal process exit."""
from pathlib import Path
import subprocess
import sys
import tempfile

app = Path(__file__).resolve().parent / "target/debug/wavecut-desktop"
if sys.platform == "win32":
    app = app.with_suffix(".exe")
# A WebView2 subprocess can outlive the desktop process and inherit its stdout
# pipe. Monitor the application directly and preserve progress on timeout.
with tempfile.TemporaryFile() as log:
    try:
        run = subprocess.run([str(app)], timeout=100, stdout=log, stderr=subprocess.STDOUT)
    finally:
        log.seek(0)
        output = log.read().decode("utf8", errors="replace")
        print(output[-4000:], flush=True)
if run.returncode != 0 or "WAVECUT-TEST-PASS" not in output.splitlines():
    raise SystemExit(f"Webview checks failed (exit {run.returncode})")
