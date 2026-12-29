# 交接文档：平台托管应用「自愈/热更新导致应用层卡死」排查与修复指南

> 适用对象：任何部署在 WorkBuddy 托管平台（`*.app.workbuddy.host`）上、实现了「自愈巡检 + 热更新/进程重启」的 Node 应用（尤其是 auto 类应用）。
> 参考修复：`qqq-vix-monitor` 仓库 commit `9c485da`（`fix(deploy): 平台托管实例禁用进程替换式重启与热更新，防止自愈卡死`）。
> 日期：2026-12-29

---

## 一、现象（先对照是否同款）

- 部署/自愈/热更新执行后，站点突然打不开：所有页面请求挂起 20 秒以上超时（curl 返回 `000`，不是 502/503）。
- 平台层 `/healthz` 仍然返回 `200`，容易误判为“应用没挂”。
- 平台没有自动恢复，必须人工重新上传部署才能恢复。
- 本机发布脚本日志可能显示“部署成功/验活通过”，也可能一直打点直到 120 秒超时。
- 线上 `/api/version` 常显示 `legacy: true`、`commit: null`（平台直接上传部署没有 `RELEASE.json`）。

只要符合以上特征，基本就是本文档描述的问题。

---

## 二、根因（一句话 + 链路）

**一句话：在平台托管沙箱里，“旧进程退出、子进程接管端口”的重启方式必然把应用打死，而且不会自愈。**

典型代码链路：

1. 定时巡检脚本（如 `watch-live-deploy.js`）发现线上版本与本地 `HEAD` 不一致 → 调发布脚本（如 `deploy-live.js` / `release.js`）。
2. 线上 `POST /api/admin/deploy` 受理后触发重启流程：
   - 旧进程关闭 HTTP 监听（`server.close()`）；
   - `spawn(process.execPath, [新版本入口], { detached: true, stdio: ['ignore','inherit','inherit','ipc'] })` 拉起新进程；
   - 旧进程在容器内探测 `127.0.0.1:PORT` 的 `/api/health` + `/api/version`，连续通过后判定成功；
   - `detachChild(child)` 后 `setTimeout(() => process.exit(0), 250)`。
3. **平台按容器主进程生命周期管理实例**：平台启动并跟踪的主进程就是最初那个 `node server.js`。它一退出，平台判定应用结束并回收/停止沙箱容器；`detached: true` 只能脱离进程组，逃不出容器级回收，新进程随之消失，端口无人监听。
4. 平台网关仍保留该应用的转发记录，请求被挂起直到客户端超时（所以是超时不是 502）；`/healthz` 200 来自平台边缘层，不代表应用存活。
5. 旧进程退出码是 `0`，平台视为“正常结束”，**不会自动重启**，因此一直卡死到人工重新部署。
6. 验活只从容器内部访问 loopback，看不到平台在容器外回收容器，**必然误报成功**；随后发布脚本轮询也访问不到网关，只能空转超时。

附带缺陷（同样建议修）：

- 新进程 `stdio` 继承旧进程管道，旧进程退出后管道关闭，新进程继续写日志可能触发 `EPIPE`。
- 启动握手用的环境标记（如 `__CONFIG_BOOT_CHECK=1`）残留到新进程整个生命周期，导致其跳过正常启动收尾逻辑（如 `config.commitBootSuccess`）。
- 巡检脚本若把平台部署必然出现的 `legacy: true` 当成“版本漂移”，会每 5 分钟触发一次补推，反复打死站点。

---

## 三、修复原则（不要做的事 / 要做的事）

**不要做：**

- 不要把“父进程退出、子进程接管”的热重启修修补补后继续用于平台托管实例。任何 `process.exit()` 让主进程退出，都可能被平台回收。
- 不要试图靠“容器内 127.0.0.1 验活成功”判断线上可用。
- 不要让定时自愈脚本对平台域名触发部署/重启。

**要做：**

- 在平台托管实例上**彻底禁用进程替换式重启与热更新**：`/api/admin/deploy`、`/api/admin/deploy/rollback`、`/api/restart` 返回 409 并说明原因；配置保存需要重启时不自动重启，只保存并提示“需平台重新部署生效”。
- 本机 `deploy-live.js` 等热更新脚本遇到 `*.app.workbuddy.host` 目标直接拒绝。
- 自愈巡检脚本遇到平台域名直接 `skip_platform`，不要只看 `legacy` 字段。
- 平台托管实例的发布方式统一为：**平台重新上传部署**（目录同步 → 平台 deploy）。
- 本地开发环境可保留热更新能力，不受影响。

> 为什么不做同进程模块热替换？改动面大、模块缓存/SQLite 连接/定时器/闭包状态难清理，风险远高于收益；平台重新部署已经足够稳定。

---

## 四、落地改造清单（按你项目里的实际文件名调整）

### 1. 运行时识别“平台托管实例”

平台部署时在代码根写一个标记文件（参考 `BUILD_INFO.json`）：

```json
{
  "source": "platform-upload",
  "commit": "<git head>",
  "branch": "main",
  "builtAt": "<ISO 时间>",
  "platformManaged": true
}
```

