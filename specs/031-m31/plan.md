# M31 两台设备接续 · 技术设计

## 职责与边界

在同一同步站、同一账号下手动交接公司快照。站点连接码用于比对目标，设备会话可单独撤销。合并与恢复先生成本地副本，不自动覆盖原公司或提交云端。

## 入口与依赖

M22 [云端同步](../../frontend/modules/platform/views/CloudPanel.tsx) 读取共同版本、当前快照和本地内容，[SyncMerge.tsx](../../frontend/modules/platform/views/SyncMerge.tsx) 逐项展示冲突。服务端 [station.ts](../../backend/src/modules/organization/application/station.ts) 管理版本、设备与会话，M18 办公文件保留整条修订链。

## 数据与接口

[sync.ts](../../frontend/modules/platform/application/sync.ts) 的 planMerge 返回 MergePlan，包含差异、自动采纳项和 combine。Decisions 按冲突键记录选择。服务用 push 校验基准版本，history 和 revision 读取有界历史，devices 和 disconnect 处理本账号设备。

实现分层见[station-settings.ts](../../backend/src/bootstrap/station-settings.ts)、[page.ts](../../backend/src/http/page.ts)。

## 关键流程与设计取舍

单边变动直接采纳，两边改同一条时必须明确选择，避免拼合权限字段。文件允许两份并存，本地分支重建文件和批注编号。M26 复盘把两端新增记录排在共同版本之前，再按记录时间倒序，避免设备时钟偏差使共同版本遮住新意见。最终通过 inspectSnapshot 再校验关联。

## 异常与验证

旧版提交返回冲突，缺少决策、合并后关联失效或超限均阻止保存。[m31.test.mjs](../../tests/m31.test.mjs) 使用回环双客户端核对站点、冲突、历史还原和指定会话撤销，实体双机另验。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)
- [双进程运行](../../docs/architecture/iteration.md) · [split.test.mjs](../../tests/split.test.mjs)

[站点检查](../../scripts/m31-check.mjs)可选核对队列，复用同一页面凭证。站点重启后不得组合旧连接码和新队列结果。默认只核对站点，返回值保持兼容。
