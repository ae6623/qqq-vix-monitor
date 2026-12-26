# Tasks: Phase B — 本地内置 Three.js + AI 指标大脑核心引擎

- [x] 本地内置 `public/vendor/three.min.js`，更新 `public/factory-3d.js` 优先本地加载 Three.js，并确保 `scripts/lint-arch.js` 跳过 `public/vendor/`
- [x] 新建 `lib/ai/indicator-brain.js`：输出 QQQ 5 层预警链、ETF 4 层预警链、大盘实时预警（带可回溯 `evidenceChain[]` / `counterEvidence[]`）与报表大脑 Markdown 总报
- [x] 接入 `lib/data/fact-snapshot.js`、`lib/ai/autopilot.js`（问答与推送融合证据链）及 `server/routes/ai-api.js`（`/api/ai/brain/overview`、`/api/ai/brain/report`、`/api/ai/brain/report/push`）
- [x] 新增 `scripts/test-indicator-brain.js` 离线单测并跑通 `lint-arch.js` 与全量核心单测，提交推送
