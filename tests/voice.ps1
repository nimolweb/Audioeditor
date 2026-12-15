param([string]$AppDir='dist\Wavecut')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$folder=New-Item -ItemType Directory -Path (Join-Path work ('voice-'+[guid]::NewGuid().ToString('N')))
Copy-Item -LiteralPath "$AppDir\Wavecut.exe","$AppDir\rnnoise.dll" -Destination $folder.FullName
$out=Join-Path $folder.FullName 'VoiceTests.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:x64 /optimize+ "/out:$out" "/reference:$AppDir\Wavecut.exe" tests\VoiceTests.cs
if($LASTEXITCODE){throw 'Voice test compilation failed'}
Write-Output $folder.FullName
& $out $folder.FullName
if($LASTEXITCODE){throw 'Voice tests failed'}