运行时读取该标记，并保留兜底识别（代码根为 `/workspace` 且平台注入了 `PORT`）：

```js
function isPlatformManaged(info) {
  if (info && info.platformManaged) return true;
  return !!(info && info.legacy && info.codeRoot === '/workspace' && process.env.PORT);
}
```

部署准备脚本（本机 skill / 打包脚本）在同步发布目录时自动写入 `platformManaged: true`。

### 2. 服务端接口加守卫

- `POST /api/admin/deploy`、`POST /api/admin/deploy/rollback`：`platformManaged` 时返回 `409`：
  `平台托管实例不支持热更新进程重启（父进程退出会被平台回收导致应用层卡死），请通过平台重新部署`
- `POST /api/restart`：`platformManaged` 时返回 `409`，同上提示。
- `POST /api/config`（或设置保存接口）：保存后若 `needsRestart`，平台托管下**不要**调度重启，返回：
  - `restarting: false`、`autoRestart: false`
  - `restartSkipped: 'platform-managed'`
  - `restartNote: '平台托管实例不支持进程内重启，配置已保存，请通过平台重新部署使其生效'`
- 重启调度入口（如 `scheduleRestart` / `restartSelf`）加兜底守卫：非部署类重启在平台托管下直接忽略并打警告日志，防止漏改的入口把站点打死。

### 3. 本机脚本加拒绝/跳过

- `deploy-live.js`：解析目标 URL，若 `hostname.endsWith('.app.workbuddy.host')`，直接报错退出（说明改用平台重新部署）。
- `watch-live-deploy.js`：入口先判断目标是否为平台域名，是则打印 `skip_platform` 并正常退出；即使带 `--heal-legacy` 也不补推。
- 顺带检查自愈脚本的漂移判定：平台部署形态（`legacy: true` 或 `commit` 为空）不是漂移，必须跳过；非 legacy 站点才比较 `commit === HEAD`。

### 4. 平台部署标记写入

在平台部署准备脚本（例如本机 `deploy.sh prepare`）写 `BUILD_INFO.json` 时加上 `"platformManaged": true`，确保线上运行时代码能识别自己。

---

## 五、自测与验收（另一个 agent 必须跑完）

1. **语法/静态检查**：所有改动文件 `node --check` 通过；项目自带的架构检查、部署核心单测全通过（参考：`lint-arch.js` OK，`test-deploy-core.js` 21/21）。
2. **巡检脚本**：`node scripts/watch-live-deploy.js --dry-run --once` 输出平台跳过（`skip_platform` / `skip_legacy`），退出码 0。
3. **热更新脚本**：`node scripts/deploy-live.js --check` 对平台域名被拒绝并给出明确提示。
4. **本地模拟平台实例**：临时写入 `BUILD_INFO.json`（`platformManaged: true`），用临时 `PORT` + 临时 `APP_DATA_DIR/APP_CONFIG_DIR` 启动服务，验证：
   - `/api/version` 带 `platformManaged: true`（或等价字段）；
   - `POST /api/restart` 返回 409；
   - `POST /api/admin/deploy` 返回 409；
   - 配置保存需要重启时不返回 `restarting: true`，而是 `restartSkipped: 'platform-managed'`。
5. **本地开发环境回归**：不带平台标记启动，确认 `/api/restart` 与热更新仍可用（不要误伤本地能力）。
6. **平台重新部署**：提交并推送后，通过平台重新部署上线，验证：
   - 五个/全部页面返回 200；
   - `/api/version` 的 commit 与 `HEAD` 一致（若项目做了 `BUILD_INFO` 版本展示）；
   - `POST /api/restart` 线上返回 409；
   - 本机自愈守护再巡检只跳过，不会触发任何部署请求。

---

## 六、常见误区

| 误区 | 事实 |
| --- | --- |
| `/healthz` 200 说明应用活着 | 那是平台边缘层健康检查，容器内应用死了它照样 200 |
| 超时是网络抖动，重试就好 | 容器已被回收，不重新部署永远不恢复 |
| `detached: true` 子进程能活下来 | 只能脱离进程组，逃不出容器级回收 |
| 容器内 `127.0.0.1` 验活通过就算部署成功 | 验活看不到平台回收主进程的动作，必然误报 |
| 把自愈脚本的 legacy 判断修了就行 | 手动 `/api/restart`、设置保存自动重启、手动 `deploy-live` 共用同一机制，必须全部禁掉 |
| 退出码 0 平台会重新拉起 | 正常结束通常不会自动重启，所以会一直卡死 |

---

## 七、参考提交

- 仓库：`qqq-vix-monitor`
- 提交：`9c485da` — `fix(deploy): 平台托管实例禁用进程替换式重启与热更新，防止自愈卡死`
- 需求记录：`docs/REQ-2026-12-29-自愈热更新卡死根因与平台重启禁用.md`
- 变更拆解：`openspec/changes/disable-platform-self-restart/`
- 关键改动文件：`lib/deploy/runtime-info.js`、`server.js`、`server/routes/deploy-api.js`、`server/routes/ops-api.js`、`scripts/deploy-live.js`、`scripts/watch-live-deploy.js`
