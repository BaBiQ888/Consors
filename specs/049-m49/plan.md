# M49 动态浏览器 · 技术设计

## 职责与边界

把动态页面的结果交给员工处理。内置演练、匿名访问及本人操作的专用窗口分别管理会话。演练只用虚构访客，专用窗口内的登录和文件选择留给本人。

## 入口与依赖

[DynamicBrowserPanel.tsx](../../frontend/modules/tools/views/DynamicBrowserPanel.tsx) 负责查询、上传预览和逐次确认，[DynamicBrowserWindow.tsx](../../frontend/modules/tools/views/DynamicBrowserWindow.tsx) 接收专用窗口下载。用户可将已核对的表格送往 M50，演练结果也可交给 M48。

## 数据与接口

[dynamicBrowser.ts](../../frontend/modules/tools/application/dynamicBrowser.ts) 用 DynamicBrowserCommand 描述请求，BrowserView 区分演练表格与公开页面。mountLocalSite 在 Shadow DOM 中驱动表单，dynamicRequest 调用本机服务，inspectBrowserResult 检查站点和返回结构。

## 关键流程与设计取舍

[createDynamic](../../backend/src/modules/tools/browser.ts) 为演练与匿名页面建立独立上下文。演练下载要与页面逐行相符。匿名模式限制同源 GET。[createWindow](../../backend/src/modules/tools/window.ts) 单独核对可信站点，最新 CSV 只读一次。

## 异常与验证

切换面板或触发 pagehide 时清空预览并请求关闭会话。关闭请求启用 keepalive，断线后由服务端到期清理。[m49.test.mjs](../../tests/m49.test.mjs) 与 [window.test.mjs](../../tests/window.test.mjs) 覆盖表单事件、刷新、过期和受控传输。独立浏览器及真实站点应分别验证。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 0.74.0 执行与资源约束

浏览器下载由单次操作持有读流。替换或关闭时取消旧流并核对结果归属，避免旧内容滞留或覆盖当前下载。

[实现](../../backend/src/modules/tools/browser.ts) · [设计与恢复](../../docs/architecture/storage-performance.md) · [storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

## 关闭与中断

[匿名浏览器](../../backend/src/modules/tools/browser.ts)与[专用窗口](../../backend/src/modules/tools/window.ts)持有启动中的 Promise，等待启动结算后关闭，清理期间保留并发名额。专用窗口的关闭、断开和超时共用清理结果。[操作面板](../../frontend/modules/tools/views/DynamicBrowserWindow.tsx)无论回执如何都丢弃本轮票据与预览，仅在明确关闭后记录成功。用[浏览器实测](../../tests/chromium.test.mjs)核对关闭、进程退出和下载，用[窗口测试](../../tests/window.test.mjs)核对异常回执。

验收时单列匿名会话与本人专用窗口。匿名访问保留真实浏览器、网络中继和短期会话，源网页来自临时 HTTPS 站点。窗口列表仅证明当前允许的来源，不能证明本人完成登录或下载。
