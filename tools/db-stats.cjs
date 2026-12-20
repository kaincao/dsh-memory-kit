// 会话检索索引的只读统计：表结构、行数、journal_mode。
// 用法：node tools/db-stats.cjs <db路径> [输出文件]
'use strict'

const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')

const dbPath = process.argv[2]
const outFile = process.argv[3]

if (!dbPath) {
  process.stderr.write('用法: node tools/db-stats.cjs <db路径> [输出文件]\n')
  process.exit(2)
}

const lines = []
try {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  const tables = db
    .prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")
    .all()
  lines.push('objects: ' + tables.map((t) => t.name).join(', '))

  // 跳过 FTS5 影子表，只看主表
  const shadow = /^(sqlite_|.*_data$|.*_idx$|.*_content$|.*_docsize$|.*_config$)/
  for (const t of tables) {
    if (shadow.test(t.name)) continue
    try {
      const c = db.prepare('SELECT count(*) AS n FROM "' + t.name + '"').get()
      lines.push('  ' + t.name + ': ' + c.n + ' rows')
    } catch (e) {
      lines.push('  ' + t.name + ': count failed -> ' + e.message)
    }
  }
  lines.push('journal_mode: ' + JSON.stringify(db.prepare('PRAGMA journal_mode').get()))
  db.close()
} catch (e) {
  lines.push('ERROR ' + e.message)
}

const text = lines.join('\n')
if (outFile) {
  fs.writeFileSync(outFile, text, 'utf8')
} else {
  process.stdout.write(text + '\n')
}
