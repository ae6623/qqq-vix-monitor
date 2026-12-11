# tasks：种子数据兜底

## 阶段一：导出种子数据

- [x] 停掉占用数据库的服务进程（`taskkill //F //PID`）
- [x] `PRAGMA wal_checkpoint(TRUNCATE)` 把 WAL 合并进主库（4KB → 372KB）
- [x] `PRAGMA integrity_check` 返回 `ok`
- [x] 确认 `kv` 2 行（`vol-snapshot` 129KB / `fear-greed` 5KB）
- [x] 确认 `daily_closes` 1507 行（QQQ 501 / SPY 501 / ^VIX 505）
- [x] 复制主库到 `data/seed/base.db`
- [x] 复制 6 个 `data/raw-*.txt` 到 `data/seed/`
- [x] 复制 `vol/latest.json`、`fear-greed.json`、`daily-store-*.json` 到 `data/seed/vol/`
- [x] 统计体积：936KB，可接受

## 阶段二：恢复逻辑

- [x] 新建 `lib/seed.js`，实现 `copyIfMissing()`（存在即跳过）
- [x] 实现 `restore()`：三类文件（db / raw / vol）
- [x] 种子目录不存在时返回 `skipped: true`，不报错
- [x] 单个文件复制失败不影响其他文件（try/catch 包裹）
- [x] `server.js` import `./lib/seed`
- [x] `ensureDirs()` 末尾调用 `seed.restore()`，注释说明「必须早于 db.init()」
- [x] 有恢复动作时打印汇总日志

## 阶段三：gitignore

- [x] `data/seed/base.db` 会被 `data/*.db` 误伤，加 `!data/seed/` 例外
- [x] 例外规则置于忽略规则**之后**（gitignore 后匹配覆盖先匹配）
- [x] 先放行父目录 `!data/seed/`，再放行子路径 `!data/seed/**`
- [x] `vol` 子目录单独放行 `!data/seed/vol/` + `!data/seed/vol/**`
- [x] `git check-ignore -v` 双向验证：seed 放行、dashboard.db 忽略

## 阶段四：验证

- [x] 场景 1：移走 `dashboard.db` / `raw-*.txt` / `vol/` 后启动
  - [x] 日志显示 `种子恢复完成 db=true raw=0 vol=5`
  - [x] `/api/cache/stats` → `db.mode=sqlite`、`dailyRows=1507`
  - [x] `/api/vol/state` → VIX `26.23`、情绪 `24.11`（真实值）
  - [x] `/api/state` → `errors=[]`、QQQ `632.6`、DFF `3.89`、BAA `1.56`、DFII10 `2.89`
- [x] 场景 2：已有数据库时重启
  - [x] 恢复日志 0 条
  - [x] 种子 mtime 保持 `12:10` 不变
- [x] 场景 3：`git add -A` 后暂存 16 个文件，无运行时产物混入

## 阶段五：文档

- [x] `data/seed/README.md`：文件说明、自动恢复机制、更新方法、注意事项
- [x] `docs/REQ-2026-12-11-种子数据兜底.md`：原始诉求、三个问题、五个设计点、三个验收场景
- [x] 本 proposal 与 tasks
- [x] `README.md` 加「内置种子数据（初次构建兜底）」章节 + 文件树补 `lib/seed.js` 与 `data/seed/`
- [x] `README.md` 演示链接去掉 `shareId` 参数
- [x] `docs/README.md` 与 `openspec/README.md` 索引补登
- [ ] 提交并 push
