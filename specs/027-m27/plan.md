# M27 部门流程 · 技术设计

## 职责与边界

部门维护可复用的验收步骤，每张工作单独立自查。修改或停用流程影响后续派工，旧单仍可按原版本查看和更新进度。

## 入口与依赖

[ProceduresPanel.tsx](../../frontend/modules/projects/views/ProceduresPanel.tsx) 接收 M26 复盘清单或工作单编号，转入 M13 [团队协作](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) 时只预填内容。M29 [后台团队](../../shared/domain/platform/backgroundTeams.ts) 保留已授权的版本引用。

## 数据与接口

[procedures.ts](../../shared/domain/projects/procedures.ts) 将 Routine 与 Checklist 分别存放在 Company.m27.routines 和 links。saveRoutine 追加 Revision，返回由流程编号和从 1 开始的版本号组成的 VersionRef。每单至多挂一份清单，checked 保存该版已勾选的步骤下标。

## 关键流程与设计取舍

prepareOrder 校验当前版本、主管部门及本次新资料，目标只借用交付类别，不复制旧材料和旧授权。协作成功后 attachRoutine 校验交付与主管，后台已接单时允许绑定历史版。checkStep 按该版步骤校验，正文修改调用 resetRoutineChecks，只清空本张工作单的进度。

## 异常与验证

同部门重名、步骤重复、旧版本修订、越界勾选和重复关联均会被拒绝。[m27.test.mjs](../../tests/m27.test.mjs) 覆盖两次实际交付、停用后旧单自查、离职及存档校验。

### 对话办理

流程与复盘互相提供发现入口。自查读取当前工作单的绑定关系，内部下标从零开始，对话中第一项编号为一。勾选和撤销依旧委托给原领域规则。修订须核对当前版本，保留旧单的绑定版本和勾选情况。
