'use strict';
(function () {

const $ = (id) => document.getElementById(id);

const fmtDate = (d) => {
  if (!d) return '';
  const [, m, day] = d.split('-');
  return `${Number(m)}/${Number(day)}`;
};

function fmtNum(n, d = 2) {
  if (n == null || Number.isNaN(n)) return '--';
  return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function valueStr(row, v) {
  if (v == null) return '--';
  const d = row.digits;
  if (row.unit === 'B') return `$${fmtNum(v, d ?? 1)}B`;
  if (row.unit === '%') return `${fmtNum(v, d ?? 1)}%`;
  if (row.unit === 'bp') return `${v > 0 ? '+' : ''}${fmtNum(v, d ?? 0)}bp`;
  return fmtNum(v, d ?? 2);
}

function fmtValue(row) {
  return valueStr(row, row.latest);
}

function changeText(row) {
  if (row.change == null) return '--';
  const v = row.change;
  const sign = v > 0 ? '+' : '';
  if (row.changeUnit === 'B') return `${v > 0 ? '+' : '-'}$${fmtNum(Math.abs(v), row.changeDigits ?? 1)}B`;
  if (row.changeUnit === 'bp') return `${sign}${fmtNum(v, row.changeDigits ?? 0)}bp`;
  if (row.changeUnit === 'pp') return `${sign}${fmtNum(v, row.changeDigits ?? 1)}pp`;
  if (row.changeUnit === '%') return `${sign}${fmtNum(v, 2)}%`;
  if (row.changeUnit === 'pt') return `${sign}${fmtNum(v, row.changeDigits ?? 2)}pt`;
  return `${sign}${fmtNum(v, 2)}`;
}

const TAG_IMPACT = {
  走阔: 'down', 收窄: 'up',
  抬升: 'down', 回落: 'up',
  释放: 'up', 抽水: 'down',
  扩表: 'up', 缩表: 'down',
  牛平: 'up', 熊陡: 'down',
  美元虹吸增强: 'down', 美元虹吸减弱: 'up',
  日元贬值: 'up', 日元升值: 'down',
};

function fmtChange(row) {
  if (row.change == null) return '<span class="liq-flat">--</span>';
  const tone = row.change > 0 ? 'up' : row.change < 0 ? 'down' : '';
  const impact = row.tag ? TAG_IMPACT[row.tag] : '';
  const tagText = row.tag
    ? `（${row.tag}${impact ? ` · <span class="lg-${impact}">${impact === 'up' ? '利好' : '利空'}</span>` : ''}）`
    : '';
  const extra = tagText || (row.changePct != null ? `（${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%）` : '');
  return `<span class="liq-chg ${tone}">${changeText(row)}${extra}</span>`;
}

/* ---------------- 行点击展开：历史曲线 + 变化解读 ---------------- */

const LIQ_META = {
  walcl: {
    unit: '单位 $B',
    what: '美联储持有的证券总规模，是美元基础货币的总闸门。',
    up: '扩表意味着买入证券、向银行体系注入准备金，流动性增加。',
    down: '缩表意味着到期不续作、回笼准备金，流动性收紧。',
    impact: '持续扩表利多风险资产估值与美债；缩表则抬高实际利率，对高估值成长股和信用债最不友好。',
  },
  tga: {
    unit: '单位 $B',
    what: '美国财政部在美联储的现金账户，相当于财政部的“钱包”。',
    up: 'TGA 上升＝财政部发债把现金从银行体系抽走（抽水）。',
    down: 'TGA 下降＝财政部把钱花出去，现金回流银行体系（释放）。',
    impact: 'TGA 抽水会直接抵消扩表效果、收紧银行准备金；TGA 释放则是隐性宽松，常与风险资产反弹同步。',
  },
  net: {
    unit: '单位 $B',
    what: 'WALCL − TGA − RRP，衡量真正留在银行体系里的“净”流动性。',
    up: '净流动性回升＝银行体系可用资金变多。',
    down: '净流动性下降＝资金被财政或逆回购抽走。',
    impact: '历史上净流动性与标普 500 同向：回升期风险资产顺风、信用利差收窄；持续下降则估值承压，波动率易放大。',
  },
  sofr: {
    unit: '单位 %',
    what: '以国债为抵押的隔夜融资利率，是货币市场资金的“批发价”。',
    up: 'SOFR 上升＝融资成本抬高，回购市场趋紧。',
    down: 'SOFR 下降＝资金面转松，融资更容易。',
    impact: 'SOFR 快速上行往往先于股市波动放大；若持续高于准备金利率，说明银行间资金开始紧张。',
  },
  sofr_effr: {
    unit: '单位 bp',
    what: 'SOFR 相对联邦基金有效利率（EFFR）的溢价。',
    up: '溢价扩大＝非银机构融资更贵、抵押品相对稀缺。',
    down: '溢价收窄回 0 附近＝回购市场恢复正常。',
    impact: '溢价持续走阔是货币市场摩擦的早期信号，极端时会迫使美联储增加流动性工具。',
  },
  sofr_iorb: {
    unit: '单位 bp',
    what: 'SOFR 相对准备金余额利率（IORB）的利差，是准备金是否充足的温度计。',
    up: '利差转正并扩大＝银行间资金紧、准备金接近稀缺。',
    down: '利差在 0 附近或为负＝准备金充裕，资金面平稳。',
    impact: '这是判断“准备金稀缺”最灵敏的指标；持续为正往往预示回购利率跳升，需要关注美联储是否放缓缩表或重启购债。',
  },
  dxy: {
    unit: '指数点',
    what: '美元对一篮子主要货币的汇率指数。',
    up: '美元走强＝全球美元条件收紧。',
    down: '美元走弱＝金融条件放松。',
    impact: '美元走强会压制新兴市场货币、大宗商品与跨国企业盈利；走弱则相反，通常利多非美资产与黄金。',
  },
  wresbal: {
    unit: '单位 $B',
    what: '银行体系存放在美联储的准备金（周均），是回购市场的缓冲垫。',
    up: '准备金回升＝缓冲变厚，货币市场抗冲击能力增强。',
    down: '准备金下降＝缓冲变薄，接近 $2.9T 压力线时回购市场易出事故。',
    impact: '2019 年 9 月回购危机的起点就是准备金跌破当时估算的充足水平；跌破压力线后 SOFR 跳升的概率显著上升。',
  },
  tbills: {
    unit: '单位 $B',
    what: '美联储持有的短期国债（Bills）面值，是 RMP 时期的主要操作工具。',
    up: '增持 Bills＝向市场投放准备金，效果接近准 QE。',
    down: '持有量下降＝到期回笼，准备金减少。',
    impact: 'Bills 增持是“隐性宽松”的直接证据，通常伴随准备金回升；停止增持则意味着流动性投放告一段落。',
  },
  ratio: {
    unit: '单位 %',
    what: '准备金 ÷ 商业银行总资产，衡量准备金相对经济规模的厚度。',
    up: '比率回升＝准备金缓冲相对变厚。',
    down: '比率下降＝缓冲变薄，对流动性冲击更敏感。',
    impact: '市场普遍把约 11% 视为“充足”与“稀缺”的分界；长期低于该位意味着同样的资金波动会引发更大的利率波动。',
  },
  euribor: {
    unit: '单位 %',
    what: '欧元区 3 个月期银行间拆借定盘利率，是欧元短端资金的价格。',
    up: '欧元融资成本上升。',
    down: '欧元区资金面转松。',
    impact: '与美元短端的利差共同决定跨境资金流向；欧元利率抬升往往伴随美元相对走弱。',
  },
  cross3m: {
    unit: '单位 bp',
    what: '美债 3M 收益率 − 欧元区 3M 拆借利率，衡量美元短端相对欧元的利差。',
    up: '利差走阔＝美元虹吸增强，资金更愿意留在美元。',
    down: '利差收窄＝美元虹吸减弱。',
    impact: '利差走阔通常伴随美元走强、全球美元条件收紧；收窄则缓解非美资产的资金压力。',
  },
  convenience: {
    unit: '状态',
    what: '用 SOFR − EFFR 观察美元便利收益，>30bp 视为结构性美元短缺。',
    up: '触发阈值，美元融资出现结构性紧张。',
    down: '未触发，货币市场资金面正常。',
    impact: '触发时美元融资紧张，会放大全球风险资产的波动。',
  },
  buyback_size: {
    unit: '单位 $B',
    what: '财政部对 10–30Y 长端国债的实际买回规模。',
    up: '买回放量，长端需求被托底。',
    down: '缩量或未满额，长端承接转弱。',
    impact: '买回减少意味着长端利率更依赖市场消化，期限溢价易上行。',
  },
  buyback_bucket: {
    unit: '期限桶',
    what: '本轮买回覆盖的期限桶与成交额。',
    up: '集中在长端＝更直接的“买长”。',
    down: '偏短端则对长端帮助有限。',
    impact: '买长卖短若落在长端，压低长端利率、利多成长估值。',
  },
  auction_tail: {
    unit: '单位 bp',
    what: '10Y 拍卖中标利率相对 when-issued 的尾部，负值为 stop-through。',
    up: '尾部走阔＝需求偏弱。',
    down: 'stop-through＝需求偏强。',
    impact: '需求弱会推高长端利率，压制高估值资产。',
  },
  auction_indirect: {
    unit: '单位 %',
    what: '间接投标人（海外 / 被动买盘）在竞争性中标中的占比。',
    up: '海外买盘回归。',
    down: '海外需求走弱。',
    impact: '海外配置强弱影响长端利率与美元，间接传导到成长股。',
  },
  y_1m: {
    unit: '单位 %', what: '1 个月期国债收益率，货币市场对近端政策利率的定价。',
    up: '短端利率上行＝市场押注更紧的政策路径。', down: '短端回落＝降息预期升温。',
    impact: '短端是美元融资成本的锚，快速上行会收紧套息与杠杆资金。',
  },
  y_3m: {
    unit: '单位 %', what: '3 个月期国债收益率，短端资金价格的核心读数。',
    up: '短端利率上行。', down: '短端利率回落。',
    impact: '3M 与 10Y 的利差是衰退观察的经典组合。',
  },
  y_6m: {
    unit: '单位 %', what: '6 个月期国债收益率，承接短端与中端的过渡期限。',
    up: '中短端利率上行。', down: '中短端利率回落。',
    impact: '反映未来半年政策路径的市场定价。',
  },
  y_1y: {
    unit: '单位 %', what: '1 年期国债收益率，接近未来一年的政策利率预期。',
    up: '一年期利率上行。', down: '一年期利率回落。',
    impact: '对降息节奏最敏感，影响成长股的贴现预期。',
  },
  y_2y: {
    unit: '单位 %', what: '2 年期国债收益率，政策路径的核心定价期限。',
    up: '市场预期更紧或降息更慢。', down: '降息预期升温。',
    impact: '2Y 快速上行会抬升实际利率，压制高久期资产。',
  },
  y_5y: {
    unit: '单位 %', what: '5 年期国债收益率，久期与利率风险的中枢。',
    up: '中期利率上行。', down: '中期利率回落。',
    impact: '5Y 是抵押贷款与中期融资的定价基准，影响实体与估值。',
  },
  y_10y: {
    unit: '单位 %', what: '10 年期国债收益率，全球资产定价的锚。',
    up: '长端利率上行。', down: '长端利率回落。',
    impact: '10Y 是全球贴现率基准，快速上行对 QQQ 估值压制最直接。',
  },
  y_30y: {
    unit: '单位 %', what: '30 年期国债收益率，长端期限溢价与财政供给的读数。',
    up: '长端期限溢价抬升。', down: '长端需求改善或期限溢价回落。',
    impact: '30Y 失控会推高全曲线利率，压制风险资产估值。',
  },
  y_2s10s: {
    unit: '单位 bp',
    what: '10Y 与 2Y 收益率之差，曲线形态的核心指标。',
    up: '陡峭化（熊陡或牛陡）。',
    down: '平坦化，转负即倒挂。',
    impact: '倒挂是衰退前兆；牛平（长端下行更快）通常伴随避险与降息预期。',
  },
  y_5s10s: {
    unit: '单位 bp',
    what: '10Y 与 5Y 收益率之差，反映长端期限溢价的边际变化。',
    up: '长端相对抬升。', down: '长端相对下行。',
    impact: '与 2s10s 一起判断曲线是整体平移还是形态变化。',
  },
  tips_10y: {
    unit: '单位 %',
    what: '10 年期 TIPS 实际收益率，剔除通胀后的真实资金成本。',
    up: '实际利率上行。', down: '实际利率回落。',
    impact: '实际利率是成长股估值的分母端锚，对 QQQ 影响最直接。',
  },
  bei_10y: {
    unit: '单位 %',
    what: '10Y 名义收益率 − 10Y TIPS 实际收益率，市场隐含的通胀预期。',
    up: '通胀预期升温。', down: '通胀预期回落。',
    impact: '通胀预期影响加息路径与贴现率，进而影响成长股估值。',
  },
  hy_oas: {
    unit: '单位 bp',
    what: '高收益债相对国债的期权调整利差，信用风险的温度计。',
    up: '信用风险溢价走阔。', down: '信用风险溢价收窄。',
    impact: 'HY 走阔常伴随风险偏好下降，QQQ 回撤风险上升。',
  },
  ccc_oas: {
    unit: '单位 %',
    what: 'CCC 及以下最弱信用主体的 OAS，尾部信用风险前哨。',
    up: '尾部风险抬升。', down: '尾部压力缓解。',
    impact: 'CCC 走阔时 QQQ 的波动通常同步放大。',
  },
  ig_oas: {
    unit: '单位 bp',
    what: '投资级企业债相对国债的利差。',
    up: '优质企业融资成本上升。', down: '投资级利差收敛。',
    impact: '温和走阔对 QQQ 影响有限，快速走阔会压制回购与估值。',
  },
  move: {
    unit: '指数点',
    what: 'ICE BofA MOVE 指数，美债期权隐含波动率。',
    up: '利率波动放大。', down: '利率波动回落。',
    impact: 'MOVE 高企时股债相关性紊乱，QQQ 的波动会同步放大。',
  },
  cds_sovereign5y: {
    unit: '单位 bp',
    what: '美国主权 5Y CDS，主权信用风险的市场定价。',
    up: '主权风险溢价走阔。', down: '主权风险溢价收敛。',
    impact: '影响全球无风险利率与美元流动性，走阔利空风险资产。',
  },
  cds_nvidia: {
    unit: '单位 bp',
    what: '英伟达 5Y CDS 估算：IG OAS 叠加 NVDA 5 日涨跌动量。',
    up: '利差走阔。', down: '利差收窄。',
    impact: 'AI 芯片龙头信用压力上升会压制 QQQ 的 AI 主线估值。',
  },
  cds_google: {
    unit: '单位 bp',
    what: 'Alphabet 5Y CDS 估算：IG OAS 叠加 GOOGL 5 日涨跌动量。',
    up: '利差走阔。', down: '利差收窄。',
    impact: '超大市值科技股信用利差走阔会拖累 QQQ 风险偏好。',
  },
  cds_oracle: {
    unit: '单位 bp',
    what: 'Oracle 5Y 单名 CDS，AI 权重股的信用定价。',
    up: '单名信用恶化。', down: '信用压力缓解。',
    impact: 'AI 权重股信用利差走阔会压制 QQQ 的 AI 主线估值。',
  },
  cds_cdxig: {
    unit: '单位 bp',
    what: 'CDX IG 5Y 投资级指数 CDS。',
    up: '指数端信用转宽。', down: '指数端收敛。',
    impact: '指数信用边际转弱时，QQQ 的风险偏好承压。',
  },
  cds_apollo: {
    unit: '单位 bp',
    what: 'Apollo Slok 篮子利差，机构定制监控口径。',
    up: '篮子利差抬升。', down: '篮子利差回落。',
    impact: '定制篮子仅作单点监控，方向性参考有限。',
  },
  carry_2y: {
    unit: '单位 bp',
    what: '美国 2Y 国债收益率减日本 2Y 国债收益率（同日配对 ×100）。',
    up: '短端利差走阔，套息空间扩大。', down: '短端利差收窄，Carry 空间被压缩。',
    impact: '2Y 利差快速收窄叠日元升值是 Carry Unwind 的典型触发条件，会放大全球风险资产的波动。',
  },
  carry_10y: {
    unit: '单位 bp',
    what: '美国 10Y 国债收益率减日本 10Y 国债收益率（同日配对 ×100）。',
    up: '长端名义利差走阔。', down: '长端名义利差收窄。',
    impact: '10Y 利差决定长端日元套息资产的收益空间，与 2Y 同向时信号更可靠。',
  },
  usdjpy: {
    unit: '单位 日元/美元',
    what: 'USD/JPY 即期汇率，1 美元兑换的日元数量。',
    up: '日元贬值，套息交易的汇率端顺风。', down: '日元升值，套息交易浮亏压力上升。',
    impact: 'USD/JPY 快速下行（日元跳涨）常与 Carry Unwind 同步，利空高估值成长与 QQQ。',
  },
  carry_signal: {
    unit: '',
    what: '2Y 美日利差周变与 USD/JPY 周变的组合状态。',
    up: '', down: '',
    impact: '「警惕拆仓」＝利差收窄叠日元升值，风险偏好易收缩；「顺风套息」＝利差与汇率同向支持 Carry。',
  },
};

/* 按本次变化方向给出对 QQQ 的影响判断 */
const QQQ_IMPACT = {
  walcl: {
    up: '扩表通过压低实际利率与抬升风险偏好利多 QQQ，回撤通常更浅。',
    down: '缩表抬高实际利率，QQQ 这类高久期成长资产估值端承压，回撤易被放大。',
  },
  tga: {
    up: 'TGA 抽水收紧银行准备金，QQQ 短线承压，反弹持续性偏弱。',
    down: 'TGA 释放相当于隐性宽松，QQQ 往往获得估值支撑。',
  },
  net: {
    up: '净流动性回升期，QQQ 历史上多为顺风，反弹弹性更大。',
    down: '净流动性下降时 QQQ 波动放大，追高胜率偏低。',
  },
  sofr: {
    up: '融资成本抬升先打击高估值成长，QQQ 的波动率容易被放大。',
    down: '资金面转松，QQQ 的估值压力随之缓解。',
  },
  sofr_effr: {
    up: '回购摩擦升温、风险偏好受压，QQQ 短线偏弱。',
    down: '回购利差回归常态，对 QQQ 偏中性略多。',
  },
  sofr_iorb: {
    up: '准备金趋紧信号出现，QQQ 对流动性冲击更敏感。',
    down: '准备金充裕，QQQ 面临的流动性尾部风险较低。',
  },
  dxy: {
    up: '美元走强收紧全球金融条件，QQQ 的海外收入与估值同时承压。',
    down: '美元走弱放松金融条件，QQQ 通常受益。',
  },
  wresbal: {
    up: '准备金缓冲变厚，QQQ 面临的流动性冲击风险下降。',
    down: '缓冲变薄，一旦回购异动，QQQ 的回撤会被放大。',
  },
  tbills: {
    up: '增持 Bills 近似隐性宽松，对 QQQ 估值偏多。',
    down: '流动性投放停摆，QQQ 少了一层支撑。',
  },
  ratio: {
    up: '准备金厚度回升，QQQ 的系统性流动性风险偏低。',
    down: '准备金相对变薄，QQQ 对资金面波动更脆弱。',
  },
  euribor: {
    up: '欧元利率上行、美元相对走弱时，全球资金条件边际放松，QQQ 偏多。',
    down: '欧元利率回落、美元利差扩大时，美元虹吸增强，QQQ 估值承压。',
  },
  cross3m: {
    up: '美元短端利差走阔、美元走强，QQQ 的海外收入与估值同时承压。',
    down: '利差收窄、美元压力缓解，QQQ 通常受益。',
  },
  convenience: {
    up: '美元融资结构性紧张，QQQ 的波动与回撤风险显著放大。',
    down: '融资面正常，对 QQQ 影响中性。',
  },
  buyback_size: {
    up: '长端买回托底利率，QQQ 的贴现率压力缓解。',
    down: '买回缩量、长端利率更依赖市场，QQQ 估值承压。',
  },
  buyback_bucket: {
    up: '买回集中在长端，压低长端利率，利多 QQQ 估值。',
    down: '买回偏短端，对长端利率帮助有限，对 QQQ 影响中性。',
  },
  auction_tail: {
    up: '需求偏弱、长端利率上行，QQQ 估值端承压。',
    down: '需求偏强、长端利率稳定，对 QQQ 估值偏多。',
  },
  auction_indirect: {
    up: '海外买盘回归、长端需求改善，对 QQQ 偏多。',
    down: '海外需求走弱、长端利率易上行，压制 QQQ。',
  },
  y_1m: {
    up: '短端利率上行收紧融资，QQQ 短线承压。',
    down: '短端回落改善资金面，QQQ 估值压力缓解。',
  },
  y_3m: {
    up: '短端资金变贵，QQQ 的杠杆与回购成本上升。',
    down: '短端资金转松，对 QQQ 偏多。',
  },
  y_6m: {
    up: '中短端利率上行，QQQ 的贴现预期转弱。',
    down: '中短端回落，QQQ 估值获得支撑。',
  },
  y_1y: {
    up: '降息预期降温，QQQ 的估值弹性受限。',
    down: '降息预期升温，QQQ 通常受益。',
  },
  y_2y: {
    up: '政策路径转紧，QQQ 的高久期估值承压。',
    down: '降息预期升温，QQQ 估值压力缓解。',
  },
  y_5y: {
    up: '中期利率上行，QQQ 的贴现率抬升。',
    down: '中期利率回落，QQQ 估值获得支撑。',
  },
  y_10y: {
    up: '10Y 上行直接抬高全球贴现率，QQQ 估值压制最明显。',
    down: '10Y 回落利好成长股估值，QQQ 弹性增强。',
  },
  y_30y: {
    up: '长端期限溢价失控会推高全曲线利率，QQQ 承压。',
    down: '长端需求改善，QQQ 的估值环境转好。',
  },
  y_2s10s: {
    up: '曲线陡峭化若由长端驱动，QQQ 估值承压；牛陡则偏多。',
    down: '牛平通常伴随避险与降息预期，QQQ 短期承压但中期受益于宽松。',
  },
  y_5s10s: {
    up: '长端相对抬升，QQQ 的贴现率压力增加。',
    down: '长端相对下行，对 QQQ 估值偏多。',
  },
  tips_10y: {
    up: '实际利率上行是 QQQ 最直接的估值利空。',
    down: '实际利率回落，QQQ 的估值分母改善。',
  },
  bei_10y: {
    up: '通胀预期升温可能推迟降息，QQQ 估值承压。',
    down: '通胀预期回落，降息空间打开，利多 QQQ。',
  },
  hy_oas: {
    up: '信用利差走阔、风险偏好下降，QQQ 回撤风险上升。',
    down: '信用压力缓解，QQQ 的风险偏好改善。',
  },
  ccc_oas: {
    up: '尾部信用恶化，QQQ 的波动通常同步放大。',
    down: '尾部压力缓解，对 QQQ 偏多。',
  },
  ig_oas: {
    up: '投资级利差快速走阔会压制估值与回购，QQQ 承压；温和走阔影响有限。',
    down: '投资级信用收敛，QQQ 的融资环境改善。',
  },
  move: {
    up: '利率波动抬升，QQQ 的波动同步放大。',
    down: '利率波动回落，QQQ 的交易环境更稳定。',
  },
  cds_sovereign5y: {
    up: '主权信用溢价走阔，全球无风险利率与美元流动性承压，利空 QQQ。',
    down: '主权信用溢价收敛，对 QQQ 偏多。',
  },
  cds_nvidia: {
    up: 'AI 芯片龙头信用压力上升，QQQ 的 AI 主线估值承压。',
    down: 'AI 芯片龙头信用压力缓解，QQQ 的 AI 主线情绪改善。',
  },
  cds_google: {
    up: '超大市值科技股信用利差走阔，QQQ 风险偏好承压。',
    down: '超大市值科技股信用利差收敛，对 QQQ 偏多。',
  },
  cds_oracle: {
    up: 'AI 权重股信用利差走阔，QQQ 的 AI 主线估值承压。',
    down: '单名信用压力缓解，QQQ 的 AI 主线情绪改善。',
  },
  cds_cdxig: {
    up: '指数端信用转宽，QQQ 的风险偏好承压。',
    down: '指数端信用收敛，对 QQQ 偏多。',
  },
  cds_apollo: {
    up: '篮子利差抬升，但口径不透明，仅作参考。',
    down: '篮子利差回落，仅作参考。',
  },
  carry_2y: {
    up: '短端利差走阔，套息空间扩大，QQQ 的流动性环境偏顺。',
    down: '短端利差收窄，Carry 空间压缩，若叠日元升值则 QQQ 承压。',
  },
  carry_10y: {
    up: '长端利差走阔，日元套息资产收益空间扩大，对 QQQ 偏中性略多。',
    down: '长端利差收窄，套息吸引力下降，QQQ 的海外资金流承压。',
  },
  usdjpy: {
    up: '日元贬值、套息顺风，QQQ 的风险偏好偏强。',
    down: '日元升值、套息平仓压力上升，QQQ 的高估值成长承压。',
  },
};

let snapshot = null;
let selectedKey = null;
let rangeMonths = 12;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('liqOverlayQQQ') !== '0'; } catch { /* 隐私模式忽略，保持默认开 */ }

function rowHead(row) {
  const sub = row.formula ? `<div class="liq-sub">${row.formula}</div>` : '';
  return `<td class="liq-name"><span class="liq-caret">▸</span>${row.name}${sub}<div class="liq-code">${row.code}</div></td>`;
}

function rowAttrs(row) {
  const cols = row.cols || 4;
  return `class="liq-row${row.key === selectedKey ? ' selected' : ''}" data-key="${row.key}" data-cols="${cols}"`;
}

function rowHtml(row) {
  return `<tr ${rowAttrs(row)}>
    ${rowHead(row)}
    <td><span class="liq-val">${fmtValue(row)}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span></td>
    <td><span class="liq-val prev">${row.prev == null ? '--' : fmtValue({ ...row, latest: row.prev })}</span> <span class="liq-date">(${fmtDate(row.prevDate)})</span></td>
    <td>${fmtChange(row)}</td>
  </tr>`;
}

function valueCell(row, field) {
  if (row.text) {
    const t = field === 'latest' ? row.latestText : row.prevText;
    return `<span class="liq-text">${t || '--'}</span>`;
  }
  const v = field === 'latest' ? row.latest : row.prev;
  if (v == null) return '<span class="liq-flat">--</span>';
  const str = valueStr(row, v);
  if (field === 'latest') {
    const tone = row.unit === 'bp' && v !== 0 ? (v > 0 ? 'up' : 'down') : '';
    return `<span class="liq-val${tone ? ' ' + tone : ''}">${str}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span>`;
  }
  return `<span class="liq-val prev">${str}</span> <span class="liq-date">(${fmtDate(row.prevDate)})</span>`;
}

/* showNote：第四列显示含义/备注而不是变化（跨境、财政两块沿用） */
function simpleRow(row, { showNote = false } = {}) {
  const last = showNote && row.note ? `<span class="liq-note">${row.note}</span>` : fmtChange(row);
  return `<tr ${rowAttrs(row)}>
    ${rowHead(row)}
    <td>${valueCell(row, 'latest')}</td>
    <td>${valueCell(row, 'prev')}</td>
    <td>${last}</td>
  </tr>`;
}

/* CDS 子表：5 列，末列放状态 */
function cdsRow(row) {
  return `<tr ${rowAttrs(row)}>
    ${rowHead(row)}
    <td>${valueCell(row, 'latest')}</td>
    <td>${valueCell(row, 'prev')}</td>
    <td>${fmtChange(row)}</td>
    <td><span class="liq-note">${row.cell5 == null ? '待接入' : row.cell5}</span></td>
  </tr>`;
}

function renderSimple(id, rows, opts) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = rows.length
    ? rows.map((r) => simpleRow(r, opts)).join('')
    : '<tr><td colspan="4" class="liq-loading">暂无数据</td></tr>';
}

function renderCds(id, rows) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = rows.length
    ? rows.map(cdsRow).join('')
    : '<tr><td colspan="5" class="liq-loading">暂无数据</td></tr>';
}

