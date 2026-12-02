$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Url = "http://127.0.0.1:5188/"
$LogDir = Join-Path $env:TEMP "flow8-controller-launcher"
$ViteLog = Join-Path $LogDir "vite.log"
$BridgeLog = Join-Path $LogDir "bridge.log"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Test-HttpUrl($Value) {
  try {
    $Response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 -Uri $Value
    return ($Response.StatusCode -ge 200 -and $Response.StatusCode -lt 500)
  } catch {
    return $false
  }
}

function Test-TcpPort($HostName, $Port) {
  $Client = New-Object Net.Sockets.TcpClient
  try {
    $Async = $Client.BeginConnect($HostName, $Port, $null, $null)
    if (!$Async.AsyncWaitHandle.WaitOne(500)) {
      return $false
    }
    $Client.EndConnect($Async)
    return $true
  } catch {
    return $false
  } finally {
    $Client.Close()
  }
}

if (!(Test-HttpUrl $Url)) {
  Start-Process -WindowStyle Minimized -WorkingDirectory $AppDir -FilePath "cmd.exe" -ArgumentList "/c", "npm run dev -- --host 127.0.0.1 --port 5188 --strictPort > `"$ViteLog`" 2>&1"
}

if (!(Test-TcpPort "127.0.0.1" 8765)) {
  Start-Process -WindowStyle Minimized -WorkingDirectory $AppDir -FilePath "cmd.exe" -ArgumentList "/c", "npm run bridge > `"$BridgeLog`" 2>&1"
}

for ($Index = 0; $Index -lt 30; $Index++) {
  if (Test-HttpUrl $Url) {
    break
  }
  Start-Sleep -Milliseconds 500
}

$Chrome = Get-Command "chrome.exe" -ErrorAction SilentlyContinue
if ($Chrome) {
  Start-Process -FilePath $Chrome.Source -ArgumentList $Url
} else {
  Start-Process $Url
}
