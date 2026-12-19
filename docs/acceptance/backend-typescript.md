# 后端 TypeScript 迁移验证

2026-12-19 · [开发与回退](../development/backend-typescript.md) · [M68](../../specs/068-m68/plan.md) · [M72](../../specs/072-m72/plan.md) · [M80](../../specs/080-m80/plan.md)

本次只修改实现与维护方式，保留 M 和 A 原有验收结论。环境为 macOS ARM64、Node.js 23.8.0、npm 10.4.0，使用临时目录、合成员工与受控服务，未连接真实模型。每次单独执行 npm run test:module -- 加下表的一行参数，文件并发为 1。重跑不重复计数。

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

## 未覆盖

tests/unified-sessions.test.mjs 首次运行 3 项通过，实际双端口用例监听 127.0.0.1 时返回 EPERM。单独使用 '^实际双端口' 复测仍被拒绝。保留原测试，另以进程内 Request 调用同一 HTTP 处理器，覆盖新旧入口复用会话、重复回执、跨公司和客户端隔离、偏好更新冲突以及重启读取。该证据不覆盖真实套接字、端口转发与网络中断。未运行全量回归、真实 PostgreSQL、外部模型与最低支持版本的 Node.js。未迁移的手写模块不在本次严格类型检查范围。
