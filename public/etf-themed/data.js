// Real snapshot data extracted from https://luoyu.app.workbuddy.host/etf (2026-12-17 10:30:11)
window.ETF_DATA = {
  meta: {
    brand: "落雨 · 纳指 ETF 监控",
    shortBrand: "落雨宏观",
    subtitle: "国泰 513100 · 华夏 513300 · 景顺纳指科技 159509",
    date: "2026-12-17",
    updatedAt: "10:30:11",
    refreshCadence: "15 分钟更新",
    version: "v1.2.0",
    sessionNote: "A 股交易时段（场内实价 + 隔夜 QQQ 联合预判）",
    qqqNote: "美股 QQQ 最新收盘 $638.94（+1.98%）",
    usdCny: { value: "6.708", change: "+0.12%", change5d: "+0.51%", date: "2026-12-17", source: "yahoo_cny_x" },
    nqFutures: { value: "$26,753.5", change: "+1.92%", vsOvernight: "-0.06%" },
    qqq: { value: "$638.94", change: "+1.98%", return20d: "-2.74%" }
  },
  navPrimary: [
    { label: "纳指ETF", active: true },
    { label: "纳指监控", active: false },
    { label: "波动率", active: false },
    { label: "M5+ 策略", active: false },
    { label: "全球流动性", active: false }
  ],
  navMore: ["机构", "CTA 动量", "大宗", "美联储", "美债回购", "九紫离火"],
  pinnedStrategy: {
    badge: "策略置顶",
    date: "2026-12-16",
    signals: [
      { label: "QQQ 反弹", value: "+1.98%", tone: "up" },
      { label: "CNN 极度恐慌", value: "23", tone: "warn" },
      { label: "VIX 期限正价差", value: "0.970", tone: "info" }
    ],
    resonance: "3 项共振（3/3）",
    action: "档位 4 · 左侧试仓",
    allocation: "30% QQQ + 70% SGOV"
  },
  verdict: {
    title: "中性观察 · 警惕高溢价",
    score: -1,
    maxScore: 4,
    tone: "warn",
    summary: "当前三只核心纳指 ETF 实时 IOPV 缺失（仅展示 12-15 官方净值溢价），1 只暂停申购、2 只仅场内交易，一级套利通道受阻，高溢价区谨防盘中获利盘回吐。",
    dimensions: [
      {
        label: "场内溢价风险",
        status: "IOPV 缺失",
        value: "18.5% ~ 39.3%",
        sub: "官方净值事后口径（不参与实时预判）",
        tone: "warn"
      },
      {
        label: "申赎与套利通道",
        status: "通道受阻",
        value: "1 暂停 · 2 仅场内",
        sub: "一级申购受限，筹码稀缺放大波动",
        tone: "danger"
      },
      {
        label: "场内资金拥挤度",
        status: "交投平稳",
        value: "量比 1.0×",
        sub: "当前兜底行情暂未返回实时成交额",
        tone: "neutral"
      },
      {
        label: "相对 QQQ 20日偏离",
        status: "基本同步",
        value: "-2.69%",
        sub: "ETF 均 20 日 -5.43% vs QQQ -2.74%",
        tone: "good"
      }
    ]
  },
  dataQualityWarning: "实时行情当前来自腾讯兜底源（无 IOPV），不计算实时 IOPV 溢价；以下溢价均为 2026-12-15 官方净值事后口径或服务端动态公允价值估算，不直接作为实时套利依据。",
  etfs: [
    {
      code: "513100",
      name: "国泰纳指ETF",
      shortName: "国泰纳指",
      benchmark: "纳斯达克100",
      price: 2.083,
      changePct: 0.00,
      nav: 1.719,
      navDate: "2026-12-15",
      officialPremium: 21.19,
      dynamicFairValue: 1.762,
      fairValueBand: "1.747 ~ 1.762",
      dynamicPremium: 18.24,
      dynamicPremiumBand: "+18.24% ~ +19.26%",
      pct120d: 78,
      chg5dPremium: -3.16,
      subStatus: "暂停申购",
      redeemStatus: "仅场内交易",
      suspend30d: 30,
      limit30d: 0,
      volumeText: "0.00 亿",
      turnoverRate: "0.00%",
      volRatio: "0.00×",
      color: "#2563eb",
      forecast: {
        openRange: "+2.23% ~ +3.03%",
        openPremium: "+21.84%",
        closeRange: "+1.58% ~ +2.48%",
        closeDelta: "-0.60%",
        closePremium: "+21.24%",
        liveRange: "+1.15% ~ +1.82%",
        liveDeltaClose: "-0.54%",
        intraday10: { price: "2.119", pct: "+1.74%" },
        verdict: "开盘易冲高 · 盘中防回落",
        rationale: "受净值 (+1.98%)、前日急跌修复与高溢价 (21.2%) 推动开盘易冲高，但全天易受获利盘压制，收盘大概率较开盘小幅回落。"
      },
      review1216: {
        oldRule: "预判看跌低开",
        actualOpen: "-0.91%",
        actualClose: "-0.33%",
        actualPrice: "¥2.083",
        dir5d: "4/5",
        liveSnap: "-0.47% ~ -0.14%",
        errPp: "0.03pp",
        dirOk: true,
        rangeOk: true
      },
      kill5d: {
        probPct: 38,
        ci80: "26% ~ 51%",
        confidence: "中",
        samples: "9 / 24",
        modelNote: "逻辑回归未过样本外校验（Brier 0.255 vs 基线 0.254），改以历史相似样本频率展示",
        pressure25: "-2.11%",
        pressure35: "-2.96%",
        convergedTo: "15.74%",
        strip5d: [
          { date: "12-11", val: 16.86 },
          { date: "12-14", val: 20.65 },
          { date: "12-15", val: 21.62 },
          { date: "12-16", val: 18.37 },
          { date: "12-17", val: 18.24 }
        ],
        levels: [
          { label: "下探 ≤17.24% (-1pp)", pct: 70.8, count: "17/24", dir: "down" },
          { label: "回落 ≤16.24% (-2pp)", pct: 33.3, count: "8/24", dir: "down" },
          { label: "回落 ≤15.24% (-3pp)", pct: 25.0, count: "6/24", dir: "down" },
          { label: "上冲 ≥21.24% (+3pp)", pct: 45.8, count: "11/24", dir: "up" },
          { label: "上冲 ≥23.24% (+5pp)", pct: 20.8, count: "5/24", dir: "up" }
        ],
        drivers: [
          { tag: "分位", tone: "neutral", text: "溢价处于近 120 日 78% 分位（当前 18.24%）" },
          { tag: "释放", tone: "neutral", text: "过去 5 日溢价已回落 -3.16pp，部分压力已消化" },
          { tag: "缓冲", tone: "good", text: "当前暂停申购，一级套利供给受限，短期托底但积蓄回吐风险" },
          { tag: "锚点", tone: "neutral", text: "纳斯达克100 近 5 日 -2.23%，净值锚下修同步压低溢价" }
        ],
        proof: {
          samples: 24,
          dropGe2: "9 次（37.5%）",
          dropGe35: "5 次（20.8%）",
          maxDD: "中位 1.46pp / P90 4.43pp / 最大 5.09pp",
          maxSurge: "中位 +2.03pp / 最大 +8.25pp",
          post5dMedian: "19.07%（低中位 16.86% / 高中位 20.48%）",
          pathSimilar: "路径相似 10 条：回落 ≥2pp 仅 2 次（20.0%），最大回撤 2.24pp",
          gating: "逻辑回归 115 样本（样本外 55）：Brier 0.260 vs 0.250 · ECE 16.0% · 命中 61.8%（未过检，仅作历史频率参考）"
        }
      },
      transmission: {
        benchmarkDelta: "+2.04%",
        benchmarkSource: "纳斯达克100 · yahoo (12-16)",
        fxDelta: "+0.45%",
        futuresDelta: "+1.92%",
        beta: "0.50",
        expected: "+1.14%",
        attributionDate: "2026-12-15",
        priceChg: "-0.10%",
        navChg: "-0.84%",
        premEffect: "+0.75% (+20.69%→+21.60%)",
        residual: "0.00pp"
      },
      research: {
        oosAcc: "82.1%（基线 87.1%，未过检）",
        postDrop5d: { count: 11, avg5d: "+2.48%", downPct: "18.2%", deltaPrem: "+2.54pp" },
        factors: [
          {
            name: "溢价区间",
            rows: [
              ["0~10%", "24", "+0.54pp (42%降)", "+1.44pp (42%降)", "+2.74pp (13%降)"],
              ["10~20%", "87", "+0.16pp (48%降)", "+0.74pp (41%降)", "+1.76pp (23%降)"],
              ["20~30% · 当前", "10", "-1.91pp (78%降)", "-5.24pp (100%降)", "-1.19pp (67%降)"]
            ]
          },
          {
            name: "申赎状态",
            rows: [
              ["暂停申购 · 当前", "105", "-0.12pp (52%降)", "+0.33pp (47%降)", "+1.61pp (26%降)"],
              ["仅场内", "16", "+0.50pp (31%降)", "+1.22pp (25%降)", "+3.57pp (0%降)"]
            ]
          },
          {
            name: "5日动量",
            rows: [
              ["跌 < -2%", "38", "-0.03pp", "+0.76pp", "+1.76pp"],
              ["震荡 ±2% · 当前", "62", "+0.12pp", "+0.37pp", "+2.42pp"],
              ["涨 > +2%", "21", "+0.16pp", "+1.04pp", "+1.10pp"]
            ]
          },
          {
            name: "前晚美股 (QQQ)",
            rows: [
              ["跌 < -0.3% · 当前", "56", "+0.16pp", "+0.90pp", "+1.61pp"],
              ["震荡 ±0.3%", "20", "+0.04pp", "+0.45pp", "+2.96pp"],
              ["涨 > +0.3%", "45", "+0.38pp", "+0.14pp", "+2.26pp"]
            ]
          },
          {
            name: "汇率 (USD/CNY)",
            rows: [
              ["平稳 ±0.1% · 当前", "93", "+0.27pp", "+0.53pp", "+1.81pp"],
              ["升 > +0.1%", "11", "-0.40pp", "-0.39pp", "+2.71pp"],
              ["降 < -0.1%", "17", "+0.38pp", "+0.88pp", "+2.01pp"]
            ]
          }
        ]
      }
    },
    {
      code: "513300",
      name: "华夏纳指ETF",
      shortName: "华夏纳指",
      benchmark: "纳斯达克100",
      price: 2.540,
      changePct: 0.00,
      nav: 2.144,
      navDate: "2026-12-15",
      officialPremium: 18.47,
      dynamicFairValue: 2.197,
      fairValueBand: "2.179 ~ 2.197",
      dynamicPremium: 15.58,
      dynamicPremiumBand: "+15.58% ~ +16.59%",
      pct120d: 81,
      chg5dPremium: -3.41,
      subStatus: "仅场内交易",
      redeemStatus: "仅场内交易",
      suspend30d: 1,
      limit30d: 0,
      volumeText: "0.00 亿",
      turnoverRate: "0.00%",
      volRatio: "0.00×",
      color: "#7c3aed",
      forecast: {
        openRange: "+2.23% ~ +2.68%",
        openPremium: "+18.95%",
        closeRange: "+1.58% ~ +2.13%",
        closeDelta: "-0.60%",
        closePremium: "+18.35%",
        liveRange: "+1.15% ~ +1.56%",
        liveDeltaClose: "-0.50%",
        intraday10: { price: "2.580", pct: "+1.57%" },
        verdict: "开盘易冲高 · 盘中防回落",
        rationale: "受净值 (+1.98%)、前日急跌修复与高溢价 (18.5%) 推动开盘易冲高，全天同样易受获利盘压制，收盘大概率较开盘小幅回落。"
      },
      review1216: {
        oldRule: "预判看跌低开",
        actualOpen: "-1.02%",
        actualClose: "-0.08%",
        actualPrice: "¥2.540",
        dir5d: "4/5",
        liveSnap: "-0.15% ~ +0.10%",
        errPp: "0.06pp",
        dirOk: true,
        rangeOk: true
      },
      kill5d: {
        probPct: 44,
        ci80: "31% ~ 59%",
        confidence: "中",
        samples: "8 / 18",
        modelNote: "逻辑回归校准误差 ECE 18.0% 超过 12% 阈值，改以历史相似样本频率展示",
        pressure25: "-2.16%",
        pressure35: "-3.03%",
        convergedTo: "13.08%",
        strip5d: [
          { date: "12-11", val: 14.07 },
          { date: "12-14", val: 17.68 },
          { date: "12-15", val: 18.79 },
          { date: "12-16", val: 15.72 },
          { date: "12-17", val: 15.58 }
        ],
        levels: [
          { label: "下探 ≤14.58% (-1pp)", pct: 61.1, count: "11/18", dir: "down" },
          { label: "回落 ≤13.58% (-2pp)", pct: 33.3, count: "6/18", dir: "down" },
          { label: "回落 ≤12.58% (-3pp)", pct: 33.3, count: "6/18", dir: "down" },
          { label: "上冲 ≥18.58% (+3pp)", pct: 50.0, count: "9/18", dir: "up" },
          { label: "上冲 ≥20.58% (+5pp)", pct: 16.7, count: "3/18", dir: "up" }
        ],
        drivers: [
          { tag: "压制", tone: "danger", text: "溢价处于近 120 日 81% 高分位（当前 15.58%），高位回吐压力偏大" },
          { tag: "释放", tone: "neutral", text: "过去 5 日溢价已回落 -3.41pp，部分压力已释放" },
          { tag: "缓冲", tone: "good", text: "当前仅场内交易，一级市场套利供给受限，短期形成支撑" },
          { tag: "锚点", tone: "neutral", text: "纳斯达克100 近 5 日 -2.23%，净值锚下修压低溢价" }
        ],
        proof: {
          samples: 18,
          dropGe2: "8 次（44.4%）",
          dropGe35: "5 次（27.8%）",
          maxDD: "中位 1.46pp / P90 4.44pp / 最大 4.84pp",
          maxSurge: "中位 +2.29pp / 最大 +5.76pp",
          post5dMedian: "16.24%（低中位 14.30% / 高中位 18.35%）",
          pathSimilar: "路径相似 11 条：回落 ≥2pp 发生 4 次（36.4%），最大回撤 3.08pp",
          gating: "逻辑回归 115 样本（样本外 55）：Brier 0.240 vs 0.270 · ECE 18.0% · 命中 63.6%（未过检，仅作历史频率参考）"
        }
      },
      transmission: {
        benchmarkDelta: "+2.04%",
        benchmarkSource: "纳斯达克100 · yahoo (12-16)",
        fxDelta: "+0.45%",
        futuresDelta: "+1.92%",
        beta: "0.51",
        expected: "+1.16%",
        attributionDate: "2026-12-15",
        priceChg: "+0.20%",
        navChg: "-0.67%",
        premEffect: "+0.87% (+17.54%→+18.56%)",
        residual: "0.01pp"
      },
      research: {
        oosAcc: "76.8%（基线 86.2%，未过检）",
        postDrop5d: { count: 14, avg5d: "+2.39%", downPct: "28.6%", deltaPrem: "+2.20pp" },
        factors: [
          {
            name: "溢价区间",
            rows: [
              ["0~10%", "64", "+0.27pp", "+0.33pp", "+1.79pp"],
              ["10~20% · 当前", "54", "-0.09pp", "+0.65pp", "+2.36pp"],
              ["20~30%", "3", "-5.25pp", "-3.85pp", "-4.72pp"]
            ]
          },
          {
            name: "申赎状态",
            rows: [
              ["仅场内 · 当前", "118", "+0.17pp", "+0.39pp", "+1.90pp"],
              ["暂停申购", "3", "-0.24pp", "-1.25pp", "+1.87pp"]
            ]
          }
        ]
      }
    },
    {
      code: "159509",
      name: "景顺纳指科技ETF",
      shortName: "纳指科技",
      benchmark: "纳指科技市值加权 (NDXT 代理)",
      price: 2.582,
      changePct: 0.00,
      nav: 1.854,
      navDate: "2026-12-15",
      officialPremium: 39.27,
      dynamicFairValue: 1.931,
      fairValueBand: "1.924 ~ 1.931",
      dynamicPremium: 33.72,
      dynamicPremiumBand: "+33.72% ~ +34.22%",
      pct120d: 63,
      chg5dPremium: -10.09,
      subStatus: "仅场内交易",
      redeemStatus: "仅场内交易",
      suspend30d: 1,
      limit30d: 0,
      volumeText: "0.00 亿",
      turnoverRate: "0.00%",
      volRatio: "0.00×",
      color: "#d97706",
      forecast: {
        openRange: "+2.63% ~ +3.38%",
        openPremium: "+39.90%",
        closeRange: "+1.53% ~ +2.44%",
        closeDelta: "-1.02%",
        closePremium: "+38.88%",
        liveRange: "+1.10% ~ +1.79%",
        liveDeltaClose: "-0.54%",
        intraday10: { price: "2.617", pct: "+1.35%" },
        verdict: "开盘易冲高 · 盘中防回落",
        rationale: "受科技净值 (+2.38%)、前日急跌修复与极高溢价 (39.3%) 推动开盘弹性最大，但盘中回吐幅度通常也最陡峭。"
      },
      review1216: {
        oldRule: "预判看跌低开",
        actualOpen: "-1.28%",
        actualClose: "-0.23%",
        actualPrice: "¥2.582",
        dir5d: "5/5",
        liveSnap: "-0.22% ~ +0.10%",
        errPp: "0.17pp",
        dirOk: true,
        rangeOk: false
      },
      kill5d: {
        probPct: 0,
        ci80: "0% ~ 12%",
        confidence: "中",
        samples: "0 / 12",
        modelNote: "逻辑回归未过样本外校验（Brier 0.270 vs 基线 0.259），且基准使用 NDXT 代理",
        pressure25: "-1.87%",
        pressure35: "-2.62%",
        convergedTo: "31.22%",
        strip5d: [
          { date: "12-11", val: 35.25 },
          { date: "12-14", val: 39.73 },
          { date: "12-15", val: 38.87 },
          { date: "12-16", val: 33.88 },
          { date: "12-17", val: 33.72 }
        ],
        levels: [
          { label: "下探 ≤32.72% (-1pp)", pct: 25.0, count: "3/12", dir: "down" },
          { label: "回落 ≤31.72% (-2pp)", pct: 0.0, count: "0/12", dir: "down" },
          { label: "回落 ≤30.72% (-3pp)", pct: 0.0, count: "0/12", dir: "down" },
          { label: "上冲 ≥36.72% (+3pp)", pct: 100.0, count: "12/12", dir: "up" },
          { label: "上冲 ≥38.72% (+5pp)", pct: 91.7, count: "11/12", dir: "up" }
        ],
        drivers: [
          { tag: "分位", tone: "neutral", text: "溢价处于近 120 日 63% 分位（当前 33.72%），绝对值仍极高" },
          { tag: "急跌释放", tone: "good", text: "过去 5 日溢价已剧烈回落 -10.09pp，短线集中释放后易反抽" },
          { tag: "缓冲", tone: "good", text: "仅场内交易，供给稀缺令极端折价收敛速度较慢" },
          { tag: "汇率", tone: "good", text: "USD/CNY 近 5 日 +0.51%，人民币走弱抬升公允价值锚" }
        ],
        proof: {
          samples: 12,
          dropGe2: "0 次（0.0%）",
          dropGe35: "0 次（0.0%）",
          maxDD: "中位 0.17pp / P90 1.60pp / 最大 1.97pp",
          maxSurge: "中位 +10.36pp / 最大 +14.46pp",
          post5dMedian: "39.84%（低中位 34.42% / 高中位 44.03%）",
          pathSimilar: "路径相似 11 条：回落 ≥2pp 为 0 次，上冲 +5pp 达 90.9%（10/11）",
          gating: "逻辑回归 115 样本：ECE 26.0% · 历史类比 ECE 16.4%（超过 12% 容忍线，仅作历史参考；使用 NDXT 代理）"
        }
      },
      transmission: {
        benchmarkDelta: "+3.68%",
        benchmarkSource: "NDXT 代理 · sina (12-16)",
        fxDelta: "+0.45%",
        futuresDelta: "+1.92%",
        beta: "0.50",
        expected: "+1.96%",
        attributionDate: "2026-12-15",
        priceChg: "-1.18%",
        navChg: "-0.89%",
        premEffect: "-0.30% (+40.02%→+39.60%)",
        residual: "0.01pp"
      },
      research: {
        oosAcc: "67.9%（基线 76.7%，未过检）",
        postDrop5d: { count: 19, avg5d: "+2.22%", downPct: "26.3%", deltaPrem: "+3.00pp" },
        factors: [
          {
            name: "溢价区间",
            rows: [
              ["10~20%", "26", "+0.86pp", "+1.00pp", "+6.20pp"],
              ["20~30%", "41", "+0.23pp", "+0.40pp", "+5.26pp"],
              ["≥30% · 当前", "54", "+0.49pp", "+1.08pp", "+0.88pp"]
            ]
          },
          {
            name: "申赎状态",
            rows: [
              ["仅场内 · 当前", "118", "+0.41pp", "+1.02pp", "+3.77pp"],
              ["暂停申购", "3", "-0.02pp", "-2.46pp", "+4.78pp"]
            ]
          }
        ]
      }
    }
  ],
  sharedRules: {
    trigger: "基准指数走强而 ETF 跟涨不足、场内获利盘集中兑现、人民币走强压低公允价值锚，或同类 QDII 额度恢复/新发产品放量。",
    mitigation: "基准指数回调、人民币走弱抬升公允价值、场内交投情绪回暖，或一级申赎继续受限。"
  },
  switching: {
    pair: "513100 → 513300（同基准 · 纳斯达克100）",
    highPrem: "21.19%",
    lowPrem: "18.47%",
    spread: "2.72pp",
    roundTripCost: "0.10%（双边佣金 0.04% + 双边滑点 0.06%）",
    netAdvantage: "+2.62pp",
    breakeven: "0.10pp",
    warning: "159509 跟踪纳指科技市值加权指数，与 513100 / 513300 基准不同，不可直接按溢价差做平替切换。"
  },
  rollingEval: {
    sampleNote: "快照样本 2/20 个交易日，仅供参考",
    liveDirection: "100.0%（6/6）",
    liveCoverage: "83.3%（5/6）",
    liveMae: "0.05pp"
  },
  charts: {
    normalizedReturn: {
      dates: ["06-17","06-29","07-08","07-17","07-28","08-06","08-17","08-26","09-04","09-15","09-24","10-13","10-22","11-02","11-11","11-20","12-01","12-10","12-16"],
      series: {
        "513100": [0.0,-4.44,-6.08,-7.56,-9.28,-1.55,-0.22,-3.34,-2.51,-3.65,1.45,4.2,-0.75,-1.55,-2.04,-9.01,-4.53,-7.56,-8.62],
        "513300": [0.0,-3.38,-4.73,-7.05,-8.89,-1.79,0.0,-2.92,-2.51,-4.28,0.9,3.91,-0.69,-2.92,-1.94,-8.64,-5.02,-7.05,-8.03],
        "159509": [0.0,-5.81,-7.87,-7.83,-9.38,1.43,3.49,0.39,1.94,0.77,10.58,14.37,5.89,8.22,5.87,-3.51,-0.59,-3.43,-7.12],
        "QQQ":    [0.0,0.2,0.1,-3.67,-8.44,-0.06,-0.69,-0.2,-0.59,-0.77,1.94,4.87,-1.77,-0.18,-10.48,-8.44,-12.29,-10.87,-11.6]
      }
    },
    navPremium: {
      dates: ["06-23","07-02","07-13","07-22","07-31","08-11","08-20","08-31","09-09","09-18","09-30","10-16","10-27","11-05","11-16","11-25","12-04","12-15","12-16"],
      series: {
        "513100": [8.92,8.33,9.29,8.45,10.35,10.82,12.02,11.62,12.42,13.73,15.24,20.52,13.38,25.13,20.36,17.71,18.97,21.58,21.19],
        "513300": [7.09,7.16,7.34,6.24,8.54,8.59,9.81,9.34,9.79,9.74,11.06,15.71,9.65,20.34,17.33,14.7,16.58,18.55,18.47],
        "159509": [19.37,17.19,17.14,16.67,19.73,21.25,25.39,24.73,25.18,26.3,34.15,44.25,33.14,46.86,43.71,38.83,38.17,39.58,39.27]
      }
    }
  },
  glossary: [
    { title: "官方净值溢价 vs 动态公允溢价", body: "官方净值（NAV）为 T-2 日事后披露口径；动态公允价值结合最近官方净值、隔夜指数涨跌与 USD/CNY 汇率实时估算，更贴近当下真实溢价水位。" },
    { title: "5 日杀溢价定义", body: "指未来 5 个交易日内任一天同口径动态溢价较当前回落 ≥2.0pp（且当前溢价 >1.0%）。当样本外模型未通过 Brier/ECE 门控时，降级为历史相似区间频率。" },
    { title: "同类切换边界", body: "513100 与 513300 同跟踪纳斯达克100，可按溢价差扣除双边成本（约 0.10%）评估切换；159509 为纳指科技集中权重指数，不可直接平替。" }
  ]
};
