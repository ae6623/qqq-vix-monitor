# 种子数据（Seed Data）

这里存放一份**抓取于 2026-12-11** 的真实数据快照，用于：

1. **初次部署兜底** —— 上游（Yahoo / CNN / FRED）首次拉取失败时，页面仍能渲染出真实数据，而不是空白或前端兜底常量
2. **离线开发** —— 没有网络也能跑起来看效果
3. **回归基线** —— 排查「是数据变了还是代码坏了」

## 文件说明

| 文件 | 来源 | 内容 |
|---|---|---|
| `base.db` | SQLite 快照 | `kv`（波动率快照 + 情绪指数）+ `daily_closes`（QQQ/SPY/^VIX 各约 500 个交易日） |
| `raw-yahoo-QQQ.txt` / `-TQQQ` / `-SGOV` | Yahoo Finance | 2 年日线原始 JSON |
| `raw-fred-DFF.txt` | FRED | 联邦基金利率 CSV |
| `raw-fred-BAA10Y.txt` | FRED | 信用利差 CSV |
| `raw-fred-DFII10.txt` | FRED | 10 年期实际利率 CSV |
| `vol/latest.json` | 采集器 | 波动率快照（VIX/VVIX/VXN/期限结构/QQQ/SPY） |
| `vol/fear-greed.json` | CNN | 情绪指数（当前值 + 120 天历史） |
| `vol/daily-store-*.json` | 采集器 | 叠加图用的逐日收盘价 |

## 自动恢复机制

程序启动时（`lib/seed.js`）会检查运行时文件，**缺失才复制，存在绝不覆盖**：

```
data/dashboard.db          缺失 → 从 data/seed/base.db 复制
data/raw-*.txt             缺失 → 从 data/seed/raw-*.txt 复制
data/vol/*.json            缺失 → 从 data/seed/vol/*.json 复制
```

因此：

- 正常运行时这些文件会被上游新数据覆盖，**种子不会被改动**
- 删掉 `data/dashboard.db` 重启，会自动拿回种子基线
- 想彻底冷启动测试上游抓取：`rm -rf data/seed` 后再删运行时文件

## 注意

- **不要**把 `data/seed/` 加进 `.gitignore`，它是仓库的一部分
- **不要**在运行时直接读写这里，它是只读基线
- 数据是历史快照，日期停在 2026-12-11。页面会显示 `stale` 标记直到上游刷新成功
- SQLite 文件用 WAL 模式生成，复制前已执行 `wal_checkpoint(TRUNCATE)`，是完整的单文件
- 用 `readOnly` 打开 `base.db` 做校验时，SQLite 仍可能生成 `base.db-shm` / `base.db-wal` 旁文件；校验后应删除，不要提交

## 更新种子

数据要跟上时代时，重跑一次采集再覆盖：

```bash
node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('data/dashboard.db');
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
db.close();
"
cp data/dashboard.db data/seed/base.db
cp data/raw-*.txt data/seed/
cp data/vol/latest.json data/vol/fear-greed.json data/vol/daily-store-*.json data/seed/vol/
```
