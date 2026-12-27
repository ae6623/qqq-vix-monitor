# 部署接口网关路径令牌兼容

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-27-部署接口网关路径令牌兼容.md`

## 为什么做

本机部署 Skill 需要自动读取设置面板保存的 `DEPLOY_TOKEN` 并部署到 WorkBuddy 分享网关下的线上站点。网关会剥离 `Authorization` 与自定义请求头，现有部署接口只从请求头取令牌，导致预检/上传/部署全部 401，无法完成线上自更新。数据库备份已有路径令牌先例，部署接口应提供同类兼容方式。

## 设计决策

- 新增共享 `lib/deploy/path-token.js`，统一路径重写与解析规则，服务端与 `scripts/release.js` 复用，避免路由前缀规则重复实现。
- 路径格式：`/api/admin/t/<urlencoded token>/<artifacts|deploy|deploy/status|deploy/rollback>`；后端解析后规范化为原 `/api/admin/*` 路径，复用现有处理逻辑。
- 鉴权优先级：路径令牌 > `Authorization: Bearer` > `X-Deploy-Token` > `X-Agent-Token`；比较仍收敛为 SHA-256 + `timingSafeEqual`。
- `scripts/release.js` 增加布尔参数 `--path-token`（环境变量 `DEPLOY_PATH_TOKEN=1`），令牌仍来自 `DEPLOY_TOKEN`/`--token`，开启后仅将其编码进路径并省略 `Authorization` 头。
- 本机 Skill 位于 `~/.qoder-cn/skills/qqq-live-deploy/`，不进入仓库；运行时调用 `lib/config.js#getConfig('DEPLOY_TOKEN')` 自动读取设置面板令牌，仅通过子进程环境变量传给发布脚本。

## 放弃的方案

- **让用户手动复制令牌并传给 Skill / 命令行**：违背用户“自动读取设置面板 token、不暴露 token”的要求，且令牌会进入 shell 历史或日志。
- **把令牌放查询串 `?token=`**：分享网关与访问日志更容易记录完整 URL；路径令牌与既有 DB 备份方案一致，风险面相同且可复用规则。
- **改用 Cookie 鉴权**：需要设置 SameSite/Secure Cookie 与额外登录流，影响面大，无法解决脚本调用场景。
- **平台网关加白名单放行 Authorization**：不受本仓库控制，且线上当前已运行旧版本，无法作为仓库内可落地方案。
- **只靠 `--token` 直连部署接口**：本地可用，但网关线上仍 401，无法满足实际部署目标。

## 风险与缓解

- 路径中的令牌可能进入网关访问日志：不记录到本仓库日志/审计；设置面板保持 `writeOnly` 不可回显；文档与示例只用占位符；可随时在设置面板覆盖轮换。
- 线上当前运行旧版本不含路径令牌路由：需在合并推送后由平台触发一次部署完成自举，之后 Skill 可全自动热更新。
- 路径令牌解析需防畸形编码：解码失败按空令牌处理并返回 401；不在路径拼接外使用输入。

## 回滚

若路径令牌方案异常，可回滚到上一 commit（或 `deploy/rollback`），部署接口仍兼容原有请求头鉴权，不影响本地直连部署。
