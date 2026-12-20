// 从 tools/dlp.cjs 的规则表生成 DSH 守卫插件（写入时 DLP）。
//
// 为什么生成而不是手写：插件要装进 profile 的 node_modules，必须自包含，
// 不能 require 仓库里的 dlp.cjs。但规则只能有一份真相源，否则两边越改越偏。
// 所以这里把 RULES 序列化进生成的插件；tools/verify-guard.cjs 负责检测漂移。
//
// 用法：node tools/build-guard.cjs
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { RULES } = require('./dlp.cjs')

const OUT_DIR = path.join(__dirname, '..', 'dsh-memory-guard')
const OUT_FILE = path.join(OUT_DIR, 'index.js')

function serializeRules() {
  const rows = RULES.map((r) => {
    // label 用替换串推出来，给模型提示"换成什么"
    const label = r.to.replace(/\$(\d)/g, '…')
    return `  { name: ${JSON.stringify(r.name)}, re: new RegExp(${JSON.stringify(r.re.source)}, ${JSON.stringify(r.re.flags)}), label: ${JSON.stringify(label)} },`
  })
  return rows.join('\n')
}

const TEMPLATE = `// ⚠️ 本文件由 tools/build-guard.cjs 生成，不要手改。
// 改动规则请改 tools/dlp.cjs，然后重新运行 node tools/build-guard.cjs
//
// 作用：在 write / edit 真正落盘之前，拦下写入长期记忆的疑似凭据。
// 这是 pre-commit 拦不住的那一段 —— 文件已被改写、但还没提交的窗口期。

export const name = 'memory-dlp-guard'

/** 需要 ctx.tools 才能注册 guard。 */
export const inject = ['tools']

const RULES = [
__RULES__
]

/** 记忆文件的判定：核心 AGENTS.md / CLAUDE.md，或任何 notes 目录下的文件。 */
const CORE_NAMES = new Set(['agents.md', 'claude.md'])

export function isMemoryPath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false
  const norm = filePath.replace(/\\\\/g, '/').toLowerCase()
  const base = norm.slice(norm.lastIndexOf('/') + 1)
  if (CORE_NAMES.has(base)) return true
  if (norm.indexOf('/notes/') >= 0 || norm.startsWith('notes/')) return true
  return false
}

function maskLine(line) {
  return line.replace(/[A-Za-z0-9_\\-+/=]{8,}/g, function (m) {
    return m.length > 12 ? m.slice(0, 4) + '…' + m.slice(-2) : '…'
  })
}

/**
 * 扫描一段准备写入记忆的文本。
 * @returns {{rule: string, line: number, preview: string, label: string}[]}
 */
export function scanMemoryWrite(filePath, text) {
  if (typeof text !== 'string' || text.length === 0) return []
  const hits = []
  for (const rule of RULES) {
    rule.re.lastIndex = 0
    let m
    while ((m = rule.re.exec(text)) !== null) {
      const start = m.index
      const lineNo = text.slice(0, start).split('\\n').length
      const lineStart = text.lastIndexOf('\\n', start - 1) + 1
      let lineEnd = text.indexOf('\\n', start)
      if (lineEnd === -1) lineEnd = text.length
      hits.push({
        rule: rule.name,
        line: lineNo,
        preview: maskLine(text.slice(lineStart, lineEnd).trim()).slice(0, 120),
        label: rule.label,
      })
      if (m.index === rule.re.lastIndex) rule.re.lastIndex++
    }
  }
  hits.sort((a, b) => a.line - b.line)
  return hits
}

function denyMessage(filePath, hits) {
  const lines = []
  lines.push('拒绝写入：内容里含疑似凭据，且目标在长期记忆范围内（会每轮注入上下文）。')
  lines.push('')
  lines.push('  目标 ' + filePath)
  for (const h of hits) {
    lines.push('  第 ' + h.line + ' 行 [' + h.rule + ']  ' + h.preview)
  }
  lines.push('')
  lines.push('请把密钥替换成对应的占位符（如 ' + hits[0].label + '）或删掉该行后重试。')
  lines.push('确实需要写入时，改为写进非记忆文件，或在 tools/dlp.cjs 里加白名单。')
  return lines.join('\\n')
}

/** 从一次 write/edit 调用里取出"将要落盘的文本"。 */
function extractTarget(exec) {
  let args = exec.arguments
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args)
    } catch (_) {
      return null
    }
  }
  if (args === null || typeof args !== 'object') return null

  const filePath = typeof args.file_path === 'string' ? args.file_path : ''
  if (!isMemoryPath(filePath)) return null

  const text = exec.name === 'write' ? args.content : args.new_string
  if (typeof text !== 'string' || text.length === 0) return null
  return { filePath, text }
}

/**
 * 注册写入时 DLP 守卫。
 * @param {any} ctx - 插件上下文，需要 tools 服务。
 */
export function apply(ctx) {
  ctx.tools.guard(function (exec) {
    // 守卫必须是 total 的：任何异常都不能把正常的写入带崩
    try {
      if (exec.name !== 'write' && exec.name !== 'edit') return undefined
      const target = extractTarget(exec)
      if (target === null) return undefined
      const hits = scanMemoryWrite(target.filePath, target.text)
      if (hits.length === 0) return undefined
      return denyMessage(target.filePath, hits)
    } catch (_) {
      return undefined
    }
  })
}
`

// 用函数替换而不是字符串：规则里的 $ 会被 String.replace 当成特殊记号
const output = TEMPLATE.replace('__RULES__', () => serializeRules())
fs.mkdirSync(OUT_DIR, { recursive: true })

// --check：只比对不写盘，供 mem.ps1 verify 做漂移检测
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : ''
  if (current === output) {
    process.stdout.write('    一致：守卫插件与 dlp.cjs 的规则同步\n')
    process.exit(0)
  }
  process.stderr.write('    漂移：守卫插件与 dlp.cjs 不一致，请运行 node tools/build-guard.cjs\n')
  process.exit(1)
}

fs.writeFileSync(OUT_FILE, output, 'utf8')
process.stdout.write('已生成 ' + OUT_FILE + '（' + output.length + ' 字节）\n')
