# M106 自主招聘与组建团队

## 职责与边界

主管按目标和当前缺口选择自己完成、邀请在岗同事、增员或求助。委托限定主管、部门、岗位、编制、调用次数和截止时间。公司预算仍独立生效。委托不授予修改权限或再次授权的能力。

## 入口与依赖

[公司助手](../../frontend/modules/employees/application/companyAssistant.ts)经[操作分发](../../frontend/modules/employees/application/companyActions.ts)接入[组队与委托](../../frontend/modules/employees/application/companyTeam.ts)。依赖 M89、M102、M104。公司助手和主管使用[不同工具集](../../shared/contracts/company-assistant.ts)，共用[模型队列](../../frontend/modules/platform/application/workspace.ts)和[服务端调用策略](../../backend/src/application/generation-policy.ts)。

## 数据与接口

hiring_policy 查看、授予或撤销[主管委托](../../shared/domain/office/hiring.ts)。每名主管同一时刻一份，重新授权替换旧编号。旧存档没有委托，导出[公司快照](../../shared/domain/office/snapshot.ts)不携带委托。停用、离职等人员调整按[人事规则](../../shared/domain/office/talent.ts)处理。

team_plan 只接受已在岗且具备分工能力的主管。主管获得可接单名单、岗位、可用能力和预算，使用 select_team 或 ask_help。一次可选至多七名同事，其中至多一人可由本次申请新招。确认前再次核对委托、员工和可写状态。

## 关键流程与设计取舍

A187 先单独确认委托，再让主管判断缺口。没有委托仍可安排现有人手。新员工使用受限初始能力。主管决定人选，员工接单后按真实状态自主分工。使用委托时按一次主管决策和本单最大轮数扣减上限。放弃草稿不占用编制，账本已记的主管调用仍占次数。求助原样返回且不提交部分方案。

## 异常与验证

A188 [组队测试](../../tests/company-team.test.mjs)覆盖复用、补缺、超额、撤销、伪造动作和取消后的调用。[已有公司联调](../../tests/company-operations.test.mjs)核对真实队列回执、项目组队及派工。回退前撤销委托、核对在途单并备份公司。已录用人员和已计费回执保留。见[验收记录](../../docs/acceptance/M101-M110.md)。
