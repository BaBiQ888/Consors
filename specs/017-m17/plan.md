# M17 人才管理 · 技术设计

## 职责与边界

候选人用同一份资料本地试做，负责人可比较侧重点、摘引和耗时。入职后可培训、晋升、调岗或办理离岗。停用保留复职资格，正式离职仅供历史归属查询。

## 入口与依赖

[TalentPanel.tsx](../../frontend/modules/office/views/TalentPanel.tsx) 管理招聘及人事操作。M10 [layout.ts](../../shared/domain/office/layout.ts) 提供新增工位。离岗时检查 M12 周期计划、M16 未决会议和后台工作，移交 M18 批注，释放 M21 来访席位。

## 数据与接口

[talent.ts](../../shared/domain/office/talent.ts) 的 trial 按性格整理原文，hire 校验姓名、工位和上级。现职人员归公司 staff 管理，M17Data 分别保存离岗档案、停用编号和最近 150 条人事记录。

## 关键流程与设计取舍

blockers 同时检查任务参与人、待选人员、项目、会议和值班记录。depart 在待办清空后移交下属及未结批注，撤销个人技能和专属知识授权，再移出在职名单。reactivate 沿用原编号，重新分配工位和默认本地权限。

## 异常与验证

拒绝循环汇报、重复姓名、占用工位和非法复职。[m17.test.mjs](../../tests/m17.test.mjs) 覆盖空公司招聘、同题比较、离岗阻断、批注移交和历史交付保留。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.75.0 在职与离岗身份

会话容量覆盖 64 名在职和 512 名离岗员工。离岗记录保留原有编号，不能把历史会话分配给新员工。旧存档超限时允许已有身份继续使用。

[实现](../../backend/src/modules/employees/domain/turns.ts) · [设计](../../docs/architecture/session-capacity.md) · [session-capacity.test.mjs](../../tests/session-capacity.test.mjs)

## 公司助手线上验收

工具说明区分候选人试岗、模板录用、自定义招聘和在岗派工。培训室来访的工作风格训练需检验来访身份。试岗使用原文，核对候选人实际返回的行号。[分项结果与限制](../../docs/acceptance/M110-online.md)

停用或离职时同步释放[常驻楼层和来访席位](../021-m21/plan.md)，复职时默认回到一层。调整楼层不改变部门、汇报关系或授权。
