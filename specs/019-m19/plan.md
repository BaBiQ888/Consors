# M19 经营分析 · 技术设计

## 职责与边界

按本地自然日核对收支、模型用量、工作交付与人员贡献。账本只接受明确确认的业务记录，M23 报价和 M24 历史订单均不会自动记账。

## 入口与依赖

[FinancePanel.tsx](../../frontend/modules/organization/views/FinancePanel.tsx) 支持选择统计区间、登记、作废和导出。报告读取 M5 [duty.ts](../../frontend/modules/platform/application/duty.ts) 的回执、M13 实际协作步骤、M16 会议标题和 M17 离岗档案。

## 数据与接口

[回执结构](../../shared/application/duty.ts) 提供运行标识和结果状态。报告只统计已取得的证据，不因读取回执而发起新任务。

[finance.ts](../../shared/domain/organization/finance.ts) 的 FinanceEntry 以整数微美元保存金额，可关联工作单或项目。record 写入公司 M19Data，voidEntry 只追加作废时间。report 计算汇总，csv 导出明细并处理可能被表格识别成公式的文本。

## 关键流程与设计取舍

收入成本按业务日期、任务按创建时间、调用按实际发出时间归期。排除没有工作内容的演示任务和仅预留的额度。参与人按每单员工编号去重。费用优先使用已核账金额，包含实际零费用，其次用估算值，缺价时另计未知次数。

## 异常与验证

缺少收入记录或存在未知费用时不计算净额和回报率，成本为零时回报率也留空。[m19.test.mjs](../../tests/m19.test.mjs) 覆盖日期边界、作废、去重、费用分类及 CSV。

## 公司助手线上验收

登记关联费用前，从经营汇总给出的编号与标题核对目标。拒绝无效编号，用户不必从页面抄录。仍复查凭证、日期和金额。线上验收在独立账本按指定工作核对支出。[分项结果与限制](../../docs/acceptance/M110-online.md)
