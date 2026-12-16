"""Stage only exact, hash-checked runtime files beside the development binary."""
import hashlib
import io
import json
from pathlib import Path
import platform
import sys
import subprocess
import tempfile
import urllib.request
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent


def download(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read(100 * 1024 * 1024)


def restore(profile):
    arch = {"amd64": "x86_64", "arm64": "aarch64"}.get(platform.machine().lower(), platform.machine().lower())
    target = {"win32": "windows", "darwin": "macos"}[sys.platform] + "-" + arch
    files = json.loads((ROOT / "runtime.json").read_text())[target]
    dest = ROOT / "target" / profile / "runtime"
    dest.mkdir(parents=True, exist_ok=True)
    for name, (wheel, archive_hash, member, digest) in files.items():
        path = dest / name
        if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            package, version = wheel.split("-")[:2]
            index = json.loads(download(f"https://pypi.org/pypi/{package}/{version}/json"))
            url = next(row["url"] for row in index["urls"] if row["filename"] == wheel)
            if not url.startswith("https://files.pythonhosted.org/"):
                raise ValueError("Unexpected archive host")
            archive = download(url)
            if hashlib.sha256(archive).hexdigest() != archive_hash:
                raise ValueError(f"Archive mismatch for {wheel}")
            with ZipFile(io.BytesIO(archive)) as z:
                data = z.read(member)
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Runtime mismatch for {name}")
            stage = path.with_suffix(".stage")
            stage.write_bytes(data)
            stage.chmod(0o755)
            stage.replace(path)
        print(target, name, digest)


def build_rubberband():
    # Upstream single-file build uses vDSP on Mac. Verify the exact Git object
    # in a clean directory, with no mutable branch, submodule or build script.
    revision = "1d95888bec3ae0a17c0c4af791810d5a63f6bc35"
    dest = ROOT / "target" / "rubberband"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory:
        def run(*args):
            subprocess.run(args, cwd=directory, check=True)
        run("git", "init", "-q")
        run("git", "fetch", "--depth=1", "https://github.com/breakfastquay/rubberband.git", revision)
        run("git", "checkout", "--detach", revision)
        run("clang++", "-std=c++17", "-O2", "-fPIC", "-c", "single/RubberBandSingle.cpp", "-o", "rubberband.o")
        run("ar", "rcs", "librubberband.a", "rubberband.o")
        (dest / "librubberband.a").write_bytes(Path(directory, "librubberband.a").read_bytes())


if __name__ == "__main__":
    restore("release" if sys.argv[1:] == ["--release"] else "debug")
    if sys.platform == "darwin":
        build_rubberband()
