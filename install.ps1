# DiskVerse installer for Windows.
#
#   irm https://raw.githubusercontent.com/PRAVEENCHOURASIA01/DiskVerse/main/install.ps1 | iex
#
# Downloads the latest installer from GitHub Releases and installs DiskVerse for the
# current user (no admin prompt). Set $env:DISKVERSE_VERSION = "v0.1.0" to pin a release.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is much faster without the progress bar
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'PRAVEENCHOURASIA01/DiskVerse'
if ($env:DISKVERSE_VERSION) {
    $Base = "https://github.com/$Repo/releases/download/$($env:DISKVERSE_VERSION)"
} else {
    $Base = "https://github.com/$Repo/releases/latest/download"
}

$Url = "$Base/DiskVerse-Windows-setup.exe"
$Out = Join-Path $env:TEMP ("DiskVerse-" + [guid]::NewGuid() + ".exe")

Write-Host "==> Downloading DiskVerse..." -ForegroundColor Cyan
try {
    if ($env:DISKVERSE_VERSION -eq 'v0.1.0') {
        # The first release predates SHA256SUMS.
        $expected = '8a1de9565722e58e06eba2a020738b3a5e92f51f67610c822014ef19329a6bcc'
    } else {
        $manifest = (Invoke-WebRequest -Uri "$Base/SHA256SUMS" -UseBasicParsing).Content
        if ($manifest -is [byte[]]) { $manifest = [Text.Encoding]::UTF8.GetString($manifest) }
        if ($manifest -notmatch '(?m)^([0-9a-f]{64})  DiskVerse-Windows-setup[.]exe\r?$') { throw 'No installer checksum' }
        $expected = $Matches[1]
    }
    Invoke-WebRequest -Uri $Url -OutFile $Out -UseBasicParsing
    if ((Get-FileHash -Algorithm SHA256 $Out).Hash -ne $expected) { throw 'Checksum mismatch' }
} catch {
    Remove-Item $Out -ErrorAction SilentlyContinue
    Write-Host "error: download failed ($Url). Is there a published release yet? https://github.com/$Repo/releases" -ForegroundColor Red
    return
}

if (Get-Process -Name diskverse -ErrorAction SilentlyContinue) {
    Remove-Item $Out -ErrorAction SilentlyContinue
    throw "Quit DiskVerse first, then retry."
}
Write-Host "==> Installing..." -ForegroundColor Cyan
$p = Start-Process -FilePath $Out -ArgumentList '/S' -PassThru -Wait
Remove-Item $Out -Force -ErrorAction SilentlyContinue
if ($p.ExitCode -ne 0) {
    Write-Host "error: installer exited with code $($p.ExitCode)." -ForegroundColor Red
    return
}

Write-Host "==> Done! DiskVerse is installed and in your Start menu." -ForegroundColor Green
$Exe = Join-Path $env:LOCALAPPDATA 'DiskVerse\diskverse.exe'
if (Test-Path -LiteralPath $Exe -PathType Leaf) { Start-Process -FilePath $Exe }
