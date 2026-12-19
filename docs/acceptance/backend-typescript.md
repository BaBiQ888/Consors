# 后端 TypeScript 迁移验证

2026-12-19 · [开发与回退](../development/backend-typescript.md) · [M68](../../specs/068-m68/plan.md) · [M72](../../specs/072-m72/plan.md) · [M80](../../specs/080-m80/plan.md)

本次只修改实现与维护方式，保留 M 和 A 原有验收结论。环境为 macOS ARM64、Node.js 23.8.0、npm 10.4.0，使用临时目录、合成员工与受控服务，未连接真实模型。每次单独执行 npm run test:module -- 加下表的一行参数，文件并发为 1。重跑不重复计数。

## 源码与运行产物分离 · 2026-12-19

`backend/src/` 有 199 个模块和 4 份手写声明。8 个共享契约的源码保留在 `shared/contracts/`。Git 不再跟踪与源码同目录的 214 个 JavaScript 产物。`backend/dist/` 和 `shared/dist/` 均由构建生成。下文“全部后端业务迁移”记录的是目录调整前的验证结果。

### 构建与分包

- 用 `git checkout-index` 导出暂存源码到临时目录，复用已安装的锁定依赖，确认没有两处 dist 后运行 `npm run check`、`npm run build`。严格类型、516 个源模块、18 个接口、87 份计划和依赖索引均通过。单独运行 `npm run build:frontend` 与 `npm run check:package` 也通过，共核对 1,638 项打包输入。
- 在临时副本执行 `node scripts/release.mjs` 并检查解压目录。前端包只带 3 个共享运行契约，没有后端。后端包带 199 个后端模块、3 个服务包和 8 个共享契约，没有后端源码、临时声明或验收包。完整包另带 4 个验收包。独立网页宿主与后端服务分别从压缩包加载，默认 API 端口匹配。
- 源码包有 203 个后端 TypeScript 文件，没有后端或共享契约的 dist。解压后用同一组依赖重新执行 `npm run build`。`cmp` 核对页面，`diff -qr` 分别核对两处 dist，结果均一致。验证压缩包仅供临时检查，未发布。
- 在临时副本改动一份共享契约产物、额外复制一份带生成标记的过期模块。`npm run check:backend` 以非零退出并列出两项，`npm run build:types` 修复契约并移除过期模块。没有改动工作区中的用户数据。
- 原生递归监听在本机触发 EMFILE。开发入口改为每秒轮询源码元数据，排除 dist 和依赖。用临时的编译及服务进程替身复验首次启动、修改后停服、编译失败后等待、修复后重启和 SIGTERM 清理。未将该验证计为真实 HTTP 联调。

### 分模块回归

单独执行 `npm run test:module --` 加各行参数。42 项通过。双进程网络用例尝试监听 `127.0.0.1` 时收到 EPERM，未能验证真实进程间通信、凭据轮换及重启。未执行全量回归或启动实际部署。

| 文件及可选过滤条件 | 通过 |
| --- | ---: |
| `tests/backend-types.test.mjs` | 4 |
| `tests/architecture.test.mjs '^架构 · (静态\|模块索引)'` | 2 |
| `tests/dependency-boundaries.test.mjs` | 1 |
| `tests/project-conventions.test.mjs` | 5 |
| `tests/design-index.test.mjs` | 3 |
| `tests/transport-layers.test.mjs` | 9 |
| `tests/gateway.test.mjs` | 6 |
| `tests/runtime-gateway.test.mjs` | 4 |
| `tests/m44.test.mjs '^M44 · self-test via'` | 1 |
| `tests/team-deploy.test.mjs '^独立同步站 · 构建上下文'` | 1 |
| `tests/release-inputs.test.mjs` | 3 |
| `tests/split.test.mjs '^独立(进程 · 端口\|后端\|前端)'` | 3 |

## 全部后端业务迁移 · 2026-12-19

原清单中的 132 个手写入口均已迁移，旧文件清单与例外逻辑已经删除。后端 199 个 TypeScript 模块和 8 个共享契约共生成 207 个同名 ESM 文件。类型声明不计入运行模块。backend/generated 下由共享入口单独打包的 7 个文件另行管理。原 132 个入口的 371 个导出名称逐一比对，没有缺失。对外路径与启动方式保留，值班内部的排期、周期与团队工厂改由入口注入仓储及模型依赖。

