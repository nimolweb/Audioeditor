"""Fail closed if any original source or restored dependency differs."""
import hashlib
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[1]
def git(*args):
    return subprocess.check_output(["git", *args], cwd=root)
def verify(manifest, source=False):
    rows = (root / "docs" / manifest).read_text(encoding="utf-8").splitlines()
    seen = set()
    for row in rows:
        digest, name = row.split("  ", 1)
        path = root / name
        assert name not in seen and path.resolve().is_relative_to(root), name
        seen.add(name)
        if source:
            for ref in ("refs/tags/v1.2.2-source", "refs/remotes/origin/backup/original-v1.2.2"):
                assert hashlib.sha256(git("show", f"{ref}:{name}")).hexdigest() == digest, (ref, name)
            current = path.read_bytes()
            assert current == git("show", f"HEAD:{name}"), ("working tree differs", name)
            if name == "desktop/Engine.cs":
                # Allow exactly the reviewed MP3 encoder boundary change, not arbitrary edits.
                original = git("show", f"refs/tags/v1.2.2-source:{name}")
                needle = b"if(index==5)settings+="
                assert original.count(needle) == 1
                start = original.index(needle)
                line_start = original.rfind(b"\n", 0, start) + 1
                indent = original[line_start:start]
                newline = b"\r\n" if b"\r\n" in original else b"\n"
                addition = indent + b"// LAME requires bounded encoder input; keep float32 in the editor and use integer PCM only for MP3 export." + newline + indent + b'if(index==2)settings+=" -sample_fmt s32p";' + newline
                assert current == original[:line_start] + addition + original[line_start:], ("unreviewed engine change", name)
            else:
                assert hashlib.sha256(current).hexdigest() == digest, name
        else:
            assert hashlib.sha256(path.read_bytes()).hexdigest() == digest, name
    assert len(seen) == (41 if source else 5)
    if source:
        assert git("rev-parse", "refs/tags/v1.2.2-source").strip() == b"77156e129e3280094b35988838f040243285c737", "Original source tag moved"
        assert git("rev-parse", "refs/remotes/origin/backup/original-v1.2.2").strip() == b"77156e129e3280094b35988838f040243285c737", "Original backup moved"
        for ref in ("refs/tags/v1.2.2-source", "refs/remotes/origin/backup/original-v1.2.2"):
            files = set(git("ls-tree", "-r", "--name-only", ref).decode().splitlines())
            assert files == seen, ref
    print(f"Verified {len(seen)} original files against preserved refs; 40 unchanged and 1 exact reviewed MP3 patch in development" if source else f"Verified {len(seen)} files from {manifest}")
if __name__ == "__main__":
    if sys.argv[1:] == ["source"]:
        verify("ORIGINAL-SOURCE-SHA256.txt", True)
    elif sys.argv[1:] == ["dependencies"]:
        verify("BASELINE-DEPENDENCIES-SHA256.txt")
    else:
        raise SystemExit("usage: verify-baseline.py source|dependencies")
