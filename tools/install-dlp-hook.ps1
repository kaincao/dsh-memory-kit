# 安装 / 重装 DLP pre-commit hook（可重复执行）
#
#   .\tools\install-dlp-hook.ps1           安装（写 .githooks\ + 设置 core.hooksPath）
#   .\tools\install-dlp-hook.ps1 -Remove   卸载
#
# 为什么用 .githooks 而不是 .git\hooks：
#   .git\hooks 不纳入版本控制，换机器或重新 clone 后 hook 直接消失，
#   DLP 会在无声中失效。放进 .githooks 并提交，clone 后只需跑一次本脚本
#   把 core.hooksPath 指过去即可。

param(
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$repo     = Split-Path -Parent $PSScriptRoot
$hooksDir = Join-Path $repo '.githooks'
$hookPath = Join-Path $hooksDir 'pre-commit'
$legacy   = Join-Path $repo '.git\hooks\pre-commit'

if ($Remove) {
  & git -C $repo config --unset core.hooksPath 2>$null
  if (Test-Path -LiteralPath $hookPath) { Remove-Item -LiteralPath $hookPath -Force }
  Write-Host '  已卸载：core.hooksPath 已清除，.githooks\pre-commit 已删除' -ForegroundColor Yellow
  return
}

if (-not (Test-Path -LiteralPath (Join-Path $repo '.git'))) {
  throw "这里不是 git 仓库：$repo"
}

New-Item -ItemType Directory -Force -Path $hooksDir | Out-Null

# sh 脚本必须 LF 换行 + 无 BOM，否则 MinGit 的 sh 会报错。
# node 的查找顺序：环境变量 MEMORY_NODE → PATH 上的 node。
# 不写死机器路径，否则这套工具没法共享给别人。
$lines = @(
  '#!/bin/sh'
  '# DLP guard: scan staged content before commit, block suspected credentials.'
  '# Version-controlled: enabled by tools/install-dlp-hook.ps1 (core.hooksPath=.githooks).'
  'ROOT=$(git rev-parse --show-toplevel 2>/dev/null)'
  'if [ -z "$ROOT" ]; then'
  '  exit 0'
  'fi'
  'if [ ! -f "$ROOT/tools/dlp-hook.cjs" ]; then'
  '  exit 0'
  'fi'
  'NODE=""'
  'if [ -n "$MEMORY_NODE" ] && [ -f "$MEMORY_NODE" ]; then'
  '  NODE="$MEMORY_NODE"'
  'elif command -v node >/dev/null 2>&1; then'
  '  NODE=node'
  'fi'
  'if [ -z "$NODE" ]; then'
  '  echo "[dlp] node not found; set MEMORY_NODE or add node to PATH. Skipping credential check."'
  '  exit 0'
  'fi'
  '"$NODE" "$ROOT/tools/dlp-hook.cjs" "$ROOT"'
)

$text = ($lines -join "`n") + "`n"
[System.IO.File]::WriteAllText($hookPath, $text, (New-Object System.Text.UTF8Encoding($false)))

& git -C $repo config core.hooksPath '.githooks'
if ($LASTEXITCODE -ne 0) { throw '设置 core.hooksPath 失败' }

# 清掉旧位置，避免两份 hook 同时存在造成困惑
if (Test-Path -LiteralPath $legacy) {
  Remove-Item -LiteralPath $legacy -Force
  Write-Host '  已移除旧位置的 .git\hooks\pre-commit' -ForegroundColor DarkGray
}

Write-Host "  已安装 $hookPath" -ForegroundColor Green
Write-Host ("  core.hooksPath = " + (& git -C $repo config --get core.hooksPath)) -ForegroundColor DarkGray
Write-Host ("  行数 {0}，字节 {1}" -f $lines.Count, (Get-Item -LiteralPath $hookPath).Length) -ForegroundColor DarkGray
