# Proposal: 精简 README、同步 AGENTS 架构、DeepSeek 开箱/未配即关闭与企业微信通道

- Change ID: `ai-llm-downgrade-wecom-docs`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

1. **零配置即关闭 LLM（0 Token），填 DeepSeek Key 即打通**：遵循用户要求——不引入冗余开关，不配置渠道/密钥即等同关闭 LLM（全程零 Token 确定性规则引擎）；同时把 DeepSeek API 作为开箱默认通道，用户填入 `AI_API_KEY` 即可一键打通并通过「测试 DeepSeek」验证连通。
2. **企业微信作为首选 IM 通道**：新增 `WECOM_WEBHOOK_URL`、企微 Markdown 富文本与 3800B 安全截断、企微 HTTP 200 `errcode !== 0` 错误校验，以及「测试企微推送」一键验证。
3. **精简 `README.md` 与同步 `AGENTS.md`**：将 456 行冗长 README 瘦身至 ~150 行高信噪比结构，并将本次 AI-Native（统一数据事实层、26 策略、零 Token 哨兵、DeepSeek/企微、33 组件）架构调整完整同步至 `AGENTS.md` 与组件规范。

## 2. 设计决策

1. **极简配置规则**：`configured = !!(apiKey || (isLocalOllama && rawModel))`。留空即关闭（0 请求 0 Token）；填了 `AI_API_KEY` 但留空 `AI_BASE_URL`/`AI_MODEL` 自动落到 DeepSeek (`https://api.deepseek.com/v1` + `deepseek-chat`)；兼容 `deepseek-reasoner` 及任意 OpenAI 接口。
2. **一键连通验证**：新增 `POST /api/ai/llm/test`（`max_tokens: 16` 极简探活）与 `POST /api/ai/notify/test`（企业微信测试卡片），并在 `SiteAiDrawer` 顶部操作条直接暴露按钮与内联反馈。
3. **企业微信优先、旧通道兼容**：`WECOM_WEBHOOK_URL` 优先于 `NOTIFY_WEBHOOK_URL`，解析企微 JSON 严格检查 `errcode === 0`。

## 3. 放弃的方案与理由

- **方案 B：单独新增布尔开关 `AI_LLM_ENABLED=false`**
  - 放弃理由：用户明确指出“不配置渠道/模型相当于关闭就行了”，额外布尔开关会增加配置心智负担；以密钥/渠道是否配置作为唯一判据更符合零配置直觉。
- **方案 C：对接企业微信自建应用（CorpID + Secret + access_token）**
  - 放弃理由：运维与白名单配置过重；群机器人 Webhook 粘贴一个 URL 即可 10 秒跑通。

## 4. 风险与回滚

- **风险**：已配置 `NOTIFY_WEBHOOK_URL` 的旧环境需保持兼容；`deepseek-reasoner` 不支持 `temperature`/`tools` 需分支规避。
- **缓解**：双键兼容 + `isReasoner` 参数保护 + 完整离线单测验证；单 commit 提交，可随时 `git revert`。
