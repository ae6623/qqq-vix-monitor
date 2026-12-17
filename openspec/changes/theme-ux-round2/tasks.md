# tasks — theme-ux-round2

## 一、默认主题切换 V5
- [x] `nav.js` 缺省主题改为 `cyberhud`，保留 `?theme=default` 与已保存主题
- [x] `theme-sync.js` 非主题路径不再写 `default`
- [x] `/etf` 默认跳到 `/etf/cyberhud`，旧页 `?theme=default` 可用

## 二、V5 顶部漏斗数据化
- [x] 替换 Zone 2 静态沙漏为动态「溢价收敛漏斗」容器
- [x] 显示当前标的实时溢价/分位、5 日杀溢价概率/样本、压力位/收敛目标、扣费切换优势
- [x] `renderAll` 与 `selectEtf` 联动刷新

## 三、每日复盘更新与换样式
- [x] 共享 `etf-forecast.js` 复盘改为 KPI + 三标的卡片，数据取实时 `/api/etf.review`
- [x] 旧页 `etf.js` 复盘同结构卡片改版
- [x] `etf-forecast.css` / `etf.css` 新卡片样式（桌面/移动端）
- [x] `etf-forecast.js` 派发 `etf-api-data` 并写 `window.__etfApiData`
- [x] V5 `#nodeReview`、`#fcReviewBox/#reviewTbody` 使用实时复盘数据
- [x] V1–V4 隐藏旧 `昨日复盘 (12-16)` 静态 Tab/面板

## 四、研究与回测图表
- [x] 旧页 `etf.js` SVG 柱状图：条件统计每个维度 1/5/20 日 Δ 中位
- [x] 旧页回测图：实时方向/区间命中率 + killSignals 后 5 日表现
- [x] 旧页替代 ETF 对比图：溢价与成交额
- [x] V5 `renderFactors` 因子表新增 1/5/20 日 Δ 柱状图
- [x] `common-modules.js` 滚动急降统计新增 SVG 柱状图

## 五、资金流图表修复
- [x] `lib/tencent-kline.js` 改用 `newfqkline/get` 解析换手率/成交额并推导 `sharesYi/amtYi`
- [x] 旧页默认展示 513100 资金流柱状图
- [x] `lib/etf-pack-feed.js` 导出 `flow_history`，`live-adapter.js` 映射 `flowHistory`
- [x] V5 `renderCharts` flow 页签接入真实折线图，空数据才显示空态

## 六、M5+ 图表等宽
- [x] `public/styles.css` `.charts-grid` 改为等宽两列

## 七、验收与文档
- [x] 重启服务，`/api/etf` 校验 `flowHist` 非空
- [x] Playwright 桌面 1440×900 + 手机 390×844：console error 0、请求失败 0、无横向溢出
- [x] 默认主题、漏斗、复盘、图表、资金流、M5+ 等宽实测
- [x] 更新 specs / README / AGENTS / proposal 状态 / 勾选本清单
