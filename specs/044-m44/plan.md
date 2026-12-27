# M44 代码运行 · 技术设计

## 职责与边界

固定程序核对一列整数，自定义程序需要本机 Docker。两条路径独立授权，独立同步站均不开通。自定义程序缺少镜像时仍可编辑，服务不会改用宿主解释器执行。需要专用语法的离线计算由 M39 负责。

## 入口与依赖

[Operations.tsx](../../frontend/app/Operations.tsx) 在同一入口挂载 [Recipes.tsx](../../frontend/modules/tools/views/Recipes.tsx) 和 [RuntimePanel.tsx](../../frontend/modules/tools/views/RuntimePanel.tsx)。可接收 M45 表格，汇总结果交给 M43，运行编号关联到 M47。

## 数据与接口

[recipe.ts](../../shared/domain/tools/recipe.ts) 的 `columns` 提取完整整数列，服务端 [recipes.ts](../../backend/src/modules/tools/recipes.ts) 的 `handleRecipe` 仅接收统计动作、确认和整数。自定义路径由 [共享契约](../../shared/domain/tools/runtime.ts) 定义 `Job`、`Preview` 与 `Outcome`，经 [runtime](../../frontend/modules/tools/application/runtime.ts) 访问本机服务。

实现分层见[PanelExtras.tsx](../../frontend/app/workbench/PanelExtras.tsx)、[registry.ts](../../frontend/app/workbench/registry.ts)。

## 关键流程与设计取舍

浏览器将汇总值与 Python、Node.js 两份结果逐项核对。[runtime.ts](../../backend/src/modules/tools/runtime.ts) 的 `createRuntime` 给源码、输入、依赖和本地镜像签发一次性预览凭证。执行前重新检查镜像，容器禁网、只读并限制资源，停止时移除对应容器。

## 异常与验证

自检入口识别符号链接，缺镜像须明确失败。[m44.test.mjs](../../tests/m44.test.mjs) 验证授权、容器参数和自检入口，[automation.test.mjs](../../tests/automation.test.mjs) 核对双程序。真实容器执行另需可用 Docker。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 公司助手对话回执

容器返回失败时，写入失败轨迹，保留有限的运行诊断供本人查看。公司助手显示警告并停止，不将异常输出存为成功文档。见[回执复验](../../tests/goal-receipts.test.mjs)和[逐项验收与限制](../../docs/acceptance/M110-dialogs.md)。

公司助手区分本地受限语言与禁网容器，目录公开支持的语言、源码及文档字段。验收运行时先取得本机实际就绪状态与离线包，再核对容器返回的成功回执及办公文档中保存的标准输出。查询通过不等同于执行通过。
