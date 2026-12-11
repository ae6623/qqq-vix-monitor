# OpenSpec

本目录管理「需求变更」与「长期规范」两层文档。

## 目录结构

```
openspec/
├── changes/            # 一次性变更提案（做完可归档）
│   └── <change-id>/
│       ├── proposal.md  # 为什么做 / 设计决策 / 放弃的方案 / 风险 / 回滚
│       └── tasks.md     # 可勾选任务清单
└── specs/              # 沉淀后的长期规范（跨变更有效）
    └── <domain>/
        └── spec.md
```

## changes 与 specs 的区别

| | changes | specs |
|---|---|---|
| 生命周期 | 一次变更，做完归档 | 长期有效，持续更新 |
| 回答 | 「这次改什么、为什么」 | 「这个领域必须遵守什么」 |
| 写法 | 提案 + 任务 | 规则 + 禁止项 + 验收方式 |

**判断标准**：同一条规则被验证 ≥ 2 次，就该从 changes 沉淀到 specs。

## 已有变更

| change-id | 主题 | 状态 |
|---|---|---|
| [`perf-and-persistence`](./changes/perf-and-persistence/proposal.md) | 加载性能与数据持久化（首屏 20s→0.83s、SQLite 存储、三层缓存、限流） | 已实现 |
| [`ui-layout-polish`](./changes/ui-layout-polish/proposal.md) | 布局与交互优化（区块重排、对比条紧凑化、情绪 tooltip 评级着色、卡片重排） | 已实现 |
| [`signal-light-cards`](./changes/signal-light-cards/proposal.md) | 收盘核对清单卡片增强（徽章 + 大值 + 明细、明晚均线、观测日期） | 已实现 |
| [`seed-data-fallback`](./changes/seed-data-fallback/proposal.md) | 种子数据兜底（`data/seed/` 只读基线，首次部署不联网也有真实数据） | 已实现 |
| [`brand-logo`](./changes/brand-logo/proposal.md) | 顶栏落雨 Logo + 金色圆点（本地化图标、按字形墨迹中心对齐） | 已实现 |
| [`fng-ua-fix`](./changes/fng-ua-fix/proposal.md) | 情绪指数请求补浏览器 UA，解除 CNN 418 反爬 | 已实现 |
| [`live-blink-refresh`](./changes/live-blink-refresh/proposal.md) | Live 监控灯闪烁 + M5 页 30 分钟刷新强制拉 QQQ 最新价 | 已实现 |

## 已有规范

| domain | 主题 |
|---|---|
| [`data-and-cache`](./specs/data-and-cache/spec.md) | 数据分层、TTL 登记、缓存规则、限流 |
| [`ui-layout`](./specs/ui-layout/spec.md) | 区块顺序、卡片顺序、情绪评级口径、图表悬停、响应式断点 |

## 新增一个变更

```bash
mkdir -p openspec/changes/<change-id>
# 写 proposal.md
# 写 tasks.md
```

**proposal.md 模板**

```markdown
# 变更提案：<标题>

## 元信息
- 变更 ID：
- 日期：
- 影响范围：
- 需求来源：docs/REQ-....md

## 一、背景
（现在是什么样，为什么不够好）

## 二、目标
| 目标 | 验收标准 |

**非目标：**（明确不做什么）

## 三、设计决策
### 决策 N：<一句话结论>
- 放弃的方案 + 理由
- 选定方案 + 理由

## 四、变更清单
| 文件 | 类型 | 说明 |

## 五、风险
| 风险 | 等级 | 缓解 |

## 六、回滚
```

## 完成一个变更

1. `tasks.md` 全部勾选
2. proposal 状态改为「已实现」
3. 有长期约束的，写入对应 `specs/<domain>/spec.md`
4. 更新本文件「已有变更」表
