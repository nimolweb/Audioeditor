"""Assemble independent preview packages, then test their installed contents."""
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import urllib.request
from zipfile import ZipFile, ZIP_DEFLATED
from xml.etree.ElementTree import Element, SubElement, ElementTree

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "src-tauri"
OUT = ROOT / "packages"
OUT.mkdir(exist_ok=True)
WIN = sys.platform == "win32"
ARCH = "x64" if WIN else platform.machine()
EXE = "Wavecut.exe" if WIN else "Wavecut"
VER = "1.3.0"
LABEL = "Wavecut Preview"
NAME = "Wavecut-1.3.0-preview2a"
run = lambda *args, **kw: subprocess.run(args, check=True, **kw)


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def inventory(root):
    return {p.relative_to(root).as_posix(): digest(p) for p in root.rglob("*") if p.is_file()}


def copy_runtime(folder):
    runtime = folder / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    pin_file = APP / "runtime.json"
    if not WIN and ARCH == "x86_64":
        pin_file = APP / "target/release/runtime/runtime.json"
        shutil.copy2(pin_file.with_name("Intel-sources.zip"), OUT/(NAME+"-Intel-sources.zip"))
    pins = json.loads(pin_file.read_text())
    target = "windows-x86_64" if WIN else "macos-" + ("aarch64" if ARCH=="arm64" else ARCH)
    for name, (_, _, _, checksum) in pins[target].items():
        binary = runtime / name
        shutil.copy2(APP / "target/release/runtime" / name, binary)
        assert digest(binary) == checksum
    licenses = folder / "licenses"
    shutil.copytree(ROOT / "licenses", licenses)
    shutil.copy2(ROOT / "ci/THIRD-PARTY.md", licenses)
    shutil.copy2(pin_file, licenses)
    metadata = json.loads(subprocess.check_output(["cargo","metadata","--locked","--format-version","1",
        "--manifest-path",str(APP/"Cargo.toml")]))
    packages = [{"name":p["name"],"version":p["version"],"license":p["license"],
                 "source":p["source"]} for p in metadata["packages"]]
    sbom = {"revision":os.environ.get("GITHUB_SHA"),"target":target,"cargoDependencyGraph":packages,
            "runtime":pins[target],"staticMacSources":{} if WIN else {
            "rnnoise":"2e3c812c62c32b3ac486c3cd4f4894e6f57d45fd","rubberband":"1d95888bec3ae0a17c0c4af791810d5a63f6bc35"}}
    (licenses / "dependencies.json").write_text(json.dumps(sbom,indent=2),encoding="utf8")
    print("PASS runtime integrity and dependency inventory",target,len(packages),flush=True)


def launch(exe):
    # Runs on a disposable OS runner. Do not touch the user's existing install.
    run(exe,"--verify-runtime",timeout=65)
    process = subprocess.Popen([str(exe)],cwd=exe.parent)
    try:
        time.sleep(6)
        assert process.poll() is None, (exe,process.returncode)
        print("PASS packaged process launch",exe.name,flush=True)
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=20)