function renderCross(rows) { renderSimple('crossTable', rows, { showNote: true }); }
function renderFiscal(rows) { renderSimple('fiscalTable', rows, { showNote: true }); }
function renderCurve(rows) { renderSimple('curveTable', rows); }
function renderCredit(rows) { renderSimple('creditTable', rows); }
function renderSovereign(rows) { renderCds('sovereignTable', rows); }
function renderCorpCds(rows) { renderCds('corpCdsTable', rows); }

const CARRY_SIGNAL_HINT = {
  警惕拆仓: '利差收窄 + 日元升值',
  顺风套息: '利差走阔 + 日元贬值',
  中性震荡: '利差与汇率方向不一致',
};

function carryRow(row) {
  if (row.key !== 'carry_signal') return simpleRow(row);
  const tone = row.latestText === '顺风套息' ? 'up' : row.latestText === '警惕拆仓' ? 'down' : '';
  const hint = CARRY_SIGNAL_HINT[row.latestText] || '--';
  return `<tr ${rowAttrs(row)}>
    ${rowHead(row)}
    <td><span class="liq-chg ${tone}">${row.latestText || '--'}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span></td>
    <td><span class="liq-text prev">${row.prevText || '--'}</span></td>
    <td><span class="liq-note">${hint}</span></td>
  </tr>`;
}

