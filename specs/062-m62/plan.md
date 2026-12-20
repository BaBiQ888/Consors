# M62 Mac 客户端 · 技术设计

## 职责与边界

桌面端把单文件工作台封装为 macOS 应用，离线启动、窗口隐藏与恢复均由客户端负责。连接本机服务要另行确认，服务窗口使用临时会话，不继承离线页的原生控制权限。

## 入口与依赖

[build-mac.mjs](../../scripts/build-mac.mjs) 读取页面版本与摘要并嵌入资源。[MacHostPanel.tsx](../../frontend/modules/office/views/MacHostPanel.tsx) 可跳转 M42 消息中心、M58 桌面操作和 M60 调度。原生 [Client](../../mac/Consors.swift) 管理菜单栏、WebKit 和系统通知。

## 数据与接口

只有内置页主框架可发送 `status`、`hide`、`service`、`notifications`、`test`、`update`。返回版本和开关状态。未读数增加且用户已开启通知才提醒，通知不含公司正文。

## 关键流程与设计取舍

默认不联网更新。配置清单和公钥后，[Channel62.verify](../../mac/Updates.swift) 检查 HTTPS 同主机下载地址、大小、Ed25519 签名及数字版本。用户同意下载后，`Release62.verifyPackage` 比较长度与摘要，通过系统安装签名和评估才允许交给安装器。

## 异常与验证

版本不符时禁用桥接，拒绝降级和改包。[m62.test.mjs](../../tests/m62.test.mjs) 模拟桥接与配置，原生 `--self-test` 检验资源、来源隔离及签名向量。菜单恢复、通知送达与正式安装另需实机交互。

## 本机复验

增加可选 `--window-self-test`，以非持久 WebKit 实例验证关窗隐藏与菜单栏恢复同一视图。只在此模式禁用通知、桥接与更新。常规启动路径不变。 [验证记录](../../docs/acceptance/local-follow-up.md)
