# M28 本地存档保护 · 技术设计

## 职责与边界

保护浏览器同源工作区，避免旧页覆盖较新内容。保存失败时保留本页变更供下载。历史副本由用户主动创建，恢复时新增独立公司，原公司保持不变。

## 入口与依赖

[main.tsx](../../frontend/app/main.tsx) 启动时调用 startWorkspace，[StoragePanel.tsx](../../frontend/modules/platform/views/StoragePanel.tsx) 展示状态、下载和恢复操作。版本读写复用 M22 的 [prepareSnapshot 与 inspectSnapshot](../../frontend/modules/platform/application/cloud.ts)，排除本机执行权及私有数据。

## 数据与接口

[storage.ts](../../frontend/modules/platform/application/storage.ts) 的 WorkspaceStore 保存初始化数据、上次持久化的原始字符串及被拒的 Save。inspect 比较存储现值，persist 写入后再次检查。saveVersion 使用独立键，versions 枚举降序记录，readVersion 在读取时重新校验。

实现分层见[snapshot.ts](../../shared/domain/office/snapshot.ts)。

## 关键流程与设计取舍

支持 Web Locks 时只给一页编辑权，pagehide 释放后旧页保持只读。无锁环境采用写前和写后比对，无法保证两个真正同时写入的页面具备原子互斥。独立版本最多保留十二份，满额需显式清理。

## 异常与验证

损坏、不可访问、配额不足与冲突分别提示，损坏档案不会被初始示例覆盖。[m28.test.mjs](../../tests/m28.test.mjs) 用模拟窗口验证旧写拒绝、配额重试、租约失效、冲突下载和副本恢复。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
