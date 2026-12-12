# Tasks: CTA 多空趋势判断模块（`cta-trend-verdict`）

## 阶段一：服务端判定逻辑
- [x] 在 `lib/cta.js` 实现 `buildTrendJudgment(summary, items, macro)`，输出四维核心指标与综合多空结论
- [x] 在 `collect()` 返回值中附带 `trendJudgment`，并在 `getCta()` 命中旧缓存时自动补算

## 阶段二：前端展示与样式
- [x] 在 `public/cta.html` 顶部新增 `.cta-verdict-card` 结构，并更新页脚「计算口径」
- [x] 在 `public/cta.js` 新增 `renderVerdict(s)` 渲染综合结论、4 张核心指标卡及判断依据
- [x] 在 `public/cta.css` 新增响应式样式（桌面 4 列 / 平板 2 列 / 手机 1 列），遵循涨红跌绿配色

## 阶段三：测试与验收
- [x] 本地启动 `node server.js`，冒烟验证 `/api/health`、`/api/cache/stats`、`/api/cta`
- [x] 真实浏览器验收 `/cta`（1440×900 桌面与 390×844 手机视口），确认零 console error、无横向溢出、数据与接口一致
- [x] 更新需求文档验收结果与 openspec 状态，语义化提交
