# Proposal：策略与风控模块 2 复刻「禅动 · 美股买卖点分析系统」

- change-id：`strategy-chandong-signal`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

按 `docs/PLAN-2026-12-25-策略与风控模块2-禅动美股买卖点分析系统复刻技术方案.md`，在「策略与风控」（`/m5`）模块 2 复刻禅动 · 美股买卖点分析系统的 5 大区块：快捷搜索、核心定调 + 三周期共振、主副同步双图（6 图层）、双栏拆解（风控/计划/点位天梯/2 年回测/信号流水）与 16 只全池扫描雷达。零 npm 依赖、CommonJS、原生前端，严格因果无未来函数。

## 设计决策

1. **纯函数引擎与服务端采集分离**：`lib/chandong-engine.js` 只做指标/信号/评分/回测等纯计算，输入 OHLCV 输出完整分析载荷，便于离线单测因果性与回测；`lib/chandong.js` 只负责三周期采集、缓存、LRU 与扫描并发闸门。所有阈值与配置集中在引擎/采集模块，前端只消费服务端派生结果，不在浏览器重算。
2. **三周期数据兜底与优雅降级**：日线主源 Yahoo `2y/1d` → 东财 `push2his`（串行）→ 新浪美股日 K → SQLite 旧缓存；周线直接由日线按自然周无损聚合，不额外请求上游；30 分钟 Yahoo `60d/30m` 失败时返回 `available:false` 与 `note: '30F 暂缺，仅以日/周线共振'`，综合分 30F 分项按中性 50 分处理，接口不抛 500。
3. **双层缓存与 stale 口径**：单标 `kv('chandong-sym-<SYMBOL>')` + 进程内 LRU（上限 40），TTL 15 分钟；扫描 `kv('chandong-scanner-v1')` TTL 15 分钟；正常请求返回缓存，`?refresh=1` 强制回源；回源失败沿用旧快照并标 `stale: true`，全部失败返回 200 `{available:false,stale:true,error}`。
4. **扫描并发闸门**：全池扫描最多 3 路并发（`mapLimit`），单标的内部复用 `getChandong` 单飞与缓存，避免一次性打爆上游；失败行保留旧值并标 stale。
5. **模块 2 挂载方式**：新增独立 section `#m5ChandongSignal` 插在 `#pulse` 之后、现有 `#m5StrategyLab` 之前，作为 `/m5` 新的模块 2，原多策略回测顺延为模块 3，不删除、不改写既有策略回测功能；同步更新 `openspec/specs/ui-layout/spec.md` 模块顺序表、`SITE_CONFIG.RAILS['/m5']`、`ANALYTICS_MODULES.m5ChandongSignal` 与 `server/html-shell.js` 加载顺序。
6. **共享组件与主题 token**：只新增 `public/chandong-signal.{js,css}` 一个共享组件，默认暗色 + 五主题 / 五风格 `data-pack` 全量 `--cd-*` token 覆盖；默认与全站统一涨红 `#f87171` / 跌绿 `#34d399`；全部动态文本经 `esc()` 转义；主副图使用高分屏 `<canvas>`（`devicePixelRatio`），十字准线走 `requestAnimationFrame` 合并并缓存 `getBoundingClientRect()`，主副图共享横轴像素映射。
7. **单源配置**：16 只高频标的、名称、杠杆标记与观察池默认值均由服务端响应下发（`meta.symbols` / `quickSymbols`），前端不复制一份 symbol 常量；仅自定义观察池持久化在 `localStorage`。

## 放弃的方案

