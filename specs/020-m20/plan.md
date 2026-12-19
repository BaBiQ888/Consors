# M20 员工生活 · 技术设计

## 职责与边界

生活日历提供生日、节日和每日互动。员工可邀请同事或由 CEO 陪伴。互动只生成回忆，不发起模型请求，不修改任务、权限和经营账本。

## 入口与依赖

[SocialPanel.tsx](../../frontend/modules/office/views/SocialPanel.tsx) 展示日历、偏好与关系。[useOverview.ts](../../frontend/app/hooks/useOverview.ts) 调用 officeLife 生成空闲提示。日期沿用 M19 的 localDay，离岗身份由 M17 档案保留，实际协作参与人来自 M13 等工作记录。

## 数据与接口

[social.ts](../../shared/domain/office/social.ts) 的 M20Data 保存员工偏好和最多 512 条回忆。cards 按员工编号与本地日期生成活动。interact 重新核对当天活动和在职人员，用 cardKey 按员工、日期、场景去重。

## 关键流程与设计取舍

生日、节日与日常卡各自独立。非闰年在二月底庆祝闰日生日。Memory 保存互动时的偏好和选择，日后改动不会重算当时的感受。bonds 按双方回忆及已验收共事记录计分，同一工作中的重复角色只计一次。

## 异常与验证

过期卡片、重复操作和离岗同事邀请均被拒绝。设备不支持农历时保留固定公历节日。[m20.test.mjs](../../tests/m20.test.mjs) 核对跨日、双击、备份恢复、默契来源和预算隔离。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
