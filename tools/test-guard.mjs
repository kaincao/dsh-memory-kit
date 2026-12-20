// 守卫插件的单元测试：不依赖 DSH，直接测纯函数。
// 运行：node tools/test-guard.mjs
//
// 注意：测试用的假凭据必须"运行时拼接"，不能写成字面量 ——
// 否则源码里就存在一个长得像真密钥的字符串，DLP 扫描会把本文件标成命中。
import { scanMemoryWrite, isMemoryPath } from '../dsh-memory-guard/index.js'

let pass = 0
let fail = 0

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) {
    pass++
  } else {
    fail++
    console.log('  ✗ ' + name + '\n      期望 ' + JSON.stringify(expected) + '\n      实际 ' + JSON.stringify(actual))
  }
}

// ── 假凭据（拼接构造，源码里不留字面量）─────────────────────────────────────
const FAKE_SK = 'sk' + '-proj-' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'
const FAKE_PW = 'hunter2' + 'hunter2'
const FAKE_PK = ['-----BEGIN ' + 'RSA PRIVATE KEY-----', 'MIIEow' + 'fake', '-----END ' + 'RSA PRIVATE KEY-----'].join('\n')

// ── 路径判定 ───────────────────────────────────────────────────────────────
check('核心 AGENTS.md', isMemoryPath('E:/porject/memory/AGENTS.md'), true)
check('全局 AGENTS.md', isMemoryPath('C:\\Users\\someone\\.dsh\\AGENTS.md'), true)
check('notes 目录', isMemoryPath('E:/porject/memory/notes/lessons.md'), true)
check('notes 相对路径', isMemoryPath('notes/x.md'), true)
check('普通源码不该拦', isMemoryPath('E:/porject/app/src/index.js'), false)
check('README 不该拦', isMemoryPath('E:/porject/memory/README.md'), false)
check('空路径', isMemoryPath(''), false)
check('非字符串', isMemoryPath(null), false)

// ── 凭据检测 ───────────────────────────────────────────────────────────────
const withSecret = ['# 记忆', '', '- 配置: password: ' + FAKE_PW, '- 密钥: ' + FAKE_SK, ''].join('\n')
const hits = scanMemoryWrite('notes/x.md', withSecret)
check('命中条数', hits.length, 2)
check('命中的规则名', hits.map((h) => h.rule), ['assignment', 'openai-key'])
check('行号', hits.map((h) => h.line), [3, 4])

const clean = ['# 记忆', '', '- 本机只有 PowerShell 5.1', '- token 这个词单独出现不算', ''].join('\n')
check('干净文本零命中', scanMemoryWrite('notes/x.md', clean).length, 0)

const redacted = ['- 配置: password: [REDACTED]', '- 密钥: [REDACTED_API_KEY]', ''].join('\n')
check('已脱敏文本零命中（幂等）', scanMemoryWrite('notes/x.md', redacted).length, 0)

// ── 边界 ───────────────────────────────────────────────────────────────────
check('空文本', scanMemoryWrite('notes/x.md', '').length, 0)
check('非字符串文本', scanMemoryWrite('notes/x.md', null).length, 0)
check('私钥块命中', scanMemoryWrite('AGENTS.md', FAKE_PK + '\n').length, 1)

console.log('')
console.log('  通过 ' + pass + '，失败 ' + fail)
process.exit(fail === 0 ? 0 : 1)
