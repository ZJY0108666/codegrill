param([switch]$NoBrowser)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runtimeDir = Join-Path $repoRoot '.runtime'
$pidsFile = Join-Path $runtimeDir 'pids.json'
$apiDir = Join-Path $repoRoot 'apps\api'
$webDir = Join-Path $repoRoot 'apps\web'
$apiEntry = Join-Path $apiDir 'dist\main.js'
$webBuildId = Join-Path $webDir '.next\BUILD_ID'
$nextBin = Join-Path $webDir 'node_modules\next\dist\bin\next'
$apiUrl = 'http://localhost:3001/api/health'
$webUrl = 'http://localhost:3000'
$apiLog = Join-Path $runtimeDir 'api.log'
$apiErrLog = Join-Path $runtimeDir 'api.err.log'
$webLog = Join-Path $runtimeDir 'web.log'
$webErrLog = Join-Path $runtimeDir 'web.err.log'

function Test-HttpReady([string]$url) {
  try {
    $res = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    return $res.StatusCode -ge 200 -and $res.StatusCode -lt 400
  } catch {
    return $false
  }
}

function Show-LogTail([string]$label, [string]$path) {
  if (Test-Path $path) {
    Write-Host "`n--- $label ($path) ---" -ForegroundColor Yellow
    Get-Content -Path $path -Tail 20 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
  }
}

$apiReady = Test-HttpReady $apiUrl
$webReady = Test-HttpReady $webUrl

if ($apiReady -and $webReady) {
  Write-Host "[CodeGrill] 服务已在运行中 ($webUrl)" -ForegroundColor Green
  if (-not $NoBrowser) {
    Start-Process $webUrl
  }
  Start-Sleep -Milliseconds 1500
  exit 0
}

if (-not (Test-Path $apiEntry) -or -not (Test-Path $webBuildId)) {
  Write-Host '[CodeGrill] 检测到尚未构建生产包，正在自动执行 pnpm build...' -ForegroundColor Cyan
  Push-Location $repoRoot
  try {
    & pnpm build
    if ($LASTEXITCODE -ne 0) {
      Write-Host '[CodeGrill] 生产构建失败，请检查上方错误信息。' -ForegroundColor Red
      if (-not $NoBrowser) { Read-Host '按回车键退出' }
      exit 1
    }
  } finally {
    Pop-Location
  }
}

if (-not (Test-Path $nextBin)) {
  Write-Host "[CodeGrill] 未找到 Next.js 启动入口: $nextBin" -ForegroundColor Red
  if (-not $NoBrowser) { Read-Host '按回车键退出' }
  exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host '[CodeGrill] 未检测到 node.exe，请先安装 Node.js >= 20。' -ForegroundColor Red
  if (-not $NoBrowser) { Read-Host '按回车键退出' }
  exit 1
}
$nodeExe = $nodeCmd.Source

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

$existingApiPid = $null
$existingWebPid = $null
if (Test-Path $pidsFile) {
  try {
    $saved = Get-Content -Path $pidsFile -Raw | ConvertFrom-Json
    if ($saved.apiPid) { $existingApiPid = [int]$saved.apiPid }
    if ($saved.webPid) { $existingWebPid = [int]$saved.webPid }
  } catch {
    # Ignore corrupt pid file.
  }
}

$apiProc = $null
if (-not $apiReady) {
  if (-not $env:CORS_ORIGINS) {
    $env:CORS_ORIGINS = 'http://localhost:3000,http://127.0.0.1:3000'
  }
  if (Test-Path $apiErrLog) { Clear-Content -Path $apiErrLog -ErrorAction SilentlyContinue }
  Write-Host '[CodeGrill] 正在启动后端服务 (http://localhost:3001)...' -ForegroundColor Cyan
  $apiProc = Start-Process -FilePath $nodeExe `
    -ArgumentList @("`"$apiEntry`"") `
    -WorkingDirectory $apiDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $apiLog `
    -RedirectStandardError $apiErrLog `
    -PassThru
  $existingApiPid = $apiProc.Id
}

$webProc = $null
if (-not $webReady) {
  if (Test-Path $webErrLog) { Clear-Content -Path $webErrLog -ErrorAction SilentlyContinue }
  Write-Host '[CodeGrill] 正在启动前端服务 (http://localhost:3000)...' -ForegroundColor Cyan
  $webProc = Start-Process -FilePath $nodeExe `
    -ArgumentList @("`"$nextBin`"", 'start', '-p', '3000') `
    -WorkingDirectory $webDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $webLog `
    -RedirectStandardError $webErrLog `
    -PassThru
  $existingWebPid = $webProc.Id
}

$pidPayload = [ordered]@{
  apiPid = $existingApiPid
  webPid = $existingWebPid
  startedAt = (Get-Date).ToString('o')
}
$pidPayload | ConvertTo-Json | Set-Content -Path $pidsFile -Encoding UTF8

$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
  if ($apiProc -and $apiProc.HasExited) {
    Write-Host "[CodeGrill] 后端进程意外退出 (退出码: $($apiProc.ExitCode))。" -ForegroundColor Red
    Show-LogTail '后端错误日志' $apiErrLog
    Show-LogTail '后端输出日志' $apiLog
    if (-not $NoBrowser) { Read-Host '按回车键退出' }
    exit 1
  }
  if ($webProc -and $webProc.HasExited) {
    Write-Host "[CodeGrill] 前端进程意外退出 (退出码: $($webProc.ExitCode))。" -ForegroundColor Red
    Show-LogTail '前端错误日志' $webErrLog
    Show-LogTail '前端输出日志' $webLog
    if (-not $NoBrowser) { Read-Host '按回车键退出' }
    exit 1
  }

  $apiReady = Test-HttpReady $apiUrl
  $webReady = Test-HttpReady $webUrl
  if ($apiReady -and $webReady) {
    Write-Host "[CodeGrill] 启动成功！前端: $webUrl | 后端: http://localhost:3001" -ForegroundColor Green
    if (-not $NoBrowser) {
      Start-Process $webUrl
    }
    Start-Sleep -Milliseconds 1500
    exit 0
  }
  Start-Sleep -Milliseconds 500
}

Write-Host "[CodeGrill] 启动超时（API就绪=$apiReady, Web就绪=$webReady）。" -ForegroundColor Red
Show-LogTail '后端错误日志' $apiErrLog
Show-LogTail '前端错误日志' $webErrLog
if (-not $NoBrowser) { Read-Host '按回车键退出' }
exit 1
