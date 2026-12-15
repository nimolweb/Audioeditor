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
    reviewed = {
        "desktop/Engine.cs": "dea13048aafd451ac3997daf44945d3a01b82c6b",
        "build.ps1": "430554dcbc1f8163089b2acffc97ea3263f03275",
        "tests/AudioTests.cs": "c99e4570a1de25d453a212a45efb29fd4c9ce51c",
        "tests/packages.ps1": "6aad2586815c57aba7a0839e220e423b016d897d",
    }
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
            if name in reviewed:
                # Pin exact reviewed Git blobs, while checking the immutable originals above.
                assert git("hash-object", "--", name).decode().strip() == reviewed[name], ("unreviewed development change", name)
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
    print(f"Verified {len(seen)} original files against preserved refs; 37 unchanged and 4 exact reviewed development files" if source else f"Verified {len(seen)} files from {manifest}")
if __name__ == "__main__":
    if sys.argv[1:] == ["source"]:
        verify("ORIGINAL-SOURCE-SHA256.txt", True)
    elif sys.argv[1:] == ["dependencies"]:
        verify("BASELINE-DEPENDENCIES-SHA256.txt")
    else:
        raise SystemExit("usage: verify-baseline.py source|dependencies")
