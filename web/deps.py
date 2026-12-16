"""Build single-threaded RNNoise, Rubber Band and Opus from pinned sources."""
import hashlib, io, sys, tarfile, tempfile, shutil
from pathlib import Path
from subprocess import check_call

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"src-tauri"))
from restore import source,download
out=root/"web/vendor"
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    base=Path(tmp)
    opus=base/"opus"
    opus.mkdir()
    build=source(opus,"xiph/opus","ddbe48383984d56acd9e1ab6a090c54ca6b735a6")
    build("emcmake","cmake","-S",".","-B","build","-DCMAKE_BUILD_TYPE=Release",
          "-DOPUS_DISABLE_INTRINSICS=ON","-DOPUS_STACK_PROTECTOR=OFF",
          "-DOPUS_BUILD_PROGRAMS=OFF","-DOPUS_BUILD_TESTING=OFF","-DBUILD_TESTING=OFF",
          "-DOPUS_BUILD_SHARED_LIBRARY=OFF","-DCMAKE_POLICY_VERSION_MINIMUM=3.5")
    build("cmake","--build","build","--target","opus","-j","3")
    lib=next((opus/"build").rglob("libopus.a"))
    build("emcc","-O2",str(root/"web/opus.c"),"-Iinclude",str(lib),"--no-entry",
          "-s","MODULARIZE=1","-s","EXPORT_NAME=wavecutOpus","-s","ENVIRONMENT=worker",
          "-o",str(out/"opus.js"))
    shutil.copyfile(opus/"COPYING",out/"Opus.txt")
    rb=base/"rubberband"
    rn=base/"rnnoise"
    rb.mkdir()
    rn.mkdir()
    source(rb,"breakfastquay/rubberband","1d95888bec3ae0a17c0c4af791810d5a63f6bc35")
    run=source(rn,"xiph/rnnoise","2e3c812c62c32b3ac486c3cd4f4894e6f57d45fd")
    model="4ac81c5c0884ec4bd5907026aaae16209b7b76cd9d7f71af582094a2f98f4b43"
    data=download(f"https://media.xiph.org/rnnoise/models/rnnoise_data-{model}.tar.gz")
    assert hashlib.sha256(data).hexdigest()==model
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as tf:
        for name in ("rnnoise_data.c","rnnoise_data.h"):
            item,=[m for m in tf if m.isfile() and Path(m.name).name==name]
            (rn/"src"/name).write_bytes(tf.extractfile(item).read())
    units="denoise rnn pitch kiss_fft celt_lpc nnet nnet_default parse_lpcnet_weights rnnoise_data rnnoise_tables".split()
    run("emcc","-O2","-std=gnu11","-Iinclude","-Isrc","-c",*(f"src/{u}.c" for u in units))
    check_call(["em++","-O2","-std=c++17","-I"+str(rb/"rubberband"),"-I"+str(rn/"include"),
                str(rb/"single/RubberBandSingle.cpp"),str(root/"web/native.cpp"),
                *(str(rn/f"{u}.o") for u in units),"--no-entry","-s","MODULARIZE=1","-s","EXPORT_NAME=wavecutNative",
                "-s","ALLOW_MEMORY_GROWTH=1","-s","ENVIRONMENT=worker",
                "-s","EXPORTED_FUNCTIONS=_voice,_stretch,_malloc,_free","-o",str(out/"native.js")])
    for d,title in [(rb,"RubberBand"),(rn,"RNNoise")]:
        for filename in ("COPYING","LICENSE","LICENSE.txt"):
            if (d/filename).is_file():
                shutil.copyfile(d/filename,out/(title+".txt"))
                break
