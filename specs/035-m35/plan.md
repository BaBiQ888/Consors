# M35 自主调度 · 技术设计

## 职责与边界

按优先级发现待办，生成供主管确认的本地分工计划。执行只编制跟进报告，不改变原单状态、追加预算或自动重试。周期巡检与单次派工分别授权。

## 入口与依赖

[SchedulingPanel.tsx](../../frontend/modules/employees/views/SchedulingPanel.tsx) 汇集工作单、会议、文章、团队和费用回执。M13 提供成员筛选与分工，M29 [后台团队](../../shared/domain/platform/backgroundTeams.ts) 接单。M12 [周期服务](../../backend/src/modules/workforce/application/schedule.ts) 负责每日触发和持久化巡检进度。

## 数据与接口

[scheduling.ts](../../shared/domain/employees/scheduling.ts) 的 scan 产生 Signal，deadline 解析明确期限。propose 依据 Brief 生成未授权的订单与计划。authorize 复查完整预览并产生票据，Company.m35 仅保留最近四十个编号、时间与去重标记。watchOrder 单独建立巡检请求。

## 关键流程与设计取舍

未核账费用优先。选择一至四个事项或提供新材料，授权前重算分工，响应丢失时按原编号核对。watchDigest 仅检查本人非周期回执，新尝试取代旧失败，未核费用仍逐笔保留。异常集合变化且非空才自动交稿。排除巡检结果时需同时识别周期来源，避免漏掉同名普通文件。

## 异常与验证

授权不明确、人员权限或待办状态变化均阻断派工。[m35.test.mjs](../../tests/m35.test.mjs) 用本地 Pi、可控时钟和 SQLite 核对期限、去重、关页执行、暂停、撤销和重启。

## 公司助手线上验收

目录区分紧急度排序、定时巡检与主管调度。调度按待办编号或目标和原文办理，未授权跨部门时限于本部门。复测确认服务端巡检频次及调度凭证与团队工作一致。[分项结果与限制](../../docs/acceptance/M110-online.md)
