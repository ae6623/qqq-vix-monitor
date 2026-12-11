# 变更提案：种子数据兜底（seed base data）

## 元信息

- 变更 ID：`seed-data-fallback`
- 日期：2026-12-11
- 影响范围：`server.js`、`lib/seed.js`（新增）、`data/seed/`（新增）、`.gitignore`、`README.md`
- 数据层影响：新增只读种子目录，不改缓存策略与接口
- 需求来源：[`docs/REQ-2026-12-11-种子数据兜底.md`](../../../docs/REQ-2026-12-11-种子数据兜底.md)

## 一、背景

`data/` 下所有运行时文件都在 `.gitignore` 里 —— 这是对的，它们会被上游数据反复覆盖。代价是 clone 下来是一张白纸：

- 没有 `dashboard.db` → 空表，`dailyRows = 0`
- 没有 `data/vol/*.json` → 叠加图与情绪指数无数据
- 没有 `data/raw-*.txt` → 6 个上游序列全部要现抓

而上游并不可靠：Yahoo 会 429，CNN 会改接口，FRED 在没代理时直接超时。首次部署经常落到「要么空白，要么用 `FALLBACK` 硬编码常量假装有数据」的二选一。

**假数据比空白更危险** —— 用户会把 `649.73` 当成实时 QQQ 价格。

## 二、目标

| 目标 | 验收标准 |
|---|---|
| 首次部署即有真实数据 | 移走全部运行时文件后启动，`dailyRows > 1500`，`/api/state` 的 `errors` 为空 |
| 不污染工作区 | `git status` 在正常运行时保持干净，种子文件 mtime 不变 |
| 可恢复 | 删掉 `dashboard.db` 重启即可回到基线 |
| 体积可控 | 种子总量 < 1MB |

**非目标：**
- 不做「种子自动更新」—— 更新是人工操作，避免 CI 里意外覆盖
- 不把种子接进运行时写入路径 —— 它是只读基线，不是缓存

## 三、设计决策

### 决策 1：种子放 `data/seed/`，不放仓库根目录

- **放弃的方案**：根目录建 `base.db`
  - 理由：和 `data/` 的运行时文件分开在视觉上更混乱，且容易被人误以为可以直接用
- **选定方案**：`data/seed/`，与运行时文件同属 `data/`，恢复时路径直观（`seed/base.db` → `data/dashboard.db`）

### 决策 2：缺失才复制，绝不覆盖

- **放弃的方案**：启动时总是覆盖运行时文件
  - 理由：会把用户辛苦抓的最新数据打回 2026-12-11 的快照
- **放弃的方案**：加 `--reseed` 命令行开关
  - 理由：增加了需要记忆的参数。删文件比记参数直观，且 `rm` 本来就是幂等操作

### 决策 3：挂在 `ensureDirs()` 里同步执行

- **放弃的方案**：在 `db.init()` 内部调用
  - 理由：`db.init()` 是懒加载，可能在任意请求线程里触发；`seed` 依赖 `data/` 目录已存在，顺序不好控制
- **选定方案**：`ensureDirs()` 末尾。它在 `listen()` 之前同步跑完，天然早于任何请求，也早于 `db.init()`

### 决策 4：`base.db` 用 checkpoint 后的单文件，不打包 WAL 三件套

这是**技术上的硬约束**，不是偏好：

- SQLite WAL 里的页引用依赖文件路径与 inode
- 换机器、换目录后 WAL 可能无法正确回放
- 表现是「复制成功但数据为空」，极其隐蔽

所以必须在复制前 `PRAGMA wal_checkpoint(TRUNCATE)`。执行后主库 4KB → 372KB。

### 决策 5：`.gitignore` 用例外放行，不用 move 到别处

- **放弃的方案**：把种子放 `assets/seed/` 之类的非 `data` 目录
  - 理由：恢复逻辑要写两套路径映射，且 `data/seed` 语义更准确
- **选定方案**：`!data/seed/` 例外规则
  - 注意：必须写在 `data/*.db` **之后**（gitignore 后匹配覆盖先匹配），且**先放行父目录** `!data/seed/`，否则子规则不生效

## 四、变更清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `data/seed/base.db` | 新增 | 372KB，checkpoint 后的完整 SQLite 基线 |
| `data/seed/raw-{yahoo, fred}-*.txt` | 新增 | 6 个上游原始响应，205KB |
| `data/seed/vol/*.json` | 新增 | 5 个波动率历史文件，358KB |
| `data/seed/README.md` | 新增 | 文件说明、恢复机制、更新方法 |
| `lib/seed.js` | 新增 | `restore()` + `copyIfMissing()` |
| `server.js` | 修改 | `ensureDirs()` 调 `seed.restore()` |
| `.gitignore` | 修改 | 放行 `data/seed/` |
| `README.md` | 修改 | 加「内置种子数据」章节 |

## 五、风险

| 风险 | 等级 | 缓解 |
|---|---|---|
| 种子过期，用户以为是实时数据 | 中 | 页面有 `stale` 标记；种子 README 与需求文档都写明快照日期 |
| 上游成功后种子被误改 | 低 | 恢复逻辑只看目标文件是否存在，从不写种子；验收已确认 mtime 不变 |
| 仓库体积增长 | 低 | 总计 936KB，远低于 GitHub 单文件 100MB 限制 |
| `.gitignore` 例外写错导致种子被漏提交 | 中 | `git check-ignore -v` 双向验证；`git add -A` 后核对暂存清单 |

## 六、回滚

删除 `data/seed/`、`lib/seed.js`，还原 `server.js` 的 `ensureDirs()`，还原 `.gitignore` 两行例外。运行时数据不受影响。
