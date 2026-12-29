---
name: qqq-live-deploy
description: 将 QQQ/VIX 监控站当前 main 分支部署到线上 https://qqq-luoyu.app.workbuddy.host 并验证版本。用户要求部署、发布、热更新或同步线上最新版本时使用；只需在项目根目录运行一条部署命令。
---

# QQQ 监控站一键部署

## 执行命令

在项目根目录依次执行：

```bash
git pull --rebase
node scripts/deploy-live.js
```

需要先确认当前分支为 `main`、工作区干净且已 push 到远端。脚本会自动打包当前 commit、上传、触发热更新重启并核对线上版本；失败时服务端自动回滚上一版本。

只做预检（上传校验，不切换版本）：

```bash
node scripts/deploy-live.js --check
```

## 令牌与安全约束

- 部署令牌 `DEPLOY_TOKEN` 由脚本自动从项目环境变量或本机 `.env` 读取，**不要索要、打印、写入回复/文档/仓库**，也不要使用 `--token` 参数。
- 若提示缺少 `DEPLOY_TOKEN`：请用户在站点右上角「设置 → 数据备份 → 热更新部署令牌」重新输入保存，或在部署环境中配置环境变量 `DEPLOY_TOKEN`。
- 不要在命令行附加 `--skip-git-check`，不要 force push，不要跳过 hooks。

## 成功判据

命令输出 `[release] 部署成功 releaseId=... version=... pid=...` 且退出码为 0。随后核对线上版本：

```bash
git rev-parse HEAD
curl -s "https://qqq-luoyu.app.workbuddy.host/api/version?sharecode=4YNRSKESKE"
```

期望 `/api/version` 返回 `ok:true`、`legacy:false`，且 `commit` 与本地 `git rev-parse HEAD` 一致。

## 发布后冒烟

```bash
curl -s "https://qqq-luoyu.app.workbuddy.host/api/health?sharecode=4YNRSKESKE"
curl -s "https://qqq-luoyu.app.workbuddy.host/api/etf/analog?code=513300&mode=daily&window=30&horizon=5&sharecode=4YNRSKESKE"
```

期望：`/api/health` 返回 `ok:true`；`/api/etf/analog` 的 `asOf` 为最新已收盘 A 股交易日、`stale:false`、当前价与行情一致。打开 `https://qqq-luoyu.app.workbuddy.host/etf?theme=default&sharecode=4YNRSKESKE` 确认页面无 console/page error、无横向溢出、相似 K 线显示最新收盘价。

## 失败处理

- 退出码 2 或输出 `phase=rolled_back`：新版本启动/探活失败，服务端已自动回滚上一版本；把输出中的 `phase` 与 `error` 回报给用户，不要反复重试或手工改线上文件。
- 输出 `401`：本机令牌与线上不一致；请用户在线上设置面板覆盖保存同一个令牌，不要尝试读取明文。
- 输出 `503`：线上未启用部署接口，请用户先确认线上已保存 `DEPLOY_TOKEN`。
- 输出 `404` 且提示路径令牌不支持：线上是旧代码，需要用户先在托管平台用最新 `main` 部署一次完成自举。