### 复核结果

npm run build、npm run check、npm run check:package 均通过。检查范围包括 516 个源模块、18 个接口、87 份设计与 1,634 个打包输入。只校验输入，未打包或发布。在临时目录检出暂存内容，复用锁定的已安装依赖。首次类型检查通过，再移除该临时副本中的执行器声明与 207 个同名运行文件，运行 npm run build:types，所有运行文件与提交内容逐字节一致。

- 员工调度、值班任务和组织服务仍使用本域的授权与事务。检查了员工调用登记、同人排队、邀请接受前资料隔离、按观察改派、先入账再发送、未知回执重启后不重发，以及支付通知去重。
- 发现浏览器演练的声明缺少上传回调，已按实际返回值修正。离线手册已展示 .ts 源码，原测试仍查找 scheduler.mjs，已更新为 scheduler.ts 并复验代码跳转、模块引用与返回路径。
- 使用隔离 SQLite、受控模型与 MCP 响应。原员工分层测试有 1 项需要本机工具服务，开放接口有 4 项需要监听 127.0.0.1。环境拒绝监听。保留这些测试，增加共享相同断言的进程内验证。表中仅计实际通过的用例。
- 共 21 个测试文件、101 项定向用例通过。每次只执行一个文件，重跑不重复计数，与前两批存在重叠。没有运行全量回归、真实 PostgreSQL、外部模型或真实支付，没有验证套接字和代理转发。

| 文件与筛选 | 核对重点 | 结果 |
| --- | --- | --- |
| tests/architecture.test.mjs '^架构 · (静态\|模块索引)' | 依赖方向和影响范围 | 2 通过 |
| tests/backend-types.test.mjs | 源码覆盖、拒绝手写脚本、会话和重启 | 3 通过 |
| tests/design-index.test.mjs | 源码定位和反向引用 | 3 通过 |
| tests/employee-layers.test.mjs '^员工分层 · (?!确认后读取 MCP)' | 撤权、会话、失败结算和 MCP 目录重验 | 9 通过 |
| tests/gateway.test.mjs | 模型授权、响应和并发互斥 | 6 通过 |
| tests/invitation-planner.test.mjs | 资料隔离、选择工具与有效观察 | 6 通过 |
| tests/invitation-runtime.test.mjs | 改派、过期回执、撤权和同人串行 | 7 通过 |
| tests/m44.test.mjs '^M44 · (self-test via\|two-language\|process-local\|cancellation\|gateway)' | 容器演练、确认票据、取消和入口授权 | 5 通过 |
| tests/m50.test.mjs '^M50 (local service\|service rejects\|historical preview)' | 工作区防并发覆盖、只读历史与恢复 | 3 通过 |
| tests/m61.test.mjs '^M61 · (本地签名\|交付和账本\|结账超时)' | 离线签名、计费事务和事件重放 | 3 通过 |
| tests/m72.test.mjs '^M72 · (快照\|拒绝跨公司\|每次模型\|子进程\|某一空间\|运行时重启\|模型等待)' | 数据隔离、恢复、去重和事务回滚 | 7 通过 |
| tests/open-api.test.mjs '^进程内' | 开放命令、身份边界、限额与稳定错误 | 4 通过 |
| tests/organization-layers.test.mjs | 角色、账号隔离、租约和重复通知 | 5 通过 |
| tests/release-inputs.test.mjs | 打包路径、软链接和敏感字段 | 3 通过 |
| tests/resource-ports.test.mjs | 缓存、队列、向量、对象和取消 | 9 通过 |
| tests/runtime-duty.test.mjs | 调用登记、团队额度和周期试跑 | 5 通过 |
| tests/runtime-gateway.test.mjs | 统一入口、版本与旧协议 | 4 通过 |
| tests/runtime-harness.test.mjs | 工具观察、回执、重启和撤权 | 7 通过 |
| tests/split.test.mjs '^独立后端' | 仅靠独立 ESM 运行包读取员工会话 | 1 通过 |
| tests/storage.test.mjs '^M79.5 (配置\|SQLite)' | 配置、SQLite 版本与资源释放 | 2 通过 |
| tests/tool-transport.test.mjs | 分页、连接轮换、审批与取消 | 7 通过 |

