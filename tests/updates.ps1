param([string]$AppDir='dist\Wavecut')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$folder=New-Item -ItemType Directory -Path (Join-Path work ('updates-'+[guid]::NewGuid().ToString('N')))
Copy-Item -LiteralPath "$AppDir\Wavecut.exe" -Destination $folder.FullName
$out=Join-Path $folder.FullName 'UpdateTests.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /platform:x64 /optimize+ "/out:$out" "/reference:$AppDir\Wavecut.exe" /reference:System.Web.Extensions.dll tests\UpdateTests.cs
if($LASTEXITCODE){throw 'Update test compilation failed'}
& $out $folder.FullName (Resolve-Path -LiteralPath $AppDir).Path
if($LASTEXITCODE){throw 'Update checks failed'}
