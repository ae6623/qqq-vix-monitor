# 任务清单：实时预判纳入 ETF 场内实价

- change-id：`etf-live-forecast-spot`
- 日期：2026-12-14
- 状态：已实现

## 一、服务端算法

- [x] 新增 `liveSession(bjtMin)`：毫秒相位 `pre/am/lunch/pm/post` 与交易进度 `w`
- [x] `collect()` 判定交易日（东财日 K 最后日期 === 今日 BJT 日期）与相位
- [x] `liveItems`：`pre/off` 走期货增量修正；`am/lunch/pm` 按时段权重锚定 `chgPct`；`post` 区间收敛为实际收盘
- [x] `forecast.live` 增补 `phase/phaseLabel/sessionProgress/spotAvgChgPct/anchor`，每项增补 `etfChgPct/anchor`
- [x] 期货缺失时 direction/basis 语义降级（不再出现「+0.00% 较隔夜预期」）
- [x] `windowLabel` A 股时段文案改为「场内实价 + 隔夜 QQQ 联合预判」

## 二、前端展示

- [x] `public/etf.js` 实时预判 basis 增加「场内（盘中/午间/已收盘）均值」
- [x] 每个 ETF 单元格在 `anchor==='spot'` 时追加「现 +x.xx%」
- [x] 区间上下限相等时收敛为单值展示（收盘后不发散成「x~x」）

## 三、文档与版本

- [x] `docs/REQ-2026-12-14-ETF实时预判加入场内实价.md` 回填验收
- [x] `nav.js` 版本号递增
- [x] 必要时把预判口径沉淀到 `openspec/specs/`

## 四、验收

- [x] 本地 `/api/etf?refresh=1`：盘中 `live.items[].etfChgPct` 有值且区间锚定实价
- [x] Playwright 1440×900：实时预判行显示场内均值与「现」标注，无横向溢出
- [x] Playwright 390×844：同上，0 console error
- [x] `documentElement.scrollWidth === clientWidth`
