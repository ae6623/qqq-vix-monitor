# Proposal: 机构新闻点击就地展开与空内容过滤（`institutional-news-inline-read`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

用户希望在「机构」Tab 中点击新闻行直接就地阅读中文内容而不跳出网站，同时过滤掉只有标题没有正文内容的空壳新闻，把位置让给有实质内容的新闻。

## 设计决策

1. **服务端硬过滤空内容**：`contentEn` 少于 35 字符或与标题重复的条目直接跳过，优先提取 `<content:encoded>` 或 `<description>`（最长 600 字符）进行英译中。
2. **手风琴就地展开交互**：取消整行 `<a>` 跳转，改为点击行展开详情面板阅读完整中文正文，仅在详情面板底部保留一个「查看英文原文 ↗」次要链接。

## 放弃的方案

- **放弃服务端爬取每条新闻的目标网页 HTML**：CNBC/Yahoo/TechCrunch 正文页存在强付费墙或 Cloudflare 防护，直接读取 RSS `<content:encoded>` + `<description>` 并过滤空内容更稳定、零反爬风险。

## 风险与回滚

- **风险**：严格过滤空内容后，单个金融 RSS 源可能条数偏少。
  - 缓解：扩充免费高质量金融 RSS（增加 CNBC Tech / MarketWatch Top Stories），确保金融+AI 合计稳定满 20 条。
- **回滚**：还原 `lib/institutional.js`、`public/institutional.js`、`public/institutional.css` 即可。
