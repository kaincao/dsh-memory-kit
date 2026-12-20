# DSH 长期记忆 · 统一命令入口
#
#   .\tools\mem.ps1                帮助
#   .\tools\mem.ps1 audit          审计（可加 -Maintain / -Vacuum）
#   .\tools\mem.ps1 search 关键词   查记忆条目
#   .\tools\mem.ps1 forget 关键词   预览遗忘（加 --yes 真删）
#   .\tools\mem.ps1 index          重建索引
#   .\tools\mem.ps1 hot            最常被检索的条目
#   .\tools\mem.ps1 backup         备份（git bundle）
#   .\tools\mem.ps1 dlp scan <路径> 凭据扫描 / fix 脱敏
#   .\tools\mem.ps1 guard build    从 dlp.cjs 重新生成守卫插件
#   .\tools\mem.ps1 guard test     跑守卫单元测试
#   .\tools\mem.ps1 verify         一致性自检（规则漂移 + 单测 + 编码）

param(
  [string]$Command,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tools = $PSScriptRoot

function Resolve-Node {
  $c = Get-Command node -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  if ($env:DSH_NODE_EXECUTABLE -and (Test-Path -LiteralPath $env:DSH_NODE_EXECUTABLE)) {
    return $env:DSH_NODE_EXECUTABLE
  }
  return $null
}

function Need-Node {
  $n = Resolve-Node
  if (-not $n) {
    Write-Host '  找不到 node。请把 node 加进 PATH，或设置 $env:DSH_NODE_EXECUTABLE。' -ForegroundColor Red
    exit 1
  }
  return $n
}

function Show-Help {
  Write-Host ''
  Write-Host '  DSH 长期记忆 · 命令入口' -ForegroundColor Cyan
  Write-Host ''
  Write-Host '  审计与维护' -ForegroundColor Yellow
  Write-Host '    mem.ps1 audit                 只读审计（9+ 项检查）'
  Write-Host '    mem.ps1 audit -Maintain       审计 + 回收会话索引空间'
  Write-Host '    mem.ps1 backup                备份到 backups\（git bundle）'
  Write-Host ''
  Write-Host '  记忆检索' -ForegroundColor Yellow
  Write-Host '    mem.ps1 search <关键词>       查记忆条目'
  Write-Host '    mem.ps1 hot                   最常被检索的条目'
  Write-Host '    mem.ps1 index                 重建索引'
  Write-Host ''
  Write-Host '  遗忘' -ForegroundColor Yellow
  Write-Host '    mem.ps1 forget <关键词>       预览要删哪些'
  Write-Host '    mem.ps1 forget <关键词> --yes 真删 + 自动提交'
  Write-Host ''
  Write-Host '  安全' -ForegroundColor Yellow
  Write-Host '    mem.ps1 dlp scan <路径>       凭据扫描'
  Write-Host '    mem.ps1 dlp fix <路径>        就地脱敏'
  Write-Host '    mem.ps1 guard test            守卫单元测试'
  Write-Host '    mem.ps1 guard build           改完 dlp.cjs 后重新生成守卫'
  Write-Host '    mem.ps1 verify                一致性自检'
  Write-Host ''
}

if (-not $Command) { Show-Help; exit 0 }

switch ($Command.ToLower()) {
  'help' { Show-Help; exit 0 }

  'audit' {
    & (Join-Path $tools 'audit.ps1') @Rest
    exit $LASTEXITCODE
  }

  'backup' {
    & (Join-Path $tools 'backup.ps1') @Rest
    exit $LASTEXITCODE
  }

  'search' {
    if (-not $Rest -or $Rest.Count -eq 0) { Write-Host '  用法: mem.ps1 search <关键词>' -ForegroundColor Yellow; exit 2 }
    $node = Need-Node
    & $node (Join-Path $tools 'memory-index.cjs') search @Rest
    exit $LASTEXITCODE
  }

  'forget' {
    if (-not $Rest -or $Rest.Count -eq 0) { Write-Host '  用法: mem.ps1 forget <关键词> [--yes]' -ForegroundColor Yellow; exit 2 }
    $node = Need-Node
    & $node (Join-Path $tools 'memory-index.cjs') forget @Rest
    exit $LASTEXITCODE
  }

  'index' {
    $node = Need-Node
    & $node (Join-Path $tools 'memory-index.cjs') index
    exit $LASTEXITCODE
  }

  'hot' {
    $node = Need-Node
    & $node (Join-Path $tools 'memory-index.cjs') hot @Rest
    exit $LASTEXITCODE
  }

  'stats' {
    $node = Need-Node
    & $node (Join-Path $tools 'memory-index.cjs') stats
    exit $LASTEXITCODE
  }

  'dlp' {
    $node = Need-Node
    & $node (Join-Path $tools 'dlp.cjs') @Rest
    exit $LASTEXITCODE
  }

  'guard' {
    $node = Need-Node
    $sub = ''
    if ($Rest -and $Rest.Count -gt 0) { $sub = $Rest[0].ToLower() }
    if ($sub -eq 'test') {
      & $node (Join-Path $tools 'test-guard.mjs')
      exit $LASTEXITCODE
    }
    if ($sub -eq 'build') {
      & $node (Join-Path $tools 'build-guard.cjs')
      exit $LASTEXITCODE
    }
    Write-Host '  用法: mem.ps1 guard build|test' -ForegroundColor Yellow
    exit 2
  }

  'verify' {
    $node = Need-Node
    $fail = 0

    Write-Host ''
    Write-Host '  [1/3] 守卫规则与 dlp.cjs 是否一致' -ForegroundColor Yellow
    & $node (Join-Path $tools 'build-guard.cjs') --check
    if ($LASTEXITCODE -ne 0) { $fail++ }

    Write-Host ''
    Write-Host '  [2/3] 守卫单元测试' -ForegroundColor Yellow
    & $node (Join-Path $tools 'test-guard.mjs')
    if ($LASTEXITCODE -ne 0) { $fail++ }

    Write-Host ''
    Write-Host '  [3/3] .ps1 是否带 UTF-8 BOM（PS 5.1 必需）' -ForegroundColor Yellow
    foreach ($f in @(Get-ChildItem -LiteralPath $tools -Filter '*.ps1' -File) + @(Get-ChildItem -LiteralPath $repo -Filter '*.ps1' -File)) {
      $b = [System.IO.File]::ReadAllBytes($f.FullName)
      $hasBom = ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF)
      if ($hasBom) {
        Write-Host ("    [✓] " + $f.Name) -ForegroundColor Green
      } else {
        Write-Host ("    [✗] " + $f.Name + " 缺少 BOM") -ForegroundColor Red
        $fail++
      }
    }

    Write-Host ''
    if ($fail -eq 0) {
      Write-Host '  自检通过' -ForegroundColor Green
      exit 0
    }
    Write-Host ("  自检失败 {0} 项" -f $fail) -ForegroundColor Red
    exit 1
  }

  default {
    Write-Host ("  未知命令: " + $Command) -ForegroundColor Red
    Show-Help
    exit 2
  }
}