function renderCarry(rows) {
  const el = $('carryTable');
  if (!el) return;
  el.innerHTML = rows.length
    ? rows.map(carryRow).join('')
    : '<tr><td colspan="4" class="liq-loading">暂无数据</td></tr>';
}

function renderTicker(s) {
  const el = $('liqTicker');
  if (!el) return;
  const item = (label, row, digits, unit) => {
    if (!row || row.latest == null) return '';
    const chg = row.change;
    const tone = chg == null ? '' : (chg > 0 ? 'tkr-up' : chg < 0 ? 'tkr-down' : '');
    const v = row.unit === 'B' ? `$${fmtNum(row.latest, 1)}B` : row.unit === '%' ? `${fmtNum(row.latest, digits)}%` : fmtNum(row.latest, digits);
    return `<span class="tkr-item">${label} <b>${v}</b> <span class="tkr-chg ${tone}">${chg == null ? '--' : (chg > 0 ? '+' : '') + fmtNum(chg, unit === 'bp' ? 0 : 2) + (row.changeUnit || '')}</span></span>`;
  };
  const find = (k) => s.rows.find((r) => r.key === k);
  const parts = [
    item('净流动性', find('net'), 1, 'B'),
    item('DXY', find('dxy'), 2, ''),
    item('准备金', find('wresbal'), 1, 'B'),
    item('SOFR', find('sofr'), 2, '%'),
  ].filter(Boolean);
  el.innerHTML = parts.join('');
}

