"""Local preview server for the unpacked browser build."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import webbrowser

if __name__=="__main__":
    path=Path(__file__).resolve().parent/"Wavecut-Web"
    if not path.exists():path=path.parent/"site"
    assert (path/"engine.wasm").is_file(),"Extract or build the complete web folder first"
    server=ThreadingHTTPServer(("127.0.0.1",8754),partial(SimpleHTTPRequestHandler,directory=str(path)))
    print("Wavecut is running at http://127.0.0.1:8754/ — press Ctrl+C to stop.")
    webbrowser.open("http://127.0.0.1:8754/")
    server.serve_forever()
