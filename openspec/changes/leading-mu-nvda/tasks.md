# Tasks：纳指监控 MU/英伟达联动与 Mag7 增加 MU（leading-mu-nvda）

## 阶段 1：后端数据与派生

- [x] `lib/leading.js`：`SYMBOLS` 增加 `MU`；`MAG7` 追加 `{ symbol:'MU', name:'美光' }`
- [x] `buildSemiModule`：新增 MU/NVDA 指标卡与 `semi.linkage`（与 SOXX/SOXL 60 日同日收益相关系数、5/20 日相对 SOXX 超额）
- [x] `buildLeadingVerdict`：Mag7 计数分母与阈值按 `mag7.length`（8 只）动态化并更新文案
- [x] 修复 `lib/liquidity.js` `curlGet` 直连回退加 `--noproxy '*'`，避免代理环境变量导致 FRED 超时
- [x] 重启服务并 `curl /api/leading` 校验 `semi.cards`、`semi.linkage`、`mag7` 均含 MU（及 NVDA）

## 阶段 2：前端渲染与样式

- [x] `public/leading.html`：半导体模块新增「成分股联动」区、标题/说明更新；Mag7 标题标注含美光 MU；计算口径与数据来源文案更新
- [x] `public/leading.js`：渲染 6 张指标卡、联动双卡、MU/NVDA 折线；Mag7 0 数据兼容与 chip 分母用列表长度
- [x] `public/leading.css`：6 卡网格、联动卡、图表图例/颜色适配，桌面与手机无溢出
- [x] 浏览器实测：页面显示与 `/api/leading` 数值一致，0 console error，无横向溢出

## 阶段 3：规范、回归与提交

- [x] `openspec/specs/data-and-cache/spec.md` 快照 ticker 列表补充 MU；`ui-layout/spec.md` 同步半导体/Mag7 口径
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] REQ 回填实测数据；`README.md` / `AGENTS.md` 顶部更新行追加
- [x] 语义化 commit 并 push
