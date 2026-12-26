# M57 Agent 评测 · 技术设计

## 职责与边界

核验交付稿是否逐句有据，并比较两种策略在同一组任务上的表现。原句匹配适合摘录任务，改写稿和原文之外的事实需由人判断。

## 入口与依赖

[EvaluationPanel.tsx](../../frontend/modules/quality/views/EvaluationPanel.tsx) 接收 M56 的交付和参考材料。多次压缩后可换回完整原文再提取预期。模型策略经私聊通道请求，使用 [duty.ts](../../frontend/modules/platform/application/duty.ts) 的回执统计用量，链路可在 M47 查看。

## 数据与接口

[模型任务约定](../../shared/domain/employees/pi.ts) 和[值班回执](../../shared/application/duty.ts) 分别描述输入与执行证据，评测结论由本模块计算。

[evaluation.ts](../../frontend/modules/quality/application/evaluation.ts) 用 EvaluationTask 描述任务和预期，用 EvaluationStrategy 表示首两句、目标检索或模型。gradeEvaluation 核对预期覆盖和完整原句。预期片段两端不得切分数字，避免“17 天”命中“7 天”。compareEvaluation 复制任务后依次运行两侧，生成阶段不发送预期字段。

## 关键流程与设计取舍

缺失例外、错误数字和无依据的句子均阻止通过。summarizeEvaluation 按侧汇总成功率与耗时，按执行编号、员工和通道匹配回执。回执不足时保留未知值。exportEvaluation 只输出测量值与问题类别。

## 异常与验证

评分失败继续比较，调用错误、撤权或停止则终止后续任务。[m57.test.mjs](../../tests/m57.test.mjs) 验证基准、篡改、费用和报告脱敏。[aftercare.test.mjs](../../tests/aftercare.test.mjs) 验证全文复核与受控模型回执。

公司助手逐句评分使用提问中的原文、待评稿及必须保留的事实。策略比较按同一任务执行检索与开头摘录，核对两份独立评分和完成状态。验收不向模型提供评分或待选操作。
