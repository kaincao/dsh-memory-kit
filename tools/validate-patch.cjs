// 校验 cordis.patch.yml 的 YAML 合法性与结构，结果写到 .cache/validate.json
// 用法：node tools/validate-patch.cjs <待校验文件> <输出文件>
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const target = process.argv[2]
const outFile = process.argv[3]

function report(obj) {
  fs.writeFileSync(outFile, JSON.stringify(obj, null, 2), 'utf8')
}

try {
  const text = fs.readFileSync(target, 'utf8')

  // 从 DSH 安装目录解析 YAML 实现，确保与运行时同一套语义
  const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  let loader = null
  let impl = null
  for (const name of ['js-yaml', 'yaml']) {
    try {
      loader = req(name)
      impl = name
      break
    } catch (_) {
      /* 试下一个 */
    }
  }
  if (!loader) {
    report({ ok: false, stage: 'resolve', error: '既没有 js-yaml 也没有 yaml' })
    process.exit(1)
  }

  const doc = impl === 'js-yaml' ? loader.load(text) : loader.parse(text)

  if (!Array.isArray(doc)) {
    report({ ok: false, stage: 'shape', error: '顶层不是数组，实际是 ' + typeof doc })
    process.exit(1)
  }

  const entries = doc.map((e) => {
    if (!e || typeof e !== 'object') return { kind: 'invalid', raw: String(e) }
    if (e.insert) {
      const ids = (e.insert || []).map((i) => (i && i.id) || '(no-id)')
      return { kind: 'insert', ids }
    }
    return { kind: 'row', id: e.id || '(no-id)', name: e.name || null }
  })

  const byId = {}
  for (const e of doc) {
    if (e && e.id) byId[e.id] = e
  }

  const sq = byId['session-query-sqlite']
  const insertEntry = doc.find(
    (e) => e && Array.isArray(e.insert) && e.insert.some((i) => i && i.id === 'tool-session-query'),
  )
  const tsq = insertEntry ? insertEntry.insert.find((i) => i && i.id === 'tool-session-query') : null

  report({
    ok: true,
    stage: 'parsed',
    impl,
    bytes: Buffer.byteLength(text, 'utf8'),
    entryCount: doc.length,
    entries,
    checks: {
      sessionQuerySqliteOverride: !!sq,
      sessionQuerySqlitePath: sq && sq.config ? sq.config.path : null,
      sessionQuerySqliteOpenAt: sq && sq.config ? sq.config.openAt : null,
      toolSessionQueryInserted: !!tsq,
      toolSessionQueryName: tsq ? tsq.name : null,
    },
  })
} catch (err) {
  report({
    ok: false,
    stage: 'parse',
    error: err && err.message ? err.message : String(err),
    line: err && err.mark ? err.mark.line + 1 : null,
    column: err && err.mark ? err.mark.column + 1 : null,
    snippet: err && err.mark && err.mark.snippet ? err.mark.snippet : null,
  })
  process.exit(1)
}
