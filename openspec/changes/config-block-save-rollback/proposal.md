# 配置分块整体保存 + 自动备份与重启回滚

- 状态：已实现

## 为什么做

设置面板逐项保存会在修改同一分组多个键时反复触发重启；新配置写入后若新进程启动失败，旧进程已退出导致服务不可用，且没有可回滚的上次成功配置。用户要求按块整体保存，保存时自动备份，重启失败自动回滚，并长期保留 2 份成功配置（上次成功 + 本次成功）。

## 方案

- 前端设置面板按分组（`SCHEMA` 的 `group`）渲染为配置块，提供「编辑本组 / 保存本组 / 取消」；整组一次性 POST `/api/config`，敏感项在进入编辑时批量 `?reveal=KEY` 填充明文。
- 后端 `lib/config.js`：
  - 新增 `saveConfigBatch(updates)`：整组校验 → 对比当前有效值取变化键 → 写 `pending.json`（保存前 `before` 快照：DB 值、`.env` 原文、进程环境）→ 原子写 `.env` + SQLite + 内存；无需重启的保存成功后立即轮换历史；需重启则由服务端响应后自动重启并在新进程 ready 后轮换。
  - 快照目录 `data/config-history/`：`pending.json`、`prev-success.json`、`current-success.json`、`restart-state.json`；值未变化不轮换，保证一直保留最近两份不同的成功配置。
  - 提供 `applySnapshot` / `rollbackPending` / `preparePendingRestart` / `commitBootSuccess` / `rollbackBooted` / `configStatus`。
- 后端 `server.js`：
  - 重启改为父子 IPC 握手监督：旧进程先关闭监听再 spawn 子进程（`stdio` 带 `ipc`），子进程 `listen` 成功才发 `ready`；旧进程收到 ready 后提交历史并退出。
  - 子进程超时/退出/监听失败时：还原 `before` 快照 → spawn 回滚子进程 → ready 后写 `rolled-back` 状态；回滚子进程也失败则旧进程重新 `listen` 兜底。
  - 新增 `GET /api/restart/status`；`GET /api/config` 增加 `status`（不含明文）。
  - `/api/config` 支持 `{ group, updates }`，自动重启需重启项；`/api/restart` 手动按钮走同一监督流程。
- 前端保存需重启块后轮询 `/api/health` 新 `pid` + `/api/restart/status`，自动刷新；若发生回滚，刷新后自动打开设置面板红色提示回滚原因，并显示「上次成功 / 本次成功」时间。

## 放弃的方案

- **放弃在浏览器端多次逐项保存后批量重启（前端攒改动最后重启）**：只改前端不改后端，保存仍是逐项落盘，中间态一旦进程崩溃/页面关闭就会留下半套配置；且无法做启动失败回滚，必须由服务端在保存时备份并监督重启。
- **放弃旧进程立刻退出、让平台 supervise 拉起来判断失败**：本地 Windows 无守护进程；且平台通常只保证进程退出后重启，不会把新配置启动失败自动切回旧配置，也没有 2 份成功历史。
- **放弃轮询超时后才回滚（无父子握手）**：旧进程已退出后没人能执行回滚；用 IPC ready 握手让旧进程在确认新进程可用前一直担任监督者，失败时由它恢复文件并拉起旧配置。
- **放弃只备份 `.env`**：DB `kv('app-config')` 优先级高于 `.env`，只回滚 `.env` 会导致旧配置被 DB 里的新值覆盖；快照必须同时包含 DB map、`.env` 原文和进程环境。
- **放弃引入 pm2/systemd 等外部进程管理器**：项目约束零依赖、clone 即跑。

## 风险与回滚

- 重启验证期间服务短暂中断（正常约 1s；新端口被占用时最多等 4s 重试后回滚，总中断约 5s）。
- 快照文件包含配置（含密钥明文），落在 `data/config-history/` 运行时目录，与 `.env` 同等敏感级别，已加入 `.gitignore` 不提交；接口 `status` 只返回时间和键名，不返回明文。
- 平台注入的 `PORT`/`HOST` 环境变量仍优先于 DB/`.env`（既有部署约定），此时修改面板端口不会改变实际监听端口。
- 回滚：移除 `pending/prev/current` 快照与握手逻辑可回到单进程重启；数据无破坏性变更。

## 验收

- 分组保存：一次保存「服务运行」块的多个键只触发一次重启，保存后两个值同时生效。
- 校验失败：`PORT=99999` 等非法值返回 400，不写配置、不重启。
- 正常重启：新进程 ready 后 `current-success.json` 为新配置、`prev-success.json` 为旧配置，共 2 份；`restart-state.json` 为 `ok`。
- 失败回滚：把 `PORT` 保存为被占用的端口 → 新进程启动失败 → 自动回滚到旧端口并拉起服务；DB/`.env` 恢复旧值，`current/prev` 两份成功快照不变，`/api/restart/status` 为 `rolled-back`，前端刷新后红字提示。
- 浏览器桌面 1440×900 与移动 390×844：分组编辑/保存/取消可用、无横向溢出、无 console error。
