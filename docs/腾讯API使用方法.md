# 腾讯行情 / K 线接口使用方法

- 适用范围：本项目 `lib/etf.js`、`lib/etf-peers.js`、`lib/tencent-quote.js`、`lib/tencent-kline.js` 实际使用的腾讯公开行情接口（零 SDK，直接 HTTPS GET）。
- 定位：东财行情失败时的**兜底源**；腾讯实时行情含 `f[78]` IOPV 与 `f[30]` 行情时间，可保持实时 IOPV 口径；仅 `f[78] <= 0`/缺失时回退官方净值静态口径。
- 实测日期：2026-12-23（2026-12-26 复核 `f[78]` IOPV 与 `f[30]` 时间）。

---

## 一、通用约定

| 项目 | 说明 |
|---|---|
| 请求方式 | HTTPS GET，无需登录 / token / cookie |
| 必备请求头 | `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36`、`Accept: */*`、`Referer: https://gu.qq.com/` |
| 返回编码 | `qt.gtimg.cn` 为 GBK（项目里直接按 UTF-8 解析数值字段，名称可能乱码，名称优先取自有名单） |
| 反爬 | 偶发返回 HTML 拦截/验证页（以 `<` 开头），调用方需判断并报错；K 线接口必须串行请求，相邻请求间隔约 300ms，失败退避 700ms 重试 1 次 |
| 标的代码 | 沪市 `sh513100`、深市 `sz159509`；美股 `usQQQ`；东财 `secid`（`1.513100` / `0.159509`）→ 腾讯代码为 `sh`/`sz` 前缀 |

### 代码转换

```js
function tencentCode(secid) {
  const [market, code] = String(secid).split('.');
  return (market === '1' ? 'sh' : 'sz') + code;
}
// 1.513100 -> sh513100 ; 0.159509 -> sz159509
```

---

## 二、实时行情接口（`qt.gtimg.cn`）

### 请求

```text
GET https://qt.gtimg.cn/q=sh513100,sh513300,sz159509
GET https://qt.gtimg.cn/q=usQQQ
```

- 多个代码用英文逗号拼接。
- 返回多条赋值脚本：

```text
v_sh513100="1~国泰纳斯达克100ETF~513100~2.199~2.210~2.200~...~";
v_sh513300="...~";
```

解析方式：`v_(\w+)="([^"]*)"` 提取每个标的，再按 `~` 拆分字段；`f[2]` 是 6 位代码。

### 字段映射（下标从 0 开始）

| 下标 | 含义 | 项目用法 |
|---|---|---|
| 1 | 名称 | 仅兜底；可能乱码 |
| 2 | 代码 | 6 位代码，如 `513100` |
| 3 | 现价 | `price` |
| 4 | 昨收 | `prevClose` |
| 5 | 今开 | `open` |
| 6 | 成交量（手） | `volLots` |
| 9 / 10 | 买一价 / 买一量 | 美股夜盘中间价兜底：`bid1` / `bidVol` |
| 19 / 20 | 卖一价 / 卖一量 | 美股夜盘中间价兜底：`ask1` / `askVol` |
| 30 | 行情时间 | `usQQQ` 用 `HH:MM:SS` 判定是否已收盘；全市场行情按 `YYYYMMDDHHMMSS`（北京时间）解析 `quoteAtMs` |
| 32 | 涨跌幅（%） | `chgPct` |
| 33 | 最高 | `high` |
| 34 | 最低 | `low` |
| 37 | 成交额（万元） | 旧兼容字段，`/ 1e4` 得亿元 |
| 38 | 换手率（%） | `turnoverRate` |
| 49 | 量比 | `volRatio` |
| 57 | 成交额（万元） | 优先取 57，缺失回退 37，`/ 1e4` 得亿元 |
| 72 / 76 / 73 | 份额相关字段 | 依次回退取份额估算 |
| 77 | 溢价率（%） | 有 IOPV 时用 `price/iopv-1` 重算，否则直接用 |
| 78 | IOPV | 仅当数值 `> 0` 时有效；核心兜底 `fetchTencentSpot()` 与全市场 `fetchTencentQuotes()` 均经共享 `lib/tencent-quote.js` 解析，`fetchTencentSpot()` 输出 `iopv` 与 `quoteAt`，空值/0 置 `null` |

