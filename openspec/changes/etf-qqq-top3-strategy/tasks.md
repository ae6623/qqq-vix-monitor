# Tasks：纳指 ETF 新增 QQQ 三大稳健策略模块

## 阶段一：文档与规范
- [x] 编写 `docs/REQ-2026-12-25-纳指ETF新增QQQ三大稳健策略模块.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`
- [x] 阅读并更新相关规范（`data-and-cache` / `components` / `ui-layout` / `etf-themed`）

## 阶段二：服务端
- [x] `lib/qqq-top3-strategy.js` 实现 QQQ 近期日线采集（腾讯主源单次 900 根，失败退回新浪 / Yahoo / 东财 / SQLite）
- [x] 实现超级趋势 / 50-20 / 海龟及共用仓位规则纯函数与下一交易日点位
- [x] 实现 2 年图表数据、近期样本周频净值/回撤/4 列绩效、SQLite kv + 内存缓存 60m + 预热 + stale 降级
- [x] `server/routes/market-api.js` 注册 `GET /api/qqq-top3-strategy`
- [x] `server/scheduler.js` 启动预热与 60 分钟定时刷新

## 阶段三：前端共享组件与挂载
- [x] `public/qqq-top3-strategy.{js,css}` 实现 4 子区、双视图手写 SVG + 共享 ChartZoom + rAF 悬停 + 主题 token
- [x] 旧页 `etf.html` / `etf.js` / `html-shell.js` 挂载 ⑥ 并顺延后续编号与刷新/重绘
- [x] 五主题页 HTML 引入共享资源并挂载在模块 1 下方、中期选举之前
- [x] `site-config.js` 更新旧页 RAILS 与五主题页锚点

## 阶段四：测试与验收
- [x] 离线单测：超级趋势 3 日防抖、MA200 上方看空不卖、成本 +20%/-5%、海龟周频与 2ATR 止损、预测点位闭合
- [x] 接口冒烟：`/api/health`、`/api/cache/stats`、`/api/qqq-top3-strategy`
- [x] 浏览器实测旧页与五主题页桌面 1440×900 / 手机 390×844：0 error、0 溢出、位置正确、双视图切换、自定义成本重算
- [x] 回填 REQ 第四节实测数据

## 阶段五：收尾与提交
- [x] 更新 specs 长期约束、`docs/CHANGELOG.md`、`docs/README.md`、README/AGENTS 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 到 main
