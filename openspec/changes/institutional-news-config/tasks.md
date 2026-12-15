# 机构新闻扩容与配置面板 tasks

- [x] 扩充 `NEWS_FEEDS`，移除 VentureBeat，支持 Atom 解析与每源限流
- [x] 金融/AI 各 18 条共 36 条，译文持久上限 800，更新页面与 nav 文案
- [x] 新增 `lib/config.js`、`.env.example`、`.gitignore` 规则、本地 `.env`
- [x] `lib/liquidity.js` / `lib/buybacks.js` / `lib/translate.js` 改动态配置
- [x] `server.js` 增加 `/api/config` GET（脱敏 + reveal）与 POST（DB + .env + 内存）
- [x] `public/nav.js` 全站设置按钮 + 模态面板（脱敏/显示/修改/保存）+ 样式
- [x] 本地验收：接口新闻数、面板脱敏与修改保存、DB/.env 落盘
