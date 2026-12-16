"""Stage only exact, hash-checked runtime files beside the development binary."""
import hashlib
import io
import json
from pathlib import Path
import platform
import sys
import subprocess
import tempfile
import tarfile
import urllib.request
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent


def download(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read(100 * 1024 * 1024)


def restore(profile):
    arch = {"amd64": "x86_64", "arm64": "aarch64"}.get(platform.machine().lower(), platform.machine().lower())
    target = {"win32": "windows", "darwin": "macos"}[sys.platform] + "-" + arch
    dest = ROOT / "target" / profile / "runtime"
    dest.mkdir(parents=True, exist_ok=True)
    if target == "macos-x86_64":
        from intel_audio import build
        return build(dest)
    files = json.loads((ROOT / "runtime.json").read_text())[target]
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


def source(directory, repo, revision):
    # Fetch the single pinned object into an empty directory without submodules.
    def run(*args):
        subprocess.run(args, cwd=directory, check=True)
    run("git", "init", "-q")
    run("git", "fetch", "--depth=1", f"https://github.com/{repo}.git", revision)
    run("git", "checkout", "--detach", revision)
    return run


def mac_libraries():
    dest = ROOT / "target" / "native"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory:
        run = source(directory, "breakfastquay/rubberband", "1d95888bec3ae0a17c0c4af791810d5a63f6bc35")
        run("clang++", "-std=c++17", "-O2", "-fPIC", "-c", "single/RubberBandSingle.cpp", "-o", "rubberband.o")
        run("ar", "rcs", "librubberband.a", "rubberband.o")
        (dest / "librubberband.a").write_bytes(Path(directory, "librubberband.a").read_bytes())

    with tempfile.TemporaryDirectory() as directory:
        run = source(directory, "xiph/rnnoise", "2e3c812c62c32b3ac486c3cd4f4894e6f57d45fd")
        model = "4ac81c5c0884ec4bd5907026aaae16209b7b76cd9d7f71af582094a2f98f4b43"
        if Path(directory, "model_version").read_text().strip() != model:
            raise ValueError("RNNoise source/model mismatch")
        data = download(f"https://media.xiph.org/rnnoise/models/rnnoise_data-{model}.tar.gz")
        if hashlib.sha256(data).hexdigest() != model:
            raise ValueError("RNNoise model digest mismatch")
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for name in ("rnnoise_data.c", "rnnoise_data.h"):
                member, = [m for m in tar if m.isfile() and Path(m.name).name == name]
                Path(directory, "src", name).write_bytes(tar.extractfile(member).read())
        units = ("denoise", "rnn", "pitch", "kiss_fft", "celt_lpc", "nnet",
                 "nnet_default", "parse_lpcnet_weights", "rnnoise_data", "rnnoise_tables")
        run("clang", "-std=gnu11", "-O2", "-fPIC", "-Iinclude", "-Isrc", "-c",
            *(f"src/{name}.c" for name in units))
        run("ar", "rcs", "librnnoise.a", *(f"{name}.o" for name in units))
        (dest / "librnnoise.a").write_bytes(Path(directory, "librnnoise.a").read_bytes())


if __name__ == "__main__":
    restore("release" if sys.argv[1:] == ["--release"] else "debug")
    if sys.platform == "darwin":
        mac_libraries()
