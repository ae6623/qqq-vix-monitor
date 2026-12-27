# tasks：PL/PA 期货改用腾讯数据源消除 Yahoo 连续失败

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-PL-PA腾讯数据源.md`
- [x] 编写 `openspec/changes/fix-pl-pa-tencent-source/{proposal,tasks}.md`

## 实现
- [x] 在 `lib/data/market-hub.js` 为 PL=F/PA=F 增加腾讯期货数据源并调整多源降级顺序
- [x] 补齐新浪期货映射与一致性校验
- [x] 增加离线单测覆盖解析/日期换算/合并/顺序
- [x] `reconcileRecoveredOpsEvents` 自动归档已恢复的 `ops:source:*` 告警并补充单测

## 测试与验收
- [x] `node scripts/test-market-data-fallback.js`（9/9）与 `node scripts/test-ai-autopilot.js`（10/10）通过
- [x] 本地接口冒烟：`/api/commodities` PL/PA 正常、无 `yahoo:PL=F` 降级告警，旧告警自动 `self_healed`
- [x] `node scripts/lint-arch.js` 通过
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新数据与缓存规范 TTL/数据源说明
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main
