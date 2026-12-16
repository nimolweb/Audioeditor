"""Audit locked dependencies. A successful run alone is not release clearance."""
import json, re, subprocess, tomllib
from pathlib import Path

def digest(s):
    return re.fullmatch(r"[a-f0-9]{64}",s)
import ast
script=ast.parse(Path("src-tauri/intel_audio.py").read_text())
archives=next(n.value for n in script.body if isinstance(n,ast.Assign) and n.targets[0].id=="SOURCES")
assert {key.value.split("-")[0] for key in archives.keys}=={"libogg","libvorbis","lame","opus","ffmpeg"}
for key,values in zip(archives.keys,archives.values):
    assert re.fullmatch(r"[a-f0-9]{64}(?:[a-f0-9]{64})?",values.elts[0].value)
    print("PASS Intel source integrity pin",key.value)
for target,files in json.loads(Path("src-tauri/runtime.json").read_text()).items():
    for name,(wheel,archive,member,binary) in files.items():
        assert digest(binary) and digest(archive)
        assert wheel.endswith(".whl") and not Path(member).is_absolute() and ".." not in Path(member).parts
        print("PASS runtime pins",target,name)
for name,entry in json.loads(Path("web/package-lock.json").read_text())["packages"].items():
    if name:
        assert entry["resolved"].startswith("https://registry.npmjs.org/") and entry["integrity"].startswith("sha512-")
        print("PASS npm integrity",name,entry["version"])
failed=False
for path in ["src-tauri","audio-core","native/rnnoise","web"]:
    file=Path(path)/"Cargo.lock"
    crates=tomllib.loads(file.read_text())["package"]
    for crate in crates:
        if "source" in crate:
            assert crate["source"]=="registry+https://github.com/rust-lang/crates.io-index"
            assert digest(crate["checksum"])
    print("PASS locked crate sources",file,len(crates))
    proc=subprocess.run(["cargo","audit","--json","--file",str(file)],stdout=subprocess.PIPE,check=False)
    result=json.loads(proc.stdout)
    assert proc.returncode in (0,1)
    issues=result["vulnerabilities"]
    print("RustSec",path,"database",result.get("database",{}).get("last-commit"),"vulnerabilities",issues["count"])
    for item in issues["list"]:
        print("REVIEW",item["advisory"]["id"],item["package"]["name"],item["package"]["version"],item["versions"]["patched"])
    for category,items in result.get("warnings",{}).items():
        print("Maintenance notices",category,len(items))
    failed|=bool(issues["count"] or proc.returncode)
if failed:raise SystemExit("Review reported dependencies before public distribution")
