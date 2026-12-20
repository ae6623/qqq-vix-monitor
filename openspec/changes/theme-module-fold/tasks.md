# 任务：五风格主题页模块编号折叠适配

- [x] `public/site-config.js` 为 `PACKS.v1..v5` 增加 `fold.host/skip` 配置
- [x] `public/site-module-fold.js` 支持 pack 配置宿主、主题标题去重、`aria-label` 标题回退与 `etfPeersModule` 编号前缀
- [x] `public/etf-peers.js` 增加 `setEtfPeersPrefix` 与签名前缀联动
- [x] `public/etf-peers.css` 补齐 `html[data-pack]` 节点头 token 与 V1 外边距
- [x] 5 个主题 HTML 引入 `/site-module-fold.js` 并给各 section 标注 `data-fold-title/sub`
- [x] 最小浏览器验证（5 主题页桌面 1440×900 + 手机 390×844、旧页冒烟）与截图检查
- [x] 更新 REQ / specs / README / AGENTS，提交并 push
