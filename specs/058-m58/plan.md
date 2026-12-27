# M58 桌面操作 · 技术设计

## 职责与边界

根据已预览的正文制作可编辑文稿。浏览器下载、本机写入和打开应用分别由用户触发，写入范围限定为当前客户端与公司的交付目录。

## 入口与依赖

[DesktopActionsPanel.tsx](../../frontend/modules/projects/views/DesktopActionsPanel.tsx) 复用 M18 的文稿读写能力。转交 M60 调度或 M63 项目排期时仅带文本、文件名或标题及目标等信息，不上传本机路径与二进制文件。

## 数据与接口

[desktopActions.ts](../../frontend/modules/projects/application/desktopActions.ts) 中 importDesktopFile 提取可编辑副本，[prepareDesktopFile](../../shared/domain/projects/desktopActions.ts) 把 DesktopActionInput 和 DesktopFormat 转为 PreparedDesktopFile。Excel 按制表符拆列并增加原文行号。Word 保留分级标题，纯文本使用 UTF-8。

## 关键流程与设计取舍

[createDesktop](../../backend/src/modules/tools/desktop.ts) 从正文重新编码，预览返回大小、摘要和两分钟有效的单次凭证。确认后写入临时文件并以独占方式发布，禁止覆盖同名文件。打开或定位共用另一张单次凭证，操作前重新校验文件。

## 异常与验证

跨公司、重复、过期和文件被替换的请求均会拒绝。[m58.test.mjs](../../tests/m58.test.mjs) 在临时目录写入并读回三种文件，验证并发保存、链接和撤销。打开应用通过替身检查参数，实际 Office 排版与启动需在 Mac 验证。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 0.74.0 执行与资源约束

桌面预览只保留已授权的必要内容。退出、切换窗口或文件时释放旧引用，避免预览持有整个工作区。

[实现](../../backend/src/modules/tools/desktop.ts) · [设计与恢复](../../docs/architecture/storage-performance.md) · [storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

## 本机复验

原文交付启用 `preserveNumericText`。数字转回字符串时若改变写法，则按文本写入。已损失的格式只能从原文重新生成。 [验证记录](../../docs/acceptance/local-follow-up.md)

### 公司助手的单次授权

桌面写入和打开或定位各自使用确认卡。它们会生成独立文件或请求系统处理文件，不能像修改公司内部草稿一样自动确认。列举、读回和浏览器下载沿用原来的本机处理。验收时核对文件名、预览摘要和实际落盘内容，访达仅核对系统接收定位请求的回执。
