# M51 团队通信 · 技术设计

## 职责与边界

组织主管和授权同事按要点、行动、风险协商接单并请求复核。上游草稿只供比对，最终事实必须来自原文。协作完成后仍需单独评审。

## 入口与依赖

[NegotiationPanel.tsx](../../frontend/modules/collaboration/views/NegotiationPanel.tsx) 接收 M48 的草稿与核对原文，从当前公司筛选空闲且有权限的员工。整理后的正文、作者和依据可转交 M52，步骤关联到 M47。

## 数据与接口

[negotiation.ts](../../frontend/modules/collaboration/application/negotiation.ts) 以 NegotiationTeam 保存本轮成员、NegotiationTicket 分工和 NegotiationMessage 消息。beginNegotiation 建立委派，advanceNegotiation 推进答复和复核，supplementNegotiation 追加材料，negotiationDelivery 再核验团队身份后交付。

## 关键流程与设计取舍

拒绝时在剩余候选中推荐替代人选，不向同一人重复派单。接单后由另一名同事按行核对。只有明细唯一且单位一致、没有现成汇总时才推导余位合计。缺料只重开受阻分工，保留其他回执与回复关系。

## 异常与验证

每次推进后旧会话失效，人员离岗和权限变化都会阻止继续或领稿。[m51.test.mjs](../../tests/m51.test.mjs) 验证负载冲突、改派、补料、原文证据和消息追溯。模型建议只传目标与候选评分，受控回复不能扩充名单。

## 公司助手工具边界

本地团队协商通过自己的候选池和匿名推荐工具执行。不能用正式组队、派工或普通协作单替代。助手将分工目标、主题、匿名序号和专长评分交给主管。目标含员工姓名或整段原文时拒绝生成建议，要求助手修正。交稿按该演练实际终态、行动与风险的原文依据验收。[线上验证范围](../../docs/acceptance/M110-online.md)

助手在首次协商预览前复用候选校验，检查主管权限、协作人及其分工。主管不能列作自己的协作人。确认后仍在执行入口复核。自主建议与本地交稿分别验收，建议只发送匿名序号和能力评分，验收不替模型指定人选。
