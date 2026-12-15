# Restore build inputs from the pinned Windows binary releases.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Path 'work','deps' -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Get-VerifiedArchive($name,$url,$hash) {
  if(!(Test-Path -LiteralPath $name)){
    if(!$url) {
      $index=Invoke-RestMethod -Uri 'https://pypi.org/pypi/imageio-ffmpeg/0.6.0/json'
      $url=($index.urls | Where-Object {$_.filename -eq 'imageio_ffmpeg-0.6.0-py3-none-win_amd64.whl'}).url
    }
    Invoke-WebRequest -Uri $url -OutFile $name -UseBasicParsing
  }
  if((Get-FileHash -LiteralPath $name -Algorithm SHA256).Hash -ne $hash){throw "SHA256 mismatch in $name"}
}
function Expand-SingleFile($archive,$item,$name){
  $z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $archive).Path)
  try{[IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($item),(Join-Path $PSScriptRoot "deps\$name"),$true)}
  finally{$z.Dispose()}
}
Get-VerifiedArchive 'work\webview2.zip' 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3405.78/microsoft.web.webview2.1.0.3405.78.nupkg' 'D035807B2AABA871E8C014759626F566E96934E6CE6F0587056EE81D5228C373'
Get-VerifiedArchive 'work\ffmpeg.whl' $null '02FA47C83703C37DF6BFE4896AAB339013F62BF02C5EBF2DCE6DA56AF04FFC0A'
Get-VerifiedArchive 'work\wix.zip' 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip' '6AC824E1642D6F7277D0ED7EA09411A508F6116BA6FAE0AA5F2C7DAA2FF43D31'
Expand-SingleFile 'work\webview2.zip' 'lib/net462/Microsoft.Web.WebView2.Core.dll' 'Microsoft.Web.WebView2.Core.dll'
Expand-SingleFile 'work\webview2.zip' 'lib/net462/Microsoft.Web.WebView2.WinForms.dll' 'Microsoft.Web.WebView2.WinForms.dll'
Expand-SingleFile 'work\webview2.zip' 'runtimes/win-x64/native/WebView2Loader.dll' 'WebView2Loader.dll'
Expand-SingleFile 'work\ffmpeg.whl' 'imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe' 'ffmpeg.exe'
Get-VerifiedArchive 'work\pyrnnoise.whl' 'https://files.pythonhosted.org/packages/e3/a0/d15da42873e1a8474c9147de59845345ba91e495e6a2f505dfd30d39cfde/pyrnnoise-0.4.6-py3-none-win_amd64.whl' 'F34C07815581E110A84E820E7ABF452578AD6D2D8AF4B4178E2541D247E2D634'
Expand-SingleFile 'work\pyrnnoise.whl' 'pyrnnoise-0.4.6.data/purelib/pyrnnoise/rnnoise.dll' 'rnnoise.dll'
Expand-Archive -LiteralPath 'work\wix.zip' -DestinationPath 'work\wix' -Force
