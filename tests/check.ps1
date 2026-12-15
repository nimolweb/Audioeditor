$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$dest = Join-Path (Get-Location) 'work\check'
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Copy-Item -LiteralPath app -Destination $dest -Force -Recurse
Copy-Item -Path deps\* -Destination $dest -Force
Copy-Item -LiteralPath tests\ui-check.js -Destination $dest
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $compiler /nologo /target:winexe /platform:x64 /define:CHECK /optimize+ /out:work\check\Check.exe /win32icon:desktop\Wavecut.ico /reference:System.Web.Extensions.dll /reference:deps\Microsoft.Web.WebView2.Core.dll /reference:deps\Microsoft.Web.WebView2.WinForms.dll desktop\Main.cs desktop\Engine.cs desktop\VoiceCleaner.cs desktop\Updates.cs
if($LASTEXITCODE){throw 'Compilation failed'}
$fixture=@{product='Wavecut';version=[Reflection.AssemblyName]::GetAssemblyName("$dest\Check.exe").Version.ToString(3);portableSha256=('a'*64)}
$fixture | ConvertTo-Json | Set-Content -LiteralPath 'work\wavecut-update.json' -Encoding UTF8
$fixture.version='1.10.0'
$fixture.notes='New features <b>available</b>'
$fixture | ConvertTo-Json | Set-Content -LiteralPath "$dest\future.json" -Encoding UTF8
$task = Start-Process -FilePath "$dest\Check.exe" -WindowStyle Hidden -PassThru
if(-not $task.WaitForExit(90000)){throw 'UI check timed out'}
if ($task.ExitCode -ne 0){Get-Content -LiteralPath "$dest\failure.txt";throw 'Desktop test failed'}
Get-Content -LiteralPath "$dest\result.txt"
if((Get-Content -LiteralPath "$dest\result.txt" -Raw | ConvertFrom-Json).fail.Count){throw 'A desktop check failed'}
