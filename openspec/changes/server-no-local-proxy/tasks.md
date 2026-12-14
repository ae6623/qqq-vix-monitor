# 任务清单：服务端不使用本机默认代理

- [x] `server.js`：去 Windows 默认代理；`curlGet` 短错误 + 代理失败回退直连；简化 `fetchYahoo`/`fetchFred` 双重尝试
- [x] `lib/liquidity.js`：去默认代理；`curlExec`/`buildCurlArgs`/回退逻辑；`fetchFred`/`fetchYahooChart` 传 `PROXY || undefined`
- [x] `lib/vol-data.js`：去默认代理；短错误 + 回退；`fetchSpark`/`fetchChart` 改单次调用
- [x] `lib/fear-greed.js`：去掉 `[undefined, PROXY]` 循环
- [x] `lib/cta.js`：注释与调用改为「代理可选」
- [x] `openspec/specs/data-and-cache/spec.md`：删除「FRED 必须走本机代理」，新增「代理可选，默认直连」「错误短消息」
- [x] `README.md`：环境变量表 `HTTPS_PROXY` 默认改为空（直连）
- [x] `docs/REQ-2026-12-14-服务端禁用本机默认代理.md`
- [x] 本地重启服务，`/api/etf` 冒烟：无 `-x 127.0.0.1:7897`、无整条 curl 命令
- [x] 浏览器 1440×900 / 390×844：无横向溢出、0 console error
- [x] commit + push main