### 本项目用法 A：核心 ETF 实时行情兜底（`fetchTencentSpot`）

位置：`lib/etf.js`。东财 `push2.eastmoney.com/api/qt/ulist.np/get` 失败时调用。

```js
// lib/tencent-quote.js 统一解析，lib/etf.js#fetchTencentSpot 复用
const { parseTencentQuoteText } = require('./tencent-quote');
const text = await curlGet(`https://qt.gtimg.cn/q=${list}`, {
  timeout: 12,
  headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://gu.qq.com/' },
});
if (/^\s*</.test(text)) throw new Error('返回 HTML 拦截页');

const parsed = parseTencentQuoteText(text); // Map<code, quote>
// quote 含 price / chgPct / volLots / turnoverYi / turnoverRate / volRatio /
// high / low / open / prevClose / iopv(f78>0) / premiumPct / quoteAtMs(f30) / sharesRaw
if (!parsed.size) throw new Error('腾讯实时行情无数据');
```

> 注意：腾讯兜底携带真实 IOPV 时仍按实时口径计算 `premiumPct = price/iopv - 1` 并标 `iopvSource='tencent'`；仅当 `f[78]` 缺失/`<= 0` 才回退官方净值静态口径，V2 严禁把静态溢价当实时 IOPV。

### 本项目用法 B：全市场纳指 ETF / LOF 行情兜底（`fetchTencentQuotes`）

位置：`lib/etf-peers.js`。请求 `https://qt.gtimg.cn/q=sh513100,sz159509,...,sz161130`。

额外读取：
- `f[77]` 溢价率、`f[78]` IOPV（若存在则优先 `price/iopv-1`，否则用 `f[77]`）
- `f[57] || f[37]` 成交额（万元）/ 1e4 → 亿元
- `f[72] || f[76] || f[73]` 份额原始值
- `f[30]` 行情时间，`parseTencentTime` 解析为 `Date.UTC(YYYY,MM,DD,HH-8,MM,SS)`（即北京时间转 UTC 毫秒）

```js
function parseTencentTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5]), Number(m[6]));
}
```

### 本项目用法 C：QQQ 盘后 / 夜盘中间价兜底（`usQQQ`）

位置：`lib/etf.js`（`fetchQqqExtended`，新浪源失败后）。

```js
const txt = await fetchText('https://qt.gtimg.cn/q=usQQQ', 'https://gu.qq.com/');
const f = txt.match(/v_usQQQ="([^"]*)"/)[1].split('~');
const regPrice = Number(f[3]);      // 正股收盘价
const prevClose = Number(f[4]);     // 昨收
const bid1 = Number(f[9]);          // 买一
const ask1 = Number(f[19]);         // 卖一
const regTime = String(f[30] || '').trim(); // e.g. 16:00:00
```

- 仅当正股已收盘（`regTime` 匹配 `16:00:\d{2}$` 或东财 `tradeStatus===5`）且买卖一价有效、价差 `(ask1-bid1)/bid1 <= 0.005` 时，取中间价 `(bid1+ask1)/2` 作为盘后价，计算相对正股收盘的增量。
- 正股收盘价缺失 / 价差过大时判定该源不可用。

---

## 三、日 K 线接口（`web.ifzq.gtimg.cn`，前复权）

### 请求

```text
GET https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=sh513100,day,,,320,qfq
```

参数说明（`param` 内逗号分隔）：

| 段 | 含义 |
|---|---|
| 1 | 代码，如 `sh513100` / `sz159509` |
| 2 | 周期 `day`（日线） |
| 3–4 | 起止日期，留空表示不限 |
| 5 | 返回条数上限，项目默认 `320` |
| 6 | 复权方式 `qfq`（前复权） |

请求头同上，`Referer: https://gu.qq.com/`。

### 返回结构

```json
{
  "code": 0,
  "data": {
    "sh513100": {
      "qfqday": [
        ["2026-12-22", "2.210", "2.199", "2.215", "2.190", "1234567", {}, "12.34", "56789.01"],
        ["2026-12-21", "2.205", "2.216", "2.220", "2.198", "2345678", {}, "13.10", "61000.00"]
      ]
    }
  }
}
```

