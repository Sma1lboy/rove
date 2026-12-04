# Web 手机版 → iOS 对照

Web 手机版（`packages/rove-web`，390 宽）是功能和布局的参照，这份表记它和 iOS app（`packages/rove-ios`）的差距，由「rove · iOS 界面对齐」routine 每轮更新。另外两份对照的范围不同：[`packages/rove-ios/docs/PARITY.md`](../packages/rove-ios/docs/PARITY.md) 是原生页面 ↔ TUI，[`web/PARITY.md`](web/PARITY.md) 是 web ↔ TUI。

上次盘点：2026-12-03，第 10 轮，main `5ae3a206ce`。第 6 轮因额度跳过，第 7、8 轮没有回报也没有提交。

## 这轮起对照的对象变了

从 #2272（11-27，build 2026112701）起，iOS app 是 rove-web 的外壳：配对后整屏打开那台电脑的 `rove --web` 页面，用户看到的就是 web 手机版本身（[`IOS.md`](IOS.md)）。原来的原生页面还在源码里，只有调试参数 `-nativeUI YES` 才会启用，它们的 UI 测试带着这个参数。

所以 web 手机版加的功能，app 里自动就有，不用再往原生页面里搬。这份表从这轮起只记一件事：web 手机版用到的浏览器能力，在 `WKWebView` 外壳里有没有接上。外壳代码在 `Sources/RoveMobile/Shell/`，主要是 `WebShellView.swift`。

第 5 轮那张「原生页面缺什么功能」的表停更，内容在 git 历史里（`b2a443261` 的这个文件）。还开着的三个往原生页面搬功能的 PR（#2092 Inbox 行内回复、#2093 CI 检查列表、#2204 New task 的 Later 和 shell）改的都是用户看不到的页面。

## 页面和状态

用 `bun run tour -- --viewports phone` 截的，44 张，全部成功，每张都是 web 手机版的一个页面或状态。外壳里看到的是同一批页面。

| 页面 | tour 里的名字 |
|---|---|
| 登录、首次运行 | `sign-in`、`welcome` |
| 任务列表（rail）和它的分组、排序菜单 | `sidebar`、`rail-view-sort`、`rail-view-state` |
| 任务页 · Terminal、Diff、Compare | `task-terminal`、`panel-diff`、`page-compare` |
| Inbox | `inbox` |
| New session 和它的项目、引擎菜单 | `new-task`、`new-task-project`、`new-task-project-menu`、`new-task-engine-menu` |
| Routines（含空态）、Kanban、Issues、Extensions | `routines`、`empty-routines`、`kanban`、`issues`、`extensions` |
| Settings 各节 | `settings-general`、`-appearance`、`-notifications`、`-snippets`、`-keys`、`-engines`、`-autoRouting`、`-voice`、`-connectors`、`-plugins`、`-about`、`-feedback`、`-dev` |
| 断线 | `bridge-lost` |

tour 没覆盖、这轮也没打开的：任务页的 Chat、Files、Context、Browser 面板，Sessions、Search、Machines、Usage、Update 页。第 5 轮的表里有它们的入口和状态。

11-16 以来 web 手机版的变化（按提交标题）：按住说话改成录音交给电脑转写、手机自己的识别器出实时字幕（#2462、#2464）；终端里的链接在 app 里能打开、键盘能收起（#2463）；输入条回车即发、没有 Send 按钮（#2415）；Inbox 每个会话一行、图标按钮（#2426、#2429）；Chat 里折叠工具调用、图片小预览和弹窗（#2437、#2438、#2443），Chat 没有自己的输入框（#2445）；主题包能重画手机布局（#2451）；Settings 能搜索（#2440）、列出已配对的手机（#2419）；New session 能选文件夹（#2364）。这些在外壳里直接生效。

11-30 以来（第 10 轮）：rail 标题上的分组和排序菜单（#2591、#2578、#2579）；Chat 显示引擎对话里的图片、只对读得懂屏幕的引擎开放（#2622、#2575）；Routines、Kanban 改版（#2601、#2586）；New session 的波纹动画（#2577）；引擎图标可换成自选图片（#2565）；Browser 面板能经 bridge 和中继打开电脑上的 localhost 端口（#2589、#2599）；文案把 task 改称 session（#2611）。只有后两项碰到外壳能力，见下表。

## 外壳能力

状态：**已接上**、**有 PR**、**缺**（外壳能做）、**缺后端**、**不做**、**没验证**。

