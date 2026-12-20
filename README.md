# DSH 长期记忆套件

给 **DeepSeek Harness (DSH)** 用的一套长期记忆：**Markdown 真相源 + 独立 Git 审计 + SQLite FTS5 检索 + 写入时凭据脱敏**。

目标是四个词：**可编辑、可回滚、可遗忘、可脱敏**。不引入向量库、不引入额外服务进程。

> **作者**：飘的沙鸥 · **许可**：[MIT](LICENSE)（可自由使用、修改、分发，含商业用途）
> **仓库**：https://github.com/kaincao/dsh-memory-kit

> 竖版信息长图（1080×6164，适合微信 / 小红书分享）：[docs/dsh-memory-poster.png](docs/dsh-memory-poster.png)

> English TL;DR at the end.

---

## 为什么不用向量库

个人 Agent 的长期记忆，最难的不是"语义检索不够好"，而是：

| 痛点 | 向量库 | 本套件 |
| --- | --- | --- |
| 记错了想手工改 | 浮点数向量里改不了 | 直接改 `.md` 文件 |
| 被写脏想回滚 | 没有版本历史 | `git revert` |
| 查 `task_xxx` / 错误码 / 文件路径 | 语义相近项会排在前面 | FTS5 倒排一击命中 |
| 密钥被写进记忆 | 删不干净、还会送进云端 embedding | 写入时就拦下来 |

所以：**Markdown 是唯一真相源，SQLite 只是可重建的派生索引，Git 提供审计与回滚。**

---

## 组成

| 层 | 载体 | 作用 |
| --- | --- | --- |
| 记忆真相源 | `AGENTS.md` + `notes/*.md` | 人可直接编辑；`AGENTS.md` 每轮注入，`notes/` 按需检索 |
| 注入 | DSH `dsh-agent-instructions` | 会话首请求注入 baseline，文件改动后增量刷新 |
| 审计 | 独立 Git 仓库 + `audit.ps1` | 每次写入一次提交，10 节审计视图 |
| 检索 | `memory-index.cjs`（FTS5 / trigram） | 按关键词查记忆条目，精确到 `文件:行号` |
| 遗忘 | `forget` 子命令 | 按 `##` 小节精确删除 + 自动提交 |
| 脱敏 | 守卫插件 + pre-commit + 审计扫描 | 三层拦截凭据 |
| 备份 | `backup.ps1`（`git bundle`） | 一个文件含完整历史 |
| 维护 | `db-maintain.cjs` | 会话索引 FTS5 optimize / WAL checkpoint / VACUUM |

---

## 快速开始

### 0. 前置

- DSH `0.2.2-rc.5`（桌面版）
- Windows + PowerShell **5.1**（脚本按 5.1 写，没有用 `??` / 三元）
- Node.js 22+（需要 `node:sqlite` 与 FTS5 `trigram` 分词器，SQLite ≥ 3.34）
- `node` 在 PATH 上

### 1. 建记忆仓库

```powershell
mkdir D:\memory
cd D:\memory
git init
```

把本套件的这些文件复制进去：

```
tools/  dsh-memory-guard/  .githooks/  .gitattributes  .gitignore  AGENTS.md  notes/
```

然后改 `AGENTS.md`，把尖括号里的占位符换成你的实际情况，首次提交：

```powershell
git add -A
git commit -m "memory: init"
```

### 2. 配 DSH：打开会话检索

把 `config/cordis.patch.fragment.yml` 的内容**追加**到

```
%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml
```

⚠️ 把里面的 `path` 改成你机器上的绝对路径（建议放 `$DSH_HOME` 下）。
改完重启 DSH。

### 3. 装提交守卫

```powershell
.\tools\install-dlp-hook.ps1
```

它会写 `.githooks/pre-commit` 并设置 `core.hooksPath=.githooks`。

> `core.hooksPath` 是**本地** git 配置，不随 clone 传递。
> 每台新机器 clone 后都要跑一次这个脚本，否则 DLP 会静默失效。

### 4. 装写入时守卫（插件）

DSH 里 **Plugins → Add plugin**，选择本套件的 `dsh-memory-guard` 目录。
或者用 `plugin_manager` 的 `install_bundle`，target 指向该目录。

装完后每次 `write` / `edit` 写记忆文件时，含凭据的内容会被**直接拒绝落盘**。

### 5. 建立跨工作区记忆（可选但推荐）

```powershell
# 跨工作区铁律：会被所有工作区的会话注入
notepad %USERPROFILE%\.dsh\AGENTS.md

# 跨项目细节记忆：不注入，只被索引检索
mkdir %USERPROFILE%\.dsh\notes
```

