// DLP：记忆写入前的凭据脱敏引擎
// 用法：
//   node tools/dlp.cjs scan <路径...>          只扫描，有发现则退出码 1
//   node tools/dlp.cjs fix  <路径...>          就地脱敏并报告改了什么
//   node tools/dlp.cjs scan --json <路径...>   机器可读输出
'use strict'

const fs = require('node:fs')
const path = require('node:path')

// ── 规则表：顺序有意义，私钥块必须先于通用赋值规则 ──────────────────────────
const RULES = [
  {
    name: 'private-key',
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    to: '[REDACTED_PRIVATE_KEY]',
  },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g, to: '[REDACTED_API_KEY]' },
  { name: 'google-key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/g, to: '[REDACTED_GOOGLE_KEY]' },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, to: '[REDACTED_GITHUB_TOKEN]' },
  { name: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g, to: '[REDACTED_SLACK_TOKEN]' },
  { name: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g, to: '[REDACTED_AWS_KEY]' },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, to: '[REDACTED_JWT]' },
  {
    name: 'bearer',
    re: /(\bBearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi,
    to: '$1[REDACTED_BEARER]',
  },
  {
    name: 'assignment',
    re: /(\b(?:api[_-]?key|apikey|token|secret|password|passwd|auth[_-]?token|access[_-]?key|client[_-]?secret)\s*[:=]\s*['"]?)(?!\[REDACTED)([^\s'"`]{8,})/gi,
    to: '$1[REDACTED]',
  },
]

// 自引用排除：工具自身与外部参考副本必然包含规则字面量
const SKIP_BASENAMES = new Set(['dlp.cjs', 'dlp-hook.cjs'])
const SKIP_DIRS = ['.git', '.cache', 'node_modules', 'archive', 'artifacts']

function isSkipped(file) {
  const parts = file.split(/[\\/]/)
  if (parts.some((p) => SKIP_DIRS.includes(p))) return true
  if (SKIP_BASENAMES.has(path.basename(file))) return true
  return false
}

// 把一行里的命中替换成可读掩码，避免把密钥打到终端/日志里
function maskLine(line) {
  return line.replace(/[A-Za-z0-9_\-+/=]{8,}/g, (m) => (m.length > 12 ? m.slice(0, 4) + '…' + m.slice(-2) : '…'))
}

function scanText(text) {
  const findings = []
  for (const rule of RULES) {
    rule.re.lastIndex = 0
    let m
    while ((m = rule.re.exec(text)) !== null) {
      const start = m.index
      const lineNo = text.slice(0, start).split('\n').length
      const lineStart = text.lastIndexOf('\n', start - 1) + 1
      let lineEnd = text.indexOf('\n', start)
      if (lineEnd === -1) lineEnd = text.length
      findings.push({
        rule: rule.name,
        line: lineNo,
        preview: maskLine(text.slice(lineStart, lineEnd).trim()).slice(0, 160),
        length: m[0].length,
      })
      if (m.index === rule.re.lastIndex) rule.re.lastIndex++ // 零宽匹配保护
    }
  }
  findings.sort((a, b) => a.line - b.line)
  return findings
}

function redactText(text) {
  let out = text
  let changed = 0
  for (const rule of RULES) {
    rule.re.lastIndex = 0
    out = out.replace(rule.re, (...args) => {
      changed++
      const groups = args.slice(1, -2)
      return rule.to.replace(/\$(\d)/g, (_, i) => groups[Number(i) - 1] || '')
    })
  }
  return { text: out, changed }
}

function collect(targets) {
  const files = []
  for (const t of targets) {
    if (!fs.existsSync(t)) continue
    const st = fs.statSync(t)
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(t, { withFileTypes: true })) {
        const p = path.join(t, e.name)
        if (e.isDirectory()) {
          if (!SKIP_DIRS.includes(e.name)) files.push(...collect([p]))
        } else {
          files.push(p)
        }
      }
    } else {
      files.push(t)
    }
  }
  return files.filter((f) => !isSkipped(f))
}

function looksTextual(file) {
  try {
    const buf = fs.readFileSync(file)
    if (buf.length > 2 * 1024 * 1024) return false
    return !buf.includes(0)
  } catch (_) {
    return false
  }
}

function main() {
  const argv = process.argv.slice(2)
  const cmd = argv[0]
  const json = argv.includes('--json')

  // --out <file>：由脚本自己落盘，避免依赖 shell 重定向（PS 5.1 的 > 会写成 UTF-16）
  const outIdx = argv.indexOf('--out')
  const outFile = outIdx >= 0 ? argv[outIdx + 1] : null

  const targets = argv.filter((a, i) => {
    if (a === '--json' || a === cmd) return false
    if (a === '--out') return false
    if (outIdx >= 0 && i === outIdx + 1) return false
    return true
  })

  if (cmd !== 'scan' && cmd !== 'fix') {
    process.stderr.write('用法: node tools/dlp.cjs scan|fix [--json] <路径...>\n')
    process.exit(2)
  }
  if (targets.length === 0) {
    process.stderr.write('缺少扫描路径\n')
    process.exit(2)
  }

  const files = collect(targets).filter(looksTextual)
  const report = { mode: cmd, scanned: 0, hits: [], fixed: [] }

  for (const f of files) {
    report.scanned++
    let text
    try {
      text = fs.readFileSync(f, 'utf8')
    } catch (_) {
      continue
    }
    const findings = scanText(text)
    if (findings.length === 0) continue

    if (cmd === 'fix') {
      const { text: out, changed } = redactText(text)
      if (changed > 0) {
        fs.writeFileSync(f, out, 'utf8')
        report.fixed.push({ file: f, count: changed })
      }
    }
    report.hits.push({ file: f, findings })
  }

  if (json) {
    const text = JSON.stringify(report, null, 2)
    if (outFile) {
      fs.writeFileSync(outFile, text, 'utf8')
    } else {
      process.stdout.write(text)
    }
  } else {
    for (const h of report.hits) {
      process.stdout.write('\n  ' + h.file + '\n')
      for (const x of h.findings) {
        process.stdout.write('    第 ' + x.line + ' 行  [' + x.rule + ']  ' + x.preview + '\n')
      }
    }
    process.stdout.write(
      '\n  扫描 ' + report.scanned + ' 个文件，' + report.hits.length + ' 个文件有发现\n',
    )
    if (cmd === 'fix' && report.fixed.length) {
      process.stdout.write('  已脱敏 ' + report.fixed.length + ' 个文件\n')
    }
  }

  const bad = cmd === 'scan' && report.hits.length > 0
  process.exit(bad ? 1 : 0)
}

if (require.main === module) {
  main()
}

module.exports = { RULES, scanText, redactText, collect, looksTextual, isSkipped }
