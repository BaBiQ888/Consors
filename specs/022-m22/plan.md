# M22 云端同步 · 技术设计

## 职责与边界

用户按账号手动上传公司快照，另一设备可拉取副本并在已确认版本上更新。巡检针对指定版本统计工作单，关页后由同步站继续处理。

## 入口与依赖

[CloudPanel.tsx](../../frontend/modules/platform/views/CloudPanel.tsx) 管理登录、预览与同步，M31 在此基础上提供历史与合并。[CloudRun.tsx](../../frontend/modules/platform/views/CloudRun.tsx) 控制巡检。M14 员工授权、M5 值班记录与 M23 本机合同不随快照传送。

## 数据与接口

[cloud.ts](../../frontend/modules/platform/application/cloud.ts) 将 CloudSession 保存在页面内存，设备本地 CloudLink 记录远端编号、版本和别名。prepareSnapshot 生成副本，inspectSnapshot 检查受限字段、大小及可恢复性。cloudPost 通过同源接口提交。

实现分层见[sessions.ts](../../backend/src/modules/organization/application/sessions.ts)、[snapshots.ts](../../backend/src/modules/organization/application/snapshots.ts)、[snapshot-store.ts](../../backend/src/modules/organization/persistence/snapshot-store.ts)、[cloud.ts](../../frontend/infrastructure/transport/cloud.ts)。

## 关键流程与设计取舍

pushCommand 使用实际拉取或上传后保存的版本，刷新列表不会推进版本。[station.ts](../../backend/src/modules/organization/application/station.ts) 按账号与版本校验写入，冲突保留本地。[hub.ts](../../backend/src/modules/organization/application/hub.ts) 只保存巡检需要的任务摘要，启动时补跑到期队列。

## 异常与验证

登录失效清除当前会话，旧版本更新返回冲突。[m22.test.mjs](../../tests/m22.test.mjs) 和 [expansion.test.mjs](../../tests/expansion.test.mjs) 核对双客户端、账号隔离、关页巡检及重启恢复。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)
- [双进程运行](../../docs/architecture/iteration.md) · [split.test.mjs](../../tests/split.test.mjs)

## 0.74.0 执行与资源约束

同步请求按路由字节占用预留容量，网页连接与响应读流都有限额。同步版本不携带本机长期会话和待确认发言。

[实现](../../frontend/infrastructure/transport/cloud.ts) · [设计与恢复](../../docs/architecture/service-resources.md) · [service-resources.test.mjs](../../tests/service-resources.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

在本机独立站验证两个设备会话之间的版本冲突、历史回读及退出登录后巡检。使用 PostgreSQL 16.11 的独立实例，跨物理设备和公网部署另验。

助手目录分别说明同步站状态与本人核验连接码，两项均无需填写参数。明文连接码只给本机操作者。隔离验收使用本轮本机服务，先核对服务可用且未登录，连接码只检查本人回执，不送回模型或存入验收报告。注册与登录仅通过独立授权栏使用新建的合成凭据。

### 公司助手与跨设备复验

[同步工具](../../frontend/modules/employees/application/business/orgCloud.ts)分别说明本机退出和撤销其他设备登录的适用场景。后者由模型查询当前账号的设备，工具只接受有效的非当前设备，确认单须显示名称和编号。上传、合并读取当前公司关联，历史拉取读取所选快照和版本。跨窗口复验检查原版知识、新版独有知识、合并副本和历史副本，另核实巡检版本与取消状态。[逐项验收](../../docs/acceptance/M110-online.md)保留尝试次数。撤回目录说明不影响同步站数据及历史版本。