### 6. 验证

```powershell
.\tools\mem.ps1 verify     # 规则一致性 + 单测 + 编码检查
.\tools\mem.ps1 audit      # 10 节审计
```

期望：`verify` 输出 `自检通过`；`audit` 第 0 节两条 `[✓]`、第 8 节三条 `[✓]`。

---

## 命令速查

所有命令走同一个入口：

| 命令 | 作用 |
| --- | --- |
| `.\tools\mem.ps1 audit` | 10 节审计视图 |
| `.\tools\mem.ps1 audit -Maintain` | 审计 + 回收会话索引空间 |
| `.\tools\mem.ps1 audit -Maintain -Vacuum` | 再压缩 db 文件本体 |
| `.\tools\mem.ps1 search <关键词>` | 查记忆条目（带 `文件:行号` 与命中次数） |
| `.\tools\mem.ps1 hot` | 最常被检索的条目 |
| `.\tools\mem.ps1 forget <关键词>` | 预览要删哪些小节 |
| `.\tools\mem.ps1 forget <关键词> --yes` | 真删 + 自动 `git commit` |
| `.\tools\mem.ps1 index` | 重建索引 |
| `.\tools\mem.ps1 backup` | 备份到 `backups\`（保留 10 份） |
| `.\tools\mem.ps1 dlp scan <路径>` | 凭据扫描 |
| `.\tools\mem.ps1 dlp fix <路径>` | 就地脱敏 |
| `.\tools\mem.ps1 guard build` | 改完 `dlp.cjs` 后重新生成守卫插件 |
| `.\tools\mem.ps1 guard test` | 守卫单元测试 |
| `.\tools\mem.ps1 verify` | 一致性自检 |

---

## 三层 DLP

密钥进记忆有三条路径，所以有三道闸：

| 层 | 时机 | 动作 | 盲区 |
| --- | --- | --- | --- |
| **写入时守卫**（插件） | `write` / `edit` **落盘前** | 拒绝写入，报出规则与行号 | 只覆盖 `write`/`edit`，不覆盖 shell 重定向写文件 |
| **提交守卫**（git hook） | `git commit` | 拒绝提交 | 拦不住"已写盘、未提交"期间被注入 |
| **审计扫描** | 手动 / 定时 | 报告全部命中 | 事后发现 |

守卫插件与 `dlp.cjs` 共用同一份规则表：`build-guard.cjs` 把 `dlp.cjs` 的 `RULES` **程序化序列化**进插件，`mem.ps1 verify` 做漂移检测。改规则只改 `tools/dlp.cjs`，然后 `mem.ps1 guard build`。

覆盖 9 类：私钥块、`sk-`、`AIza`、`ghp_`、`xox`、`AKIA`、JWT、`Bearer`、`key: value` 赋值。

---

## 目录结构

```
.
├── AGENTS.md                   # 记忆真相源（每轮注入）
├── notes/
│   ├── README.md               # notes 的写法约定
│   └── lessons.example.md      # 教训模板
├── tools/
│   ├── mem.ps1                 # 统一入口
│   ├── audit.ps1               # 10 节审计
│   ├── backup.ps1              # git bundle 备份
│   ├── dlp.cjs                 # 脱敏规则引擎（真相源）
│   ├── dlp-hook.cjs            # pre-commit 扫描器
│   ├── install-dlp-hook.ps1    # 安装 hook
│   ├── memory-index.cjs        # 记忆条目 FTS5 索引 / search / forget / hot
│   ├── build-guard.cjs         # 从 dlp.cjs 生成守卫插件
│   ├── test-guard.mjs          # 守卫单测
│   ├── db-maintain.cjs         # 会话索引维护
│   ├── db-stats.cjs            # 会话索引只读统计
│   ├── validate-patch.cjs      # 校验 cordis.patch.yml 合法性
│   └── gen-preset-override.cjs # 生成 preset override（可选）
├── dsh-memory-guard/           # 写入时守卫插件（Host-only bundle）
├── .githooks/pre-commit        # 提交守卫（纳入版本控制）
├── .gitattributes              # 锁 LF，防止 hook 被 CRLF 破坏
├── config/
│   └── cordis.patch.fragment.yml
└── .gitignore
```

---

## 设计取舍

### 明确不做：4 槽位固定上下文预算

很多方案会在会话启动时把上下文切成 `identity 400 / core 1200 / scope 1200 / N 轮` 的固定槽位。**本套件不做**，因为在 DSH 里会同时撞三堵墙：

1. agent loop 不归插件管，插件只能在 `system-prompt/assemble`、`agent/pre-step`、`agent.inject()` 介入；
2. system prompt 是 **prefix-stable** 的，硬切预算等于每轮改 prompt 开头，KV cache 从第一个变化的 token 起全部失效；
3. 会和 `compaction-basic` 的水位线互相触发。

省下的 token 会以缓存失效的形式还回去。所以这里只做**分层**（`AGENTS.md` 注入 + `notes/` 按需检索），不做**硬预算**。

### 为什么 `forget` 是删而不是软失效

Markdown 是真相源，"从文件里删掉"本身就是遗忘；"留审计痕迹"由 `git commit` 免费提供，`git log -p` 就是完整的变更史。再加一张软失效表，等于在真相源之外维护第二份状态。

---

## 已知限制

- **中文检索 ≥3 字**：FTS5 `trigram` 要求查询至少 3 个字符，2 字查询自动回退 `LIKE` 全表扫描（几十个小节无所谓，几千条会慢）。
- **`unicode61` 对中文完全无效**：它把连续汉字当**一个** token，查「长期记忆」永远 0 条 —— 所以必须用 `trigram`。
- **守卫只覆盖 `write`/`edit`**：用 shell 重定向（`echo ... > AGENTS.md`）绕得过去。pre-commit 是第二道闸。
- **`core.hooksPath` 不随 clone 传递**：每台新机器要跑一次 `install-dlp-hook.ps1`，`audit` 第 8 节会提醒。
- **索引是派生物**：`.cache/` 与 `*.db` 不进 git，删了可以从 Markdown 重建。
- **VACUUM 需要独占锁**：DSH 正忙时可能失败，建议关掉 DSH 再跑。
- **会话检索受 cwd 限制**：这是 DSH `dsh-tool-session-query` 的行为（跨会话要求 cwd 完全相等），不是本套件的。

---

## 故障排查

| 现象 | 原因 | 修法 |
| --- | --- | --- |
| 提交时 hook 不执行 | `core.hooksPath` 没设 | `.\tools\install-dlp-hook.ps1` |
| 提交时报 `$'\r': command not found` | hook 被转成 CRLF | 确认 `.gitattributes` 生效，重装 hook |
| 守卫没反应 | 插件没装或没加载 | 查 profile `package.json` 依赖；`audit` 第 8 节 |
| 中文搜不到 | 查询不足 3 字或未建索引 | 换 ≥3 字的关键词；`mem.ps1 index` |
| 审计报「含疑似凭据」 | 工作区真有凭据，或测试样本写了字面量 | `mem.ps1 dlp fix <文件>`，测试样本改成运行时拼接 |
| `.ps1` 中文乱码 | 保存时丢了 UTF-8 BOM | 重新以 UTF-8+BOM 保存；`mem.ps1 verify` 会检查 |

---

## 兼容性

- **DSH**：在 `0.2.2-rc.5` / desktop profile 上验证。
- **平台**：Windows + PowerShell 5.1 验证；Linux / macOS 未验证（`.ps1` 需要 PowerShell 7，且 `node:sqlite` 仍是实验特性）。
- **Node**：22+（`node:sqlite`、`DatabaseSync`、FTS5 `trigram`）。

---

## 许可与作者

**MIT License** —— 你可以自由使用、修改、分发，包括商业用途，只需保留版权声明。

- **作者**：飘的沙鸥（GitHub：[@kaincao](https://github.com/kaincao)）
- **仓库**：https://github.com/kaincao/dsh-memory-kit
- **完整条款**：[LICENSE](LICENSE)

```
Copyright (c) 2026 飘的沙鸥 (kaincao)
```

---

## English TL;DR

A long-term memory kit for DeepSeek Harness: **Markdown as the source of truth, a dedicated Git repo for audit and rollback, SQLite FTS5 for keyword recall, and three layers of secret redaction**.

- `AGENTS.md` is injected every turn; `notes/*.md` are indexed and searched on demand.
- `trigram` tokenizer (Chinese needs ≥3 chars); `unicode61` fails on CJK entirely.
- Three DLP layers: a Host guard plugin blocks secrets before `write`/`edit` touches disk; a version-controlled `pre-commit` hook blocks history pollution; an audit scan reports the rest.
- `forget` deletes a whole `##` section and auto-commits; `git revert` undoes it.
- Explicitly **not** included: fixed per-slot context budgeting — it breaks KV-cache prefix stability in DSH.

Verified on Windows + PowerShell 5.1, DSH 0.2.2-rc.5, Node 22+.