def windows(tmp):
    app = tmp / "preview"
    copy_runtime(app)
    shutil.copy2(APP / "target/release/wavecut-desktop.exe",app / EXE)
    expected=inventory(app)
    portable=OUT / (NAME+"-Windows-x64.zip")
    with ZipFile(portable,"w",compression=ZIP_DEFLATED,compresslevel=6) as z:
        for path in sorted(expected):
            z.write(app/path,LABEL+"/"+path)
    with ZipFile(portable) as z:
        assert z.testzip() is None
        z.extractall(tmp/"unzipped")
    extracted=tmp/"unzipped"/LABEL
    assert inventory(extracted)==expected
    launch(extracted / EXE)
    wix=tmp/"wix"
    archive=tmp/"wix.zip"
    urllib.request.urlretrieve("https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip",archive)
    assert digest(archive)=="6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31"
    with ZipFile(archive) as z: z.extractall(wix)
    doc=Element("Wix",xmlns="http://schemas.microsoft.com/wix/2006/wi")
    product=SubElement(doc,"Product",Id="*",Language="1033",Name=LABEL,Manufacturer="Wavecut",
                       Version=VER,UpgradeCode="AD021402-988C-42C6-9211-E5E8F9DB1C32")
    SubElement(product,"Package",InstallerVersion="500",Compressed="yes",InstallScope="perUser",Platform="x64")
    SubElement(product,"MajorUpgrade",AllowSameVersionUpgrades="yes",DowngradeErrorMessage="A newer Wavecut Preview is installed.")
    SubElement(product,"MediaTemplate",EmbedCab="yes",CompressionLevel="high")
    SubElement(product,"Icon",Id="Wavecut.ico",SourceFile=str(APP/"icons/icon.ico"))
    SubElement(product,"Property",Id="ARPPRODUCTICON",Value="Wavecut.ico")
    target=SubElement(product,"Directory",Id="TARGETDIR",Name="SourceDir")
    local=SubElement(target,"Directory",Id="LocalAppDataFolder")
    base=SubElement(local,"Directory",Id="INSTALLDIR",Name=LABEL)
    SubElement(target,"Directory",Id="ProgramMenuFolder")
    feature=SubElement(product,"Feature",Id="Main",Title=LABEL,Level="1")
    dirs={".":base}
    for i,name in enumerate(sorted(expected)):
        rel=Path(name)
        parent=rel.parent.as_posix()
        if parent not in dirs:
            assert len(rel.parts)==2
            dirs[parent]=SubElement(base,"Directory",Id="Dir"+str(i),Name=parent)
        ident="Part"+str(i)
        c=SubElement(dirs[parent],"Component",Id=ident,Guid=str(uuid.uuid5(uuid.NAMESPACE_URL,"https://github.com/nimolweb/Audioeditor/preview/"+name)).upper(),Win64="yes")
        SubElement(c,"File",Id="File"+str(i),Name=rel.name,Source=str(app/rel))
        SubElement(c,"RegistryValue",Root="HKCU",Key=r"Software\Wavecut\Preview",Name=ident,Type="integer",Value="1",KeyPath="yes")
        if name==EXE:
            SubElement(c,"Shortcut",Id="StartWavecut",Name=LABEL,Directory="ProgramMenuFolder",
                       Target="[INSTALLDIR]Wavecut.exe",WorkingDirectory="INSTALLDIR",Icon="Wavecut.ico")
        SubElement(feature,"ComponentRef",Id=ident)
    spec=tmp/"preview.wxs"
    obj=tmp/"preview.wixobj"
    dest=OUT/(NAME+"-Windows-x64.msi")
    ElementTree(doc).write(spec,encoding="utf-8",xml_declaration=True)
    run(wix/"candle.exe","-nologo","-arch","x64","-out",obj,spec)
    run(wix/"light.exe","-nologo","-sval","-sacl","-spdb","-out",dest,obj)
    installed=Path(os.environ["LOCALAPPDATA"])/LABEL
    assert not installed.exists()
    log=tmp/"install.log"
    try:
        run("msiexec.exe","/i",dest,"/qn","/norestart","/L*v",log,timeout=150)
    except Exception:
        if log.exists(): print(log.read_text(errors="replace")[-3500:])
        raise
    try:
        assert inventory(installed)==expected
        assert (Path(os.environ["APPDATA"])/"Microsoft/Windows/Start Menu/Programs"/(LABEL+".lnk")).exists()
        launch(installed / EXE)
    finally:
        run("msiexec.exe","/x",dest,"/qn","/norestart",timeout=120)
    assert not (installed/EXE).exists()
    print("PASS MSI install, Start menu, portable ZIP, uninstall and identical files",len(expected))


def macos(tmp):
    source=tmp/"image"
    bundle=source/(LABEL+".app")
    contents=bundle/"Contents"
    binary=contents/"MacOS"/EXE
    binary.parent.mkdir(parents=True)
    resources=contents/"Resources"
    copy_runtime(resources)
    shutil.copy2(APP/"target/release/wavecut-desktop",binary)
    config=plistlib.loads((APP/"Info.plist").read_bytes())
    config.update(CFBundleName=LABEL,CFBundleDisplayName=LABEL,CFBundleExecutable=EXE,CFBundlePackageType="APPL",
                  CFBundleIdentifier="com.nimolweb.wavecut.dev",CFBundleShortVersionString=VER,CFBundleVersion="130.3",
                  CFBundleIconFile="Wavecut.icns",LSMinimumSystemVersion="15.0",NSHighResolutionCapable=True)
    (contents/"Info.plist").write_bytes(plistlib.dumps(config))
    icons=tmp/"Wavecut.iconset"
    icons.mkdir()
    for size in (16,32,128,256,512):
        for scale in (1,2):
            name=f"icon_{size}x{size}"+("@2x" if scale==2 else "")+".png"
            run("sips","-z",str(size*scale),str(size*scale),APP/"icons/icon.png","--out",icons/name,stdout=subprocess.DEVNULL)
    run("iconutil","-c","icns",icons,"-o",resources/"Wavecut.icns")
    run("plutil","-lint",contents/"Info.plist")
    run("lipo",binary,"-verify_arch",ARCH)
    run("codesign","--force","--sign","-","--timestamp=none",bundle)
    run("codesign","--verify","--strict",bundle)
    os.symlink("/Applications",source/"Applications")
    expected=inventory(bundle)
    dest=OUT/(NAME+"-macOS-"+ARCH+".dmg")
    run("hdiutil","create","-quiet","-srcfolder",source,"-volname",LABEL,"-format","UDZO",dest)
    run("hdiutil","verify","-quiet",dest)
    mount=tmp/"mounted"
    run("hdiutil","attach","-nobrowse","-readonly","-mountpoint",mount,dest)
    copy=tmp/"installed"/bundle.name
    copy.parent.mkdir()
    try:
        run("ditto",mount/bundle.name,copy)
    finally:
        run("hdiutil","detach",mount)
    assert inventory(copy)==expected
    run("codesign","--verify","--strict",copy)
    launch(copy/"Contents/MacOS"/EXE)
    print("PASS mounted DMG, copied app, ad-hoc signature, architecture and identical files",len(expected))


if __name__ == "__main__":
    assert os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
    with tempfile.TemporaryDirectory() as tmp:
        (windows if WIN else macos)(Path(tmp))
