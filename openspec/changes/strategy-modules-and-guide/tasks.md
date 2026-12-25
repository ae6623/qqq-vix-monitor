# Tasks：策略核心算法统一模块化与底部策略说明弹层

## 阶段一：文档与契约
- [x] 编写 REQ 与 openspec change（proposal 含放弃方案）
- [x] 实现 `lib/strategies/contract.js`（元数据校验 + 统一输入输出信封 + 错误包装）

## 阶段二：策略核心抽取与注册
- [x] 拆分 `lib/strategies/qqq-top3-core.js`，`lib/qqq-top3-strategy.js` 复用并保持旧导出
- [x] 抽取 `lib/strategies/strategy-lab.js` 纯核心，`lib/strategy-lab.js` 复用并保持旧导出
- [x] 抽取 `lib/strategies/m5-tier.js` 五档仓位判定，`lib/m5-state.js` 调用
- [x] 新增适配策略模块：`qqq-top3.js`、`quant-buysell.js`、`rally-driver.js`、`etf-v2.js`、`cta-trend.js`
- [x] 实现 `lib/strategies/index.js` 注册表（全量定义/标准/公式/示例/锚点/codeRef）
- [x] 新增 `/api/strategies` 与 `/api/strategies/evaluate` 路由并接入 `server.js`

## 阶段三：底部策略说明共享组件
- [x] 新增 `public/strategy-guide.{js,css}`（底部按钮触发、动画弹层、分组筛选、锚点跳转）
- [x] `SiteFooter` 增加“策略说明”入口并补样式
- [x] `server/html-shell.js` 与 5 个主题页加载共享 CSS/JS

## 阶段四：测试与验收
- [x] 新增并运行 `node scripts/test-strategies.js`（契约、目录完整性、重点策略执行、锚点字段）
- [x] 运行既有策略单测（qqq-top3 / strategy-lab / chandong / rally-driver / etf-v2）
- [x] 重启本地服务，接口冒烟：`/api/health`、`/api/strategies`、`/api/strategies/evaluate`
- [x] 浏览器双视口（1440×900 / 390×844）+ 主题页：0 error / 0 溢出 / 弹层动画打开关闭 / 锚点跳转与折叠展开
- [x] 回填 REQ 验收数据

## 阶段五：规范与提交
- [x] 更新 `openspec/specs/components/spec.md` 等规范
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 2026-12-25 说明行
- [x] proposal 状态改为「已实现」、tasks 全勾
- [x] 语义化 commit 并 push 当前分支
