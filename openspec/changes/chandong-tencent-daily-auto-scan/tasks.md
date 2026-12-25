# Tasks：禅动日线接入腾讯主源与全池扫描自动加载

## 阶段一：文档与规范
- [x] 编写 `docs/REQ-2026-12-25-禅动日线腾讯主源与全池扫描自动加载.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（腾讯美股日 K 约束与禅动日线顺序）
- [x] 更新 `openspec/specs/components/spec.md`（全池扫描首屏自动加载）
- [x] 更新 `docs/腾讯API使用方法.md` 美股日线后缀说明

## 阶段二：腾讯美股日线采集
- [x] 扩展 `lib/tencent-kline.js`：smartbox 后缀解析 + 进程缓存 + `fetchTencentUsDaily`
- [x] 复用共享 `tencentSerial` 串行队列、HTML 拦截检查、单次退避重试
- [x] `lib/chandong.js#fetchDailyChain` 腾讯优先并保留 Yahoo/东财/新浪/本地兜底
- [x] 更新 `lib/chandong.js` 文件头注释与 `_internal` 导出

## 阶段三：全池扫描自动加载
- [x] `public/chandong-signal.js` 首屏有效渲染后自动触发一次扫描（`scanAutoTried` 防重入）
- [x] 保留手动「全池扫描」按钮与切换标的后的结果保留

## 阶段四：测试与验收
- [x] 新增 `scripts/test-tencent-kline.js` 离线解析测试并通过
- [x] 运行 `node scripts/test-chandong-engine.js` 保持通过
- [x] 接口冒烟：`/api/health`、`/api/chandong?symbol=QQQ`、`/api/chandong/scan` 核对 `sources.daily` 与数值
- [x] 浏览器实测桌面 1440×900 / 手机 390×844 `/m5`：首屏自动出 16 行、0 console error / 0 pageerror / 0 失败请求 / 无横向溢出、点击行切换与手动扫描正常
- [x] 回填 REQ 第四节实测数据

## 阶段五：收尾与提交
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 到 main
