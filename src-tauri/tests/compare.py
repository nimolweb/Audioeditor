"""Compare measurements across native jobs without transferring recordings."""
import array
import json
import math
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys

ROOT = Path("target/desktop-check")


def reference():
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe = Path("target/debug/runtime/Reference.exe")
    subprocess.run([csc, "/nologo", "/optimize+", "/platform:x64", f"/out:{exe}",
                    "/reference:System.Web.Extensions.dll", Path("../desktop/Engine.cs").resolve(),
                    Path("../desktop/VoiceCleaner.cs").resolve(), Path("tests/Reference.cs").resolve()], check=True)
    subprocess.run([exe.resolve()], check=True)


def measure(path):
    values = array.array("f")
    values.frombytes(path.read_bytes())
    if sys.byteorder != "little":
        values.byteswap()
    n = len(values)//2
    assert n and len(values) == 2*n
    # Level alone cannot detect a polarity or channel mapping error. The
    # asymmetric stereo signal has a different amplitude and sign on each side.
    if path.stem in ("invert","swap","mono","left","right","reverse"):
        source = array.array("f")
        source.frombytes((ROOT / "calibration.pcm").read_bytes())
        if sys.byteorder != "little":
            source.byteswap()
        left,right = source[::2],source[1::2]
        mid = [(x+y)/2 for x,y in zip(left,right)]
        expected = {"invert":([-x for x in left],[-x for x in right]),
                    "swap":(right,left),"mono":(mid,mid),"left":(left,left),
                    "right":(right,right),"reverse":(left[::-1],right[::-1])}[path.stem]
        assert len(values) == len(source)
        error = max(abs(x-y) for side in (0,1) for x,y in zip(values[side::2],expected[side]))
        assert error <= 2e-6, (path.stem,error)
        print(f"PASS {path.stem} stereo sample check max_error={error}")
    levels = []
    for side in (0, 1):
        channel = values[side::2]
        for i in range(4):
            block = channel[n*i//4:n*(i+1)//4]
            levels.append(round(math.sqrt(sum(x*x for x in block)/len(block)), 8))
    if path.stem in ("pitch", "speed", "speedFollow"):
        # Ignore filter startup and flushing on a known 440 Hz calibration input.
        mid = values[2*(n//4):2*(3*n//4):2]
        # Interpolate each rising zero crossing. Measure 10-period windows,
        # so isolated extra crossings cannot shift the estimated fundamental.
        crossings = [i - x/(y-x) for i,(x,y) in enumerate(zip(mid,mid[1:])) if x <= 0 < y]
        assert len(crossings) > 100
        frequency = [480000/(b-a) for a,b in zip(crossings,crossings[10:])]
        freq = statistics.median(frequency)
        hz = {"pitch":440*2**(2/12), "speed":440, "speedFollow":484}[path.stem]
        assert abs(hz-freq) <= 3, (path.stem,hz,freq)
        print(f"PASS {path.stem} measured={freq:.2f}Hz expected={hz:.2f}Hz")
    return [n, *levels]


def summarize():
    windows = sys.platform == "win32"
    key = "windows" if windows else ("intel" if platform.machine() == "x86_64" else "arm")
    folder = ROOT / ("reference" if windows else "rendered")
    requests = json.loads((ROOT / "requests.json").read_text())
    summary = {name:measure(folder / (name + ".pcm")) for name in requests}
    assert len(summary) == 31
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf8") as out:
        print(key + "=" + json.dumps(summary, separators=(",",":"), allow_nan=False), file=out)


def compare(data):
    win = json.loads(data["windows"])
    assert len(win) == 31
    for target in ("arm", "intel"):
        native = json.loads(data[target])
        assert native.keys() == win.keys()
        for key, (frames, *levels) in win.items():
            n, *actual = native[key]
            assert n == frames and len(actual) == len(levels) == 8, (target,key,n,frames)
            # Compare both channels in four time windows. Platform-specific
            # denoising models and time stretchers are additionally measured
            # by dedicated speech timing and calibration frequency checks.
            limit = 0.1
            deviations = [abs(20*math.log10(max(x,1e-5)/max(y,1e-5)))
                          for x,y in zip(actual,levels)]
            peak = max(deviations)
            print(f"{target} {key} frames={n} largest level delta={peak:.5f}dB")
            assert peak <= limit, (target,key,actual,levels)
        print(f"PASS {target} all 31 Windows reference comparisons")


if __name__ == "__main__":
    if sys.argv[1] == "reference":
        reference()
    elif sys.argv[1] == "summary":
        summarize()
    elif sys.argv[1] == "compare":
        compare(json.loads(os.environ["MEASUREMENTS"]))
    else:
        raise SystemExit("Expected reference, summary or compare")