## 首批 · 统一运行时和员工会话

| 文件与筛选 | 选择依据 | 结果 |
| --- | --- | --- |
| tests/backend-types.test.mjs | 旧文件清单、依赖方向、进程内 HTTP 处理器、真实 SQLite 读写与重启 | 3 通过 |
| tests/runtime-kernel.test.mjs | 跨入口排队、排队撤权、取消、同步登记、回执及重启 | 5 通过 |
| tests/runtime-gateway.test.mjs | v1 与旧入口、错版、越权、字节上限、无自动重发 | 4 通过 |
| tests/runtime-client.test.mjs | 浏览器协商、失败回执、历史查询与取消 | 5 通过 |
| tests/runtime-harness.test.mjs | 不同观察改变下一步、失效回执、工具和撤权 | 7 通过 |
| tests/runtime-duty.test.mjs | 同一内核的值班、团队、额度与周期试跑 | 5 通过 |
| tests/unified-sessions.test.mjs '^(会话队列\|旧会话事务迁移\|未改变的版本)' | 过载、取消、旧库迁移、增量和按员工查询 | 3 通过 |
| tests/session-capacity.test.mjs | 满额、超限旧档、去重和事务失败 | 5 通过 |
| tests/architecture.test.mjs '^架构 · (静态\|模块索引)' | 依赖方向、旧路径仍可定位新源码与上游 | 2 通过 |
| tests/design-index.test.mjs | 离线设计、源码和反向引用 | 3 通过 |
| tests/release-inputs.test.mjs | 发布路径、软链接、示例凭据边界 | 3 通过 |

首批共 45 个不同用例通过。npm run build:backend、npm run build:frontend、npm run build:verification、npm run check 与 npm run check:package 通过。后端编译检查包括 7 个后端源文件和 1 个共享契约，旧模块清单剩 137 项。检查发布输入未生成压缩包或发布版本。首次运行 npm run specs:sync 时发现验收文件尚未写入，补齐本文后重建并复验通过。

## 第二批 · M33 模型接入

本批增加 6 个后端源文件及 1 个共享契约。两批共 13 个后端 TypeScript 模块和 2 个共享契约。旧模块清单剩 132 项。供应商返回的 choices 需为数组，非数组伪装的选项会被拒绝。适配器内部未识别的异常统一隐藏。API 地址、正常响应、凭据来源、审批及账本均沿用原约定。

| 文件与筛选 | 验证范围 | 结果 |
| --- | --- | --- |
| tests/model-provider.test.mjs | 适配器替换、失败释放、授权和两组模拟目标隔离 | 3 通过 |
| tests/gateway.test.mjs | 旧生成入口、请求认证、阻止并发重复调用、供应商错误和用量 | 6 通过 |
| tests/m33.test.mjs '^M33 · (config\|cost comparison)' | 不允许的来源、凭据和报价，别名与价格比较 | 2 通过 |
| tests/service-resources.test.mjs '^资源 · (供应商\|网页在解析\|等待首字节)' | 响应字节、超限取消、到期和清理 | 3 通过 |
| tests/split.test.mjs '^独立后端' | 独立临时目录只含后端 ESM 和运行依赖，不安装 TypeScript。读取员工会话并调用受控模型 | 1 通过 |

第二批 15 项通过，两批合计 60 个不同用例通过。npm run build、npm run check、npm run check:package 通过。另复测员工、值班与进程内兼容用例，未重复计数。仅检查打包输入，没有发布版本。

## 前两批验证边界

tests/unified-sessions.test.mjs 首次运行 3 项通过，实际双端口用例监听 127.0.0.1 时返回 EPERM。单独使用 '^实际双端口' 复测仍被拒绝。保留原测试，另以进程内 Request 调用同一 HTTP 处理器，覆盖新旧入口复用会话、重复回执、跨公司和客户端隔离、偏好更新冲突以及重启读取。该证据不覆盖真实套接字、端口转发与网络中断。未运行全量回归、真实 PostgreSQL、外部模型与最低支持版本的 Node.js。
