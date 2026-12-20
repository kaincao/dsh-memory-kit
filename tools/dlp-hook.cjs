// pre-commit 的 DLP 守卫：扫描暂存区（而非工作区）内容，发现疑似凭据就拦截提交。
// 只拦暂存内容的原因：密钥进 git 历史才是不可逆的，工作区脏文件还能改。
'use strict'

const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { scanText, isSkipped, looksTextual } = require('./dlp.cjs')

const root = process.argv[2] || process.cwd()

function git(args, opts) {
  return execFileSync('git', args, Object.assign({ cwd: root, maxBuffer: 64 * 1024 * 1024 }, opts || {}))
}

let files = []
try {
  const out = git(['diff', '--cached', '--name-only', '--diff-filter=ACM']).toString('utf8')
  files = out.split('\n').map((s) => s.trim()).filter(Boolean)
} catch (e) {
  process.stderr.write('[dlp] 读取暂存区失败，跳过检查：' + e.message + '\n')
  process.exit(0)
}

const hits = []
for (const rel of files) {
  const abs = path.join(root, rel)
  if (isSkipped(abs)) continue
  if (!looksTextual(abs)) continue

  let text
  try {
    // 读暂存区的 blob，而不是工作区文件：确保被提交的内容就是被检查的内容
    text = git(['show', ':' + rel]).toString('utf8')
  } catch (_) {
    continue
  }
  const findings = scanText(text)
  if (findings.length > 0) hits.push({ file: rel, findings })
}

if (hits.length === 0) {
  process.exit(0)
}

process.stderr.write('\n  ⛔ DLP 拦截：暂存内容里发现疑似凭据\n\n')
for (const h of hits) {
  process.stderr.write('  ' + h.file + '\n')
  for (const x of h.findings) {
    process.stderr.write('    第 ' + x.line + ' 行  [' + x.rule + ']  ' + x.preview + '\n')
  }
  process.stderr.write('\n')
}
process.stderr.write('  处理方式（二选一）：\n')
process.stderr.write('    node tools/dlp.cjs fix ' + hits.map((h) => '"' + h.file + '"').join(' ') + '\n')
process.stderr.write('      → 就地替换成 [REDACTED_*]，然后重新 git add\n')
process.stderr.write('    或手工删掉这些行\n\n')
process.stderr.write('  确认是误报、必须提交时： git commit --no-verify\n\n')

process.exit(1)
