# M67 项目回放 · 技术设计

## 职责与边界

按事件还原每项任务在指定时刻的版本和状态，定位返工及下游失效原因，输出不含业务正文的复盘统计。回放不改变项目状态，不重复执行任务。

## 入口与依赖

[PlaybackPanel.tsx](../../frontend/modules/quality/views/PlaybackPanel.tsx) 支持播放、暂停、变速和跳转。读取 [deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) 保存的 `ProjectEvent`，包括 M63 建立与调整、M64 开始与交稿、M65 审批及失效、M66 请求导出。

## 数据与接口

[playback.ts](../../frontend/modules/quality/application/playback.ts) 的 `replayProject` 接收项目和从一开始的事件位置，返回 `ReplayRow` 列表及汇总。行包含当前阶段、版本和变化位置。统计分别计算执行尝试、并发峰值、首次通过、退回次数和受影响任务数。

## 关键流程与设计取舍

初始行一律待执行，只重放截至指定位置的事件。同一毫秒内仍按追加顺序区分先后。`playbackCause` 跳过连续失效事件，核对时间和依赖关系后才关联上游操作。`playbackReport` 用任务和员工序号、固定枚举和相对时间导出整段历史。

## 异常与验证

缺失或异常耗时显示未知，合法零耗时保留。切换项目时取消旧计时器。[m67.test.mjs](../../tests/m67.test.mjs) 比较同刻并发、重复返工和脱敏导出，并检查播放控制及跨项目切换。
