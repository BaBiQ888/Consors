# 员工声音、会议发言和口型 · M1 / M9 / M16

## 复现

在有 npm、curl 和网络的开发机运行 `npm ci`、`npm run build`、`npm run setup:voice`，再运行 `npm start`，按[员工音色与会议声音](../guides/office.md#员工音色与会议声音)操作。可选安装依赖及模型原版约 332 MB，[含克隆的新版](office-voiceprint.md)约 496 MiB，语言处理和合成在本机完成。独立前后端部署只需给后端安装语音包，更新接口后两个进程都要重启。无需把模型放进网页或提交到仓库。

- 在独立浏览器配置和临时公司中用虚构成年人的合成照片检查写实形象。用两个音色试听同一句话，检查音素提示、暂停、恢复、停止、入座、保存和刷新重开。确认音频不同，员工档案只多出音色编号。
- 开启「会议与汇报」，播放会议演示。员工到场后轮流讲话，核对发言人、字幕和声音，静音停止。真实会议的增量发言、打断和回放隔离另用受控项目与议程验证。汇报使用现有气泡，不能超出汇报停留时间。
- 本机 macOS、Chrome、WebGL 2 与 SwiftShader。用同一句示例台词通过八个音色，实际解码长度从 81,600 到 103,800 个采样点，每一条均等于模型帧数之和乘 600。首条包含模型加载，约 4.3 秒，随后短句约 1.9 到 2.2 秒。数据只代表本机这次样本。
- 音素与音频源自同一次合成，时间分辨率 25 毫秒。口型是分组近似，无法保证每个音素都能在低帧率下显示，音频设备延迟也会影响观感。未独立人工标注发音边界。外语按字母近似，多音字和数字可能误读。导入语音仍按频谱估算。未覆盖其他显卡、原生桌面、真实外部模型会议、满员压力和全量回归。

## 定向回归

下列用例覆盖存档、音素映射、推理排队与取消、发言顺序、原有动作、会议权限和页面接口隔离。每次只运行一条，文件并发为 1。共 35 项，重复运行不叠加。

```sh
npm run test:module -- tests/office-speech.test.mjs '^M1 '
npm run test:module -- tests/office-speech.test.mjs '^M9 '
npm run test:module -- tests/office-speech.test.mjs '^M16 '
npm run test:module -- tests/office-performance.test.mjs '^M1 '
npm run test:module -- tests/office-performance.test.mjs '^M9 '
npm run test:module -- tests/office-performance.test.mjs '^M16 '
npm run test:module -- tests/showroom.test.mjs '^M9 '
npm run test:module -- tests/office-interior.test.mjs '^M16 '
npm run test:module -- tests/office-appearance.test.mjs '^M1 '
npm run test:module -- tests/office-portrait.test.mjs '^M9 '
npm run test:module -- tests/rooms.test.mjs '^M9 an office briefing'
npm run test:module -- tests/m16.test.mjs '^M16 '
npm run test:module -- tests/architecture.test.mjs '^架构 · 实际 HTTP'
npm run test:module -- tests/gateway.test.mjs '^the offline HTML'
npm run test:module -- tests/split.test.mjs '^独立后端'
```

## 维护与回退

[安装器](../../scripts/speech/install.mjs)只在显式安装时下载指定快照并校验所有摘要。声学图的输出扩展依赖该版本的特定节点，换版本须重新核对图、音素编号、音色索引、采样率和时长。依赖脚本保持禁用，升级前复查[第三方来源](../../THIRD_PARTY_NOTICES.md)。运行服务不下载资源。缺少资源时仍可关闭声音使用办公室。

关闭扬声器即停止播放。卸载可选资源前停止本机服务，只移除 scripts/speech/node_modules。代码回退前备份公司，在导出的副本里删除员工外观的可选 voice 字段，保留原存档。撤销提交并重新构建，重启前后端，使用副本导入旧版。
