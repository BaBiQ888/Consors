# 前端传输边界与接口适配

本次迭代覆盖 14 个网页接口。工作节点和支付回调由服务端独立验证，网页不能选择它们，也不能指定网络地址。

## 职责与依赖方向

1. React 面板记录用户选择、授权、运行中状态和取消意图。面板收到的是业务结果或错误，面板不读取页面令牌、不拼接 URL、不解析 HTTP 响应。
2. 应用逻辑决定传哪些材料、如何关联员工与公司、何时核对回执、何时可写存档。比如 [员工工作台](../../frontend/modules/platform/application/workspace.ts) 对任务标识、员工和公司做交叉校验，[工作区](../../frontend/modules/platform/application/persistentWorkspace.ts) 决定访问本地副本或已启用的服务。
3. 按协议划分的适配器负责请求结构、超时和响应解释。它们只依赖共享契约与下层传输，不回引 UI 或业务实现。
4. [HTTP 传输](../../frontend/infrastructure/transport/http.ts) 负责从[共享路径表](../../shared/contracts/api.mjs)选择网页允许的路由、读取当前页面凭证、序列化和发出请求。只发送同源 JSON POST，拒绝重定向，不带 Cookie，不自动重试。调用方不能覆盖地址或请求头。仅动态浏览器关闭命令允许离页保活。

## 接口与状态归属

| 适配器 | 协议 | 业务侧保留的状态 |
| --- | --- | --- |
| [模型](../../frontend/infrastructure/transport/models.ts) | generate、duty 模型验收 | 员工工具许可、样例授权和评估结果 |
| [员工](../../frontend/infrastructure/transport/employees.ts) | duty、harness、tools | 值班队列、延迟确认、员工任务归属 |
| [同步](../../frontend/infrastructure/transport/cloud.ts) | cloud | 页面内存中的登录态、通知和业务版本冲突处理 |
| [网页与外部工具](../../frontend/infrastructure/transport/connectors.ts) | browser、apps、embeddings、dynamic | 选中的资料、输出匹配、确认和回执核对 |
| [执行与文件](../../frontend/infrastructure/transport/execution.ts) | runtime、recipe、workspace、desktop、market | 授权预览、离线工作区、任务进度与交付校验 |

同一 duty 协议有三类调用。值班客户保留 10 秒请求超时，400 和 413 可结束当前提交并写入可读原因。交互式员工请求的 150 秒生命周期与独立 8 秒收尾由工作台管理。模型验收每次调用前核对已授权的网关配置是否有效。服务重启、路由或令牌变化时要求重新确认，禁止复用旧授权发起下一轮。模型选项仅携带公开信息，凭证与配置快照的对应关系仅保存在传输层内存中。

[客户端标识](../../frontend/infrastructure/transport/client.ts) 沿用浏览器持久化键，同一客户端重启后仍可识别存量工作单。页面凭证只在内存中读取和校验。

云端优先读取同步站凭证，兼容本机服务凭证。请求发出前固定动作和会话，401 仅令对应的当前登录失效。切换账号后即使重用表单对象，晚到的旧响应也不能清除新会话。独立同步站没有本机凭证时不允许调用本机接口。离线文件没有任何页面凭证，工作区继续使用本地锁与存储，网络能力明确提示不可用。

## 验收与恢复

[传输回归](../../tests/transport-layers.test.mjs) 逐项检查可用路由、凭证选择、服务切换、取消、错误映射、关闭保活与离线防护。另用原面板和服务测试核对实际请求体、超时与交互。该层不修改数据库、云端登录格式或客户端标识键。回退版本前先核对状态不明的外部提交，避免重复发送。
