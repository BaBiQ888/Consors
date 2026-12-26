# M39 代码沙箱 · 技术设计

## 职责与边界

仅在当前页面解释执行专用语法，输入是用户挂载的文本副本。程序无法访问网络、宿主路径或公司存档。需要通用 Python 或 JavaScript 的工作交给 M44 独立授权。

## 入口与依赖

[SandboxPanel.tsx](../../frontend/modules/tools/views/SandboxPanel.tsx) 接收 M38 摘录、用户输入或选择的 UTF-8 文件。复用 M18 [documentsRead.ts](../../frontend/modules/projects/application/documentsRead.ts) 的 `delimited` 解析 CSV。选中的产物可下载或交给 M13、M40、M43、M44。

## 数据与接口

[sandbox.ts](../../frontend/modules/tools/application/sandbox.ts) 以 `VirtualFile` 表达文件名和文本。`Job` 绑定公司、员工、源码和输入。`inspect` 调用 `compile` 校验权限、文件名和语法，返回列出可写文件的 `Preview`。`execute` 成功后返回包含文件、步数和字符数的 `Result`。

## 关键流程与设计取舍

授权只消费一次，执行前重新编译并比较完整预览。每次运行独立维护变量、分组及输出。解释器定期让出控制权以便停止，同时限制处理量、六万步、五秒和三万输出字符。模型可另行起草源码，草稿仍须复核。

## 异常与验证

停止、超限或解释错误时不交付半成品。下载和转交前再次核查员工权限。[m39.test.mjs](../../tests/m39.test.mjs) 验证隔离、计算、取消、授权消费及面板文件转交。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)

## 公司助手工具边界

本地虚拟文件程序可按员工引用本对话最近一次起草的版本。私有源码保留在以会话为键的弱引用表，只接受同公司同员工的有效会话。引用草稿时如果附有文件，必须明确挂载它的虚拟文件名，不能只交内联文本。工具观察只标记是否挂载和是否另存，原稿与附件正文只在本机预览。引用草稿与另行提供源码互斥，仍要预览并逐次确认运行。沿用原权限、虚拟文件沙箱与步数限制，退出会话后请重新起草。现有直接传入源码的请求保留。[线上验证范围](../../docs/acceptance/M110-online.md)