- 新接口优先读 `data[sym].qfqday`，无前复权数据时回退 `data[sym].day`。
- 每行是数组，字段顺序：

| 列 | 含义 | 项目映射 |
|---|---|---|
| `r[0]` | 日期 `YYYY-MM-DD` | `d` |
| `r[1]` | 开盘 | `open` |
| `r[2]` | 收盘 | `v` |
| `r[3]` | 最高 | `high` |
| `r[4]` | 最低 | `low` |
| `r[5]` | 成交量（手） | `volLots` |
| `r[6]` | 对象 `{}`（旧格式无） | 忽略 |
| `r[7]` | 换手率（%） | `turnoverRate`，`<=0` 置 `null` |
| `r[8]` | 成交额（万元） | `amtYi = / 1e4` 得亿元，`<=0` 置 `null` |

- 旧 6 列格式没有第 8/9 列：`turnoverRate/amtYi` 降级为 `null`，不中断解析。
- 份额估算：`sharesYi = (volLots × 100) / (turnoverRate / 100) / 1e8`（仅换手率与成交量有效时计算）。

### 本项目解析实现（`lib/tencent-kline.js`）

```js
function parseTencentKline(text, sym) {
  const j = JSON.parse(text);
  const arr = j?.data?.[sym]?.qfqday || j?.data?.[sym]?.day || [];
  if (!Array.isArray(arr) || !arr.length) throw new Error(`腾讯K线无数据(${sym})`);
  return arr.map((r) => {
    const volLots = Number(r[5]);
    const trRaw = Number(r[7]);
    const amtRaw = Number(r[8]);
    const turnoverRate = Number.isFinite(trRaw) && trRaw > 0 ? trRaw : null;
    const amtYi = Number.isFinite(amtRaw) && amtRaw > 0 ? amtRaw / 1e4 : null;
    const sharesYi = turnoverRate != null && volLots > 0
      ? (volLots * 100) / (turnoverRate / 100) / 1e8
      : null;
    return { d: r[0], open: Number(r[1]), v: Number(r[2]), high: Number(r[3]), low: Number(r[4]),
      volLots, amtYi, turnoverRate, sharesYi };
  }).filter((x) => x.d && Number.isFinite(x.v));
}
```

### 串行与重试（项目约定）

```js
let tcChain = Promise.resolve();
function tencentSerial(fn) {
  const run = tcChain
    .then(() => new Promise((r) => setTimeout(r, 300)))
    .then(fn);
  tcChain = run.catch(() => {});
  return run;
}

async function fetchTencentKline(secid, limit = 320) {
  const sym = tencentCode(secid);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await tencentSerial(async () => {
        const text = await curlGet(
          `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${sym},day,,,${limit},qfq`,
          { timeout: 12, headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://gu.qq.com/' } },
        );
        if (/^\s*</.test(text)) throw new Error('返回 HTML 拦截页');
        return parseTencentKline(text, sym);
      });
    } catch (e) {
      lastErr = e;
      if (attempt < 1) await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw lastErr;
}
```

> 原因：并发请求日 K 极易触发腾讯 HTML 拦截页；共享串行队列（核心 ETF 与全市场对比共用）可避免被限流。

### 美股日 K（禅动系统主源）

- 美股 K 线**必须带交易所后缀**，直接用 `usQQQ` 只返回 2 条稀疏记录；带 `.OQ`（纳斯达克）/`.AM`（NYSE Arca）等后缀后 `newfqkline/get` 可返回最多 640 根完整前复权日 K。
- 后缀通过腾讯 smartbox 精确解析，不硬编码：

```bash
curl -s -H 'User-Agent: Mozilla/5.0' -H 'Referer: https://gu.qq.com/' \
  'https://smartbox.gtimg.cn/s3/?q=QQQ&t=us'
# → v_hint="us~qqq.oq~纳指100ETFInvesco~...^..."
```

```js
// lib/tencent-kline.js
parseTencentUsHint(text, 'QQQ') // → 'usQQQ.OQ'
resolveTencentUsCode('SPY')     // → 'usSPY.AM'（进程内缓存 + 在途合并）
fetchTencentUsDaily('QQQ', 640) // → [{ t:'2026-12-24', o, h, l, c, v }, ...]
```

