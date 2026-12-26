# M56 可视化工作流 · 技术设计

## 职责与边界

用户通过节点和端口安排条件、筛选、校验及限轮去重。图中只允许确定的文本操作。连线构成有向无环图，循环由单个节点限轮执行。

## 入口与依赖

[WorkflowPanel.tsx](../../frontend/modules/projects/views/WorkflowPanel.tsx) 接收 M55 已授权的结果。[WorkflowCanvas.tsx](../../frontend/modules/projects/views/WorkflowCanvas.tsx) 处理节点拖动与连线。成功后将实际输出和参考输入一并交给 M57，步骤关联到 M47。

## 数据与接口

[workflow.ts](../../frontend/modules/projects/application/workflow.ts) 以 WorkflowGraph 描述节点及端口连线，WorkflowSource 保存输入。workflowTemplate 过滤模板字段，planWorkflow 校验拓扑并分层。runWorkflow 返回 WorkflowResult，包含节点状态、轮数、耗时及最终正文。

## 关键流程与设计取舍

同层节点并行，分支按命中结果选择端口，汇合时依原句序号取并集。去重每轮处理八句，超过上限整次失败。失败或停止时仅在内存保存完成节点的结果，重试需匹配公司、输入、连线及已完成节点参数。

## 异常与验证

未走的分支标记跳过。上游失败阻断后续层，禁止交付部分结果。[m56.test.mjs](../../tests/m56.test.mjs) 覆盖拖动、非法环路、停止、调整限轮后重试以及跨公司复用拒绝。

### 工作流对话

目录给出编号、节点种类、关键词、连线与端口的限制并解释层级结果。自定义流程由模型生成。验收使用新的合成账目，核对规划层次、模板的筛选条件、实际保存的节点数以及运行结果是否只包含目标行。声明变化不修改已有工作流、模板格式与执行权限。
