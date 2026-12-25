# M13 团队协作 · 技术设计

## 职责与边界

主管按目标分配一份资料，员工交稿，复核通过后生成待验收工作单。本地 Pi 按规则摘编。模型模式由主管读取全文，员工只收到指定行、必要的前序交付和修订意见。

## 入口与依赖

[TeamworkPanel.tsx](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) 从 M11 [supervision.ts](../../shared/domain/employees/supervision.ts) 取得主管和候选人。M14 只提供已按人授权且本轮允许的本地工具。M29 [backgroundTeams.ts](../../shared/domain/platform/backgroundTeams.ts) 负责组装后台团队请求。

## 数据与接口

[teamwork.ts](../../shared/domain/collaboration/teamwork.ts) 用 Order 描述目标、名单、资料及授权。scope 检查人员状态和模型权限。collaborate 返回含 Run 和可选工作单的 Result。saveRun 校验公司及重复编号，将最近十轮记录保存到公司。

实现分层见[access.ts](../../shared/domain/collaboration/access.ts)。

## 关键流程与设计取舍

validatePlan 限制为一至四项，每项最多八行，只能引用更早的一项。dispatch 让独立员工并行，同一人串行。主管首次退回时，仅重写指定项及依赖它的下游，保留其他结果。第二次仍有异议则交回 CEO。

## 异常与验证

最多请求十五次。预算不足、非法引用、取消或补料请求均不生成完整交付。[m13.test.mjs](../../tests/m13.test.mjs) 用本地 Pi、模拟模型和 SQLite 核对调用顺序、交接内容及计费。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 公司助手线上验收

活动协作单保留人员占用、授权、运行状态和凭据版本。成员在同一单中产生新步骤或调用时，不让公司助手丢失待核对的停止请求。已有单结束、人员变更、授权改变或出现另一项独立工作时仍中止。用 `tests/online-guards.test.mjs` 检查版本边界，真实停止以后台终态为准。[分项结果与限制](../../docs/acceptance/M110-online.md)