function renderRating(r) {
  const el = $('liqRating');
  if (!el) return;
  const stars = r?.stars || 0;
  const gold = '★'.repeat(stars);
  const gray = '☆'.repeat(5 - stars);
  el.innerHTML = `<span class="stars"><b>${gold}</b>${gray}</span><span class="liq-rating-cn">${r?.cn || '--'}</span>`;
}

function renderLens(lens) {
  const ansEl = $('lensAnswer');
  const layersEl = $('lensLayers');
  const noteEl = $('lensNote');
  if (!ansEl || !layersEl || !noteEl) return;
  if (!lens) {
    ansEl.innerHTML = '<span class="lens-answer-tag">--</span>';
    layersEl.innerHTML = '<div class="liq-loading">暂无判定数据</div>';
    noteEl.textContent = '';
    return;
  }
  ansEl.innerHTML = `<span class="lens-answer-tag ${lens.tone || ''}">${lens.answer}</span>${lens.asOf ? `<span class="lens-answer-asof">数据截至 ${fmtDate(lens.asOf)}</span>` : ''}`;
  layersEl.innerHTML = (lens.layers || []).map((l) => `<div class="lens-layer">
    <div class="lens-layer-top"><span class="lens-layer-title">${l.title}</span><span class="lens-chip ${l.tone || ''}">${l.status}</span></div>
    <div class="lens-layer-text">${l.text}</div>
  </div>`).join('');
  noteEl.textContent = lens.note || '';
}

