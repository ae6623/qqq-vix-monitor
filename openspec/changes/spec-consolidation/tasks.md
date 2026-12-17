# Tasks：规范收整与共享组件抽取（spec-consolidation）

## 阶段 1：规范收整

- [x] 新增 `openspec/specs/visual-design/spec.md`（配色/对比度/字体/响应式/图表/跑马灯）
- [x] 新增 `openspec/specs/components/spec.md`（组件清单/共享契约/加载顺序/抽取规则）
- [x] 新增 `openspec/specs/development/spec.md`（技术底线/缓存/前端/文档流程/失败即停）
- [x] 新增 `openspec/specs/testing/spec.md`（必测矩阵/硬性断言/针对性验收/发布门槛 G1–G8）
- [x] 更新 `openspec/specs/etf-themed/spec.md` 的置顶条与共享组件口径

## 阶段 2：组件抽取

- [x] 新增 `public/site-config.js`，统一 `APP_VERSION/THEMES/TABS/PACKS/PACK_THEME_PATHS`
- [x] `public/nav.js` 改为读取 `window.SITE_CONFIG`，删除重复配置与置顶条实现
- [x] `public/etf-themed/theme-chrome.js` 改为读取 `window.SITE_CONFIG` 并调用共享置顶条组件
- [x] 新增 `public/pin-banner.js` 与 `public/pin-banner.css`（请求/公式/跑马灯单一来源）
- [x] `public/ui-kit.js` 跑马灯改为委托 `SitePinBanner.mountMarquee`
- [x] `public/components.css`、`public/etf-themed/theme-chrome.css` 移除重复跑马灯规则并对齐共享结构类
- [x] 11 个旧页 HTML 与 5 个主题页 HTML 注入共享 CSS/JS 且顺序正确

## 阶段 3：测试与发布门槛

- [x] 新增 `scripts/verify-ui.js`（16 页 × 桌面/手机自动回归，失败退出码非 0）
- [x] 修复 `lihuo` tooltip 边缘溢出（桌面 1476→1440，手机 454→390）
- [x] 运行 `node scripts/verify-ui.js --base=http://127.0.0.1:8787`：`total=32 failed=0`
- [x] 接口冒烟 `/api/health` 200，置顶条 QQQ/200/250 日线数据与页面一致

## 阶段 4：文档与提交

- [x] `AGENTS.md` 增加规范索引、9 步开发流程、G1–G8 发布门槛、组件单一来源约定、自检清单
- [x] 编写 `docs/REQ-2026-12-17-规范收整与组件抽取.md` 并填实测验收
- [x] 更新 `README.md` 与 `AGENTS.md` 顶部 2026-12-17 更新说明
- [x] 语义化 commit 并 push
