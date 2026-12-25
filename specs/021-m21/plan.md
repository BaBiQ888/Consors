# M21 公司扩张 · 技术设计

## 职责与边界

一层沿用三维办公室，面积与预览按[实时边界及设施占地](../../shared/domain/office/floor.ts)计算，二至八层使用等距楼层图。每层四间房，功能房各有三个来访席位。来访占用楼上席位，保留一层工位和当前任务。

## 入口与依赖

[ExpansionPanel.tsx](../../frontend/modules/office/views/ExpansionPanel.tsx) 通过 M17 的 train 记录培训，图书馆按 M15 权限查询，机房从 M14 读取可用技能。[office.ts](../../frontend/modules/office/application/office.ts) 在场景更新时通过 groundTheme 获取一层墙面和地面配色。

## 数据与接口

[expansion.ts](../../shared/domain/office/expansion.ts) 的 M21Data 保存一层主题及楼上 Floor 数组，Room 持有用途与访客编号。addFloor 顺次扩建，decorate 分层装修，fitRoom 改造空房。validM21 校验容量、主题和全楼席位唯一性。

## 关键流程与设计取舍

beginFloorVisit 核对在职身份和余位，endFloorVisit 释放席位。登记与结束均写入公司近期事件，培训另存人事记录。M17 离岗时调用相同的释放逻辑，复职需要重新登记。

## 异常与验证

在用房间禁止改建，只能关闭没有来访的顶层。[m21.test.mjs](../../tests/m21.test.mjs) 核对主题参数、来访记录、人员变动、培训及权限变化。三维实际配色需结合渲染画面核对。

## 公司助手线上验收

公司扩张的工具说明区分办公空间和组织架构、房间改造和来访活动。来访员工训练、图书馆检索和机房查询沿用房间权限校验。按存档核对主题、房间和访客，普通员工培训不能计为来访培训。[分项结果与限制](../../docs/acceptance/M110-online.md)
