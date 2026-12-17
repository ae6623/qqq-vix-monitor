# Proposal：规范收整与共享组件抽取（spec-consolidation）

- 状态：已实现
- 日期：2026-12-17

## 为什么做

近期同类问题反复出现（置顶条裁切、主题页漏置顶条、页面横向溢出、尺寸不对），根因不是单点代码，而是：

1. 视觉/组件/开发/测试规则散落、没有强制入口；
2. 公共配置与置顶条在 `nav.js`、`theme-chrome.js`、`ui-kit.js` 多处重复实现；
3. 验收靠临时脚本，只测当前页，缺少全页面矩阵与可执行的发布门槛。

## 设计决策

- **规范分域沉淀**：新增 `openspec/specs/visual-design|components|development|testing/spec.md`，`AGENTS.md` 增加规范索引、9 步流程、G1–G8 发布门槛和自检清单；不删除既有 `ui-layout`/`etf-themed`/`data-and-cache` 规范，形成「专项 + 通用」交叉索引。
- **配置单一来源**：`public/site-config.js` 暴露 `window.SITE_CONFIG`；旧页 `nav.js` 与主题页 `theme-chrome.js` 不再各自维护版本号、主题列表、11 Tab、主题页映射与页内锚点。
- **置顶条单一组件**：`public/pin-banner.js` + `public/pin-banner.css` 统一占位、请求、公式、跑马灯；旧页/主题页只创建容器并指定 `variant`（`legacy` 保留档位色内联，`theme` 走 `--tc-*`）。内部结构类统一，旧页/主题页各自的容器配色仍留在原样式文件，降低视觉回归风险。
- **可执行门槛**：`scripts/verify-ui.js` 覆盖 16 页 × 2 视口，失败退出码非 0；Playwright 使用本机全局模块，不加入 `package.json`，维持运行时零依赖。门槛加入 `README`/`AGENTS` 流程而不是口头约定。
- **失败即停**：同一现象二次出现必须回根因并全量扫描同类位置；此规则写入 `development/spec.md` 与 `AGENTS.md`。

## 放弃的方案

1. **把规范全部塞进 `AGENTS.md` 单文件**
   - 放弃原因：`AGENTS.md` 已 260+ 行，四份规范合计数百行，塞入后会变成没人读的长文；分文件 + 索引表 + `AGENTS.md` 保留流程与门槛更可执行。
2. **把置顶条做成 Web Component / 引入打包器**
   - 放弃原因：项目强制零依赖、无构建、原生脚本；IIFE + `window.SitePinBanner` 与现有 `UIKit`/`EtfPackCache` 一致，浏览器直接可跑。
3. **用 JSON 文件 + 构建时注入配置**
   - 放弃原因：会引入构建步骤，违背「clone 下来就能跑」；`site-config.js` 直接作为静态脚本加载即可。
4. **把旧页与主题页 CSS 也完全合并成一套**
   - 放弃原因：两套壳层容器/主题变量差异大，强行合并会造成大面积视觉回归；本次先统一结构类、跑马灯与配置，配色变量保留各自主题层，后续可单独提 change。
5. **把 Playwright 作为 devDependency 写入 `package.json`**
   - 放弃原因：项目声明零第三方依赖，安装成本与离线环境风险高；脚本自动探测本机全局 Playwright 或 `PLAYWRIGHT_PATH`，不污染运行时。
6. **在 `body` 上加 `overflow-x: hidden` 掩盖溢出**
   - 放弃原因：会掩盖布局缺陷并可能裁切浮层；本次用脚本定位到 `lihuo` tooltip 根因并做边缘翻转，页面恢复真正无溢出。

## 风险与回滚

- 风险：新增脚本引用若漏掉某个页面会导致置顶条/配置缺失。已用脚本校验全部 16 页 HTML 引用；回滚可删除 `site-config.js`/`pin-banner.*` 并恢复 `nav.js`、`theme-chrome.js`、`ui-kit.js`、HTML 引用，或直接 revert 本 change 对应 commit。
- 风险：字号/主题结构类变化影响视觉。已跑桌面/手机全矩阵与截图检查；置顶条旧页 `pinH=50`、主题页 `44`，桌面 1440 `track=false`、无裁切。
- 风险：验证脚本本身误报。脚本对旧页/主题页分别断言各自正确的预判模块容器（旧页 `.etf-forecast-card`，主题页 `#etfForecastModule`），不靠放宽断言掩盖问题。

## 验收命令

```bash
node server.js
curl -s http://127.0.0.1:8787/api/health
node scripts/verify-ui.js --base=http://127.0.0.1:8787
```
