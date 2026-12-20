// 会话检索索引的维护：FTS5 optimize + PRAGMA optimize + WAL checkpoint。
// 用法：node tools/db-maintain.cjs <db路径> <mode: maintain|vacuum> <结果输出文件>
//   maintain —— 日常维护：合并 FTS 段、回收 WAL、更新统计
//   vacuum   —— 需要独占锁，DSH 必须已完全退出
'use strict'

const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')

const dbPath = process.argv[2]
const mode = process.argv[3] || 'maintain'
const outFile = process.argv[4]

const result = { ok: false, mode, steps: [], before: {}, after: {} }

function sizeOf(p) {
  try {
    return fs.statSync(p).size
  } catch (_) {
    return 0
  }
}
function snap(p) {
  return {
    db: sizeOf(p),
    wal: sizeOf(p + '-wal'),
    shm: sizeOf(p + '-shm'),
    total: sizeOf(p) + sizeOf(p + '-wal') + sizeOf(p + '-shm'),
  }
}

if (!fs.existsSync(dbPath)) {
  result.error = 'db 不存在: ' + dbPath
} else {
  result.before = snap(dbPath)
  let db = null
  try {
    db = new DatabaseSync(dbPath)

    // 1) 找出 FTS5 主表（伴随 _data 影子表的就是）
    let ftsTable = null
    try {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((r) => r.name)
      const dataTables = new Set(tables.filter((t) => t.endsWith('_data')))
      for (const t of tables) {
        if (dataTables.has(t + '_data') && !t.endsWith('_data') && !t.endsWith('_idx')) {
          ftsTable = t
          break
        }
      }
    } catch (e) {
      result.steps.push({ step: 'detect-fts', ok: false, error: e.message })
    }

    // 2) FTS5 optimize：合并 b-tree 段，减小索引体积
    if (ftsTable) {
      try {
        db.exec('INSERT INTO "' + ftsTable + '"("' + ftsTable + '") VALUES(\'optimize\')')
        result.steps.push({ step: 'fts5-optimize', ok: true, table: ftsTable })
      } catch (e) {
        result.steps.push({ step: 'fts5-optimize', ok: false, error: e.message })
      }
    }

    // 3) PRAGMA optimize：更新查询规划器统计
    try {
      db.exec('PRAGMA optimize')
      result.steps.push({ step: 'pragma-optimize', ok: true })
    } catch (e) {
      result.steps.push({ step: 'pragma-optimize', ok: false, error: e.message })
    }

    // 4) WAL checkpoint：先 PASSIVE（不阻塞 host），再试 TRUNCATE（真正把 -wal 清 0）
    for (const m of ['PASSIVE', 'TRUNCATE']) {
      try {
        const r = db.prepare('PRAGMA wal_checkpoint(' + m + ')').get()
        result.steps.push({ step: 'wal-checkpoint-' + m, ok: true, raw: r })
        // busy=1 表示被占用，说明还没彻底回收
        if (r && Number(r.busy) === 0 && m === 'TRUNCATE') break
      } catch (e) {
        result.steps.push({ step: 'wal-checkpoint-' + m, ok: false, error: e.message })
      }
    }

    // 5) VACUUM：需要独占锁，host 运行时通常拿不到
    if (mode === 'vacuum') {
      try {
        db.exec('VACUUM')
        result.steps.push({ step: 'vacuum', ok: true })
      } catch (e) {
        result.steps.push({ step: 'vacuum', ok: false, error: e.message })
      }
    }

    result.ok = true
  } catch (e) {
    result.error = e.message
  } finally {
    try {
      if (db) db.close()
    } catch (_) {
      /* 已关闭 */
    }
  }
  result.after = snap(dbPath)
}

const text = JSON.stringify(result, null, 2)
if (outFile) {
  fs.writeFileSync(outFile, text, 'utf8')
} else {
  process.stdout.write(text)
}
process.exit(result.ok ? 0 : 1)