- 行格式 `[date, open, close, high, low, volume, {}, ...]`，输出统一为 `{t,o,h,l,c,v}`，按日期升序去重并丢弃 OHLC 非正/非法行。
- 与 A 股日 K 共用 `tencentSerial` 串行队列（300ms 间隔）、HTML 拦截检查与单次退避重试；`BTC-USD` 无腾讯现货代码（`usBTC` 是 Grayscale 迷你 ETF，不能冒充现货），调用方必须走兜底链并如实降级。

---

## 四、最小独立调用示例

```bash
# 实时行情（返回 GBK 文本，直接 grep 关键字段）
curl -s -H 'User-Agent: Mozilla/5.0' -H 'Referer: https://gu.qq.com/' \
  'https://qt.gtimg.cn/q=sh513100,sh513300,sz159509' | iconv -f gbk -t utf-8

# 美股 QQQ
curl -s -H 'User-Agent: Mozilla/5.0' -H 'Referer: https://gu.qq.com/' \
  'https://qt.gtimg.cn/q=usQQQ'

# 日 K 前复权（A 股）
curl -s -H 'User-Agent: Mozilla/5.0' -H 'Referer: https://gu.qq.com/' \
  'https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=sh513100,day,,,320,qfq'

# 日 K 前复权（美股，需先用 smartbox 查后缀，例：QQQ → usQQQ.OQ）
curl -s -H 'User-Agent: Mozilla/5.0' -H 'Referer: https://gu.qq.com/' \
  'https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=usQQQ.OQ,day,,,640,qfq'
```

---

## 五、项目文件对照

| 文件 | 函数 | 用途 |
|---|---|---|
| `lib/etf.js` | `fetchTencentSpot()` | 核心 ETF 东财行情失败兜底 |
| `lib/etf.js` | `fetchQqqExtended()` 腾讯段 | `usQQQ` 盘后买卖一中间价兜底 |
| `lib/etf-peers.js` | `fetchTencentQuotes()` | 全市场纳指 ETF/LOF 行情兜底 |
| `lib/etf.js` | `fetchSinaKline()` 代码复用 | 新浪日 K 兜底，使用 `tencentCode()` |
| `lib/tencent-kline.js` | `fetchTencentKline()` / `parseTencentKline()` | 日 K 前复权共享采集（串行 + 重试） |
| `lib/tencent-kline.js` | `fetchTencentUsDaily()` / `resolveTencentUsCode()` / `parseTencentUsBars()` | 美股日 K 共享采集（smartbox 后缀解析 + 640 根 + 串行） |
| `lib/chandong.js` | `fetchDailyChain()` → `fetchTencentDaily()` | 禅动日线腾讯优先，Yahoo/东财/新浪/本地兜底 |
| `lib/etf.js` | `fetchEtfKline()` 调用链 | 东财日 K → 腾讯日 K → 新浪日 K → Yahoo |

---

## 六、注意事项

1. **IOPV**：腾讯实时行情含 `f[78]` IOPV（如 `513100=1.8691`），核心兜底与全市场对比均经 `lib/tencent-quote.js` 解析；`iopvSource='tencent'` 与 `eastmoney` 同属实时 IOPV 来源（见 `lib/etf-iopv.js`）。仅拿不到真实 IOPV 时 V2 严禁把静态溢价当实时溢价，`premiumPct=null`/`navPremiumPct` 回退。
2. **单位**：`qt.gtimg.cn` 成交量是「手」，成交额是「万元」；日 K `r[8]` 成交额是「万元」；转换亿元统一 `/ 1e4`（元 `/ 1e8`）。
3. **时间**：`f[30]` 全市场是 `YYYYMMDDHHMMSS` 北京时间，转毫秒要减 8 小时；`usQQQ` 的 `f[30]` 是 `HH:MM:SS`。
4. **HTML 拦截**：两个接口都可能返回 HTML 验证页，必须先判断 `/^\s*</`，且日志只记录错误摘要，不能把整页 HTML 写入错误信息。
5. **f[2] 可能为空**：解析时跳过 `!f[2]` 的行。
6. **日 K 数据顺序**：返回数组通常为按日期降序（最新在前）；需要升序时自行按 `d` 排序，计算 MA/历史统计前务必按日期排序。
