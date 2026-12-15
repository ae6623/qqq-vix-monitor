# Release 1.2.0（含 DB/配置全套文件）

- 状态：已实现
- 需求文档：`docs/REQ-2026-12-15-Release1.2.0.md`
- 涉及文件：`package.json`、`public/nav.js`、`README.md`、`AGENTS.md`、`docs/RELEASE-1.2.0.md`、`docs/README.md`、`docs/REQ-2026-12-15-Release1.2.0.md`

## 为什么做

仓库已从 Release 1.1 的两页扩展到 11 个模块，需要发布 1.2.0；用户要求发布包包含 DB 与配置全套文件，减少部署后重新配置/等待抓取。

## 设计决策

- 版本以 `1.2.0` 为准，页脚 `APP_VERSION`、`package.json`、README、RELEASE 文档同步。
- 公开 GitHub Release 的完整包采用脱敏配置（真实密钥置空），DB 经 `wal_checkpoint(TRUNCATE)` 后打包全部运行时数据；另附 `.env.example`。
- 含真实密钥的本机完整包放在仓库外目录，不进入 git / Release。
- 公开资产同时提供 tar.gz 与 zip，并附 `SHASUMS256.txt`。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 公开原始 `.env` 与配置历史 | 公开仓库 Release 资产人人可下载，会泄露 FRED/Treasury/百度翻译密钥 |
| 只发源码包不含 DB | 不满足用户「含 DB/配置的全套文件」要求 |
| 把真实完整包提交进 git | 违反 `.gitignore` 与密钥不落库原则 |
| 直接复制 `.db` 不带 WAL checkpoint | WAL 页引用依赖路径，换机器可能丢数据/得到空库 |

## 风险

- 脱敏完整包里的 DB 是某一时点真实数据快照，首次启动联网后会自动刷新；缺失密钥的数据源在设置面板补填前会显示未获取。
- 本机完整包含真实密钥，需妥善保管，不可上传或提交。

## 回滚

删除 tag 与 GitHub Release `v1.2.0`，revert 版本号与文档提交即可；本机完整包可独立删除。
