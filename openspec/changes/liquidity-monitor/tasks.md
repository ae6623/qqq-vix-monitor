# tasks：全球美元流动性监控（第三模块）

## 阶段一：数据层

- [x] `lib/liquidity.js`：10 个序列并发采集（WALCL/WTREGEN/RRPONTSYD/SOFR/EFFR/IORB/WRESBAL/WSHOBL/H.8/DXY）
- [x] `fetchFred()` 剔除缺失值并截断今天之后的观测（IORB 预发布）
- [x] 同日对齐：利差（SOFR−EFFR / SOFR−IORB，bp）与准备金/银行资产（pp）
- [x] 净流动性 = WALCL − TGA − RRP；单位统一 $B / % / bp / pp
- [x] 五条判据评级 1–5 星（回升/扩表/准备金压力线/利差收敛/美元不强）
- [x] 内存 30 分钟 TTL + `db.kvSet('liquidity')` 落库 + stale 降级 + single-flight

## 阶段二：服务端

- [x] `GET /api/liquidity?refresh=1`
- [x] `GET /liquidity` 页面路由
- [x] 启动 5s 预热 + 每 30 分钟强制刷新

## 阶段三：前端

- [x] `public/liquidity.html`：品牌头、导航第三项、ticker、两张四列表、评级、页脚口径说明
- [x] `public/liquidity.js`：渲染、数值格式、涨红跌绿（利好绿）、10 分钟自动刷新
- [x] `public/liquidity.css`：桌面/移动端样式，表格内横向滚动
- [x] `/` 与 `/m5` 导航增加「全球流动性」链接

## 阶段四：验收

- [x] 接口 10 行全部返回，`stale=false`，asOf=2026-12-11，4★
- [x] 桌面视口无横向溢出（1113px，sw===cw），控制台 0 error
- [x] 移动端 390×844 无文档横向溢出（373===373），表格内滚动
- [x] 修复 `asof`/`asOf` id 大小写不一致导致的「连接失败」误报
- [x] `docs/REQ-2026-12-11-全球流动性监控.md` 补齐
- [x] `openspec/specs/data-and-cache/spec.md` 登记流动性 TTL
- [x] `openspec/specs/ui-layout/spec.md` 补第三页布局与导航约定
