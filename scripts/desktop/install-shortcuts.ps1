[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$startScript = Join-Path $repoRoot 'scripts\desktop\start-codegrill.ps1'
$stopScript = Join-Path $repoRoot 'scripts\desktop\stop-codegrill.ps1'

if (-not (Test-Path $startScript) -or -not (Test-Path $stopScript)) {
  Write-Host '[CodeGrill] 未找到桌面启动/停止脚本，请确认仓库完整。' -ForegroundColor Red
  exit 1
}

$desktopDir = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell

$startShortcutPath = Join-Path $desktopDir 'CodeGrill-启动.lnk'
$startShortcut = $shell.CreateShortcut($startShortcutPath)
$startShortcut.TargetPath = 'powershell.exe'
$startShortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$startScript`""
$startShortcut.WorkingDirectory = $repoRoot
$startShortcut.Description = '启动 CodeGrill 本地生产服务并打开浏览器'
$startShortcut.Save()

$stopShortcutPath = Join-Path $desktopDir 'CodeGrill-停止.lnk'
$stopShortcut = $shell.CreateShortcut($stopShortcutPath)
$stopShortcut.TargetPath = 'powershell.exe'
$stopShortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$stopScript`""
$stopShortcut.WorkingDirectory = $repoRoot
$stopShortcut.Description = '安全停止 CodeGrill 本地后台服务'
$stopShortcut.Save()

Write-Host "[CodeGrill] 已在桌面创建快捷方式：" -ForegroundColor Green
Write-Host "  - $startShortcutPath"
Write-Host "  - $stopShortcutPath"