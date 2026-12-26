# 参与 Consors 开发

适用于首次检出仓库、使用源码包、本地维护和 Agent 协作。讨论请聚焦可复现的行为和取舍，尊重贡献者，避免披露他人信息。先读[项目全局规范](agent.md)、[模块总表](specs/README.md)和[架构总览](docs/architecture.md)。

## 设计与协作

先阅读[自主执行与平台边界](agent.md#自主执行与平台边界)。涉及员工执行时，说明最新观察如何影响决策、工具怎样获得授权、循环如何退出、各入口如何展示同一状态。接入框架与 SDK 需提供可替换的适配器和兼容证据。多 Agent 工作在分工、实现和验收时分别核对方向。

## 修改后端

先读[全局后端规范](agent.md#后端架构与-typescript)及[TypeScript 迁移示例](docs/development/backend-typescript.md)。编辑 `backend/src/` 下的 TypeScript，首次执行 `npm ci` 和 `npm run build`。用 `npm run dev:backend` 监听改动，或用 `npm run build:backend` 一次构建，再运行相关单模块用例。`npm run check:backend` 检查严格类型、源码覆盖和产物一致性。`backend/dist/` 和 `shared/dist/` 由构建生成，不提交。

## 文档放在哪里

根 README 供第一次接触产品的人阅读。新增说明先查[文档目录](docs/README.md)。操作步骤写入使用指南，设计决策和复验结果归入对应模块。版本变化和阶段交付分别更新[版本记录](docs/history/versions.md)和[里程碑](docs/history/milestones.md)。日常提交在 Git 正文中说明动机、验证范围和回退方式。按功能查提交用 `git log --oneline -- <路径>` 或 `git log --oneline --grep=M48`，[分类提交索引](docs/history/commits.md)已冻结，不再更新。新增目录需确认源码包包含相关文件。

## 在干净目录中运行

源码开发使用 Node.js 22.13 或更高版本和 npm。以下命令在仓库根目录执行。安装会写入当前目录的 node_modules，请使用独立副本。安装后运行内置 Pi 示例无需配置外部模型。

```sh
npm ci
make build
make dev
```

[Makefile](Makefile) 兼容 GNU Make 3.81 及以上。执行 `make help` 查看当前目录可用的入口。没有 Make 时可继续用 `npm run build` 和 `npm run dev`。业务逻辑与参数校验放在原有 Node 入口，新增命令时同步更新帮助和分包测试。

浏览器打开 [本机工作室](http://127.0.0.1:4399/)。API 默认监听本机 4398 端口。按 Ctrl+C 结束。只体验离线功能可打开构建后的 Consors.html。请勿在两个服务进程之间共享同一份工作目录。需要配置时将 .env.example 复制为 .env.local，保留未使用的外部凭据为空。

本轮验证环境为 macOS ARM64、Node.js 23.8.0 和 npm 10.4.0。当前锁文件中的 esbuild 平台包为 darwin-arm64，依赖的完整性摘要尚不齐全。其他平台的全新安装需要单独验证。报告安装问题时提供平台、架构、Node 与 npm 版本和脱敏错误摘要。

## 提交一个容易评审的改动

1. 先查已有问题和相关模块。说明当前行为、期望结果、最小复现、用户影响和范围。敏感问题请走[私下报告流程](SECURITY.md)。
2. 检查工作树，保留已有改动。每个分支聚焦一个问题。用 `npm run impact -- backend/src/modules/employees/application/sessions.ts` 查找关联设计和候选测试，按实际路径替换参数。
3. 涉及产品行为时更新 PRD、受影响的 plan.md 和分组验收记录。按需运行 `npm run specs:sync`、`npm run architecture`。生成页回到来源修改。涉及依赖、数据迁移、外部协议、权限或资源开销时写清兼容性、风险与回退。
4. 修复缺陷先用隔离数据复现。新增或修改场景覆盖成功与失败，必要时验证取消、重试、无障碍和跨公司隔离。遵循目录里已有命名、两空格缩进和模块边界。依赖改动同时核对清单、锁文件和[第三方声明](THIRD_PARTY_NOTICES.md)。
5. 审阅 `git status --short`、`git diff`、`git diff --cached` 和 `git diff --check`。只纳入本次变更所需的文件。提交标题写明模块及做了什么，正文说明原因。PR 使用[评审模板](.github/pull_request_template.md)，说明复验方式、结论、未测范围和回退步骤。

## 在资源有限的宿主机上验证

禁止全量回归。同一台主机的所有副本和会话共享一个回归时段。主 Agent 排序，同一时间只验证一个模块。大型文件限制到相关场景，禁止用通配符、循环或多 Agent 分摊全套测试。涉及页面或生成模块先独立运行 `npm run build`。以下为单个示例。

```sh
make test FILE=tests/mission-turns.test.mjs PATTERN='^M7 '
```

该入口复用 `npm run test:module` 的校验，只接受一个明确文件和可选的用例名正则，固定文件并发为 1。选测后检查用例数，零匹配不能当作通过。按需独立运行 `npm run check` 检查类型、依赖方向、模块设计与索引。静态检查不代表业务通过。

## 交付边界

在已构建的目录中运行 `make check-package` 或 `npm run check:package` 可检查打包输入和浏览器依赖摘要，检查过程不产生压缩包。此命令无法判断所有文件内容是否适合公开。修改示例或图片时先核对归属及脱敏，再维护 scripts/release.mjs 的文件清单。发布前复核变更清单、来源与许可、迁移和回退、分模块证据、脱敏及归档校验值。源码包从当前工作树打包，可能包含尚未提交的文件，需核对与目标版本的差异。不得带入本机配置、个人数据和未经许可的素材。项目级许可证尚未选定，采用开源开发规范不代表仓库已公开或已授予分发许可。
