# ETF 模块统一编号与父子折叠层级

- 状态：已实现
- 日期：2026-12-25

## 为什么做

ETF 旧页与五风格主题页模块编号/折叠不一致：QQQ 三大稳健策略写死 ⑥ 并藏在预测模块内，主题页还是不可折叠 DIV；中期选举同样不可折叠无编号；未来一周写死 ③；底部模块在主题页缺少编号与折叠。用户要求所有模块（iframe 除外）统一编号、可折叠、支持父子模块，并在所有主题与 Tab 生效。

## 设计决策

1. **共享折叠器动态化**：升级 `public/site-module-fold.js` 为持续同步器。宿主直接子模块（未包装 SECTION + 已有顶层 DETAILS.etp-fold）按 DOM 顺序重排 ①…；动态插入后通过 MutationObserver + `window.SiteModuleFold.sync()` 重新编号和补包装，不重复包装已有 details。
2. **父前缀单一来源**：`public/etf-node.js` 增加 `parentPrefix(el)` / `deriveIdx(el,key)`，子组件用父模块编号派生 `①-1…①-4`、`④-3-x`、`④-3-2-1`，禁止写死。
3. **统一 ETF 层级**：① 今日预判与实时预判历史（V1/V2/差异/复盘）→ ② QQQ 三策略 → ③ 中期选举 → ④ A 股纳指 ETF 全市场对比（走势/追赶/未来一周/汇总表）→ ⑤+ 其余静态模块。旧页接入同一折叠器，删除外部周预测特例与静态编号。
4. **组件渲染与折叠解耦**：QQQ 与中期选举只渲染内部内容，宿主统一为带 `data-fold-title/sub` 的 SECTION，由共享组件包装折叠；主题页与旧页不再双分支。
5. **iframe 排除**：`/ashare` 的 `section#ashareShell[data-no-fold]` 继续排除；其他非 iframe Tab 保持现有共享折叠并统一回归验证。

## 放弃的方案

- **放弃在每个组件里继续硬编码模块编号、只把主题页换序号**：动态插入顺序与旧页/主题页结构不同会导致编号再次漂移，且违反单一来源规则；必须由共享折叠器按 DOM 顺序统一分配。
- **放弃只为旧页单独写一套折叠/编号脚本**：旧页已有 `etf-node.js` 与主题页共享结构，接入同一个 `site-module-fold.js` 才能避免两套实现长期分叉。
- **放弃只把 QQQ/中期选举改成 `<details>` 的局部补丁**：组件内再写折叠逻辑会与共享动画、重绘联动、父子前缀重复，后续新增模块还会再次遗漏。
- **放弃保留旧页 `#etfWeekCard` 外部周预测并单独修 prefix**：会造成同一「未来一周」在旧页与主题页两套 DOM/逻辑；直接统一进 peers 内部 ④-3，删除特例。
- **放弃给 iframe `/ashare` 强行加编号折叠**：用户已明确排除 iframe。

## 风险与回滚

- 风险：旧页首次加载时 `site-module-fold.js` 先于页面脚本执行，需为已有 details 主动生成 summary，并避免 `etf-node.js` 后续重置编号。通过同步器统一写 summary 与 `data-node-idx` 规避。
- 风险：MutationObserver 在组件移动节点时重复触发同步；通过断开/重连观察器、比较 summary 签名避免抖动与循环。
- 风险：父模块收起后内部图表绘制宽度为 0；展开时共享组件 dispatch `resize`（`site:foldopen`）驱动重绘，已存在 resize 监听的组件自动恢复。
- 风险：主题页动态插入 QQQ/中期选举后编号变化；同步器每次完整重排并同步 peers prefix。
- 回滚：回退本次 commit 即可恢复旧编号与折叠结构；无数据库/接口变更。

## 影响文件

- `public/site-module-fold.js`、`public/etf-node.js`
- `public/etf.html`、`server/html-shell.js`
- `public/qqq-top3-strategy.js`、`public/qqq-top3-strategy.css`
- `public/etf-midterm.js`、`public/etf-midterm.css`
- `public/etf-peers.js`
- `public/site-forecast.js`、`public/etf-diff.js`、`public/etf-review.js`、`public/modules/etf/etf-forecast.js`、`public/etf.js`
- `docs/REQ-2026-12-25-模块编号与父子折叠.md`、`docs/CHANGELOG.md`
- `openspec/changes/etf-module-fold-hierarchy/*`、`openspec/specs/{etf-themed,components,ui-layout}/spec.md`
- `README.md`、`AGENTS.md` 更新说明行
