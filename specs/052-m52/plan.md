# M52 质量评估 · 技术设计

## 职责与边界

独立核对交付稿中的事实、行号、分类、数字和目标覆盖。评审工具可以要求返工，本人确认后才可下载验收稿。

## 入口与依赖

[ReviewPanel.tsx](../../frontend/modules/quality/views/ReviewPanel.tsx) 读取 M48 或 M51 的目标、原文、作者和稿件。用户可追加必核关键词或选另一名员工复审。M47 记录评审与复验步骤。

## 数据与接口

[review.ts](../../frontend/modules/quality/application/review.ts) 用 ReviewInput 表示任务。previewReview 提供返工预览，runReview 返回包含前后 Grade、修订次数和可交付状态的 ReviewResult。verifiedDelivery 将实际结果与初始材料指纹比对。

## 关键流程与设计取舍

先从原文独立构建候选事实和覆盖要求，再按行匹配稿件。余位按场次和单位复算，简写的席位合计也需核平。有歧义时保留问题。返工最多一次，只选可核对的原句或可复算的合计，随后重新评分。模型复审可否决通过项。

## 异常与验证

原文冲突、未通过、未人工确认或更换原文均禁止领取验收稿。[m52.test.mjs](../../tests/m52.test.mjs) 覆盖错误总数、修订复验、独立性、过期授权与实际下载内容，模型通道用受控回复验证。