- **放弃复制外部站点代码或引入图表库**：违反零依赖红线；主图/副图用原生 canvas 手写，无 ECharts/D3。
- **放弃把策略与风控原模块 2 删除或合并进新模块**：原 `#m5StrategyLab` 有多项测试与用户历史需求约束，替换风险高；采用新 section 插入并顺延编号，保留全部既有功能。
- **放弃把全池扫描放进定时后台刷新**：16 只 × 3 周期回源成本高且易被 Yahoo 限流；扫描仅由用户点击「全池扫描」/首次进入雷达时触发，服务端 3 路并发 + 15 分钟缓存。
- **放弃前端本地计算指标或回测**：会与服务端算法分叉且无法离线验证因果性；全部由 `lib/chandong-engine.js` 单测覆盖。
- **放弃 30F 缺失时抛 500 / 整体不可用**：外部 30m 源在休市或限流时不稳定；必须降级为「30F 暂缺，仅以日/周线共振」。
- **放弃在多个页面复制组件样式/常量**：组件只通过 `window.SiteChandongSignal` 暴露，token 与渲染逻辑单一来源。

## 风险与回滚

- 风险：Yahoo/东财/新浪接口不稳定或限流；已设计多源兜底、15 分钟缓存、单飞合并、3 路并发与旧快照 stale 回退，单测用离线 fixture 覆盖算法。
- 风险：2 年日线 + 30m 载荷较大；图表仅下发展示所需最近 240/160/240 根，回测在服务端基于完整日线计算。
- 风险：插入模块 2 影响 `/m5` 既有折叠编号与锚点；同步更新 `ui-layout` 规范、RAILS 与加载顺序，并在浏览器实测既有模块。
- 回滚：回退新增 `lib/chandong*.js`、`public/chandong-signal.*`、路由/调度/壳层/`index.html`/`app.js`/`site-config.js`/`nav.js` 改动及相关文档即可；缓存键独立（`chandong-sym-*`/`chandong-scanner-v1`），不污染其他模块。

## 落地结果

- 服务端：新增 `lib/chandong-engine.js`（纯函数因果算法）、`lib/chandong.js`（三周期采集/SQLite kv + LRU 40/TTL 15 分钟/3 路并发扫描/预热）、`server/routes/vol-m5-api.js`（`/api/chandong`、`/api/chandong/scan`，兼容 `refresh=1` 与 `force=1`）、`server/scheduler.js`（QQQ 预热 + 15 分钟刷新）；新增 `scripts/test-chandong-engine.js` 离线单测 12/12 通过。
- 前端：新增 `public/chandong-signal.js` + `public/chandong-signal.css`（`window.SiteChandongSignal.render/redraw`，5 大区块、Canvas 主副图与 6 图层/3 缩放/rAF 十字线、双栏拆解、全池扫描雷达/localStorage 观察池/筛选/点击行）；`public/index.html` 模块 2 挂载 `#m5ChandongSignal`，`public/app.js` 接入加载/刷新/模块展开重绘/30 分钟轮询，`server/html-shell.js`、`public/site-config.js`（RAILS + ANALYTICS）、`public/nav.js`（页底口径）同步。
- 规格与规范：`openspec/specs/ui-layout/spec.md` `/m5` 模块表新增模块 2 并顺延为 11 个模块（原多策略回测 ③、上涨驱动力 ⑤）；`openspec/specs/components/spec.md` 登记组件契约、编号与加载顺序；`openspec/specs/data-and-cache/spec.md` 登记 `chandong-sym-*` 与 `chandong-scanner-v1`（均 15 分钟）及多源兜底/30F 降级/stale 200。
- 验收：`docs/REQ-2026-12-25-策略与风控模块2禅动买卖点系统.md` 回填；桌面 1440×900 + 手机 390×844 Playwright 70/70 通过，双视口 0 error / 0 溢出；六主题对比度最低 5.03；扫描表错误行换行修复后桌面全列可见、手机容器内横向滚动。
- 已知环境限制：当前测试环境 Yahoo 30m 返回 HTML，30F 按设计降级为「30F 暂缺，仅以日/周线共振」，综合分按剩余权重重归一化；BTC-USD 日线四源均失败时扫描行带 `error` 降级展示，不影响其他标的。
