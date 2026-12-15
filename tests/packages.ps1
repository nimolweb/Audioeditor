$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
Add-Type -AssemblyName System.IO.Compression.FileSystem
[xml]$xml=Get-Content -LiteralPath 'work\Wavecut.wxs' -Raw
$exe=$xml.SelectSingleNode("//*[local-name()='File' and @Id='WavecutExe']").Source
$root=Split-Path -Parent (Resolve-Path -LiteralPath $exe).Path
$prefix=(Split-Path -Leaf $root)+'/'
$version=[Reflection.AssemblyName]::GetAssemblyName("$root\Wavecut.exe").Version.ToString(3)
$release=Get-Content -LiteralPath 'dist\wavecut-update.json' -Raw | ConvertFrom-Json
if($release.product -ne 'Wavecut' -or $release.version -ne $version){throw 'Invalid release metadata'}
if($release.installerSha256 -ne (Get-FileHash -LiteralPath 'dist\Wavecut-Setup-x64.msi').Hash){throw 'Incorrect MSI checksum'}
if($release.portableSha256 -ne (Get-FileHash -LiteralPath 'dist\Wavecut-Portable-x64.zip').Hash){throw 'Incorrect ZIP checksum'}
Write-Output "Verified release metadata and both package checksums for Wavecut $version."
$expected=Get-ChildItem -LiteralPath $root -Recurse -File
$zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path 'dist\Wavecut-Portable-x64.zip').Path)
try{
  if($zip.Entries.Count -ne $expected.Count){throw 'Unexpected ZIP file count'}
  foreach($file in $expected){
    $key=$prefix+$file.FullName.Substring($root.Length+1).Replace('\','/')
    $entry=$zip.GetEntry($key)
    if($null -eq $entry){throw "Missing canonical ZIP entry: $key"}
    $stream=$entry.Open()
    try{
      if((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash){throw "ZIP mismatch for $key"}
    } finally{$stream.Dispose()}
  }
  Write-Output "Verified $($expected.Count) files in the portable ZIP."
}finally{$zip.Dispose()}
# Dark's decompiler removes standard WiX UI controls while rebuilding UIRef.
# Check the control table in the actual MSI below.
& .\work\wix\dark.exe -nologo -sw1059 -x work\verified dist\Wavecut-Setup-x64.msi work\verify.wxs
if($LASTEXITCODE){throw 'MSI extraction failed'}
$items=$xml.SelectNodes("//*[local-name()='File']")
if($items.Count -ne $expected.Count){throw 'Unexpected MSI file count'}
foreach($item in $items){
  $actual=Get-FileHash -LiteralPath (Join-Path 'work\verified\File' $item.Id)
  if($actual.Hash -ne (Get-FileHash -LiteralPath $item.Source).Hash){throw "MSI mismatch for $($item.Id)"}
}
$wi=New-Object -ComObject WindowsInstaller.Installer
$db=$wi.OpenDatabase((Resolve-Path 'dist\Wavecut-Setup-x64.msi').Path,0)
$properties=@{}
$propertyView=$db.OpenView('SELECT * FROM Property')
$propertyView.Execute()
while($row=$propertyView.Fetch()){$properties[$row.StringData(1)]=$row.StringData(2)}
$propertyView.Close()
if($properties['ProductVersion'] -ne $version -or $properties['ProductCode'] -in @('{33B02546-8548-4B0B-BDB0-EE6C230CB7F3}','{EB6D1DC3-4CA4-4DA0-95BE-05DDD0232CA0}','{36BC0D9F-41E6-45CC-A42A-EFA72C02B036}','{CAD46085-A3B9-4830-9950-C54055B13F14}') -or $properties['UpgradeCode'] -ne '{B0D53B91-AE11-49F0-A14B-27A6B48C4CD5}'){throw 'Invalid upgrade identity'}
$regView=$db.OpenView('SELECT * FROM Registry')
$regView.Execute()
$hasSource=$false
while($row=$regView.Fetch()){
  if($row.StringData(3) -eq 'Software\Wavecut' -and $row.StringData(4) -eq 'UpdateOrigin' -and $row.StringData(5) -eq '[OriginalDatabase]'){$hasSource=$true}
}
$regView.Close()
if(!$hasSource){throw 'Missing installer update location'}
$upgradeView=$db.OpenView('SELECT * FROM Upgrade')
$upgradeView.Execute()
$canUpgrade=$false
while($row=$upgradeView.Fetch()){
  if($row.StringData(1) -eq $properties['UpgradeCode'] -and $row.StringData(3) -eq $version -and $row.StringData(7) -eq 'WIX_UPGRADE_DETECTED'){$canUpgrade=$true}
}
$upgradeView.Close()
if(!$canUpgrade){throw 'Missing upgrade detection entry'}
Write-Output "Verified Windows Installer upgrade metadata and update location for Wavecut $version."
$state=@{}
foreach($table in @('Control','ControlEvent','Shortcut','File')){
  $view=$db.OpenView("SELECT * FROM $table")
  $view.Execute()
  $state[$table]=@()
  while($row=$view.Fetch()){$state[$table]+=($row.StringData(1)+'/'+$row.StringData(2))}
  $view.Close()
}
foreach($key in $state['ControlEvent']){if($key -notin $state['Control']){throw "Missing dialog control $key"}}
if($state['File'].Count -ne $expected.Count){throw 'MSI file table mismatch'}
if('StartMenuLink/ProgramMenuFolder' -notin $state['Shortcut'] -or 'DesktopLink/DesktopFolder' -notin $state['Shortcut']){throw 'Missing shortcut'}
Write-Output "Verified $($items.Count) files, shortcuts and dialog controls in the MSI."
