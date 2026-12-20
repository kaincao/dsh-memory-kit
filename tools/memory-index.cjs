// 记忆文件自身的 FTS5 索引：按关键词查记忆条目，并支持 forget。
//
// 用法：
//   node tools/memory-index.cjs index  [--json] [--out f]   增量重建索引
//   node tools/memory-index.cjs search <查询> [--limit N] [--json] [--out f]
//   node tools/memory-index.cjs forget <查询> [--yes] [--json]   删除匹配条目
//   node tools/memory-index.cjs forget --path a.md --heading "标题" [--yes]
//   node tools/memory-index.cjs stats  [--json]
//
// 索引单位 = 一个 Markdown 小节（标题 + 正文），因此 forget 能精确删掉一节。
// 索引库是可重建的派生物，不进 git；Markdown 才是真相源。
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')

const REPO = path.resolve(__dirname, '..')
const DB_PATH = path.join(REPO, '.cache', 'memory-index.db')
const SKIP_DIRS = new Set(['.git', '.cache', 'node_modules', 'optional', 'archive', 'artifacts'])

// trigram 分词器要求 >= 3 个字符；更短的查询走 LIKE 兜底
const MIN_TRIGRAM = 3

// ── Markdown 分节 ──────────────────────────────────────────────────────────
function splitSections(text) {
  const lines = text.split('\n')
  const out = []
  let cur = { heading: '', level: 0, start: 1, buf: [] }

  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.*)$/.exec(lines[i])
    if (m) {
      out.push({ heading: cur.heading, level: cur.level, start: cur.start, end: i, body: cur.buf.join('\n') })
      cur = { heading: m[2].trim(), level: m[1].length, start: i + 1, buf: [lines[i]] }
    } else {
      cur.buf.push(lines[i])
    }
  }
  out.push({ heading: cur.heading, level: cur.level, start: cur.start, end: lines.length, body: cur.buf.join('\n') })

  // 去掉代码围栏的语言标记（```powershell 之类），否则会把语言名当成正文命中
  return out
    .filter((s) => s.body.trim().length > 0)
    .map((s) => ({ ...s, body: s.body.replace(/```[A-Za-z0-9_+-]*/g, '```') }))
}

// ── 语料收集 ───────────────────────────────────────────────────────────────
function walk(dir, acc) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (_) {
    return acc
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(p, acc)
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
      acc.push(p)
    }
  }
  return acc
}

function corpus() {
  const files = walk(REPO, [])
  // 用户全局记忆链也纳入检索（跨工作区）
  const home = process.env.DSH_HOME || path.join(process.env.USERPROFILE || '', '.dsh')
  const globalMd = path.join(home, 'AGENTS.md')
  if (fs.existsSync(globalMd)) files.push(globalMd)
  const globalNotes = path.join(home, 'notes')
  if (fs.existsSync(globalNotes)) walk(globalNotes, files)
  return files
}

function sha1(text) {
  return crypto.createHash('sha1').update(text, 'utf8').digest('hex')
}

// 索引结构版本：分词或清洗规则变化时递增，触发全量重建
const SCHEMA_VERSION = 2

function openDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  const db = new DatabaseSync(DB_PATH)
  db.exec('PRAGMA journal_mode = wal')
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')

  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
  if (!row || Number(row.value) !== SCHEMA_VERSION) {
    db.exec('DROP TABLE IF EXISTS docs')
    db.exec('DROP TABLE IF EXISTS files')
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY,
      hash TEXT NOT NULL,
      indexed_at TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
      path UNINDEXED,
      heading,
      body,
      line UNINDEXED,
      tokenize = 'trigram'
    );
    -- 命中计数：哪条记忆真的被反复用到，用于 hot 排序（文章里的 lessons 自增强）
    CREATE TABLE IF NOT EXISTS hits (
      path TEXT NOT NULL,
      heading TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      last_at TEXT NOT NULL,
      PRIMARY KEY (path, heading)
    );
  `)

  db.prepare(
    "INSERT INTO meta (key, value) VALUES ('schema_version', ?) " +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(String(SCHEMA_VERSION))

  return db
}

// ── index ──────────────────────────────────────────────────────────────────
function reindex(db) {
  const files = corpus()
  const report = { files: files.length, added: 0, updated: 0, skipped: 0, removed: 0, sections: 0 }
  const seen = new Set()

  const getFile = db.prepare('SELECT hash FROM files WHERE path = ?')
  const delDocs = db.prepare('DELETE FROM docs WHERE path = ?')
  const insDoc = db.prepare('INSERT INTO docs (path, heading, body, line) VALUES (?, ?, ?, ?)')
  const upsertFile = db.prepare(
    'INSERT INTO files (path, hash, indexed_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(path) DO UPDATE SET hash = excluded.hash, indexed_at = excluded.indexed_at',
  )

  for (const f of files) {
    let text
    try {
      text = fs.readFileSync(f, 'utf8')
    } catch (_) {
      continue
    }
    seen.add(f)
    const h = sha1(text)
    const prev = getFile.get(f)
    if (prev && prev.hash === h) {
      report.skipped++
      continue
    }
    const sections = splitSections(text)
    delDocs.run(f)
    for (const s of sections) insDoc.run(f, s.heading, s.body, s.start)
    upsertFile.run(f, h, new Date().toISOString())
    report.sections += sections.length
    if (prev) report.updated++
    else report.added++
  }

  // 清理已删除的文件
  for (const row of db.prepare('SELECT path FROM files').all()) {
    if (!seen.has(row.path)) {
      delDocs.run(row.path)
      db.prepare('DELETE FROM files WHERE path = ?').run(row.path)
      report.removed++
    }
  }
  return report
}

// ── search ─────────────────────────────────────────────────────────────────
function cleanSnip(s) {
  return String(s)
    .replace(/```[a-zA-Z]*\n?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// 标题已经单独显示了，snippet 里再出现一遍就是噪音
function shapeSnip(snip, heading) {
  const raw = cleanSnip(snip)
  let s = raw.replace(/^#{1,6}\s*/, '')
  if (heading && s.startsWith(heading)) s = s.slice(heading.length).trim()
  return s.length > 0 ? s : raw
}

function search(db, query, limit) {
  const q = String(query || '').trim()
  if (!q) return []

  const chars = [...q].length
  const out = []

  if (chars >= MIN_TRIGRAM) {
    const phrase = '"' + q.replace(/"/g, '""') + '"'
    try {
      const rows = db
        .prepare(
          'SELECT path, heading, line, snippet(docs, 2, \'「\', \'」\', \'…\', 14) AS snip, ' +
            'bm25(docs) AS score FROM docs WHERE docs MATCH ? ORDER BY score LIMIT ?',
        )
        .all(phrase, limit)
      for (const r of rows) out.push({ ...r, snip: shapeSnip(r.snip, r.heading), match: 'fts' })
    } catch (e) {
      // 查询语法异常时退回 LIKE
    }
  }

  if (out.length === 0) {
    // 不足 3 字，或 FTS 无命中：字面子串扫描
    const rows = db
      .prepare('SELECT path, heading, line, body FROM docs WHERE body LIKE ? OR heading LIKE ? LIMIT ?')
      .all('%' + q + '%', '%' + q + '%', limit)
    for (const r of rows) {
      const idx = r.body.indexOf(q)
      const from = Math.max(0, idx - 40)
      const snip = shapeSnip(r.body.slice(from, from + 160), r.heading)
      out.push({ path: r.path, heading: r.heading, line: r.line, snip, score: 0, match: 'like' })
    }
  }
  return out
}

// ── 命中计数 ───────────────────────────────────────────────────────────────
function recordHits(db, hits) {
  if (hits.length === 0) return
  const st = db.prepare(
    'INSERT INTO hits (path, heading, count, last_at) VALUES (?, ?, 1, ?) ' +
      'ON CONFLICT(path, heading) DO UPDATE SET count = count + 1, last_at = excluded.last_at',
  )
  const now = new Date().toISOString()
  for (const h of hits) st.run(h.path, h.heading || '', now)
}

function hitCounts(db, hits) {
  const map = new Map()
  if (hits.length === 0) return map
  const st = db.prepare('SELECT count FROM hits WHERE path = ? AND heading = ?')
  for (const h of hits) {
    const row = st.get(h.path, h.heading || '')
    if (row) map.set(h.path + '\u0000' + (h.heading || ''), row.count)
  }
  return map
}

// ── forget ─────────────────────────────────────────────────────────────────
function deleteSections(filePath, targets) {
  const text = fs.readFileSync(filePath, 'utf8')
  const hadTrailing = text.endsWith('\n')
  const lines = text.split('\n')

  // 从后往前删，避免行号错位
  const sorted = [...targets].sort((a, b) => b.start - a.start)
  for (const t of sorted) {
    const from = t.start - 1
    const to = t.end
    lines.splice(from, to - from)
  }

  // 收敛连续空行，避免删完留一堆空白
  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n')
  if (hadTrailing && !out.endsWith('\n')) out += '\n'
  fs.writeFileSync(filePath, out, 'utf8')
  return sorted.length
}

function gitCommit(paths, message) {
  try {
    execFileSync('git', ['add', '--'].concat(paths), { cwd: REPO })
    execFileSync('git', ['commit', '-m', message], { cwd: REPO, stdio: 'pipe' })
    return true
  } catch (e) {
    return false
  }
}

// ── CLI ────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { _: [], json: false, yes: false, all: false, noCommit: false, out: null, limit: 20, path: null, heading: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') opts.json = true
    else if (a === '--yes') opts.yes = true
    else if (a === '--all') opts.all = true
    else if (a === '--no-commit') opts.noCommit = true
    else if (a === '--out') opts.out = argv[++i]
    else if (a === '--limit') opts.limit = Number(argv[++i]) || 20
    else if (a === '--path') opts.path = argv[++i]
    else if (a === '--heading') opts.heading = argv[++i]
    else opts._.push(a)
  }
  return opts
}

function emit(opts, obj, humanText) {
  if (opts.json) {
    const text = JSON.stringify(obj, null, 2)
    if (opts.out) fs.writeFileSync(opts.out, text, 'utf8')
    else process.stdout.write(text)
  } else {
    process.stdout.write(humanText)
  }
}

function rel(p) {
  return p.startsWith(REPO) ? p.slice(REPO.length + 1) : p
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const cmd = opts._[0]

  if (cmd === 'index') {
    const db = openDb()
    const r = reindex(db)
    db.close()
    emit(
      opts,
      { ok: true, ...r },
      `\n  索引完成：${r.files} 个文件，新增 ${r.added}，更新 ${r.updated}，跳过 ${r.skipped}，移除 ${r.removed}，小节 ${r.sections}\n`,
    )
    process.exit(0)
  }

  if (cmd === 'stats') {
    const db = openDb()
    const r = reindex(db)
    const n = db.prepare('SELECT count(*) c FROM docs').get().c
    const f = db.prepare('SELECT count(*) c FROM files').get().c
    db.close()
    emit(
      opts,
      // 注意顺序：先展开增量报告，再用库内真实计数覆盖，否则全量跳过时会被 0 覆盖
      { ok: true, ...r, sections: n, files: f },
      `\n  记忆索引：${f} 个文件 / ${n} 个小节\n`,
    )
    process.exit(0)
  }

  if (cmd === 'search') {
    const query = opts._[1]
    if (!query) {
      process.stderr.write('用法: node tools/memory-index.cjs search <查询>\n')
      process.exit(2)
    }
    const db = openDb()
    reindex(db)
    const hits = search(db, query, opts.limit)
    recordHits(db, hits)
    const counts = hitCounts(db, hits)
    db.close()

    let human = `\n  查询「${query}」→ ${hits.length} 条\n`
    for (const h of hits) {
      const c = counts.get(h.path + '\u0000' + (h.heading || '')) || 0
      const badge = c >= 2 ? `  ×${c}` : ''
      human += `\n  ${rel(h.path)}:${h.line}   ${h.heading || '(文件开头)'}${badge}\n`
      human += `    ${String(h.snip).trim()}\n`
    }
    if (hits.length === 0) human += '\n  没有匹配。试试更短或更通用的词。\n'
    emit(opts, { ok: true, query, hits: hits.map((h) => ({ ...h, path: rel(h.path), hitCount: counts.get(h.path + '\u0000' + (h.heading || '')) || 0 })) }, human)
    process.exit(0)
  }

  if (cmd === 'hot') {
    const db = openDb()
    reindex(db)
    const rows = db
      .prepare(
        'SELECT h.path, h.heading, h.count, h.last_at FROM hits h ' +
          'WHERE EXISTS (SELECT 1 FROM docs d WHERE d.path = h.path AND d.heading = h.heading) ' +
          'ORDER BY h.count DESC, h.last_at DESC LIMIT ?',
      )
      .all(opts.limit)
    db.close()

    let human = `\n  最常被检索的记忆条目（共 ${rows.length} 条）\n`
    for (const r of rows) {
      human += `\n  ×${String(r.count).padStart(3)}  ${rel(r.path)}   ${r.heading || '(文件开头)'}\n`
      human += `        ${r.last_at.slice(0, 16).replace('T', ' ')}\n`
    }
    if (rows.length === 0) human += '\n  还没有命中记录。先 search 几次再来。\n'
    emit(opts, { ok: true, hot: rows.map((r) => ({ ...r, path: rel(r.path) })) }, human)
    process.exit(0)
  }

  if (cmd === 'forget') {
    const query = opts._[1] || null
    if (!query && !opts.path) {
      process.stderr.write('用法: node tools/memory-index.cjs forget <查询> [--yes]\n')
      process.exit(2)
    }

    const db = openDb()
    reindex(db)

    let targets = []
    if (opts.path) {
      const abs = path.isAbsolute(opts.path) ? opts.path : path.join(REPO, opts.path)
      if (!fs.existsSync(abs)) {
        process.stderr.write('文件不存在: ' + opts.path + '\n')
        process.exit(2)
      }
      const text = fs.readFileSync(abs, 'utf8')
      const secs = splitSections(text)
      const picked = opts.heading
        ? secs.filter((s) => s.heading === opts.heading)
        : secs.filter((s) => s.heading !== '') // 不给标题就删所有有标题的小节
      for (const s of picked) targets.push({ path: abs, ...s })
    } else {
      const hits = search(db, query, 200)
      for (const h of hits) {
        const text = fs.readFileSync(h.path, 'utf8')
        const secs = splitSections(text)
        const sec = secs.find((s) => s.start === h.line)
        if (sec) targets.push({ path: h.path, ...sec })
      }
      // 去重（同一文件同一小节）
      const seen = new Set()
      targets = targets.filter((t) => {
        const k = t.path + '|' + t.start
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
    }
    db.close()

    if (targets.length === 0) {
      process.stderr.write('\n  没有匹配到任何记忆小节，什么都没删。\n')
      process.exit(0)
    }
    if (targets.length > 10 && !opts.all) {
      process.stderr.write(
        `\n  匹配到 ${targets.length} 个小节，范围过大。确认要全删请加 --all。\n`,
      )
      process.exit(2)
    }

    if (!opts.yes) {
      let human = `\n  将删除 ${targets.length} 个小节（未执行，加 --yes 才会真删）：\n`
      for (const t of targets) human += `\n  ${rel(t.path)}:${t.start}-${t.end}   ${t.heading || '(文件开头)'}\n`
      human += '\n  预览完成。确认执行： 同一条命令加 --yes\n'
      emit(opts, { ok: true, dryRun: true, targets: targets.map((t) => ({ ...t, path: rel(t.path) })) }, human)
      process.exit(0)
    }

    // 按文件分组，从后往前删
    const byFile = new Map()
    for (const t of targets) {
      if (!byFile.has(t.path)) byFile.set(t.path, [])
      byFile.get(t.path).push(t)
    }
    const touched = []
    let total = 0
    for (const [file, list] of byFile) {
      total += deleteSections(file, list)
      touched.push(file)
    }

    const db2 = openDb()
    const r = reindex(db2)
    db2.close()

    const msg = 'memory(forget): ' + (query || opts.heading || opts.path)
    let committed = false
    if (!opts.noCommit) committed = gitCommit(touched, msg)

    emit(
      opts,
      { ok: true, deleted: total, files: touched.map(rel), reindexed: r, committed },
      `\n  已删除 ${total} 个小节，涉及 ${touched.length} 个文件\n` +
        `  索引已重建（${r.files} 个文件）\n` +
        (committed ? `  已提交： ${msg}\n` : `  未提交（--no-commit 或 git 失败），请手动提交\n`),
    )
    process.exit(0)
  }

  process.stderr.write('用法: node tools/memory-index.cjs index|search|forget|stats ...\n')
  process.exit(2)
}

if (require.main === module) {
  main()
}

module.exports = { splitSections, search, reindex, DB_PATH }
