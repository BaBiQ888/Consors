# M47 执行观测 · 技术设计

## 职责与边界

在当前公司内追溯交付、重试、耗时和模型用量。面板只读汇总，重跑、审批和账单调整仍由各来源处理。缺失时间与金额分别显示未知。

## 入口与依赖

[TracesPanel.tsx](../../frontend/modules/quality/views/TracesPanel.tsx) 支持从 M43 交付定位 M44 核算和 M45 采集，亦可查看 M46 操作。[trace.ts](../../frontend/modules/quality/application/trace.ts) 以 `linkTrace` 关联同公司运行，`relatedRuns` 双向遍历。任务、项目、M13 团队与后台回执共用时间轴。

## 数据与接口

[traces.ts](../../frontend/modules/quality/application/traces.ts) 的 `chains` 将公司记录与 `TraceEvent` 汇成 `Chain`，其中 `Point` 表达步骤、里程碑或回执。`select` 按模块、状态、时间和关键字筛选，`measure` 汇总耗时、Token 和费用，`safeReport` 输出 JSON。

## 关键流程与设计取舍

同一步骤保留最终快照，重试作为单独步骤。链路历时取首尾时间差，避免重复累加并行耗时。按回执编号去重，同时核对模型引擎与发出时间，排除带有遗留用量字段的本地摘录。核账金额含零值均优先于估算，未知费用按次数列示。导出以临时序号和相对时间表达关联。

## 异常与验证

本地最多保留 500 条事件，存储失败时使用页内存。[m47.test.mjs](../../tests/m47.test.mjs) 验证缺失回执、分类、计费和脱敏，[automation.test.mjs](../../tests/automation.test.mjs) 核对三段转交关系。

## 公司助手工具边界

执行观测报告的 localEvents 返回本公司本机轨迹总条数。统计仍包含工作单和账本，删除轨迹后仍可查看。询问清理结果时只需只读报告。回退后旧客户端仍可使用原统计字段。[线上验证范围](../../docs/acceptance/M110-online.md)