/* -------- 图表 -------- */

function axisNum(v) {
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString('zh-CN');
  if (a >= 100) return Number(v).toFixed(1);
  return Number(v).toFixed(2);
}

function chartWidth() {
  const host = document.querySelector('main.wrap') || document.querySelector('main');
  return Math.max(640, Math.round((host && host.clientWidth) || 0 || 640));
}

function chartGeom(row, host) {
  const hist = (row.hist || []).filter((p) => p && p.d != null && Number.isFinite(p.v));
  if (hist.length < 2) return null;
  const last = Date.parse(hist[hist.length - 1].d + 'T00:00:00Z');
  const from = rangeMonths ? last - rangeMonths * 30.44 * 86400000 : -Infinity;
  let basePts = hist.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= from);
  if (basePts.length < 2) basePts = hist.slice(-2);

  const CZ = window.ChartZoom;
  const baseKey = `liq:${row.key}:${rangeMonths}:${hist.length}:${basePts[0].d}:${basePts[basePts.length - 1].d}`;
  const st = CZ ? CZ.state(host) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ && host) CZ.ensureBase(host, baseKey);
  const xView = CZ ? CZ.view(basePts.length, st, 6) : { vs: 0, ve: basePts.length - 1, span: basePts.length, zoom: 1 };
  const pts = basePts.slice(xView.vs, xView.ve + 1);
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(st.yZoom) || 1)) : 1;

  const baseT0 = Date.parse(basePts[0].d + 'T00:00:00Z');
  const baseT1 = Date.parse(basePts[basePts.length - 1].d + 'T00:00:00Z');
  const W = chartWidth(), L = 64, T = 14, B = 28;
  const H = Math.round(T + B + Math.max(60, 220 - T - B) * yZoom);
  const t0 = Date.parse(pts[0].d + 'T00:00:00Z');
  const t1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');
  const visStartD = pts[0].d, visEndD = pts[pts.length - 1].d;

  // 右轴叠加：QQQ 与对应个股都用「基准窗口首日归一化」的累计涨跌（%），随横轴缩放裁到可见窗口
  const qSrc = overlayQQQ && snapshot && Array.isArray(snapshot.qqq) ? snapshot.qqq : null;
  const qPrevClose = new Map();
  if (qSrc) {
    let prev = null;
    for (const p of qSrc) {
      if (p && p.d != null && Number.isFinite(p.v)) {
        qPrevClose.set(p.d, prev);
        prev = p.v;
      }
    }
  }
  const qIn = qSrc
    ? qSrc.filter((p) => {
        const t = Date.parse(p.d + 'T00:00:00Z');
        return Number.isFinite(p.v) && t >= baseT0 && t <= baseT1;
      })
    : null;
  const hasQ = !!(qIn && qIn.length >= 2);

  const stSrc = row.stockKey && snapshot && snapshot.stocks ? snapshot.stocks[row.stockKey] : null;
  const stAll = stSrc && Array.isArray(stSrc.hist) ? stSrc.hist : null;
  const stPrevClose = new Map();
  if (stAll) {
    let prev = null;
    for (const p of stAll) {
      if (p && p.d != null && Number.isFinite(p.v)) {
        stPrevClose.set(p.d, prev);
        prev = p.v;
      }
    }
  }
  const stIn = stAll
    ? stAll.filter((p) => {
        const t = Date.parse(p.d + 'T00:00:00Z');
        return Number.isFinite(p.v) && t >= baseT0 && t <= baseT1;
      })
    : null;
  const hasS = !!(stIn && stIn.length >= 2);
  const R = (hasQ || hasS) ? 64 : 18;

  let min = Math.min(...pts.map((p) => p.v));
  let max = Math.max(...pts.map((p) => p.v));
  if (max === min) { max += 1; min -= 1; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);

  const clipDates = (list) => {
    let a = list.findIndex((p) => p.d >= visStartD);
    if (a < 0) a = Math.max(0, list.length - 1);
    else if (a > 0) a -= 1;
    let b = list.length - 1;
    for (let k = list.length - 1; k >= 0; k--) {
      if (list[k].d <= visEndD) { b = k; break; }
    }
    if (b < list.length - 1) b += 1;
    return list.slice(a, b + 1);
  };

  const cumVals = [];
  let qqq = null;
  if (hasQ) {
    const base = qIn[0].v;
    const qpts = qIn.map((p) => {
      const prev = qPrevClose.get(p.d);
      const pct = Number.isFinite(prev) && prev ? (p.v / prev - 1) * 100 : 0;
      const cum = base ? (p.v / base - 1) * 100 : 0;
      return { d: p.d, close: p.v, pct, cum };
    });
    const qVis = clipDates(qpts);
    const qStrict = qpts.filter((p) => p.d >= visStartD && p.d <= visEndD);
    const qRange = qStrict.length ? qStrict : qVis;
    cumVals.push(...qRange.map((p) => p.cum));
    qqq = { pts: qVis };
  }
  let stock = null;
  if (hasS) {
    const base = stIn[0].v;
    const spts = stIn.map((p) => {
      const prev = stPrevClose.get(p.d);
      const pct = Number.isFinite(prev) && prev ? (p.v / prev - 1) * 100 : 0;
      const cum = base ? (p.v / base - 1) * 100 : 0;
      return { d: p.d, close: p.v, pct, cum };
    });
    const sVis = clipDates(spts);
    const sStrict = spts.filter((p) => p.d >= visStartD && p.d <= visEndD);
    const sRange = sStrict.length ? sStrict : sVis;
    cumVals.push(...sRange.map((p) => p.cum));
    stock = { label: stSrc.label || row.stockKey.toUpperCase(), pts: sVis };
  }
  let axis = null;
  if (cumVals.length) {
    let cmin = Math.min(...cumVals);
    let cmax = Math.max(...cumVals);
    if (cmax === cmin) { cmax += 0.5; cmin -= 0.5; }
    const cpad = (cmax - cmin) * 0.08;
    cmin -= cpad; cmax += cpad;
    const CUMY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
    for (const p of (qqq ? qqq.pts : [])) {
      p.x = X(Date.parse(p.d + 'T00:00:00Z'));
      p.cy = CUMY(p.cum);
    }
    if (stock) {
      for (const p of stock.pts) {
        p.x = X(Date.parse(p.d + 'T00:00:00Z'));
        p.cy = CUMY(p.cum);
      }
    }
    axis = { cmin, cmax, CUMY };
  }
  return { pts, W, H, L, R, T, B, t0, t1, min, max, X, Y, qqq, stock, axis, total: basePts.length };
}

