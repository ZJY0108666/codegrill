param([switch]$Quiet)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Continue'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runtimeDir = Join-Path $repoRoot '.runtime'
$pidsFile = Join-Path $runtimeDir 'pids.json'

function Stop-ProcessTree([int]$procId) {
  if ($procId -le 0) { return }
  $exists = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($exists) {
    & taskkill.exe /PID $procId /T /F 2>$null | Out-Null
  }
}

$stoppedAny = $false
if (Test-Path $pidsFile) {
  try {
    $saved = Get-Content -Path $pidsFile -Raw | ConvertFrom-Json
    foreach ($pidVal in @($saved.apiPid, $saved.webPid)) {
      if ($null -ne $pidVal -and [int]$pidVal -gt 0) {
        Stop-ProcessTree ([int]$pidVal)
        $stoppedAny = $true
      }
    }
  } catch {
    # Continue to port fallback sweep.
  }
  Remove-Item -Path $pidsFile -Force -ErrorAction SilentlyContinue
}

# Safety sweep: stop listeners on 3000/3001 ONLY if their command line belongs to codegrill.
$listeners = Get-NetTCPConnection -LocalPort 3000, 3001 -State Listen -ErrorAction SilentlyContinue
if ($listeners) {
  $uniquePids = $listeners | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($ownerPid in $uniquePids) {
    $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
    if ($procInfo -and $procInfo.CommandLine -and $procInfo.CommandLine -match 'codegrill') {
      Stop-ProcessTree ([int]$ownerPid)
      $stoppedAny = $true
    }
  }
}

if (-not $Quiet) {
  if ($stoppedAny) {
    Write-Host '[CodeGrill] 所有后台服务已安全停止。' -ForegroundColor Green
  } else {
    Write-Host '[CodeGrill] 当前没有正在运行的 CodeGrill 后台服务。' -ForegroundColor Yellow
  }
  Start-Sleep -Milliseconds 1500
}
exit 0
