"""Build the Intel Mac audio helper from verified source, without nonfree codecs."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile

XIPH = "https://ftp.osuosl.org/pub/xiph/releases/"
SOURCES = {
    "libogg-1.3.6.tar.gz": ("83e6704730683d004d20e21b8f7f55dcb3383cdf84c0daedf30bde175f774638",
        XIPH+"ogg/", "https://github.com/xiph/ogg/releases/download/v1.3.6/"),
    "libvorbis-1.3.7.tar.xz": ("b33cc4934322bcbf6efcbacf49e3ca01aadbea4114ec9589d1b1e9d20f72954b",
        XIPH+"vorbis/", "https://github.com/xiph/vorbis/releases/download/v1.3.7/"),
    "opus-1.6.1.tar.gz": ("6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1",
        XIPH+"opus/", "https://downloads.xiph.org/releases/opus/"),
    "lame-3.100.tar.gz": ("0844b9eadb4aacf8000444621451277de365041cc1d97b7f7a589da0b7a23899310afd4e4d81114b9912aa97832621d20588034715573d417b2923948c08634b",
        "https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz",
        "https://downloads.sourceforge.net/project/lame/lame/3.100/"),
    "ffmpeg-7.1.6.tar.xz": ("d1406dea139dba8b99409d78222272fe25fe30cc5dad7e11c70874f45e4ed17f",
        "https://ffmpeg.org/releases/", "https://www.ffmpeg.org/releases/")
}

def fetch(path, pin, *sources):
    for base in sources:
        try:
            with urlopen(base+path.name if base.endswith("/") else base, timeout=75) as f:
                buf = f.read(32*1024*1024)
            if hashlib.new("sha256" if len(pin)==64 else "sha512", buf).hexdigest() != pin:
                raise ValueError("archive digest mismatch")
            path.write_bytes(buf)
            print("Verified", path.name, flush=True)
            return
        except (OSError, ValueError) as ex:
            print(path.name, ex, flush=True)
    raise RuntimeError("No verified source for "+path.name)

def build(dest):
    with tempfile.TemporaryDirectory(prefix="wavecut-") as tmp:
        root = Path(tmp)
        prefix = root/"libs"
        env = dict(os.environ, PKG_CONFIG_LIBDIR=str(prefix/"lib/pkgconfig"), PKG_CONFIG_PATH="",
                   CPPFLAGS="-I"+str(prefix/"include"), LDFLAGS="-L"+str(prefix/"lib"),
                   CFLAGS="-O2 -Wno-error=implicit-function-declaration -Wno-error=int-conversion")
        def run(*args):
            with (root/"build.log").open("w") as log:
                status = subprocess.run(args, cwd=src, env=env, stdout=log, stderr=subprocess.STDOUT)
            if status.returncode:
                print((root/"build.log").read_text(errors="replace")[-3500:])
                status.check_returncode()
        jobs = "-j"+str(min(8, os.cpu_count() or 2))
        for name, spec in SOURCES.items():
            path = root/name
            fetch(path,*spec)
            src = root/name.split(".tar")[0]
            with tarfile.open(path) as tar:
                tar.extractall(root, filter="data")
            if not name.startswith("ffmpeg"):
                flags = []
                if name.startswith("lame"):
                    flags = ["--disable-frontend","--disable-decoder"]
                if name.startswith("libvorbis"):
                    flags = ["--disable-oggtest", "--with-ogg="+str(prefix)]
                if name.startswith("opus"):
                    flags = ["--disable-extra-programs","--disable-doc"]
                # Old libvorbis autoconf adds a flag removed from Apple's linker.
                cfg = src/"configure"
                data = cfg.read_bytes()
                if b"-force_cpusubtype_ALL" in data:
                    cfg.write_bytes(data.replace(b"-Wl,-force_cpusubtype_ALL",b"").replace(b"-force_cpusubtype_ALL",b""))
                run("./configure","--prefix="+str(prefix),"--disable-shared","--enable-static",*flags)
                run("make",jobs)
                run("make","install")
                continue
            codecs = (src/"libavcodec/allcodecs.c").read_text().split("/* audio codecs */")[1].split("/* subtitles */")[0]
            decoders = re.findall(r"\bff_(\w+)_decoder;", codecs)
            assert {"pcm_f32le","flac","aac","opus","vorbis","wmav2"} <= set(decoders)
            run("./configure","--disable-autodetect","--disable-network","--disable-x86asm",
                "--disable-debug","--disable-doc","--disable-ffprobe","--disable-ffplay",
                "--disable-shared","--enable-static","--disable-everything","--enable-ffmpeg",
                "--extra-cflags=-I"+str(prefix/"include"),"--extra-ldflags=-L"+str(prefix/"lib"),
                "--pkg-config-flags=--static","--enable-libvorbis","--enable-libopus","--enable-libmp3lame",
                "--enable-protocol=file,pipe","--enable-decoder="+",".join(decoders),
                "--enable-encoder=pcm_s16le,pcm_s24le,pcm_s16be,pcm_f32le,aac,wmav2,libvorbis,libopus,flac,libmp3lame",
                "--enable-muxer=wav,mp3,flac,ogg,opus,ipod,mov,mp4,matroska,webm,asf,aiff,adts,pcm_f32le,ffmetadata",
                "--enable-demuxer=wav,mp3,flac,ogg,mov,matroska,asf,aac,aiff,pcm_f32le",
                "--enable-parser=aac,aac_latm,ac3,flac,mpegaudio,opus,vorbis,alac,dca",
                "--enable-bsf=aac_adtstoasc,extract_extradata",
                "--enable-filter=aresample,acompressor,alimiter,afftdn,atrim,aecho,equalizer,volume,asoftclip,asetrate,highpass,apad,anull,aformat")
            run("make",jobs,"ffmpeg")
        tool = src/"ffmpeg"
        run("lipo",tool,"-verify_arch","x86_64")
        libs = subprocess.check_output(["otool","-L",tool],text=True).splitlines()[1:]
        if not libs or any(not x.strip().startswith(("/usr/lib/","/System/Library/")) for x in libs):
            raise ValueError(libs)
        version = subprocess.check_output([tool,"-version"],text=True)
        license_text = subprocess.check_output([tool,"-L"],text=True,stderr=subprocess.STDOUT)
        if "--enable-nonfree" in version or "Lesser General Public License" not in " ".join(license_text.split()):
            raise ValueError("Unexpected FFmpeg license")
        print(version, flush=True)
        for fmt in ("wav","mp3","flac","ogg","opus","ipod","adts","aiff","asf","webm","mov","matroska","mp4"):
            codec = {"mp3":"libmp3lame","ogg":"libvorbis","opus":"libopus","webm":"libopus",
                     "wav":"pcm_s24le","aiff":"pcm_s16be","flac":"flac","asf":"wmav2","matroska":"flac"}.get(fmt,"aac")
            check = root/"silence"
            subprocess.run([tool,"-v","error","-y","-f","f32le","-ar","48000","-ac","2","-i","pipe:0",
                "-c:a",codec,"-f",fmt,check],input=bytes(48000*8),check=True)
            buf = subprocess.check_output([tool,"-v","error","-i",check,"-f","f32le","pipe:1"])
            assert len(buf)>350000, fmt
        print("PASS Intel audio helper, 13 containers, no external libraries outside macOS", flush=True)
        shutil.copy2(tool,dest/"ffmpeg")
        digest = hashlib.sha256(tool.read_bytes()).hexdigest()
        manifest = {"macos-x86_64":{"ffmpeg":[name,spec[0],"ffmpeg",digest]}}
        (dest/"runtime.json").write_text(json.dumps(manifest,indent=2))
        print("Intel audio SHA256",digest, flush=True)
        if dest.parent.name=="release":
            with ZipFile(dest/"Intel-sources.zip","w") as z:
                for name in SOURCES:
                    z.write(root/name,name)
                z.write(__file__,"intel_audio.py")
                z.writestr("version.txt",version)
                z.writestr("license.txt",license_text)
                z.write(dest/"runtime.json","runtime.json")
                z.writestr("BUILD.txt","On Intel macOS with Python 3.12+, Xcode tools and pkg-config, run\n"
                    "mkdir -p debug/runtime\npython3 -c 'from intel_audio import build, Path; build(Path(\"debug/runtime\").resolve())'\n"
                    "This downloads the same pinned archives. Their unmodified contents are also included here.\n")
