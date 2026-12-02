$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Launcher = Join-Path $AppDir "FLOW 8 Web Controller Window.cmd"
$Logo = Join-Path $AppDir "logo.png"
$Icon = Join-Path $AppDir "FLOW 8 Web Controller Window.ico"
$Shortcut = Join-Path $AppDir "FLOW 8 Web Controller Window.lnk"

@(
  "Flow 8 Controller.lnk",
  "Flow 8 Controller.ico"
) | ForEach-Object {
  $OldFile = Join-Path $AppDir $_
  if (Test-Path $OldFile) {
    Remove-Item -Force $OldFile
  }
}

if (!(Test-Path $Launcher)) {
  throw "Missing launcher: $Launcher"
}

if (Test-Path $Logo) {
  Add-Type -AssemblyName System.Drawing
  $Bitmap = [System.Drawing.Bitmap]::FromFile($Logo)
  try {
    $Handle = $Bitmap.GetHicon()
    $IconObject = [System.Drawing.Icon]::FromHandle($Handle)
    $Stream = [System.IO.File]::Open($Icon, [System.IO.FileMode]::Create)
    try {
      $IconObject.Save($Stream)
    } finally {
      $Stream.Close()
      $IconObject.Dispose()
    }
  } finally {
    $Bitmap.Dispose()
  }
}

$Shell = New-Object -ComObject WScript.Shell
$Link = $Shell.CreateShortcut($Shortcut)
$Link.TargetPath = $Launcher
$Link.WorkingDirectory = $AppDir
$Link.Description = "Open FLOW 8 Web Controller Window"
if (Test-Path $Icon) {
  $Link.IconLocation = $Icon
}
$Link.Save()

Write-Host "Created shortcut: $Shortcut"
