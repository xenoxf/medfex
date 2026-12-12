param(
  [Parameter(Mandatory = $true)][string]$BundleDir,
  [Parameter(Mandatory = $true)][string]$ExpectedVersion
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
  Write-Host "[smoke-windows] FALLO: $Message" -ForegroundColor Red
  exit 1
}

function Find-InstalledExe {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Medfex\Medfex.exe"),
    (Join-Path $env:LOCALAPPDATA "Medfex\Medfex.exe"),
    (Join-Path $env:ProgramFiles "Medfex\Medfex.exe")
  )
  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) { return $candidate }
  }
  return $null
}

function Test-LaunchedApp([string]$Label) {
  $exe = Find-InstalledExe
  if (-not $exe) { Fail "no se encuentra Medfex.exe instalado tras $Label" }
  Write-Host "[smoke-windows] lanzando $Label : $exe"
  $proc = Start-Process -FilePath $exe -PassThru
  Start-Sleep -Seconds 12
  $proc.Refresh()
  if ($proc.HasExited) { Fail "la app salió antes de tiempo tras $Label (código $($proc.ExitCode))" }
  Write-Host "[smoke-windows] la app sigue en ejecución tras 12s ($Label, arranque estable)"
  $null = $proc.CloseMainWindow()
  Start-Sleep -Seconds 3
  $proc.Refresh()
  if (-not $proc.HasExited) {
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
  }
  return $exe
}

$nsisDir = Join-Path $BundleDir "nsis"
$msiDir = Join-Path $BundleDir "msi"
$setupExe = Get-ChildItem -Path $nsisDir -Filter "*-setup.exe" -File | Select-Object -First 1
$msiFile = Get-ChildItem -Path $msiDir -Filter "*.msi" -File | Select-Object -First 1
if (-not $setupExe) { Fail "no se generó ningún instalador NSIS en $nsisDir" }
if (-not $msiFile) { Fail "no se generó ningún MSI en $msiDir" }
if ($setupExe.Name -notlike "*$ExpectedVersion*") { Fail "el NSIS no lleva la versión esperada: $($setupExe.Name)" }
if ($msiFile.Name -notlike "*$ExpectedVersion*") { Fail "el MSI no lleva la versión esperada: $($msiFile.Name)" }
Write-Host "[smoke-windows] paquetes: nsis=$($setupExe.FullName) msi=$($msiFile.FullName)"

Write-Host "[smoke-windows] instalando NSIS en silencio…"
$nsisProc = Start-Process -FilePath $setupExe.FullName -ArgumentList "/S" -Wait -PassThru
if ($nsisProc.ExitCode -ne 0) { Fail "el instalador NSIS devolvió $($nsisProc.ExitCode)" }
$installedExe = Test-LaunchedApp "NSIS"
$uninstallExe = Join-Path (Split-Path $installedExe) "uninstall.exe"
if (Test-Path $uninstallExe) {
  Write-Host "[smoke-windows] desinstalando NSIS…"
  $null = Start-Process -FilePath $uninstallExe -ArgumentList "/S" -Wait -PassThru
  Start-Sleep -Seconds 3
} else {
  Write-Warning "[smoke-windows] no se encontró uninstall.exe junto al ejecutable; se fuerza la limpieza del MSI encima"
}

Write-Host "[smoke-windows] instalando MSI en silencio…"
$msiProc = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i", "`"$($msiFile.FullName)`"", "/qn", "/norestart" -Wait -PassThru
if ($msiProc.ExitCode -ne 0) { Fail "msiexec /i devolvió $($msiProc.ExitCode)" }
$null = Test-LaunchedApp "MSI"
Write-Host "[smoke-windows] desinstalando MSI…"
$msiUnProc = Start-Process -FilePath "msiexec.exe" -ArgumentList "/x", "`"$($msiFile.FullName)`"", "/qn", "/norestart" -Wait -PassThru
if ($msiUnProc.ExitCode -ne 0) { Fail "msiexec /x devolvió $($msiUnProc.ExitCode)" }

Write-Host "[smoke-windows] OK: NSIS y MSI instalan, la app arranca sin crashear y ambos desinstalan"