| web 用到的能力 | web 代码 | 外壳 |
|---|---|---|
| 麦克风（按住说话） | `voice/` | 已接上：本页 origin 直接授权，iOS 问一次（#2272） |
| 实时字幕（Web Speech） | `voice/captions.ts` | 已接上：`NSSpeechRecognitionUsageDescription` 已在 Info.plist（#2464） |
| 触感反馈 | `ui/haptic.ts` → `messageHandlers.haptic` | 已接上 |
| 页面底色、状态栏 | `theme-color` meta | 已接上：外壳读 meta 涂边缘 |
| 外链在 Safari 打开 | `window.open`、`target=_blank` | 已接上：别的 origin 交给 Safari（#2463） |
| 键盘上的 ^ ∨ ✓ 条 | | 已接上：去掉了（#2413） |
| 中继加载页 | `relay-shell.ts` | 已接上：app 自带一份（#2465） |
| 下载（Chat 导出对话） | `transcript-view.tsx` 的 `<a download>` | 已接上：弹分享面板（#2466） |
| Files 里 PDF 的 open | `artifact-view.tsx` 的 blob 链接 `target=_blank` | 已接上：弹分享面板（#2466）；文件名是 `Unknown`，因为链接没带 `download` 名字（web 侧） |
| 附件选图、拍照，引擎图标选图 | `attachments.tsx`、`settings-engines.tsx` 的 `<input type=file>` | 没验证：WebKit 自带选择器，`NSCameraUsageDescription` 已有；要点按才弹，探针页触发不了 |
| 复制到剪贴板 | `navigator.clipboard.writeText`（8 处） | **有 PR** [#2625](https://github.com/Sma1lboy/rove/pull/2625)：局域网 `http://` 页没有 `navigator.clipboard`，模拟器里确认 main 上复制全失败；外壳补上 `writeText` 写进 iOS 剪贴板。中继页是 https，本来就有 |
| 终端粘贴图片 | `terminal-view.tsx` 的 `navigator.clipboard.read` | 局域网 `http://` 下**缺**，页面提示要 https；中继页没验证 |
| Browser 面板经中继开 localhost | `local-proxy-client.ts` 的 service worker | **外壳做不了**：`WKWebView` 只在声明 App-Bound Domains 时给 service worker，而那样会关掉非绑定域名上的注入脚本和消息通道，局域网配对就坏了；中继地址也能自填，列不全。页面会显示 `browser.proxyNeedsSw`。局域网直连不需要 service worker |
| 通知 | `web-push.ts`（Web Push + service worker） | **缺后端**：`WKWebView` 没有 Web Push，bridge 没有 APNs 通道 |
| 换电脑、电脑名 | `rail-phone.tsx`、`relay-shell.ts` → `messageHandlers.shell` | 已接上：`computers` 打开原生电脑列表，`host:<名字>` 给列表命名 |
| Mac 宿主通道 | `mac-host.ts` → `messageHandlers.roveMac` | 不做：只给 Rove Desktop 用 |

## 下一轮的顺序

1. #2625 合入后剪贴板一行改成已接上。
2. 在真实 `rove --web` 上点一遍附件选图、拍照、引擎图标选图，确认后改状态（要能点屏幕的模拟器或真机）。
3. 通知：要么 bridge 加 APNs，要么接受只有 app 在前台时的本地通知。仍需要先定方向，没定之前不动。
4. 还开着的原生页面 PR（#2092、#2093、#2204）改的是 `-nativeUI` 下才看得到的页面，要不要关由他决定。

## 验证手法里的坑

- 模拟器和构建产物放外置盘：`xcrun simctl --set /Users/jacksonc/i/.simulators …`，`xcodebuild -destination 'generic/platform=iOS Simulator' -derivedDataPath /Users/jacksonc/i/.xcode-derived/rove-ios-r9`。xcodebuild 看不到这个设备集，构建完用 `simctl install`/`launch`。不带 `-derivedDataPath` 会报 `You don't have permission to save the file "repositories"`。
- 这个设备集里建了 `iPhone 17e r9`（390pt，`F27FC0CF…`）。Simulator.app 已经开着默认设备集时，`open -a Simulator --args -DeviceSetPath …` 不会切过去，所以点不了屏幕；`simctl io screenshot` 照样能截。
- 测「不是安全上下文」的行为时，探针页要放在本机局域网 IP（`ipconfig getifaddr en0`）上：`127.0.0.1` 算安全上下文，会把问题藏起来。剪贴板结果用 `simctl pbpaste` 读。
- 不用点屏幕的验证办法：本机 `python3 -m http.server` 起一个测试页，`simctl launch … run.rove.app -resetPairing -pairLink "http://127.0.0.1:<port>/page.html#token=x"`，页面里用 `setTimeout` 跑要测的那段 web 代码。脚本开新窗口要用户手势，探针构建临时打开 `javaScriptCanOpenWindowsAutomatically`，别提交。
- 构建前先跑 `packages/rove-ios/scripts/build-demo-web.sh`，`xcodegen generate` 之后才有工程。
- 原生页面的坑（fixture bridge、`KeyboardStateTests` 等）见这个文件 `b2a443261` 版本的同名一节。
