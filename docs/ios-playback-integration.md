# iOS Now Playing 与播放实时活动

本次实现基于 LX-Y-Music-IOS 的 d0f6bc0ca0f4312e7296463a1b280421a6c87025（2026-11-01）。

## 功能

- 保留 AVAudioSession、MPNowPlayingInfoCenter 和 MPRemoteCommandCenter 的现有职责；新增活动读取相同媒体信息，不接管音频。
- 设置 → 播放设置 → 播放实时活动（灵动岛），默认关闭。启用后，在前台播放时请求活动；暂停保留、停止或关闭开关结束。
- 新增 WidgetKit 扩展 PlaybackActivity，包含锁屏、紧凑、最小和展开灵动岛布局。
- 点击使用 lxymusic://player/open，经 AppDelegate、React Native Linking 和导航进入当前播放页。兼容冷启动、后台返回和重复链接；没有已载入歌曲时保留首页。
- 音频引擎内部重置期间暂时保留已有活动，避免后台切换引擎后需要重新在前台创建；引擎切换失败会结束活动。
- 修正“先暂停再停止”时遗漏 stopped 状态的分支。
- 设置中的“播放系统诊断”显示媒体状态、音频分类、远程命令、活动状态、扩展是否安装和最近活动启动路径，不包含音乐源地址或证书。

## 构建

Windows 本地验证不代替 Xcode 编译。GitHub Actions 的 Build iOS IPA 工作流可产出未签名 IPA，随后使用 LCSign 签名安装。

工作流使用 macos-15-intel（macos-14 已于 2026-11-02 退役；macos-15 Arm64 曾因容量排队）。

功能分支 codex/now-playing-live-activity 的 push 会触发构建，只上传 Actions artifact。工作流现有 master/tag 的发布条件保持原样，功能分支不会发布 Release。

主 App 默认 Bundle ID：com.LX-YMusic.shuhao。
扩展 Bundle ID：com.LX-YMusic.shuhao.PlaybackActivity。
修改 ID 时用 xcodebuild 的 LX_APP_BUNDLE_IDENTIFIER 参数；不要用全局 PRODUCT_BUNDLE_IDENTIFIER 将两个 target 覆盖成相同值。

主 App 最低版本保持 13.4，扩展最低 16.2，旧系统不请求活动。打包前脚本会检查 PlugIns/PlaybackActivity.appex、二进制、URL Scheme、版本和 Bundle ID 对应关系。

云端未签名构建不需要上传证书。若使用工作流中的可选证书签名路径，需要配置主 App 和扩展各自的描述文件，新增 Secret 为 IOS_ACTIVITY_MOBILEPROVISION_BASE64。LCSign 重签后也需保留 PlugIns 内扩展；是否成功用诊断中的 playbackExtensionPresent 及真机显示结果确认。

## 验证方式

本地：


dependencies-patch.js 需要在安装依赖后执行；常规 npm install 的 postinstall 会执行它。

- node --test scripts/check-playback-routing.js
- npx eslint src/utils/nativeModules/playbackActivity.ts src/core/init/deeplink/openPlayer.ts src/screens/Home/Views/Setting/settings/Player/PlaybackLiveActivity.tsx scripts/check-playback-routing.js src/plugins/player/engine/resourceLoader.ts
- npx react-native bundle --platform ios --dev false --entry-file index.js --bundle-output <输出目录>/main.jsbundle --assets-dest <资源目录>
- python3 scripts/verify-ios-playback-bundle.py <已编译的.app路径>

8 个回归场景检查冷启动、后台、重复链接、已有播放页、无歌曲、缺失原生桥、暂停后停止及引擎切换异常收尾。

2026-12-09 本地 TypeScript 对比：原始提交与当前实现均有 40 个诊断，没有新增诊断；不能把项目整体描述为类型检查通过。

真机验收（iPhone 16 Pro Max / iOS 18.6.2）：

1. 先关闭实时活动，播放后检查系统媒体卡片的播放/暂停、切歌、拖动和点按回前台。记录“播放系统诊断”，这对应原来的 Now Playing 问题。
2. 在 App 前台启用实时活动并播放，再返回桌面。长按展开，点击“打开播放页”；再测试紧凑岛和锁屏卡片点击。
3. 后台切歌、暂停、继续，确认标题和状态更新；暂停后停止，确认活动结束。
4. 关闭开关后确认活动消失，系统媒体控制继续正常。
5. 对比 lxymusic://player/open 的直接唤起和活动点击。诊断 lastPlaybackLaunch 为 live-activity-url / live-activity-cold-launch-url / live-activity-user-activity 时，说明新的活动启动路径已到达 AppDelegate。

## 已知边界

系统媒体卡片和自定义活动可能同时显示。活动图标、布局和点击路径可由代码定义；iOS 的入岛动画、显示优先级和系统 Now Playing 点按行为不能通过新增 ActivityKit 宣称已修复，必须真机分别验证。

本版本显示歌名、当前媒体副标题（蓝牙歌词开启时可能为歌词）和播放状态，暂未添加自定义封面、进度或活动内播放按钮；播放控制继续通过系统媒体卡片。

用户手动移除活动后，同一播放会话不自动重新创建；停止后重新播放，或关闭并重新打开开关，允许重新请求。活动被系统结束时也不会反复请求。若活动在后台不存在，回到前台且播放中才重新尝试。

本地请求和内容更新采用 ActivityKit 16.2 API；没有推送服务、App Groups 或额外后台常驻线程。

## Apple 官方资料

- https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities
- https://developer.apple.com/documentation/activitykit/launching-your-app-from-a-live-activity
- https://developer.apple.com/documentation/widgetkit/nsuseractivitytypeliveactivity
