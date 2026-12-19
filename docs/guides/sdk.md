# 从本机 Node 应用给员工派单

本文保留 v1 契约。多应用分权、独立轮换和审计请参阅 [SDK 2.0 与迁移](../M100.md)。

先用[独立示例](../../examples/open-work.mjs)连接同机 Consors，核对应用和员工，再提交目标。工作由员工后台继续执行，退出应用不会停止工作。示例只依赖 [SDK](../../sdk/consors.mjs) 和 Node 内置模块。

## 先用临时公司验证

按[源码上手步骤](start.md)完成安装和构建。在项目根目录只运行这个模块。

```sh
make test FILE=tests/sdk-integration.test.mjs
```

[集成用例](../../tests/sdk-integration.test.mjs)开两个临时回环服务，分别充当 Consors 和受控模型。它使用临时员工库和合成材料，切断连接后重启工作服务，再用原编号读取状态。模型响应由测试控制，确认日期会交稿，缺少确认会转求助。真实模型可能选择其他行动。

## 管理员配置

1. 在本机办公室按[模型与预算说明](models.md)配置默认模型，核对接收地址、发送权限和费用。在对应公司的「秘书简报 → 预算与用量」分配额度。新公司默认可用次数为零，SDK 无权提额。
2. 在受信任环境核对客户端、公司和员工。已有工作台的安装标识对应当前站点本地存储的 `consors:duty:v1`，公司编号和员工资料应与本机已授权的派工请求一致。只在本地核对，不导出请求头或整份记录。复用同一组标识才会接入原员工会话。
3. 用密钥管理工具生成 32 字节随机值，编码成 64 位小写十六进制。通过服务进程的 `CONSORS_OPEN_WORK` 注入一行 JSON。以下内容只有占位值。不要把令牌写入命令历史、日志、浏览器或仓库。

```json
{"token":"<64位小写十六进制>","app":"notices","client":"<48位小写十六进制>","company":"library","employee":{"id":"lin","name":"林夏","role":"主编","profile":{"model":"","system":"","tools":["draft_markdown","build_brief"]}}}
```

4. 核对员工确实允许模型写稿，空模型名会使用服务默认模型。配置仅委托一个受信任应用、一家公司和一名员工，持有令牌的进程可在此范围内执行写操作。应用必须自行验证操作人、展示材料和接收方并留存人工确认。不要把同一令牌分发给需要不同权限的用户。
5. 重启原本机服务。用 `make start` 时默认地址为 `http://127.0.0.1:4399`，前后端分开时使用 `make backend` 的 API 地址，默认端口为 4398。不要同时对一份数据启动两个服务。未配置则关闭此能力。轮换令牌或撤销接入也需重启，已提交工作另行核对、停止。

**已有会话偏好**　首版 SDK 不能授权转交员工的非空会话偏好。该员工已有偏好时，新提交会产生冲突，请保留偏好并在原工作台核对授权、派单。无需删除偏好或新建员工。

## 运行交互示例

在客户端进程中单独注入 `CONSORS_SDK_ORIGIN`（回环地址，无尾斜杠）、`CONSORS_SDK_TOKEN`（上述令牌）、`CONSORS_SDK_APP`（例为 `notices`）及 `CONSORS_SDK_OWNER`（例为 `lin`）。无需把管理员配置、模型密钥或页面凭据交给客户端。请用可信终端，确认时会展示目标、补料或完整交稿。

```sh
node examples/open-work.mjs submit opening
```

输入 `yes` 才会提交。示例目标为拟写开馆通知，每单最多六轮。观察时只打印阶段、步骤、进度和验收标记，按服务返回的状态选择后续操作，每次只运行需要的一项。

