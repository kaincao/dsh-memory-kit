// 从已安装的 dsh-web-app 读取 shipped standard preset，生成「加 MEMORY.md 候选」的 override。
// 这样 override 与 shipped 版本逐字一致，只有 agent-instructions 那 4 行不同，避免手抄出错。
//
// 运行（必须用 DSH 自带的 Electron 运行时，app.asar 才能被读到）：
//   $env:ELECTRON_RUN_AS_NODE = '1'
//   & $env:DSH_NODE_EXECUTABLE tools/gen-preset-override.cjs
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const installDir = process.env.DSH_INSTALL_DIR
if (!installDir) {
  console.error('DSH_INSTALL_DIR 未设置')
  process.exit(2)
}

const shipped = path.join(installDir, '..', 'dsh-web-app', 'presets', 'standard.patch.yml')
const text = fs.readFileSync(shipped, 'utf8').replace(/\r\n/g, '\n')

const outDir = path.join(__dirname, '..', 'optional')
fs.mkdirSync(outDir, { recursive: true })

// 留一份 shipped 原件，方便升级后 diff
fs.writeFileSync(path.join(outDir, 'reference-standard.shipped.yml'), text, 'utf8')

// insert 行里的 `config:`（6 空格缩进）之后全部内容，整体减 4 空格缩进
const marker = '\n      config:\n'
const i = text.indexOf(marker)
if (i < 0) {
  console.error('找不到 config 块')
  process.exit(3)
}

let body = text.slice(i + marker.length).replace(/\s+$/, '')
body = body
  .split('\n')
  .map((line) => (line.startsWith('    ') ? line.slice(4) : line))
  .join('\n')

// 按行定位 agent-instructions 的 config 块，不依赖具体缩进宽度
const lines = body.split('\n')
const idIdx = lines.findIndex((l) => /^\s*- id: agent-instructions\s*$/.test(l))
if (idIdx < 0) {
  console.error('找不到 - id: agent-instructions')
  process.exit(4)
}

let configIdx = -1
for (let k = idIdx + 1; k < lines.length; k++) {
  if (/^\s*config:\s*$/.test(lines[k])) {
    configIdx = k
    break
  }
  if (/^\s*- id: /.test(lines[k])) break
}
if (configIdx < 0) {
  console.error('找不到 agent-instructions 的 config: 行')
  process.exit(5)
}

const maxBytesIdx = configIdx + 1
if (!/^\s*maxBytes:\s*\d+\s*$/.test(lines[maxBytesIdx])) {
  console.error('config 下第一行不是 maxBytes，实际为: ' + JSON.stringify(lines[maxBytesIdx]))
  process.exit(6)
}

const indent = lines[maxBytesIdx].match(/^(\s*)/)[1]
lines.splice(
  maxBytesIdx + 1,
  0,
  indent + "instructionFileCandidates: ['AGENTS.md', 'CLAUDE.md', 'MEMORY.md']",
  indent + "localInstructionFileCandidates: ['AGENTS.local.md', 'CLAUDE.local.md', 'MEMORY.local.md']",
)
body = lines.join('\n')

const header = `# ⚠️ 可选文件 —— 只有当你坚持用 MEMORY.md 而不是 AGENTS.md 时才需要
#
# 为什么这是"最后手段"：
#   agent-instructions 在 Host 层（base bundle）和 preset 层各挂了一次，
#   agent 作用域会 shadow 掉 Host 层，所以要让 instructionFileCandidates 生效，
#   只能 override 整个 preset-standard 行；而 patch 是"整块替换 config"、
#   不是合并，于是这里必须逐字重述 shipped preset 的全部插件行。
#
#   代价：DSH 升级后 shipped preset 新增的插件你不会自动拿到，必须重新生成。
#   重新生成：node tools/gen-preset-override.cjs
#   与 shipped 版本对照：optional/reference-standard.shipped.yml
#
# 更省事的选择：把记忆写成工作区根目录的 AGENTS.md —— 零配置、零漂移。
#
# 粘贴位置：C:\\Users\\Administrator\\.dsh\\profiles\\desktop\\cordis.patch.yml
# 生效方式：重启 DSH

`

const out =
  header +
  "- id: preset-standard\n  name: '@deepseek-ai/dsh-agent-preset'\n  config:\n" +
  body +
  '\n'

fs.writeFileSync(path.join(outDir, 'preset-standard-with-memory-md.patch.yml'), out, 'utf8')
console.log('OK lines=' + out.split('\n').length)
