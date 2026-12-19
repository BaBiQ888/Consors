# Consors 项目全局规范

本仓库按开源项目标准开发。所有目录、主 Agent、子 Agent 和临时工作副本均须遵守 [agent.md](agent.md)。先读该文件，再查看 [贡献指南](CONTRIBUTING.md) 和受影响模块的设计。

- 遵守[自主执行与平台边界](agent.md#自主执行与平台边界)。每步基于工作状态决策，插件即工具，统一员工会话和跨入口状态。框架、SDK 与补丁放在可替换边界。固定步骤演练须明确标识。
- 遵守[后端架构与 TypeScript](agent.md#后端架构与-typescript)。后端业务源码统一使用严格 TypeScript。按业务域划分 Controller、Service、领域规则与 Repository，入口注入依赖。禁止引入手写后端 JavaScript。后端源码和手写声明只放 `backend/src/`。后端 ESM、共享执行包和临时声明分别输出到 `backend/dist/`、`backend/dist/generated/` 和 `backend/dist/types/`。共享契约的 Node 产物放 `shared/dist/contracts/`。禁止在源码旁生成 JavaScript，禁止手改或提交这些产物。提交前核对类型、产物和兼容行为。
- 主 Agent 在派工、开发抽查、集成验收三个阶段核对方向。每名子 Agent 交代状态、工具、失败和接入边界，提交实际代码与验证依据供复核。
- 并行开发，串行验证。当前宿主机禁止全量回归。主 Agent 统一协调，每次仅回归一个受影响模块，文件并发为 1。
- 交付可审阅的改动、兼容与回退说明、分模块证据。严禁提交个人资料、真实凭据或运行数据。
- 每次完成有变更的任务后，主 Agent 必须按[提交与推送规范](agent.md#提交与推送)执行 `git commit`、推送至 GitHub 并核实远端分支。子 Agent 将变更交由主 Agent 统一提交。
- 未经授权不得替项目选定许可证、更改仓库可见性、发布版本或联系第三方。涉及敏感问题遵守 [安全报告指南](SECURITY.md)。
