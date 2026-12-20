# M99 多设备工作台、远程运行与统一账号体验

[使用说明](../../docs/M99.md) · [验收记录](../../docs/acceptance/M99-M99.md)

## 职责与边界

允许原设备向同一账号的有效登录开放单个员工工单。关页后 M92 继续调度，同一员工沿用原长期会话，不在另一设备创建会话或复制工作。决策仍依据原单事实、授权和预算。独立同步站、离线页和外部应用专属工单均不开放交接。

## 入口与依赖

[云端面板](../../frontend/modules/platform/views/CloudPanel.tsx)在登录完整办公服务后显示[跨设备工作台](../../frontend/modules/platform/views/DeviceWork.tsx)。[页面服务](../../frontend/modules/platform/application/deviceWork.ts)沿用员工和云端传输。[网关装配](../../backend/src/application/command-handlers.ts)把两个入口连接到同一[交接服务](../../backend/src/application/device-work.ts)，通过[同步站控制器](../../backend/src/modules/organization/controllers/station.ts)校验会话。外部请求不能直接查询内部账号标识。

## 数据与接口

[统一运行时契约](../../shared/contracts/agent-runtime.ts)新增 deviceCandidates 和 deviceShare。原设备持有客户端能力，候选只列最近 32 个根单的目标摘要、执行人、编号和绑定摘要。绑定包含原空间、创建时间、执行人及任务指纹。服务端复核原单后签发随机交接号。同一账号重复授权返回原号，不延长时限。

云端 deviceWork 只接受 list、card、evidence、confirm、revoke。每次校验账号及交接号，拒绝自报客户端、公司、工具参数或其他附加字段。账号与映射在回包前再核对。列表最多 12 行，进度按单读取，展示目标、执行人、状态、结果和当前等待项。审批一次仅预览一个未屏蔽的待确认工具，不返回完整历史、凭据、会话或材料。

授权仅存在单个网关内存，每账号最多 12 个，全局最多 256 个，到期 12 小时后在下次认证时清理，重启即失效。无新增表、索引或文件。员工侧最多缓存 32 组版本摘要，同单轮询先查原工作版本索引和等待期限。命中仅返回 unchanged。未命中时读取受原有 12 MiB 上限约束的公司工作数据并投影，没有第二套工单存储。

## 关键流程与设计取舍

[员工命令](../../backend/src/modules/employees/application/commands.ts)委托[单工单投影与写入](../../backend/src/modules/employees/application/device-work.ts)复核绑定，依据全组进度、调用和等待版本判断冲突。补料复用[事件唤醒](../../backend/src/modules/employees/application/wake-queue.ts)，审批复用[原调度器](../../backend/src/modules/employees/application/scheduler.ts)复查调用签名、工具与权限。审批和补料均要求本次明确同意并核对所见版本。过期、并发修改和重复确认不产生第二次执行。

离线草稿只留页面内存。冲突时保留旧请求及草稿，刷新后由用户明确选择是否转到新等待项。提醒默认关闭，仅在当前面板可见时按 15 秒轮询，最多一个在途请求，15 秒超时。离开面板释放定时器并取消请求。已获准的在途操作仍需核账。

## 异常与验证

- A171 [工作台集成](../../tests/device-work.test.mjs)使用内存 HTTP 请求、临时账号和 SQLite，在另一登录看到同一员工新结果。实体双机跨网络另验。
- A172 [补料与受控审批](../../tests/device-work.test.mjs)核对离线冲突、静默、单次调用、换参与重放。[调度签名](../../tests/m68.test.mjs)覆盖授权变化和结果未知。
- A173 [账号撤销](../../tests/m31.test.mjs)和[交接回收](../../tests/device-work.test.mjs)核对撤销后拒绝、更新提醒、摘要读取及有效期限。回退时撤销交接、核对回执，停服并恢复配套旧版，不需要修改存储格式。

## 本机复验

刷新收到 401、403 或 404 时清除过时的授权成功提示。刷新列表发现撤销时同步清理提示，当前交接失效才清空其卡片和草稿。 [验证记录](../../docs/acceptance/local-follow-up.md)
