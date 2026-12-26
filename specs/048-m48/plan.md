# M48 模型决策 · 技术设计

## 职责与边界

员工根据每轮工具回执调整计划。模型只提交候选动作，本机从原句和可复算的数字生成带行号的简报。每份任务最多八轮，决策授权不包含下游验收权。

## 入口与依赖

[DecisionsPanel.tsx](../../frontend/modules/employees/views/DecisionsPanel.tsx) 接收 M49 或 M50 转交的材料。对 M49 场次表复用 [parse49](../../frontend/modules/tools/application/dynamicBrowser.ts) 验证表头和每行余位，按每步最多二十四行摘录。员工权限取自 [agent.ts](../../shared/domain/employees/agent.ts)，执行步骤交给 M47。成稿连同目标、全文和执笔人编号转给 M51 或 M52。

## 数据与接口

[decisions.ts](../../frontend/modules/employees/application/decisions.ts) 定义 Input、Step 和 Decision。runDecision 接受轮数、员工、授权状态和可选模型通道。暂停时用 WeakMap 私存实际进度，绑定原文、员工、权限及引擎，续跑时消费一次。

## 关键流程与设计取舍

只执行计划首项，再把结果送回下一轮。找不到合计时改算同单位明细。已声明金额和同单位明细也需核平。对余位同时核对分项和原文汇总，包括只写“合计 40 席”的简写。数字或单位冲突时要求重新核实，不能用推算覆盖矛盾。

## 异常与验证

缺料、越界行号、无效工具和权限变化均阻止交稿。补料后重新授权。[m48.test.mjs](../../tests/m48.test.mjs) 验证改计划、限轮、停止和受控回复，检查迟到响应不会进入简报。真实模型质量需另验。

## 公司助手工具边界

本地规则决策候选人必须具备对应权限。公司助手按决策方式选可用人员，核对原文、目标与简报终态，普通员工名册不能证明这项能力。目录列出两种方式的选择字段。验收在确认前核对规则模式与本轮候选人，交付后还要核对原文内容和行号。[线上验证范围](../../docs/acceptance/M110-online.md)
