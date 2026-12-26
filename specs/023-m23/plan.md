# M23 公司间协作 · 技术设计

## 职责与边界

同一本机存档中的两家公司办理需求、报价、签约、交付和逐版验收。报价只构成合同条款。验收不会向 M19 登记收支，也不会触发外部支付。

## 入口与依赖

[PartnershipsPanel.tsx](../../frontend/modules/collaboration/views/PartnershipsPanel.tsx) 在双方身份间切换，调用 [bindings.ts](../../frontend/app/workbench/bindings.ts) 提供的 exchange 同时保存两家公司。摘录沿用 M8 员工工具权限，交付可转给 M15 或 M18，合同授权不进入 M22 快照。

## 数据与接口

[partnerships.ts](../../shared/domain/collaboration/partnerships.ts) 以 Order 保存双方编号、整数美分报价、授权期限、版本和往来事件。M23Data 中的 sources 只由委托方保存。linked 核对双方身份、合同副本和时间，commit 同步共享字段。

## 关键流程与设计取舍

postRequest 建单双写，quote 报价后由委托方 sign。grantSource 每次生成新授权。preview 与 deliver 均检查授权、员工与原文，提交时重新摘录。review 只处理最新待验版本，退回保留意见和原稿，验收后移除授权及原文。

## 异常与验证

到期时刻起禁止再次取用。独立自撰稿不依赖临时资料。[m23.test.mjs](../../tests/m23.test.mjs) 验证同名公司、授权替换与撤销、过期预览、重复验收及合同下载。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

### 公司助手的双边操作

发布、报价、签约、临时授权、交稿和审稿均由当前公司的身份决定。取资料时合同编号和员工名分开解析，资料授权的名称与员工姓名也须区分。普通工单不处理合同稿。隔离验收由对话建立合作方并切换工作区，逐次核对委托方和承接方的实际合同记录。只在需要复验交付时才重建两份稿件与退回意见。任何未获确认、授权过期、双方状态不符或附件缺失的尝试均不通过。
