# 需求记录：发布 Release 1.2.0（含 DB/配置全套文件）

- 日期：2026-12-15
- 状态：已实现

## 一、用户原始诉求

> 发布 Release 1.2.0 - 含DB/配置的全套文件

补充确认：项目仓库为公开仓库，`.env`、`data/config-history/` 中含真实 FRED / 财政部 / 百度翻译密钥；经询问后用户选择 **「脱敏公开 + 本地完整包（推荐）」**。

## 二、问题根因

- 上一正式版 `v1.1.0` 仅包含波动率总览与 M5+ 两个页面；当前仓库已有 11 个模块、全站设置面板与跨部署配置持久化，但版本仍停留在 `package.json 1.1.0`，页脚仍显示开发迭代号 `v1.16.0`。
- Release 1.1 源码包不含运行时 DB 与配置，部署后需要重新配置密钥与等待数据抓取。
- 公开仓库的 Release 资产无法限制下载，若原样打包 `.env` / `data/config-history` 会泄露真实密钥。

## 三、解决方案

- 版本统一为 `1.2.0`：`package.json`、`public/nav.js` 的 `APP_VERSION`（`v1.2.0 · 2026-12-15 · Release 1.2.0（全站 11 模块）`）、README 徽标与 `docs/RELEASE-1.2.0.md`。
- 发布前对 `data/dashboard.db` 执行 `PRAGMA wal_checkpoint(TRUNCATE)`，确保主库包含全部 WAL 数据，不打 `.db-shm/.db-wal` 与日志。
- **公开 Release 资产**（脱敏完整包）：
  - 源码 `qqq-vix-monitor-1.2.0.tar.gz` / `.zip`（`git archive v1.2.0`）；
  - 全包 `qqq-vix-monitor-1.2.0-full.tar.gz` / `.zip`：源码 + `data/dashboard.db`（checkpoint 后，保留全部模块快照/缓存数据）+ `data/state-cache.json`、`data/raw-*.txt`、`data/vol/`、`data/kv/` + `data/config-history/`（脱敏）+ `.env`（密钥置空、保留 PORT/HOST）与 `.env.example` + `data/seed/`；
  - 脱敏范围：`FRED_API_KEY`、`TREASURY_API_CLIENT_ID`、`TREASURY_API_CLIENT_SECRET`、`BAIDU_TRANSLATE_APPID`、`BAIDU_TRANSLATE_SECRET` 在 `.env`、`data/config-history/*.json` 与 DB `app-config` 中一律置空；打包后对全部文本文件扫描确认真实密钥零命中；
  - 附 `SHASUMS256.txt`。
- **本机完整包**（含真实 `.env`、`data/config-history/` 与原始 DB，不上传仓库/Release）：保存在仓库外 `G:/ai/qcoder/2026-12-09/release-1.2.0-local/`（zip + tar.gz + sha256），供恢复或私有部署。
- 文档：新增 `docs/RELEASE-1.2.0.md`、更新 `docs/README.md` 发布记录；`README.md`/`AGENTS.md` 更新说明顶部 2026-12-15 行补 Release 1.2.0。

## 四、验收结果

- 打包前 WAL checkpoint 成功，主库大小 3,571,712 bytes、wal 0；`PRAGMA integrity_check` 返回 `ok`；包内不含 `*-wal` / `*-shm` / `*.log`（zip 条目检查 382 项，0 命中）。
- 公开包密钥扫描：发布前全仓扫描发现 `docs/REQ-2026-12-11-全球流动性监控.md` 与 `docs/REQ-2026-12-13-机构新闻翻译线上失效修复.md` 残留真实 FRED / 百度翻译凭据，已替换为 `<FRED_API_KEY>` / `<BAIDU_TRANSLATE_APPID>` / `<BAIDU_TRANSLATE_SECRET>` 占位符（commit `7989130`）；脱敏完整包对 5 个真实密钥值全文件字节扫描零命中。
- 脱敏完整包内容核验：`.env` 密钥置空且保留 `PORT=8787` / `HOST=0.0.0.0` / `HTTPS_PROXY=`；`data/config-history/current-success.json` 的 `values` / `procEnv` / `envRaw` 密钥均置空；DB `kv('app-config')` 为 `{"PORT":"8787","HOST":"0.0.0.0"}`；DB 保留 15 个 kv key 且 `integrity_check=ok`。
- 解压冒烟：脱敏完整包解压后以 `PORT=8791` 启动 `node server.js`，`/api/health` 返回 200 `{"ok":true,...}`，日志显示 vol/fng/db 预热完成。
- 本地完整包已生成到仓库外 `G:/ai/qcoder/2026-12-09/release-1.2.0-local/`（含真实 `.env` / 配置历史 / DB，未入库未上传）。
- 公开资产（`C:/Users/ROG/AppData/Local/Temp/release-build-1.2.0/assets/`）：`qqq-vix-monitor-1.2.0.tar.gz` 5,070,472 bytes、`qqq-vix-monitor-1.2.0.zip` 5,231,984 bytes、`qqq-vix-monitor-1.2.0-full.tar.gz` 6,218,828 bytes、`qqq-vix-monitor-1.2.0-full.zip` 6,377,037 bytes，附 `SHASUMS256.txt`；最终归档 `testzip=None`、tar 成员计数正常，解压冒烟 `/api/health` 返回 200。
- 本机完整包：`qqq-vix-monitor-1.2.0-full-local.zip` 6,377,470 bytes、`qqq-vix-monitor-1.2.0-full-local.tar.gz` 6,218,779 bytes，附 `SHASUMS256.txt`。
- GitHub Release `v1.2.0` 已创建并公开：https://github.com/ae6623/qqq-vix-monitor/releases/tag/v1.2.0；5 个资产均 `uploaded` 且大小与本地一致；`git tag v1.2.0` 指向 `b2b8123`，`main` 已推送。
- 注：旧提交历史中曾提交上述文档密钥，建议在 FRED / 百度翻译控制台轮换这些凭据（本次发布包已无泄露）。
