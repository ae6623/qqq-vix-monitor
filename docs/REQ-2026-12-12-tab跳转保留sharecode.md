# 需求记录：顶部 tab 跳转保留 sharecode 参数

- 日期：2026-12-12
- 项目：美股波动率与 M5+ 策略监控看板
- 状态：已实现

## 一、用户原始诉求

> 点击tab，浏览器会丢掉/?sharecode=OAILIT5XPP参数，不要丢失

## 二、问题根因

线上站点通过 `https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP` 分享访问，认证/分享参数只挂在首页 URL 的查询串上。三页顶部导航的链接写死为 `/`、`/m5`、`/liquidity`，点击后浏览器按新 URL 导航，`location.search` 被整体丢弃，携带 sharecode 的分享入口在第二次跳转后失效。

## 三、解决方案

新增共享脚本 `public/nav.js`，三页在各自业务脚本之前引入。加载时读取 `location.search`，把它拼到 `.top-nav a[href^="/"]` 的 href 上：

```js
const qs = location.search;
if (!qs) return;
document.querySelectorAll('.top-nav a[href^="/"]').forEach((a) => {
  const url = new URL(a.getAttribute('href'), location.origin);
  url.search = qs;
  a.setAttribute('href', url.pathname + url.search);
});
```

无查询参数时不做任何改动；不动业务 API（相对路径请求自带同源上下文）。

## 四、验收结果

- 访问 `/liquidity?sharecode=OAILIT5XPP`，三个 tab 的 href 分别为 `/?sharecode=…`、`/m5?sharecode=…`、`/liquidity?sharecode=…`。
- 点击「波动率」后地址栏保留 `?sharecode=OAILIT5XPP`，页面正常加载。
- 无参数访问时 tab href 与改动前一致；console error = 0。
