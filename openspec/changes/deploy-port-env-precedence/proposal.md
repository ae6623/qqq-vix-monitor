# 部署端口被 .env 覆盖导致启动失败

## Why
平台注入 `PORT=3000` 探活，但 `config.getConfig('PORT')` 优先返回 `.env` 中的 `PORT=8787`，服务监听错误端口，部署失败、旧链接 502。

## What Changes
- `server.js` 中 `PORT` / `HOST` 改为 `process.env` 优先，其次 `config.getConfig()`，最后默认值。

## Impact
- 本地无 `PORT` 环境变量时行为不变（仍读 .env / 默认 8787）。
- 云端部署跟随平台注入端口，探活恢复。

## Acceptance
- 本地 `PORT=8795` 启动监听 8795。
- 部署成功，七页 200，中文 20/20。
