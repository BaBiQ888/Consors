# M50 持久工作区 · 技术设计

## 职责与边界

跨任务保留选定输入、文本产物和运行配置。每个工作区保存最多十二个文件与最近六版快照，程序执行期间的容器状态随运行结束销毁。

## 入口与依赖

[PersistentWorkspacePanel.tsx](../../frontend/modules/platform/views/PersistentWorkspacePanel.tsx) 接收 M49 的场次表格。内置汇总直接生成 report.md，用户程序调用 M44 的隔离运行接口。转交 M48 只带当前文件和补充说明。

## 数据与接口

跨工作区传递的材料以[交接参数](../../shared/contracts/handoff.ts) 表示，工作区引用同时记录标识与版本，避免拿新版内容解释旧交付。

[persistentWorkspace-store.ts](../../shared/domain/platform/persistentWorkspace-store.ts) 中 Archive 按 Book 组织版本，Page 保存文件与 Script。apply 校验命令和当前版本。task 按输入名单组装执行内容，matchVersions 对照可用依赖版本。

实现分层见[execution.ts](../../frontend/infrastructure/transport/execution.ts)。

## 关键流程与设计取舍

[persistentWorkspace.ts](../../frontend/modules/platform/application/persistentWorkspace.ts) 离线按公司读写本地存储，支持 Web Locks 时串行写入。[createWorkspace](../../backend/src/modules/tools/workspace.ts) 按客户端和公司划分 SQLite 记录，在事务中校验并写回。恢复旧版本会追加快照，保留中间版本。

## 异常与验证

过期版本、损坏存档、容量不足或依赖变化都会阻止相应操作。[m50.test.mjs](../../tests/m50.test.mjs) 验证重开、历史恢复、冲突拒写与选定输入。容器响应用受控替身，真实 Docker 隔离及镜像兼容性需实测。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 0.74.0 执行与资源约束

按客户端与公司隔离内容，版本通过复合外键引用工作区和文件。只加载所选版本正文。迁移失败回滚，清理最后一个引用时回收内容。

[实现](../../backend/src/modules/tools/workspace-store.ts) · [设计与恢复](../../docs/architecture/storage-performance.md) · [storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

[工作区测试](../../tests/m50.test.mjs)可选择本机 Docker 路径。重开后重新核对依赖，从报告字节数验证所选输入，回写仍使用版本检查。见[复验记录](../../docs/acceptance/local-verification.md)。

### 隔离验收

在临时目录用当前客户端和公司身份重新打开工作区数据库，将创建回执的编号同目录核对。默认工作区初始版本为 0，保存合成订单表后必须得到版本 1 和与附件一致的输入原文。查看正文仍限本人确认。数据库读取只做结果比对，模型自行查找工作区编号、当前版本及文件名，验证代码不向对话提供这些参数。

向员工派送已有文件须核对工作区版本，由服务读取原文。工作区配置用输入文件名选择材料，程序从 input/ 读取，向 output/ 写入。线上验收核对实际员工和交稿、金额合计和报告下载、配置保存与运行前后新增的文件、恢复后正文、移除前历史及清空后唯一空版本。删除与清空仍有单独确认。
