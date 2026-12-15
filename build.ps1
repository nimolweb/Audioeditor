param([switch]$PortableOnly,[switch]$Versioned)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$dest = 'dist\Wavecut'
$xml = Get-Content -LiteralPath 'desktop\Wavecut.wxs' -Raw
if ($Versioned) {
    $dest += '-' + ([xml]$xml).Wix.Product.Version
    $xml = $xml.Replace('dist\Wavecut\Wavecut.exe',"$dest\Wavecut.exe")
}
New-Item -ItemType Directory -Path $dest, 'work' -Force | Out-Null
Copy-Item -LiteralPath 'app','licenses' -Destination $dest -Force -Recurse
Copy-Item -LiteralPath 'deps\ffmpeg.exe','deps\rnnoise.dll','deps\WebView2Loader.dll','deps\Microsoft.Web.WebView2.Core.dll','deps\Microsoft.Web.WebView2.WinForms.dll','README.md' -Destination $dest -Force
& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$dest\Wavecut.exe" /win32icon:desktop\Wavecut.ico /reference:System.Web.Extensions.dll /reference:deps\Microsoft.Web.WebView2.Core.dll /reference:deps\Microsoft.Web.WebView2.WinForms.dll desktop\Main.cs desktop\Engine.cs desktop\VoiceCleaner.cs desktop\Updates.cs
if ($LASTEXITCODE) {throw 'Application compilation failed'}
if ($PortableOnly) {return}
$wix = 'work\wix'
if (!(Test-Path -LiteralPath "$wix\candle.exe")) {throw 'Restore WiX with restore.ps1 first.'}
foreach($pair in @{'ROOTFILES'='';'ASSETS'='\app';'LICENSES'='\licenses'}.GetEnumerator()) {
    $files = Get-ChildItem -LiteralPath ($dest+$pair.Value) -File | Where-Object { $_.Name -ne 'Wavecut.exe' } | Sort-Object Name
    $list = foreach($file in $files) {
        $id = $pair.Key+'_'+($file.Name -replace '[^A-Za-z0-9]','_')
        '<File Id="'+$id+'" Source="'+$dest+$pair.Value+'\'+$file.Name+'"/>'
    }
    $xml = $xml.Replace('<!-- '+$pair.Key+' -->',($list -join [Environment]::NewLine))
}
Set-Content -LiteralPath 'work\Wavecut.wxs' -Value $xml -Encoding UTF8
& "$wix\candle.exe" -nologo -arch x64 -out work\Wavecut.wixobj work\Wavecut.wxs
if($LASTEXITCODE){throw 'WiX compilation failed'}
& "$wix\light.exe" -nologo -ext WixUIExtension -sval -sacl -spdb -out dist\Wavecut-Setup-x64.msi work\Wavecut.wixobj
if($LASTEXITCODE){throw 'WiX linker failed'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=Join-Path $PSScriptRoot 'dist\Wavecut-Portable-x64.zip'
if(Test-Path -LiteralPath $zip){[IO.File]::Delete($zip)}
# Explicit ZIP paths avoid .NET Framework's legacy backslash separator behavior.
Add-Type -AssemblyName System.IO.Compression
$zipRoot=(Resolve-Path -LiteralPath $dest).Path
$zipPrefix=(Split-Path -Leaf $zipRoot)+'/'
$archive=[IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
try {
    Get-ChildItem -LiteralPath $zipRoot -Recurse -File | Sort-Object FullName | ForEach-Object {
        $entryName=$zipPrefix+$_.FullName.Substring($zipRoot.Length+1).Replace('\','/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$_.FullName,$entryName,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally {$archive.Dispose()}
$version=[Reflection.AssemblyName]::GetAssemblyName((Resolve-Path "$dest\Wavecut.exe").Path).Version.ToString(3)
if(([xml]$xml).Wix.Product.Version -ne $version){throw 'Installer and executable versions differ'}
$release=[ordered]@{
    product='Wavecut'
    version=$version
    notes='All buttons now have a 2 px solid border, including Open audio, Record, menus and playback controls in both themes.'
    installerSha256=(Get-FileHash -LiteralPath 'dist\Wavecut-Setup-x64.msi').Hash
    portableSha256=(Get-FileHash -LiteralPath $zip).Hash
}
$release | ConvertTo-Json | Set-Content -LiteralPath 'dist\wavecut-update.json' -Encoding UTF8
Get-Content -LiteralPath 'dist\wavecut-update.json'
