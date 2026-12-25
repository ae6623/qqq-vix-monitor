# Tasks：CFTC 全球资产投机资金持仓扩展「大宗商品组」

## 阶段 1：文档与规范

- [x] `docs/REQ-2026-12-25-CFTC监控扩展大宗商品组.md` 建档并回填验收
- [x] `openspec/changes/cftc-speculative-commodities/{proposal,tasks}.md` 建档
- [x] `openspec/specs/data-and-cache/spec.md` 登记 Disaggregated ZIP `fut_disagg_txt_<year>.zip`、`cftc-disagg-year-<year>` TTL 与 Socrata `72hh-3qpy.json` 兜底
- [x] `openspec/specs/components/spec.md` 更新 8 标的双组、分组胶囊与 scopeNote 规范

## 阶段 2：服务端配置化扩展

- [x] `lib/cftc.js` 参数化支持 TFF / Disaggregated ZIP、CSV 与 Socrata，保持 `/api/institutional` 兼容
- [x] `lib/cftc-speculative.js` 抽 `CFTC_GROUPS` / `CFTC_ASSETS`，新增 4 个商品标的与 `hasFiveYearPct:true`
- [x] 两组 `Promise.allSettled` 并行与单组失败隔离，年度缓存分前缀，快照输出 `groups` + 合并 `items`
- [x] `server/routes/market-api.js` 与 `public/flows.js` 空结构/降级兼容 `groups`

## 阶段 3：共享前端组件扩展

- [x] `public/cftc-speculative.js` 新增 `全部 / 金融资产 / 大宗商品` 分组胶囊、分节渲染与 scopeNote，复用卡片与 52 周 SVG 折线
- [x] `public/cftc-speculative.css` 新增 `--cs-*` token 分组/胶囊样式，桌面 4 / 中屏 2 / 手机 1 列与对比度 ≥ 4.5
- [x] 更新 `flows.html` 折叠副标与底部说明文案（不新增重复组件）

## 阶段 4：测试与验收

- [x] 扩展 `scripts/test-cftc-speculative.js`：Disaggregated CSV 字段、`dNet === dLong - dShort`、4 商品 5 年分位/极值、单组失败隔离、groups/items 兼容
- [x] 启动服务冒烟 `/api/health`、`/api/cache/stats`、`/api/cftc-speculative` 8 标的真实数据
- [x] Playwright 桌面 1440×900 + 手机 390×844：0 console error / 0 pageerror / 0 失败请求 / 0px 横向溢出
- [x] Playwright 分组切换、scopeNote、52 周折线 hover 与数值/接口一致性
- [x] 对比度抽查（默认暗色 + 五套主题，文字 ≥ 4.5）

## 阶段 5：收尾与提交

- [x] 更新 `docs/CHANGELOG.md`、`docs/README.md`、`README.md`、`AGENTS.md` 当日单行摘要
- [x] tasks 全勾、proposal/REQ 状态改「已实现」
- [x] `git status` 无运行时产物/临时文件；语义化 commit 并 push `main`
