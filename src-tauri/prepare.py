"""Create a Tauri-only copy of the allowlisted Wavecut frontend and icon."""
from pathlib import Path
import shutil
import struct
import sys

ROOT = Path(__file__).resolve().parent
APP = ROOT.parent / "app"
OUT = ROOT / "frontend"


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Unexpected shared UI change around {old!r}")
    return text.replace(old, new)


def prepare(mac):
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for name in ("icons.js", "platform.js", "wave.js", "recorder.js", "style.css",
                 "classic.css", "logo.svg", "logo-blue.svg"):
        shutil.copyfile(APP / name, OUT / name)
    shutil.copyfile(ROOT / "desktop.js", OUT / "desktop.js")
    protocol = OUT / "platform.js"
    protocol.write_text(replace_once(protocol.read_text(encoding="utf8"), "ready updateInfo",
        "ready checkRecovery recover forgetRecovery clearSnapshot snapshot updateInfo"), encoding="utf8")
    for name in ("index.html", "editor.js", "ui.js", "effects.js"):
        text = (APP / name).read_text(encoding="utf-8")
        if name == "index.html":
            text = replace_once(text, "connect-src 'self'", "connect-src 'self' ipc: http://ipc.localhost")
            text = replace_once(text, '<script src="editor.js"', '<script src="desktop.js" defer></script>\n<script src="editor.js"')
            text = replace_once(text, '<script src="updates.js" defer></script>', '')
        if name == "editor.js":
            text = replace_once(text, "WavecutPlatform.webview(window.chrome&&window.chrome.webview)||WavecutPlatform.unavailable()",
                                "WavecutDesktop.transport")
            # Replace just the final capture routines for the native build.
            shared, marker, capture = text.partition("async function startRecording(){")
            if not marker or not capture.rstrip().endswith("selected()?end:cursor,[clip]);\n}"):
                raise ValueError("Review changes to the shared capture routines")
            text = shared + (ROOT / "capture.js").read_text(encoding="utf-8")
            text = replace_once(text, "function syncDirty(){", "function syncDirty(){\n  DesktopRecovery.changed();")
            text += "\n" + (ROOT / "recovery.js").read_text(encoding="utf8")
            # A saved cursor at frame zero is valid even when a selection starts later.
            text = replace_once(text, "clamp(+pos[2]||start,0,n)", "clamp(+(pos[2]??start),0,n)")
        if name == "effects.js":
            # A lossy export cannot replace a full project save.
            text = replace_once(text, "if(!partial){saved=timeline[pointer];syncDirty();}", "")
        if name == "ui.js":
            text = replace_once(text, "if(open)dispatch('startup');", "if(open)dispatch('startup');else return DesktopRecovery.offer();")
            text = replace_once(text, "['url','classic','modern','updates']", "['classic','modern']")
            text = replace_once(text, "function allowed(a){", "function allowed(a){\n  if(a==='url'||a==='updates')return false;")
            text = replace_once(text, "case 'updates':return checkForUpdates();", "case 'updates':return;")
            text = replace_once(text, "A local audio editor for Windows.", "Local desktop development build. URL import and updates are disabled.")
            text = replace_once(text, "FFmpeg 7.1, WebView2 and Lucide icons. See the included licenses folder.",
                                "FFmpeg 7.1, Rubber Band, Tauri and Lucide icons.")
            text = replace_once(text, '<button class="outline" id="aboutUpdates">Check for Updates</button>', '<button data-close>Close</button>')
            text = replace_once(text, "$('#aboutUpdates').onclick=()=>{d.close();dispatch('updates');};", "")
            text = replace_once(text, "Tools:[", "Tools:[['audioCheck','Check audio devices…'],")
            text = replace_once(text, "case 'keys':", "case 'audioCheck':return audioCheck();\n    case 'keys':")
            text = replace_once(text, "'demo','keys','tempo'", "'demo','keys','audioCheck','tempo'")
            text = replace_once(text, "['url','Open from URL…'],", "")
            text = replace_once(text, "null,['updates','Check for Updates'],", "")
            text += "\n" + (ROOT / "devices.js").read_text(encoding="utf8")
            if mac:
                text = replace_once(text, "let action=e.ctrlKey?", "let action=(e.metaKey||e.ctrlKey)?")
        if mac:
            text = text.replace("Ctrl+", "Cmd+").replace("Ctrl +", "Cmd +")
        (OUT / name).write_text(text, encoding="utf-8")
    from multitrack import stage
    stage(OUT)
    # The source ICO already contains a complete 256px RGBA PNG.
    icons = ROOT / "icons"
    icons.mkdir(exist_ok=True)
    ico = (ROOT.parent / "desktop" / "Wavecut.ico").read_bytes()
    (icons / "icon.ico").write_bytes(ico)
    for i in range(struct.unpack_from("<H", ico, 4)[0]):
        w, h, n, start = struct.unpack_from("<BB6xII", ico, 6 + i*16)
        if w == h == 0 and ico[start:start+8] == b"\x89PNG\r\n\x1a\n":
            (icons / "icon.png").write_bytes(ico[start:start+n])
            return
    raise ValueError("Missing Wavecut application icon")


if __name__ == "__main__":
    prepare(sys.platform == "darwin")