function chartSvg(row, host, geomArg) {
  const g = geomArg || chartGeom(row, host);
  if (!g) return '<div class="liq-chart-empty">暂无足够历史数据</div>';
  const { pts, W, H, L, R, T, B, t0, t1, min, max, X, Y, qqq, stock, axis } = g;

  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${X(t1).toFixed(1)},${H - B} L${X(t0).toFixed(1)},${H - B} Z`;
  const grids = [max, (max + min) / 2, min].map((v) => {
    const y = Y(v).toFixed(1);
    return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
      <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${axisNum(v)}</text>`;
  }).join('');
  const qcLine = qqq
    ? qqq.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.cy.toFixed(1)}`).join(' ')
    : '';
  const stockLine = stock
    ? stock.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.cy.toFixed(1)}`).join(' ')
    : '';
  const cTicks = axis
    ? [axis.cmax, (axis.cmax + axis.cmin) / 2, axis.cmin].map((v) => {
        const y = (axis.CUMY(v) + 3.5).toFixed(1);
        return `<text x="${W - 3}" y="${y}" text-anchor="end" class="liq-chart-cytick${stock ? ' mixed' : ''}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`;
      }).join('')
    : '';
  const legendParts = [`<span><i></i>${row.name}</span>`];
  if (qqq) legendParts.push('<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>');
  if (stock) legendParts.push(`<span><i class="stock"></i>${stock.label} 股价累计涨跌（右轴）</span>`);
  const legend = (qqq || stock)
    ? `<div class="liq-chart-legend">${legendParts.join('')}</div>`
    : '';
  const xl = pts[0].d.slice(0, 7), xr = pts[pts.length - 1].d.slice(0, 7);
  const lp = pts[pts.length - 1];
  const tone = row.change == null ? '#38bdf8' : (row.change > 0 ? '#f87171' : '#34d399');
  const CZ = window.ChartZoom;
  const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
  return `${toolbarHtml}<div class="liq-chart-box">
  ${legend}
  <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${row.name} 历史曲线">
    <defs><linearGradient id="lg-${row.key}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity=".22"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </linearGradient></defs>
    ${grids}
    <path d="${area}" fill="url(#lg-${row.key})"/>
    ${qcLine ? `<path d="${qcLine}" class="liq-chart-qqq-cum"/>` : ''}
    ${stockLine ? `<path d="${stockLine}" class="liq-chart-stock"/>` : ''}
    <path d="${line}" class="liq-chart-line"/>
    <circle cx="${X(t1).toFixed(1)}" cy="${Y(lp.v).toFixed(1)}" r="3.5" fill="${tone}"/>
    <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${xl}</text>
    <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${xr}</text>
    <text x="${W - R}" y="${Math.max(14, Y(lp.v) - 9).toFixed(1)}" text-anchor="end" class="liq-chart-last">${axisNum(lp.v)}</text>
    ${cTicks}
    <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
    <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
  </svg>
  <div class="chart-tip"></div>
</div>`;
}

