# M25 行业模板 · 技术设计

## 职责与边界

创建独立公司并提供一份可编辑的首单草稿。模板预设组织、岗位和虚构材料，员工后续调岗、姓名修改和工作记录由公司自行维护。空白公司只配置两个工位。

## 入口与依赖

[Industry.tsx](../../frontend/modules/office/views/Industry.tsx) 与 [OfficeForm.tsx](../../frontend/app/views/OfficeForm.tsx) 的建司窗口共用 [IndustriesTemplates.tsx](../../frontend/modules/office/views/IndustriesTemplates.tsx)。首单进入 M13 [团队协作](../../frontend/modules/collaboration/views/TeamworkPanel.tsx)，交付后可转 M26 复盘、M27 流程。

## 数据与接口

[industries.ts](../../shared/domain/office/industries.ts) 定义六种 TemplateId。templatePreview 只返回预览字段，createFromTemplate 调用 makeCompany 分配公司及成员编号。Company.m25 仅持有模板编号，firstOrder 每次返回独立的资料名、目标与原文。

## 关键流程与设计取舍

保留内容工作室原有团队，四个新行业按部门重设主管、直属成员和协作人。读档不重新应用模板，避免覆盖员工现状。首单不携带权限或执行指令，须由用户在协作页核对原文、成员和目标后授权。

## 异常与验证

非法模板编号、扩展字段和不合规名称须拒绝，空白与无模板旧档没有预设首单。[m25.test.mjs](../../tests/m25.test.mjs) 验证两处选择控件、五份首单、跨部门协作、公司隔离和恢复。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

公司助手按完整名称切换本机公司，切换不改变当前页面的同步站登录。跨设备验收从另一窗口通过真实对话拉取副本，按完整名称切入，检查当前公司、页面通知和独立模型授权后再继续处理。详见[线上记录](../../docs/acceptance/M110-online.md)。

创建公司的模板编号和名称直接来自当前行业模板注册表。模型可依据用户行业描述选取编号，参数仍须通过原有的模板与工作区检查。
