# notes/ —— 可检索的细节记忆

`AGENTS.md` 会被**每个会话整份注入**，所以要短。放不进去的细节写到这里：
这里的内容**不注入**，只在需要时用索引查。

## 什么时候写这里

| 内容 | 放哪 |
| --- | --- |
| 每轮都要知道的事实（偏好、环境、铁律） | `AGENTS.md` |
| 特定项目的深层细节、踩坑复盘、长结论 | `notes/*.md` |
| 一次性会话过程、临时想法 | 哪都别放 |

## 约定

- 一个文件一个主题，文件名用英文短横线：`notes/dlp-design.md`。
- 每个 `##` 小节是一个**可独立删除的条目**，`forget` 就是按小节删的。
- 写完记得 `node tools\memory-index.cjs index`，或直接 `search`（会自动增量重建）。

## 常用命令

```powershell
node tools\memory-index.cjs search 关键词        # 查记忆条目
node tools\memory-index.cjs forget 关键词        # 预览要删哪些
node tools\memory-index.cjs forget 关键词 --yes  # 真删 + 自动 git commit
node tools\memory-index.cjs stats                # 索引规模
```

删除后如果后悔：`git log --oneline` 找到那次 `memory(forget)` 提交，`git revert <hash>`。