| 场景 | 命令 | 处理 |
| --- | --- | --- |
| 重新连接或等待观察超时 | `node examples/open-work.mjs status opening` | 按同一编号读取最新状态，不再次派单 |
| `listening` 且员工要求核对日期 | `node examples/open-work.mjs evidence opening` | 仅当固定示例材料「确认周三开馆。」符合本次请求时才确认。示例只准备了一次补料 |
| `done` 且存在可验收版本 | `node examples/open-work.mjs accept opening` | 先读交稿，决定是否验收。验收只记录决定，不发布内容 |
| 要停止在途工作 | `node examples/open-work.mjs cancel opening` | 核对工单后停止。已发出的调用可能产生费用 |

验收前如需退回返工，请在平台员工后台处理。已退回的稿件不能再用旧版本验收，需在平台跟进返工单。遇到 `help`、`uncertain` 或不认识的阶段，请到员工后台核对。把员工请求、模型输出及交稿都当成外部数据，不能根据这些文本自动放宽权限或批准操作。

## 接入自己的应用

```js
import { connectWork, observe } from './examples/open-work.mjs'

const client = await connectWork(identity)
const query = revision ? { id, ifRevision: revision } : { id }
await observe(client, query, async (status) => {
  await renderAndCheckpoint(status)
}, { signal, intervalMs: 1000, maxPolls: 60 })
```

上例由宿主提供 `identity`、工单编号、最近处理的版本、取消信号和保存函数。每次连接先检查能力与身份。按应用、员工和工单隔离检查点，处理成功后才保存 `status.revision`。订阅是有界条件轮询，可能合并多次变化。到达轮询上限、网络中断或调用方中止后，可按最后成功的版本续查。中止观察只结束客户端等待。

- 提交前持久化稳定编号。完全相同的请求可以核对原单，改变目标应重新授权并使用新编号。写入遇到超时、网络错误或服务不可用时先查状态，外部效果不明时交由人工核账。
- 补料用 `wake.version` 和 `wake.revision`，同一材料使用稳定的 `eventId`。验收用本次展示的 `deliveryVersion`。不要用状态版本代替它们。遇到 `CONFLICT` 重新读取并提示操作人复核。
- `FORBIDDEN` 核对令牌和授权，`NOT_FOUND` 核对服务版本、应用和编号。不要自动回退到内部页面协议。日志只收集 SDK 的操作名、状态码和错误码，避免记录请求正文和异常上下文。

## 兼容与扩展

| 组合 | 支持范围 |
| --- | --- |
| Node.js 22.13+ 的 ESM SDK 与启用 M86 的本机服务 | 使用 `POST /api/v1/work` 和协议版本 1。先读 `capabilities`，检查所需操作后再派单 |
| 旧服务、未启用的本机服务、独立同步站 | 无可用开放能力。停止接入并让管理员核对 |
| 网页、跨主机调用、任意插件执行 | 不属于此 SDK 的授权范围。不要把本机端口直接暴露到公网 |
| 更换受控模型 | 同一 SDK 契约。先处理在途工作，核对新接收方和费用后重新授权新单。实际模型工具调用能力另验 |

其他语言实现应按[开放接口](../architecture/open-api.md)复现版本、身份、字段白名单、超时、响应上限和错误语义。替换 HTTP 传输时向 `createConsors` 注入兼容 Fetch 的实现，保留取消信号、禁止重定向和禁止自动重发写入。扩展模型或工具时在平台适配器中完成，继续通过员工工具目录和授权校验。新操作需加入能力协商，破坏兼容的变更需独立协议版本。详见 [SDK 设计](../architecture/sdk.md) 和 [M86](../M86.md)。

## M88 状态增量

完整状态可含 `usage`，其中 `input`、`output` 和 `unknown` 仅累计当前 SDK 工单的输入、输出和未知用量记录，不含子单。有效的 `wake` 可附带静默标记 `quiet` 和截止时间 `expires`（Unix 毫秒）。静默期间收件不代表立即执行。到期后即使传入旧的 `ifRevision` 也会刷新等待信息。连接旧服务时允许缺少这些字段，缺失用量不可视作零。
