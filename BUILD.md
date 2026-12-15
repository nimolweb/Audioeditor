# Building Wavecut

Use PowerShell on Windows 10 or 11 x64. The working copy already contains the compiler inputs in deps and the WiX tools in work\wix. The separate source archive omits these binaries.

## Rebuild

1. Open PowerShell in the project folder. Check that the desktop app is closed before rebuilding its files.
2. In a fresh checkout or extracted source archive, run **.\restore.ps1** once. It downloads the pinned WebView2 SDK from NuGet, imageio-ffmpeg and pyrnnoise Windows packages from PyPI, and WiX 3.14.1 binaries from the official GitHub release. It checks each archive's SHA-256 before extraction. No global development tools are installed.
3. Run **.\build.ps1**. To compile just the unpacked executable and its files, run **.\build.ps1 -PortableOnly**. The compiler is csc.exe in the Windows .NET Framework 4 directory. Visual Studio, Node.js and a local server are unnecessary.
4. Run **.\dist\Wavecut\Wavecut.exe**. You can also pass one local media or session path on the command line. The full build produces a ZIP and a per-user MSI in dist.

To leave an older portable copy running, use **.\build.ps1 -Versioned**. This release builds into **dist\Wavecut-1.2.2** and uses that folder name in the ZIP. The MSI, ZIP and update file keep their usual names in dist. For this build, pass **-AppDir dist\Wavecut-1.2.2** to the voice and update tests below. The package test reads the folder from the generated installer project.

The 1.2.2 installer has a new product code and keeps the UpgradeCode of prior versions. Before releasing a further upgrade, increase the product version, assign a new Product Id in desktop\Wavecut.wxs and keep the UpgradeCode stable. Update AssemblyVersion in desktop\Main.cs and the release notes in build.ps1. If distributing, review licenses\Components.txt. The builds are unsigned.

Both themes use the shared --ui-border value on :root in app\style.css. Each component supplies the border color and any corner radius.

## Release updates

The full build generates dist\wavecut-update.json with a three-part version, release notes and SHA-256 hashes of the finished packages. Keep Wavecut-Setup-x64.msi and Wavecut-Portable-x64.zip alongside this file. For another local folder or a trusted HTTPS server, copy both packages first and the JSON file last. A portable-only build leaves the release metadata unchanged.

The installed app uses the installer location recorded in HKCU\Software\Wavecut\UpdateOrigin. The portable app checks the parent of the Wavecut folder. Each edition can remember a different source in its local WebView2 profile. The user initiates every check and save. The Windows app reads up to 64 KiB of metadata, compares numeric versions, then verifies the selected package before writing the final file. The checksum detects corrupt or mismatched downloads. It cannot authenticate a release from an untrusted source.

## Project map

| File | Purpose |
| --- | --- |
| desktop\Main.cs | Windows shell, local WebView2 host, dialogs, microphone permissions and messages |
| desktop\Engine.cs | Disk-backed audio clips, effects, codec calls, sessions and exports |
| desktop\VoiceCleaner.cs | RNNoise native interface, stereo block processing, latency compensation and progress |
| desktop\Updates.cs | Local and HTTPS release checks, numeric versions and package verification |
| desktop\Wavecut.wxs | Installer components, UI and shortcuts |
| app\index.html, app\style.css and app\classic.css | Shared interface, Modern layout and Classic layout |
| app\editor.js | Clip ranges, history, transport, playback scheduling and recording |
| app\wave.js | Waveform, overview, selection gestures and FFT displays |
| app\effects.js | Effects, preview settings, audio tags, export and tempo tools |
| app\ui.js | Menus, keyboard shortcuts, commands and dialog state |
| app\updates.js | Update source selection, check results and save controls |
| app\recorder.js | AudioWorklet capture of stereo floating-point samples |
| app\Practice.flac | Short spoken editing tutorial made with Windows text-to-speech |

Working audio is stored as immutable, interleaved stereo float32 PCM at 48 kHz. A timeline is a list of source identifiers, frame offsets and lengths. Undo restores earlier lists. Session files start with WCV1, a little-endian header length, UTF-8 JSON metadata and the rendered PCM. They do not depend on the original source path.

## Check a build

Run these commands from the project root in PowerShell.

~~~powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /out:work\AudioTests.exe /reference:System.Web.Extensions.dll desktop\Engine.cs desktop\VoiceCleaner.cs tests\AudioTests.cs
.\work\AudioTests.exe
.\tests\voice.ps1
.\tests\updates.ps1
.\tests\check.ps1
.\tests\packages.ps1
~~~

The audio tests use only the bundled spoken practice file and generated local outputs. They test a link served on the loopback interface, all export codecs, MP3 tags, session recovery, reversal, normalization and cancellation. The desktop test builds a separate CHECK executable, uses a simulated media stream instead of the microphone, and writes screenshots and result.txt to work\check. The package check extracts the MSI through WiX, compares each payload with the standalone build, checks the ZIP, and verifies MSI shortcut and dialog references. It never registers an installation.

The voice tests load the release assembly and RNNoise DLL, measure level and alignment on speech with added hiss, exercise cancellation, check independent channels and irregular edit boundaries, and write a before/after WAV pair under work. This DLL processes 480-sample frames and has 960 samples of delay. Run the timing test again before changing DLL versions.

Hardware recording, listening quality on individual sound devices, and a complete install/uninstall cycle are separate manual checks. Uninstall is available through Windows Settings for an installed copy.
