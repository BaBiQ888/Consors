# M64 并行执行 · 技术设计

## 职责与边界

将 M63 已保存的项目按批次执行，产出交给 M65 审批。页面负责本批调度，重开时标记中断，不能沿用旧授权自动重发模型请求。M72 的常驻队列单独管理自主工作单。

## 入口与依赖

[ExecutionPanel.tsx](../../frontend/modules/projects/views/ExecutionPanel.tsx) 调用 [previewExecution](../../frontend/modules/projects/application/execution.ts) 展示执行人、模型去向、范围和剩余额度。授权绑定项目修订号及本批配置。本地分支调用 [extractStep](../../frontend/modules/projects/application/worker64.ts)，模型分支经员工模型与公司预算接口执行。

## 数据与接口

`runExecution` 接受 `ProjectRunOptions`，返回 `ExecutionResult` 中的成功数、失败数、并发峰值和调用数。[deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) 以 `editProject` 提交事件，`submitVersion` 记录正文和引用的前置版本。

## 关键流程与设计取舍

每项先保存开始事件，再发起工作。只要有空位就补入依赖就绪且执行人空闲的任务。结果返回时重验员工与项目，按存档规则逐份检查正文。异常稿只记本项失败，其他分支继续。同批不自动重试，下一批跳过仍有效的稿件。

## 异常与验证

模型中断后重新授权还须核对费用。[m64.test.mjs](../../tests/m64.test.mjs) 验证同人串行、取消和迟到回执、异常字符隔离以及退回后只重做事实稿与汇总稿，模型响应受控。

### 在公司助手中核对本批执行

查询同时返回排期、版本、执行方式、候选任务及各自的负责人和依赖，保留原编号列表。没有候选任务时不能开跑。可执行标记只说明当前状态，确认后仍须重新核对排期和权限。使用本机摘录时，含日期的核对、复核等行动按原句和行号交稿，已经发生的检查和受阻的任务不能据此生成可执行行动。线上验收先在隔离公司用对话创建排期，再核对四项待审版本、原文依据和本批实际模型调用数。
