# 教训清单（完整版）

`AGENTS.md` 只保留最常踩的三条，这里放全部。每条是一个 `##` 小节，
`forget` 可以精确删掉单独一条。

检索：`node tools\memory-index.cjs search 教训`

---

## preset 重复挂载会 shadow Host 层

**结论**：`agent-instructions` 在 base（Host 层）和 standard preset（agent 层）各挂了一次，
agent 作用域会 shadow 掉 Host 层。所以只改 Host 行的 `instructionFileCandidates` 是**无效的**。

**依据**：`dsh-base/cordis.patch.yml` 与 `dsh-web-app/presets/standard.patch.yml` 都含该行。

**正确做法**：换文件名（用 `AGENTS.md`，本来就在候选里），而不是改配置。
真要让新文件名生效，只能 override 整个 `preset-standard` —— 那是整块替换 config，
DSH 升级后必漂移，不推荐。

## 本机只有 PowerShell 5.1

**结论**：`Get-Command pwsh` 未命中，PATH 上没有 PowerShell 7。脚本必须兼容 5.1。

**具体限制**：

- 没有 `??`、三元运算符、`-AsHashtable`
- `ProcessStartInfo.ArgumentList` 是 .NET Core 的属性，5.1 里是 null
- `.ps1` 必须 UTF-8 **带 BOM**，否则中文注释被按 GBK 解码成乱码
- 原生命令的 stderr 会被 `$ErrorActionPreference='Stop'` 当成异常抛出
- `>` 重定向写 UTF-16，抓 JSON 要用 `--out` 让程序自己落盘

## 4 槽位固定预算不能搬

**结论**：文章里「identity 400 / core 1200 / scope 1200 / 16 轮」这套固定槽位预算，
搬进 DSH 会同时撞三堵墙，**明确放弃**。

1. loop 不归插件管，只能在 `system-prompt/assemble`、`agent/pre-step`、`agent.inject()` 介入；
2. system prompt 是 prefix-stable 的，硬切预算等于每轮改 prompt 开头，KV cache 从第一个变化 token 起全部失效；
3. 会和 `compaction-basic` 的水位线互相触发。

**依据**：`dsh-system-prompt` 的 prefix-stable 契约。

## session_search 的 query 是字面短语

**结论**：`session_search` 把整个查询当一个 FTS5 短语，不是 AND 关键词。
短语不连续出现就返回空。

**踩坑记录**：查「长期记忆 cordis.patch」返回 0 条，误判成系统故障；
换成单词 `openmotion` 立刻命中 2 条。

**正确用法**：用单个关键词或真实存在的连续短语，多词查询要拆开分次查。

## 会话检索按 cwd 精确相等授权

**结论**：跨会话访问要求目标会话的 `cwd` 与调用方**完全相等**，
所以会话检索**不能**当全局记忆用。

**依据**：索引里有 107 个会话，本工作区只可见 3 个。

**推论**：真正的跨工作区记忆只能靠 `~\.dsh\AGENTS.md`（用户全局链）。

## FTS5 optimize + WAL checkpoint 回收 55.6 MB

**结论**：会话索引从 125.87 MB 降到 70.29 MB，一次回收 55.58 MB。

**原因**：host 进程常驻持有连接，WAL 从不自动回落，一路涨到 62 MB。
`wal_checkpoint(TRUNCATE)` 返回 `busy=0 log=0 checkpointed=0` 才算真正清空。

**注意**：FTS5 optimize 之后 db 文件本身会**变大**（WAL 内容并回主库），
净效果仍是大幅下降。要压缩文件本体得在 DSH 关闭时 `VACUUM`。

## 只靠 pre-commit 防不住注入

**结论**：从「密钥被写进 `AGENTS.md`」到「执行 `git commit`」之间，文件已经被注入，
**每一轮都会发给模型**。hook 只保证它不永久留在 git 历史里。

**现状**：`dsh-memory-guard` 插件已实现**写入时**拦截 —— `write`/`edit` 落盘前就拒绝，
密钥根本进不了文件。pre-commit 退化为第二道闸。

**剩余盲区**：shell 重定向（`echo ... > AGENTS.md`）绕得过去，仍需 pre-commit 兜底。

## 中文检索必须用 trigram

**结论**：`unicode61` 把连续汉字当成**一个 token**，中文查询基本全军覆没；
`trigram` 可用，但要求查询 ≥ 3 个字符。

**实测对照**（同一份数据）：

| 查询 | trigram | unicode61 |
| --- | --- | --- |
| 记忆 | 0 条 | 0 条 |
| 长期记忆 | 1 条 | 0 条 |
| 记忆文件 | 1 条 | 0 条 |

**对策**：主用 trigram，不足 3 字时回退 `LIKE` 子串扫描。