/* 悬浮/拖动读数：与其他页图表同一套十字线 + 浮层 */
function attachChartHover(box, row, host, geomArg) {
  const svg = box.querySelector('svg');
  const hit = box.querySelector('.liq-hit');
  const guide = box.querySelector('.liq-chart-guide');
  const tip = box.querySelector('.chart-tip');
  const g = geomArg || chartGeom(row, host);
  if (!svg || !hit || !guide || !tip || !g) return;

  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  const xs = g.pts.map((p) => g.X(Date.parse(p.d + 'T00:00:00Z')));
  const qxs = g.qqq ? g.qqq.pts.map((p) => p.x) : [];
  const sxs = g.stock ? g.stock.pts.map((p) => p.x) : [];
  let tipW = 150;
  let lastKey = '';
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;

  const render = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = (pendingX - rect.left) * (g.W / rect.width);
    let lo = 0, hi = xs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < mx) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;

    const p = g.pts[i];
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');

    // QQQ 叠加点：按同一像素位置取最近日期
    let qp = null;
    if (qxs.length) {
      let qlo = 0, qhi = qxs.length - 1;
      while (qlo < qhi) {
        const mid = (qlo + qhi) >> 1;
        if (qxs[mid] < mx) qlo = mid + 1;
        else qhi = mid;
      }
      if (qlo > 0 && Math.abs(qxs[qlo - 1] - mx) < Math.abs(qxs[qlo] - mx)) qlo--;
      qp = g.qqq.pts[qlo];
    }

    // 个股叠加点：同样按像素位置取最近日期
    let sp = null;
    if (sxs.length) {
      let slo = 0, shi = sxs.length - 1;
      while (slo < shi) {
        const mid = (slo + shi) >> 1;
        if (sxs[mid] < mx) slo = mid + 1;
        else shi = mid;
      }
      if (slo > 0 && Math.abs(sxs[slo - 1] - mx) < Math.abs(sxs[slo] - mx)) slo--;
      sp = g.stock.pts[slo];
    }

    const key = p.d + '|' + p.v + '|' + (qp ? qp.d : '') + '|' + (sp ? sp.d : '');
    if (key !== lastKey) {
      lastKey = key;
      const prev = i > 0 ? g.pts[i - 1] : null;
      let extra = '';
      if (prev && Number.isFinite(prev.v)) {
        const diff = p.v - prev.v;
        const col = diff >= 0 ? '#f87171' : '#34d399';
        const unit = row.unit === '%' ? 'pp' : row.unit;
        extra = `<span style="color:${col};margin-left:6px">${diff >= 0 ? '+' : '−'}${fmtNum(Math.abs(diff), 2)}${unit}</span>`;
      }
      let qHtml = '';
      if (qp) {
        const qcol = qp.pct >= 0 ? '#f87171' : '#34d399';
        qHtml = `<div class="tt-row"><span class="tt-dot" style="background:#f5b942"></span>QQQ：${fmtNum(qp.close, 2)} <span style="color:${qcol};margin-left:6px">${qp.pct >= 0 ? '+' : ''}${qp.pct.toFixed(2)}%（当日）</span><span style="color:#f87171;margin-left:8px">${qp.cum >= 0 ? '+' : ''}${qp.cum.toFixed(1)}%（累计）</span></div>`;
      }
      let sHtml = '';
      if (sp) {
        const scol = sp.pct >= 0 ? '#f87171' : '#34d399';
        sHtml = `<div class="tt-row"><span class="tt-dot" style="background:#ffffff"></span>${g.stock.label}：${fmtNum(sp.close, 2)} <span style="color:${scol};margin-left:6px">${sp.pct >= 0 ? '+' : ''}${sp.pct.toFixed(2)}%（当日）</span><span style="color:#e2e8f0;margin-left:8px">${sp.cum >= 0 ? '+' : ''}${sp.cum.toFixed(1)}%（累计）</span></div>`;
      }
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${row.name}：${valueStr(row, p.v)}${extra}</div>${qHtml}${sHtml}`;
      tipW = tip.offsetWidth || 150;
    }
    tip.classList.add('show');

    const leftPx = (sx / g.W) * rect.width;
    tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
    tip.style.top = Math.max(34, Math.min(rect.height - 8, pendingY - rect.top - 8)) + 'px';
  };

  const schedule = (clientX, clientY) => {
    pendingX = clientX;
    pendingY = clientY;
    if (rafId) return;
    rafId = requestAnimationFrame(render);
  };

  const hide = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    guide.setAttribute('opacity', '0');
    tip.classList.remove('show');
  };

  hit.addEventListener('mousemove', (ev) => schedule(ev.clientX, ev.clientY), { passive: true });
  hit.addEventListener('mouseleave', hide);

  let touchStart = null;
  hit.addEventListener('touchstart', (ev) => {
    const t = ev.touches[0];
    if (!t) return;
    touchStart = { x: t.clientX, y: t.clientY };
    refreshRect();
    schedule(t.clientX, t.clientY);
  }, { passive: true });
  hit.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    if (!t || !touchStart) return;
    const dx = Math.abs(t.clientX - touchStart.x);
    const dy = Math.abs(t.clientY - touchStart.y);
    if (dx > dy && dx > 6) ev.preventDefault();
    schedule(t.clientX, t.clientY);
  }, { passive: false });
  hit.addEventListener('touchend', () => { touchStart = null; hide(); }, { passive: true });
  hit.addEventListener('touchcancel', () => { touchStart = null; hide(); }, { passive: true });
}

function qqqImpact(row) {
  const q = QQQ_IMPACT[row.key];
  if (!q) return '--';
  if (row.change == null) return '变化数据缺失，暂不下方向判断。';
  if (row.change > 0) return q.up;
  if (row.change < 0) return q.down;
  return '与上周持平，对 QQQ 的方向性影响有限。';
}

function detailHtml(row) {
  const meta = LIQ_META[row.key] || {};
  const cols = row.cols || 4;
  const hasHist = Array.isArray(row.hist) && row.hist.length >= 2;
  const isText = !!row.text;
  const latestStr = isText ? (row.latestText || '--') : fmtValue(row);
  const dateStr = row.latestDate ? `（${fmtDate(row.latestDate)}）` : '';
  const tone = row.change == null ? '' : (row.change > 0 ? 'up' : row.change < 0 ? 'down' : '');
  const dir = isText ? ''
    : row.change == null ? '本次变化数据缺失。'
    : row.change > 0 ? (meta.up || '')
    : row.change < 0 ? (meta.down || '')
    : '与上周基本持平。';
  const ranges = hasHist
    ? [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
      .map(([r, label]) => `<button type="button" data-r="${r}" class="${rangeMonths === r ? 'on' : ''}">${label}</button>`).join('')
    : '';
  const chart = hasHist
    ? '<div class="liq-detail-chart" data-liq-chart-host></div>'
    : '<div class="liq-chart-empty">该指标暂无免维护的公开日度序列，暂以 ❓ 占位，等后续接入稳定数据源再补。</div>';
  const noteP = row.note ? `<p><b>数据口径</b>${row.note}</p>` : '';
  return `<tr class="liq-detail-row"><td colspan="${cols}">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${row.name} · ${hasHist ? '历史曲线' : '指标说明'}</div>
          <div class="liq-detail-sub">${meta.unit || ''}${meta.unit ? ' · ' : ''}数据源 ${row.code}</div>
        </div>
        ${ranges ? `<div class="liq-range">${ranges}</div>` : ''}
      </div>
      ${chart}
      <div class="liq-insight">
        <div class="liq-insight-now">本次变化：最新 <b>${latestStr}</b>${dateStr}${isText ? '' : `，较上周 <span class="liq-chg ${tone}">${changeText(row)}</span>`}。${dir}</div>
        <p><b>指标含义</b>${meta.what || '--'}</p>
        <p><b>会导致什么</b>${meta.impact || '--'}</p>
        ${noteP}
        <p class="liq-qqq"><b>对 QQQ 的影响</b>${qqqImpact(row)}</p>
      </div>
    </div>
  </td></tr>`;
}

function allRows(s) {
  return [].concat(
    s.rows || [], s.cross || [], s.fiscal || [],
    s.curve || [], s.sovereign || [], s.credit || [], s.corpCds || [], s.carry || []
  );
}

function insertDetail() {
  document.querySelectorAll('tbody:not(#fedTable) > tr.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const row = allRows(snapshot).find((r) => r.key === selectedKey);
  if (!row) return;
  const tr = document.querySelector(`tbody:not(#fedTable) > tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  tr.insertAdjacentHTML('afterend', detailHtml(row));
  const host = tr.nextElementSibling?.querySelector('[data-liq-chart-host]');
  if (host) renderChartInto(host, row);
}

function renderChartInto(host, row) {
  const CZ = window.ChartZoom;
  const g = chartGeom(row, host);
  host._liqTotal = g ? g.total : 0;
  host.innerHTML = chartSvg(row, host, g);
  const box = host.querySelector('.liq-chart-box');
  if (box) attachChartHover(box, row, host, g);
  if (CZ) {
    CZ.bind(host, {
      svgSelector: 'svg.liq-chart',
      hitSelector: '.liq-hit',
      getTotal: () => host._liqTotal || 0,
      minPoints: 6,
      onChange: () => renderChartInto(host, row),
    });
  }
}

function selectRow(key) {
  selectedKey = selectedKey === key ? null : key;
  document.querySelectorAll('tbody:not(#fedTable) > tr.liq-row').forEach((tr) => {
    tr.classList.toggle('selected', tr.dataset.key === selectedKey);
  });
  insertDetail();
}

function render(s) {
  snapshot = s;
  if (s.rows) {
    renderCross(s.cross || []);
    renderFiscal(s.fiscal || []);
    renderCurve(s.curve || []);
    renderSovereign(s.sovereign || []);
    renderCredit(s.credit || []);
    renderCorpCds(s.corpCds || []);
    renderCarry(s.carry || []);
    $('coreTable').innerHTML = s.core.map(rowHtml).join('');
    $('reserveTable').innerHTML = s.reserve.map(rowHtml).join('');
    renderTicker(s);
    renderRating(s.rating);
    renderLens(s.lens);
    if (selectedKey && !allRows(s).some((r) => r.key === selectedKey)) selectedKey = null;
    insertDetail();
  }
  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
    : 'FRED 快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/liquidity' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    render(s);
  } catch (e) {
    $('livePill').classList.add('stale');
    $('liveText').textContent = '连接失败';
    $('asof').textContent = String(e.message || e);
  }
}

document.addEventListener('click', (e) => {
  const rb = e.target.closest('.liq-range button[data-r]');
  if (rb) {
    rangeMonths = Number(rb.dataset.r);
    insertDetail();
    return;
  }
  const tr = e.target.closest('tr.liq-row');
  if (tr && !tr.closest('#fedTable')) selectRow(tr.dataset.key);
});

$('refreshBtn').addEventListener('click', () => {
  $('refreshBtn').classList.add('spin');
  load(true).finally(() => $('refreshBtn').classList.remove('spin'));
});

const qqqToggleEl = $('qqqToggle');
function syncQqqToggle() {
  if (qqqToggleEl) qqqToggleEl.setAttribute('aria-pressed', overlayQQQ ? 'true' : 'false');
}
syncQqqToggle();
qqqToggleEl?.addEventListener('click', () => {
  overlayQQQ = !overlayQQQ;
  try { localStorage.setItem('liqOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);

})();
