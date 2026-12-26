# 照片写实 · M1 / M9

## 本机验证

本次使用临时公司、独立的 Chrome 配置和虚构成年人的合成照片。一个样本有正脸、左右斜侧和左右侧面，另一个样本是短发单人正脸。没有把测试照片或浏览器数据放进仓库。

- 在档案中选取五张照片，核对角度切换、写实和原风格切换、仅用正脸比较时禁止保存。采用并精调，把鼻尖突出设为 18。保存、刷新、回到办公室和近景，核对同一引用、五官、肤色和头发。预览站立、走路、坐下、打字、开会，观察转头和入座。
- 保存前查询 IndexedDB，没有已写入的草稿。保存后仅新增一条资源。切回原风格再撤销、保存，资源仍在。再次切回并保存，资源删除。公司导出和从外部恢复均移除引用。
- 招聘中取消生成，不产生资源。应用写实形象后重新打开编辑，提交前没有写盘，确认入职后员工引用和资源一致。模拟拒绝访问 IndexedDB，更换照片并保存时显示失败，保留原员工。重开显示缺失提示与参数形象。
- 渲染用 Chrome WebGL 2 和 SwiftShader。检查正面、斜面、侧面、发际线和肩部衔接。未覆盖实体触屏、其他显卡或满员同时渲染。肤色和发型受光照与背景影响，侧后脑、头发和耳朵为近似。保留照片表情，没有语音口型或逐帧表情驱动，也没有量化身份相似率。

## 复现

从仓库根目录运行 `npm run build`。离线打开构建出的 Consors.html，或用 `npm run start:frontend` 启动本机网页。按[照片写实](../guides/office.md#照片写实)操作。只在隔离配置中验证删除和异常，换来源后本机纹理不共享。

每次只执行下列一条命令，文件并发为 1。本次共通过 28 项。

```sh
npm run test:module -- tests/office-portrait.test.mjs '^M1 '
npm run test:module -- tests/office-portrait.test.mjs '^M9 '
npm run test:module -- tests/office-appearance.test.mjs '^M1 '
npm run test:module -- tests/office-appearance.test.mjs '^M9 '
npm run test:module -- tests/office-face.test.mjs '^M1 '
npm run test:module -- tests/office-face.test.mjs '^M9 '
npm run test:module -- tests/office-angles.test.mjs '^M1 '
npm run test:module -- tests/office-angles.test.mjs '^M9 '
npm run test:module -- tests/office-photo.test.mjs '^M1 '
npm run test:module -- tests/office-photo.test.mjs '^M9 '
npm run test:module -- tests/office-production.test.mjs '^正式'
```

## 兼容与回退

旧形象省略 portrait。发布旧版前先在写实员工的「脸型」中切回原有风格并保存，或用新版导出参数存档。旧版严格校验外观字段，不能直接读取带新引用的工作区。回退本次提交后重新构建，复测原有形象和多角度捏脸。删除公司、异常断电或撤销存储权限可能遗留孤立记录。彻底清理时先确认同一浏览器来源下所有公司都不再需要写实资源，再在开发者工具中单独删除 consors-portraits 库。清理整个站点也会删除公司工作区。
