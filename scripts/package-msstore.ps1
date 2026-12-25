[CmdletBinding()]
param(
    [string]$Source = "$PSScriptRoot/../apps/shell/release/win-unpacked",
    [string]$Output = "$PSScriptRoot/../apps/shell/release",
    [string]$Version = (Get-Content "$PSScriptRoot/../apps/shell/package.json" -Raw | ConvertFrom-Json).version
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}$') { throw "Invalid stable version: $Version" }
$msixVersion = [version]"$Version.0"
if ($msixVersion.Major -gt 65535 -or $msixVersion.Minor -gt 65535 -or $msixVersion.Build -gt 65535) {
    throw "MSIX version out of range: $Version"
}
$root = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$assets = (Resolve-Path "$PSScriptRoot/../apps/shell/build/msstore").Path
$fileVersion = (Get-Item -LiteralPath "$root/IeumOffice.exe").VersionInfo.FileVersion
if ($fileVersion -notin $Version, "$Version.0") { throw "IeumOffice.exe version $fileVersion does not match $Version" }
$tool = Get-ChildItem "$([Environment]::GetFolderPath('ProgramFilesX86'))/Windows Kits/10/bin/*/x64/makeappx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'Windows SDK MakeAppx.exe not found' }
$null = New-Item -ItemType Directory -Force -Path $Output
$package = Join-Path $Output "IeumOffice-$msixVersion-x64.msix"
$voice = (Get-Content "$PSScriptRoot/../apps/voice/release.json" -Raw | ConvertFrom-Json).released
# the recorder opens the microphone; nothing else of the app needs it
$devices = if ($voice) { '<DeviceCapability Name="microphone" />' } else { '' }
# python-docx reads default.docx. Its expanded duplicate contains OPC relationship
# paths (_rels/*.rels) that MakeAppx rejects as package metadata (0x8007007b).
$templates = 'resources\python\Lib\site-packages\docx\templates'
# MakePri reads its configuration and the manifest only from files named *.xml.
$work = Join-Path ([IO.Path]::GetTempPath()) "IeumOffice-msix-$([guid]::NewGuid())"
$null = New-Item -ItemType Directory -Path $work
$manifest = Join-Path $work 'AppxManifest.xml'
$mapping = Join-Path $work 'mapping.txt'
$priConfig = Join-Path $work 'priconfig.xml'
$pri = Join-Path $work 'resources.pri'
$assetRoot = Join-Path $work 'assets'
# Explorer asks a file type's logo at these target sizes (16 for lists, 256 for
# large icons). The installer's .ico files hold every one of them as a PNG.
$logoSizes = 16, 24, 32, 48, 256

# Writes each PNG frame of an .ico (tools/gen-file-association-icons.mjs stores
# them as PNG) as <name>.targetsize-<px>.png and its unplated twin, the form
# Explorer looks for first, so the icon is drawn as is and not on a color plate.
function Export-IcoFrames([string]$Ico, [string]$Folder, [string]$Name) {
    $bytes = [IO.File]::ReadAllBytes($Ico)
    $found = @()
    for ($i = 0; $i -lt [BitConverter]::ToUInt16($bytes, 4); $i++) {
        $entry = 6 + 16 * $i
        $px = if ($bytes[$entry] -eq 0) { 256 } else { [int]$bytes[$entry] }
        $length = [BitConverter]::ToInt32($bytes, $entry + 8)
        $offset = [BitConverter]::ToInt32($bytes, $entry + 12)
        if ($bytes[$offset] -ne 0x89 -or $bytes[$offset + 1] -ne 0x50) { throw "$Ico frame $px is not a PNG" }
        $png = [byte[]]::new($length)
        [Array]::Copy($bytes, $offset, $png, 0, $length)
        foreach ($suffix in '', '_altform-unplated') {
            [IO.File]::WriteAllBytes((Join-Path $Folder "$Name.targetsize-$px$suffix.png"), $png)
        }
        $found += $px
    }
    $missing = $logoSizes | Where-Object { $_ -notin $found }
    if ($missing) { throw "$Ico has no $($missing -join ', ') px frame" }
}

