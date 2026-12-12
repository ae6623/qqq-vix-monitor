# Tasks: 三页综合优化与算法校验（`pages-polish-and-audit`）

## 阶段一：算法校验与修正
- [x] `lib/vol-core.js`：修复 `round()` 空值保护、`stdev()` 改为样本标准差、统一 `termStructure()` `vix >= v3` 边界
- [x] `lib/vol-core.js`：新增 `buildVolVerdict(snapshot)` 并在 `buildSnapshot`/`collect` 及旧缓存读取中附带 `verdict`
- [x] `server.js` 与 `lib/cta.js`：统一滚动/年化波动率为样本方差（`n - 1`）

## 阶段二：三页前端优化
- [x] 波动率页（`public/vol.html` / `vol.js` / `vol.css`）：新增顶部 `.vol-verdict-card` 四维风控判定模块
- [x] M5+ 策略页（`public/index.html` / `app.js` / `styles.css`）：修正过时文案，新增 `#verdictReason` 综合信号依据条
- [x] 全球流动性页（`public/liquidity.css`）：统一 `.lens-card` 视觉层次与状态高亮

## 阶段三：测试与验收
- [x] 重启本地 `node server.js`，冒烟验证 `/api/vol`、`/api/state`、`/api/liquidity`、`/api/cta`
- [x] 真实浏览器验收 `/`、`/m5`、`/liquidity`（1440×900 桌面与 390×844 手机视口），零 console error、无横向溢出
- [x] 更新需求文档与 openspec 状态，语义化提交并 push
