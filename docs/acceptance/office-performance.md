# 身体比例、发型与表情 · M1 / M9 / M16 / M111

## 本机验收

在隔离 Chrome 配置中打开构建后的离线页和本机网页。使用临时公司、虚构成人的五角度合成照片、合成测试信号和示例台词。未将人像、录音、测试公司或浏览器配置加入仓库。

- 按[形象编辑器说明](../guides/office.md#体型与表情)融合五张照片，切换原有比例与自然比例，换西装和长裤，观察肩颈、发束和脚底。在预览中检查走路、打字和开会。保存后核对员工的比例和本机唯一的写实资源，刷新后回到办公室，重开编辑器检查选择和三维形象。
- 在「表情」逐帧检查睁眼、眼睑闭合和重开，切换表情并试无声台词。预览使用和办公室相同的角色。真实会议按新增发言及到场状态播放，不回放历史记录。分别用项目和议程的隔离用例检查入座、发言人、倾听者和中断。
- 选择带静音段和不同频段的本地 WAV，检查开合、圆唇、展唇和静音复位，验证暂停、继续、重播、停止和无效文件报错。检查本机中文朗读的开始和结束。音频由浏览器解码，不采集麦克风，不向服务发送台词或音频。仅允许本机语音，缺少语音时隐藏朗读入口。
- 本机 WebGL 2 使用 Chrome 和 SwiftShader。未测实体触屏、其他显卡、原生桌面播放和满员负载。桌面仅核对媒体来源策略。未运行全量回归。

## 复现与定向测试

运行 `npm run build` 后打开 Consors.html，或用 `npm run start:frontend` 启动本机服务。使用新的浏览器配置，避免改动已有公司。按下列命令每次只运行一条，文件并发为 1。合计 40 项通过，重复验证不重复计数。

```sh
npm run test:module -- tests/office-performance.test.mjs '^M1 '
npm run test:module -- tests/office-performance.test.mjs '^M9 '
npm run test:module -- tests/office-performance.test.mjs '^M16 '
npm run test:module -- tests/office-performance.test.mjs '^M111 '
npm run test:module -- tests/showroom.test.mjs '^M9 '
npm run test:module -- tests/office-interior.test.mjs '^M9 '
npm run test:module -- tests/office-interior.test.mjs '^M16 '
npm run test:module -- tests/office-portrait.test.mjs '^M1 '
npm run test:module -- tests/office-portrait.test.mjs '^M9 '
npm run test:module -- tests/office-face.test.mjs '^M9 '
npm run test:module -- tests/office-appearance.test.mjs '^M1 '
npm run test:module -- tests/office-appearance.test.mjs '^M9 '
npm run test:module -- tests/office-angles.test.mjs '^M9 '
npm run test:module -- tests/office-photo.test.mjs '^M9 '
npm run test:module -- tests/office-production.test.mjs '^正式'
npm run test:module -- tests/gateway.test.mjs '^the offline HTML'
```

## 边界与回退

语音文件按能量和频谱驱动嘴型，不能逐音素对齐，混响、背景音乐和多人录音会造成误差。本机朗读依赖浏览器提供的字词边界和文字节奏。文字会议保持静音，只表现当次新发言的前 400 个字符，离场或换会可以提前结束。形象编辑器内的台词、表情和语音都不进入员工存档。

写实头部按照片中的眼唇边界变形，遮挡、夸张表情或较大的手动调整可能产生局部纹理偏差。旧资源使用估算边缘。长发用分层发束近似，极端动作可能与肩颈相交。二维头像和不支持 WebGL 2 的预览保留静态形象。

只想恢复身材可在「体型」选择「原有比例」。降级前先按[照片写实说明](office-portrait.md)备份，公司导出不包含本机写实纹理。旧版本严格校验形象字段，降级时仅在备份副本的员工外观中移除 `bodyStyle` 后导入旧版。保留新版存档和原浏览器配置。代码回退可撤销本次提交，重新构建网页和桌面资源。
