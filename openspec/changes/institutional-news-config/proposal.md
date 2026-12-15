# 机构新闻扩容与配置集中管理（.env + DB + 设置面板）

- 状态：已实现

## 为什么做

1. 机构页新闻仅聚合 5 个源、固定 20 条，数量偏少。
2. 代码中硬编码了财政部 Buybacks 凭据、FRED API key、百度翻译 APPID/Secret，缺少统一配置与可视化设置入口；要求抽出到 `.env`、示例不含真实密码、面板写入 DB 与 `.env` 且默认脱敏、修改时可看全部内容。

## 方案

- `NEWS_FEEDS` 扩充多源（CNBC Top/Markets/Economy/Tech、Yahoo Finance、MarketWatch Top/Market、WSJ Markets、Federal Reserve、Seeking Alpha、TechCrunch AI、Ars Technica、MIT TR AI、Wired AI、OpenAI News），移除本地被拦截的 VentureBeat；`parseRss` 支持 RSS `<item>` 与 Atom `<entry>`，每源最多取 40 条。
- 金融/AI 各取 18 条共 36 条，持久译文上限 300 → 800，页面文案同步为「36 条」。
- 新增 `lib/config.js`：Schema（含 label/group/secret/hint）、`.env` 解析与写回、DB `kv('app-config')` 合并、脱敏 `maskValue`、动态 `getConfig`。
- 新增 `.env.example`（仅占位符，不含任何真实密钥）；`.gitignore` 忽略 `.env` / `.env.local` 但放行 `.env.example`；本机创建未跟踪 `.env` 承接现有凭据。
- `lib/liquidity.js`、`lib/buybacks.js`、`lib/translate.js` 改为运行时读取 `config.getConfig`。
- `server.js`：`GET /api/config`（默认脱敏；`?reveal=KEY` 返回明文）；`POST /api/config`（`{key, value}` 更新 DB、`.env` 与进程内存）。
- `public/nav.js`：全站顶栏注入设置按钮，弹出配置面板；默认只显示脱敏值，点「显示」或「修改」才拉取明文，保存后刷新列表。

## 放弃的方案

- **放弃把密钥放进提交的 `.env` 或代码默认值**：用户明确「不要把我密码放里面」，示例文件只保留占位符，代码不留默认密钥。
- **放弃只用 localStorage 保存配置**：服务端抓取依赖密钥，必须落 DB + `.env` 才能在服务端生效。
- **放弃一次拉取全部明文配置到前端**：默认列表全部脱敏，点开单项才请求明文，减少泄露面。
- **放弃把 PAGE/PROXY 改动实时生效**：PORT/HOST/代理需重启进程，面板只落盘并提示重启。

## 风险与回滚

- 生产重新部署若不带未跟踪 `.env`，首次需在设置面板填写 FRED / 财政部 / 百度凭据；未配置时对应数据源报错但不影响页面其余模块。
- 写 `.env` 只重写本模块管理的 key，保留注释和未知 key。
- 回滚：还原 lib 与 server/nav 改动并删除 `lib/config.js` 即可。

## 验收

- `/api/institutional` 新闻条数显著增加（目标 36 条，含金融与 AI）。
- 设置面板默认脱敏，点修改显示完整值；保存后 DB `kv` 与 `.env` 同步更新，`/api/config` 返回新值；刷新页面保持。
