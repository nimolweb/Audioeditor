"""Collect build evidence for a private Wavecut review. No publication or signing."""
import base64
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tarfile
import tomllib
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
CARGO = Path(os.environ.get("CARGO_HOME", Path.home()/".cargo"))
NOTICE = re.compile(r"^(?:copying|copyright|licen[cs]es?|notice|authors|patents|unlicense|exception|third[-_]party)(?:$|[_. -])", re.I)
LIMIT = 2 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def keep(docs, name, data):
    if len(data) > LIMIT or b"\0" in data:
        raise ValueError("Unexpected notice format in "+name)
    if data.strip():
        docs[name] = data


def rust():
    crates = {}
    for project in ["src-tauri", "web", "native/rnnoise", "audio-core"]:
        lock = tomllib.loads((ROOT/project/"Cargo.lock").read_text(encoding="utf-8"))
        for p in lock["package"]:
            if "source" not in p:
                continue
            if p["source"] != "registry+https://github.com/rust-lang/crates.io-index":
                raise ValueError("Review source for "+p["name"])
            key = p["name"], p["version"]
            checksum, targets = crates.setdefault(key, (p["checksum"], []))
            if checksum != p["checksum"]:
                raise ValueError("Conflicting lockfiles")
            targets.append(project)
    for (name, version), (checksum, targets) in sorted(crates.items()):
        base = f"{name}-{version}"
        files = (CARGO/"registry/cache").glob("*/"+base+".crate")
        path = next((p for p in files if digest(p.read_bytes()) == checksum), None)
        if path is None:
            raise ValueError("Missing or modified Cargo archive "+base)
        docs = {}
        with tarfile.open(path, "r:gz") as archive:
            manifest = archive.extractfile(base+"/Cargo.toml").read().decode()
            package = tomllib.loads(manifest)["package"]
            if (package["name"], package["version"]) != (name, version):
                raise ValueError("Crate metadata mismatch")
            for entry in archive:
                if not entry.isfile() or entry.size > LIMIT:
                    continue
                part = entry.name.removeprefix(base+"/")
                if ("/" not in part and NOTICE.match(part)) or part == package.get("license-file") or part.lower().startswith("licenses/"):
                    keep(docs, part, archive.extractfile(entry).read())
        yield {"type":"cargo", "name":name, "version":version, "sha256":checksum,
               "manifests":targets, "declared":package.get("license"),
               "source":f"https://crates.io/crates/{name}/{version}"}, docs


def npm():
    lock = json.loads((ROOT/"web/package-lock.json").read_bytes())
    for folder, p in sorted(lock["packages"].items()):
        if not folder:
            continue
        name = folder.removeprefix("node_modules/")
        base = (ROOT/"web"/folder).resolve()
        if not base.is_relative_to(ROOT/"web/node_modules"):
            raise ValueError("Invalid npm package path")
        meta = json.loads((base/"package.json").read_bytes())
        if (name, p["version"]) != (meta["name"],meta["version"]):
            raise ValueError("npm package metadata mismatch")
        algo, value = p["integrity"].split("-",1)
        if algo != "sha512":
            raise ValueError("Expected an integrity-locked npm package")
        docs = {}
        for f in base.iterdir():
            if f.is_file() and not f.is_symlink() and NOTICE.match(f.name):
                keep(docs, f.name, f.read_bytes())
        yield {"type":"npm","name":name,"version":p["version"],
               "sha512":base64.b64decode(value,validate=True).hex(),
               "declared":meta.get("license"), "source":p["resolved"],
               "manifests":["web" if name in lock["packages"][""]["dependencies"] else "browser tests"]},docs


def collect(dest):
    catalog, texts = [], {}
    for row, docs in (*rust(), *npm()):
        row["notices"] = {}
        for name, content in sorted(docs.items()):
            filename = "texts/"+digest(content)+".txt"
            texts[filename] = content
            row["notices"][name] = filename
        catalog.append(row)
    data = {"scope":"Locked packages, including development, optional and target-specific entries. This is not a list of linked code.",
            "components":catalog}
    dest.parent.mkdir(exist_ok=True,parents=True)
    with ZipFile(dest,"w",ZIP_DEFLATED) as z:
        z.writestr("catalog.json",json.dumps(data,indent=2,sort_keys=True)+"\n")
        table=io.StringIO()
        writer=csv.writer(table)
        writer.writerow(["Registry","Component","Version","Used by","Declared license","Text count","Source"])
        for row in catalog:
            writer.writerow([row["type"],row["name"],row["version"],", ".join(row["manifests"]),
                             row["declared"] or "review",len(row["notices"]),row["source"]])
        z.writestr("catalog.csv",table.getvalue())
        for name,content in sorted(texts.items()):
            z.writestr(name,content)
    print("PASS package versions",len(catalog),"distinct text files",len(texts))
    print("Review manually",[(r["name"],r["version"]) for r in catalog if not r["notices"]])


if __name__ == "__main__":
    collect(ROOT/"notice-review"/"Wavecut-1.3.0-notices.zip")
