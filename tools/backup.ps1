# 备份记忆仓库（含完整 git 历史）
#
#   .\tools\backup.ps1                 备份到 .\backups\，保留最近 10 份
#   .\tools\backup.ps1 -Keep 20        保留最近 20 份
#   .\tools\backup.ps1 -OutDir D:\bak  备份到别处（建议放另一个盘）
#
# 用 git bundle 而不是 zip：一个文件就包含全部提交历史，
# 恢复时 git clone 出来，审计链、revert 能力都还在。
#
# 恢复：
#   git clone memory-<时间戳>.bundle memory-restored

param(
  [string]$OutDir,
  [int]$Keep = 10
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $repo 'backups' }

if (-not (Test-Path -LiteralPath (Join-Path $repo '.git'))) {
  throw "这里不是 git 仓库：$repo"
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# 有未提交改动时提醒：bundle 只含已提交的内容
$dirty = & git -C $repo status --porcelain
if ($dirty) {
  Write-Host '  [!] 工作区有未提交的改动，这些内容不会进备份。' -ForegroundColor Yellow
  Write-Host '      建议先 git add -A ; git commit' -ForegroundColor DarkYellow
}

$stamp  = Get-Date -Format 'yyyyMMdd-HHmmss'
$bundle = Join-Path $OutDir ("memory-{0}.bundle" -f $stamp)

# git 会把正常输出写到 stderr，而 $ErrorActionPreference='Stop' 会把原生命令的
# stderr 当成异常抛出。所以这一段临时降级，改用退出码判断成败。
$ErrorActionPreference = 'Continue'

& git -C $repo bundle create $bundle --all *> $null
$createOk = ($LASTEXITCODE -eq 0)
if (-not $createOk -or -not (Test-Path -LiteralPath $bundle)) {
  $ErrorActionPreference = 'Stop'
  throw "git bundle 失败：$bundle"
}

# 立刻校验，避免备份出一个坏文件还自以为安全
$verifyOut = & git -C $repo bundle verify $bundle 2>&1 | Out-String
$verifyOk  = ($LASTEXITCODE -eq 0)

$ErrorActionPreference = 'Stop'
$size = [math]::Round((Get-Item -LiteralPath $bundle).Length / 1KB, 1)

Write-Host ("  已备份  {0}  ({1} KB)" -f $bundle, $size) -ForegroundColor Green
if (-not $verifyOk) {
  Write-Host '  [!] bundle verify 失败，请人工确认：' -ForegroundColor Yellow
  Write-Host $verifyOut -ForegroundColor DarkYellow
} else {
  Write-Host '  校验通过（完整历史）' -ForegroundColor DarkGray
}

# 只保留最近 N 份
$all = @(Get-ChildItem -LiteralPath $OutDir -Filter 'memory-*.bundle' -File | Sort-Object LastWriteTime -Descending)
$drop = @()
if ($all.Count -gt $Keep) {
  $drop = $all[$Keep..($all.Count - 1)]
  foreach ($f in $drop) {
    Remove-Item -LiteralPath $f.FullName -Force
    Write-Host ("  清理旧备份 {0}" -f $f.Name) -ForegroundColor DarkGray
  }
}

Write-Host ("  当前备份数 {0}，保留上限 {1}" -f (($all.Count - $drop.Count)), $Keep) -ForegroundColor DarkGray
Write-Host ''
Write-Host '  恢复方式：' -ForegroundColor Cyan
Write-Host ("    git clone `"{0}`" memory-restored" -f $bundle)
Write-Host ''
