# M43 自主规划 · 技术设计

## 职责与边界

按目标、原文、员工能力和逐条选用的复盘规则安排本机 Pi 摘录。用户审核计划后可单步或连续执行。输出是带原文行号的待验收稿，计划不自行对外发布。

## 入口与依赖

[PlanningPanel.tsx](../../frontend/modules/employees/views/PlanningPanel.tsx) 接收 M44 数字汇总或 M45 网页摘录。通过 M46 的 `activeRules` 核对选用规则，通过 [brief.ts](../../shared/domain/platform/brief.ts) 提取候选句，步骤及重试由 M47 展示。

## 数据与接口

[planning.ts](../../frontend/modules/employees/application/planning.ts) 将 `Draft` 转为 `Plan`。每个 `Step` 记录负责人、前置步骤、尝试次数和证据。`plan` 分配可用员工并冻结快照，`execute` 消费授权，`supplement` 追加材料，`delivery` 仅交付已完成的计划。

## 关键流程与设计取舍

分拣完成后各分支按依赖推进。先排除超过 600 字或没有实质内容的句子，再限制候选数，避免无效句挤掉补料。常规摘录未命中时可扩大匹配一次。缺料保留独立分支，补充后重新授权。`verify` 按原行逐条检查字面引用，全部通过才汇编。

## 异常与验证

执行前后核对员工、存档和规则版本，失效则丢弃该步结果。[m43.test.mjs](../../tests/m43.test.mjs) 验证长句补料、依赖、单步、停止、撤权及行号。

## 公司助手工具边界

本地原文规划在对话里保留计划编号和进度。单步执行、继续与补料使用同一计划，查询返回的状态用于后续决策。目录区分本地计划与项目、工单。线上验收在同一会话核对单步暂停、已完成步骤数、原计划编号及带出处的交付内容。[线上验证范围](../../docs/acceptance/M110-online.md)