try {
    $xml = [IO.File]::ReadAllText("$assets/AppxManifest.xml").Replace('__VERSION__', $msixVersion.ToString()).Replace('__DEVICE_CAPABILITIES__', $devices)
    # .voicenote opens, and an update waits for the app to end, only where voice
    # notes are released (as in installer.nsh)
    if (!$voice) { $xml = [regex]::Replace($xml, '(?s)\s*<!--voice-->.*?<!--/voice-->', '') }
    [IO.File]::WriteAllText($manifest, $xml, [Text.UTF8Encoding]::new($false))
    # The package's images, laid out as they sit in the package: the Store logos
    # as they are, and each file type's logo cut from the icon the installer
    # registers for it (StoreAssets\FileTypes\<icon>.png -> build\<icon>.ico).
    $fileTypes = Join-Path $assetRoot 'StoreAssets\FileTypes'
    $null = New-Item -ItemType Directory -Force -Path $fileTypes
    Copy-Item "$assets/StoreAssets/*.png" (Join-Path $assetRoot 'StoreAssets')
    $icons = [regex]::Matches($xml, '<uap:Logo>StoreAssets\\FileTypes\\([a-z0-9]+)\.png</uap:Logo>') |
        ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
    if (!$icons) { throw 'The manifest names no file type logo' }
    foreach ($icon in $icons) {
        Export-IcoFrames (Resolve-Path "$assets/../$icon.ico").Path $fileTypes $icon
    }
    # The resource index that resolves StoreAssets\FileTypes\docx.png to the
    # target size Explorer asks for. No <packaging> section: one resources.pri.
    [IO.File]::WriteAllText($priConfig, @'
<?xml version="1.0" encoding="utf-8"?>
<resources targetOsVersion="10.0.0" majorVersion="1">
  <index root="\" startIndexAt="\">
    <default>
      <qualifier name="Language" value="en-US" />
      <qualifier name="Contrast" value="standard" />
      <qualifier name="Scale" value="100" />
      <qualifier name="HomeRegion" value="001" />
      <qualifier name="TargetSize" value="256" />
      <qualifier name="LayoutDirection" value="LTR" />
      <qualifier name="Theme" value="dark" />
      <qualifier name="AlternateForm" value="" />
      <qualifier name="DXFeatureLevel" value="DX9" />
      <qualifier name="Configuration" value="" />
      <qualifier name="DeviceFamily" value="Universal" />
      <qualifier name="Custom" value="" />
    </default>
    <indexer-config type="folder" foldernameAsQualifier="true" filenameAsQualifier="true" qualifierDelimiter="." />
  </index>
</resources>
'@, [Text.UTF8Encoding]::new($false))
    & (Join-Path $tool.DirectoryName 'makepri.exe') new /pr $assetRoot /cf $priConfig /mn $manifest /of $pri /o
    if ($LASTEXITCODE -ne 0) { throw "MakePri failed ($LASTEXITCODE)" }
    # Map the unpacked build without changing the NSIS staging directory.
    $lines = @(
        '[Files]'
        '"{0}" "AppxManifest.xml"' -f $manifest
        '"{0}" "resources.pri"' -f $pri
        foreach ($image in Get-ChildItem -LiteralPath $assetRoot -Recurse -File) {
            '"{0}" "{1}"' -f $image.FullName, $image.FullName.Substring($assetRoot.Length + 1)
        }
        foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File -Force) {
            $relative = $file.FullName.Substring($root.Length + 1)
            if ($relative.StartsWith("$templates\default-docx-template\", [StringComparison]::OrdinalIgnoreCase)) { continue }
            if ($relative -in 'resources\app-update.yml','AppxManifest.xml','resources.pri' -or $relative -like 'StoreAssets\*') { continue }
            '"{0}" "{1}"' -f $file.FullName, $relative
        }
    )
    [IO.File]::WriteAllLines($mapping, [string[]]$lines, [Text.Encoding]::UTF8)
    & $tool.FullName pack /f $mapping /p $package /o
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed ($LASTEXITCODE)" }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($path in 'IeumOffice.exe','resources/app.asar','AppxManifest.xml','AppxBlockMap.xml','StoreAssets/Logo50.png','resources.pri','StoreAssets/FileTypes/hwp.targetsize-16_altform-unplated.png','resources/python/Lib/site-packages/docx/templates/default.docx') {
            if (!$zip.GetEntry($path)) { throw "Missing MSIX file: $path" }
        }
        foreach ($path in 'resources/native/ieum-voice-recorder.exe','resources/native/ieum-voice-tool.exe','resources/speech/host/run.mjs') {
            if ([bool]$zip.GetEntry($path) -ne $voice) { throw "Voice notes are released: $voice, but $path is not packed accordingly" }
        }
        if ($zip.GetEntry('resources/app-update.yml')) { throw 'Unexpected updater feed in MSIX' }
    } finally { $zip.Dispose() }
    Get-FileHash -LiteralPath $package
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
