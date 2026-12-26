# M66 交付打包 · 技术设计

## 职责与边界

从已完成 M65 审批的项目导出选定任务的最新稿。默认排除来源文件，用户可另行附带原文。交付范围不含员工档案、历史稿或退回意见。整包校验用于检查一致性，来源真实性需与可信摘要比对。

## 入口与依赖

[PackagingPanel.tsx](../../frontend/modules/projects/views/PackagingPanel.tsx) 调用 [packProject](../../frontend/modules/projects/application/packaging.ts) 生成预览，再经 `verifyPackage` 核验。Word 由 M58 的 [prepareDesktopFile](../../shared/domain/projects/desktopActions.ts) 编码，浏览器请求下载时写入供 M67 读取的导出事件。

## 数据与接口

`PackageOptions` 指定任务编号及是否附带来源。`ProjectPackage` 返回 ZIP 字节、文件名、清单及整包 SHA-256。每项同时生成 Markdown 和 DOCX，另附 `manifest.json` 与 `SHA256SUMS`。

## 关键流程与设计取舍

先复查项目历史及整图审批，再挑选字段。文件使用序号和版本命名，固定时间与排序使生成结果可复现。核验时只读取有界、无压缩的外层文本条目，根据正文重建整包逐字节比对。关联当前项目时另查项目身份与批准内容。

## 异常与验证

超过 2 MB、重复路径、内容或目录被改动均拒绝。预览后改变审批或下载范围需重新核对。[m66.test.mjs](../../tests/m66.test.mjs) 覆盖部分选择、旧包、摘要、损坏包和离线接收方核验。Office 实机编辑另验。
