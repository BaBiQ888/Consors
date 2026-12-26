# 本机录音克隆、语气和声画同步 · M1 / M9 / M16

## 复现和观察

使用独立检出目录、空白浏览器配置、临时公司和合成录音。安装 `npm ci`、`npm run build`、`npm run setup:voice` 后 `npm start`，或启动独立前后端。参照[操作步骤](../guides/office.md#克隆我的音色)。旧版可选语音包已有的八种普通话音色继续可用。新包增加[两个固定版本的 ONNX 模型](../../THIRD_PARTY_NOTICES.md)。本次用已有的锁定依赖及校验后的本机模型运行，未在全新机器重装。

- 在 macOS、Chrome、WebGL 2 与 SwiftShader 中用合成音频验证。未授权时上传按钮禁用，提取后员工尚无音色引用，试听欢迎语显示「欣喜」。保存后仅有一个 IndexedDB 键。重载后试读问句显示「询问」。移除后取消仍保留原键，再次移除并保存后键和引用均消失。没用真人样本。
- 在临时公司给第一人保存音色，刷新后打开扬声器并启动会议演示。先后收到欣喜和询问两段语音，分别为 100,800 和 82,800 个采样。首人携带音色特征，次人仅有基础声线。静音后字幕消失，未再发起新合成。另用测试覆盖项目、议程、打断、预取与同一基础声线的不同员工。
- 以晓晓合成“大家好，这个声音仅供测试。今天我们一起聊聊新的计划。”，长 5.675 秒，转 22.05 kHz 单声道 PCM16，作为独立参考。分别用小贝、云希合成“欢迎大家来到我们的办公室。今天的安排你觉得怎么样？”，在服务层单次传入整段。换声前后各为 156,000 和 132,000 个 24 kHz 采样，均与音素帧数乘 600 相等。对合成波形重新提取向量，与参考向量的余弦相似度分别由 0.709 到 0.867、0.388 到 0.873。指标使用同一提取器，反映特征变化，不能视为独立听辨、真人还原率或身份认证。
- 合成后在播放端改变轻微音调走势，并用相同函数的逆映射校正音素时间。检查 25 毫秒模型边界附近的实际波形，以 5 毫秒窗口寻找开合变化，校正幅度不超过 10 毫秒。安静时抑制张嘴，闭唇音保持闭合。节拍带动头部和双手，手动表情覆盖自动眉眼。窗口大小不代表误差上限，未逐帧人工标注自然语音。设备延迟与掉帧仍会影响观感。

## 定向回归

只覆盖形象持久化、预览、合成与转换、三维动作、会议播放、网页和本机服务边界。以下按模块逐条运行，文件并发 1，共 35 项。

```sh
npm run test:module -- tests/office-voiceprint.test.mjs '^M1 '
npm run test:module -- tests/office-voiceprint.test.mjs '^M9 '
npm run test:module -- tests/office-voiceprint.test.mjs '^M16 '
npm run test:module -- tests/office-speech.test.mjs '^M1 '
npm run test:module -- tests/office-speech.test.mjs '^M9 '
npm run test:module -- tests/office-speech.test.mjs '^M16 '
npm run test:module -- tests/office-performance.test.mjs '^M1 '
npm run test:module -- tests/office-performance.test.mjs '^M9 '
npm run test:module -- tests/office-performance.test.mjs '^M16 '
npm run test:module -- tests/office-appearance.test.mjs '^M1 '
npm run test:module -- tests/office-portrait.test.mjs '^M1 '
npm run test:module -- tests/office-portrait.test.mjs '^M9 '
npm run test:module -- tests/showroom.test.mjs '^M9 '
npm run test:module -- tests/architecture.test.mjs '^架构 · 实际 HTTP'
npm run test:module -- tests/gateway.test.mjs '^the offline HTML'
npm run test:module -- tests/split.test.mjs '^独立后端'
```

## 限制和回退

语气规则只读短句，区分陈述、询问、欣喜、提醒、强调与安抚。复杂上下文、方言、多人、音乐及反讽可能造成误判。音量与过零检查只能筛掉部分低质量录音，不验证本人身份。用户应确认授权。应用不会写入原始录音，特征保留在当前站点的浏览器存储中，同一浏览器配置的使用者可能访问。公司导出与导入会剔除引用。未覆盖原生桌面、跨设备、多人并发压力、外部模型实际开会、独立人类听评或全量回归。

关闭扬声器停止播放。要恢复预设音色，移除克隆音色并保存。旧版回退前先逐人移除，导出公司备份，在独立目录撤销对应提交、重新构建并重启前后端。按需停止服务并移除可选安装目录下的两个 tone 模型文件。不要删除其他本机数据。
