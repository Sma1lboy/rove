# Web 手机版 → iOS 对照

Web 手机版（`packages/rove-web`，390 宽）是功能和布局的参照，这份表记它和 iOS app（`packages/rove-ios`）的差距，由「rove · iOS 界面对齐」routine 每轮更新。另外两份对照的范围不同：[`packages/rove-ios/docs/PARITY.md`](../packages/rove-ios/docs/PARITY.md) 是原生页面 ↔ TUI，[`web/PARITY.md`](web/PARITY.md) 是 web ↔ TUI。

上次盘点：2026-12-24，第 16 轮，main `82ed4c53da`。

## 这轮起对照的对象变了

从 #2272（11-27，build 2026112701）起，iOS app 是 rove-web 的外壳：配对后整屏打开那台电脑的 `rove --web` 页面，用户看到的就是 web 手机版本身（[`IOS.md`](IOS.md)）。原来的原生页面还在源码里，只有调试参数 `-nativeUI YES` 才会启用，它们的 UI 测试带着这个参数。

所以 web 手机版加的功能，app 里自动就有，不用再往原生页面里搬。这份表从这轮起只记一件事：web 手机版用到的浏览器能力，在 `WKWebView` 外壳里有没有接上。外壳代码在 `Sources/RoveMobile/Shell/`，主要是 `WebShellView.swift`。

第 5 轮那张「原生页面缺什么功能」的表停更，内容在 git 历史里（`b2a443261` 的这个文件）。往原生页面搬功能的三个 PR（#2092、#2093、#2204）已经关掉。

## 页面和状态

第 14 轮用 `bun run tour -- --viewports phone` 重新截了一遍：47 张成功，3 张失败。失败的是 `task-terminal`、`panel-diff`（等的是 `.xterm canvas`，终端默认改用 Ghostty 之后没有这个元素）和 `connectors-pair-narrow`（Connectors 首屏上已经没有「Show code」按钮）。看失败时的截图，前两页的终端和会话、后一页的 Connectors 都正常显示，要改的是 tour 的步骤。

| 页面 | tour 里的名字 |
|---|---|
| 登录、首次运行 | `sign-in`、`welcome` |
| 任务列表（rail）和它的分组、排序菜单 | `sidebar`、`rail-view-sort`、`rail-view-state` |
| 任务页 · Terminal、Diff、Compare | `task-terminal`、`panel-diff`、`page-compare` |
| Inbox | `inbox` |
| New session 和它的项目、引擎菜单 | `new-task`、`new-task-project`、`new-task-project-menu`、`new-task-engine-menu` |
| Routines（含空态）、Kanban、Issues、Mods 菜单 | `routines`、`empty-routines`、`kanban`、`issues`、`extensions` |
| Bots、Connectors（含配对其他设备） | `page-bots`、`page-connectors`、`connectors-pair-narrow` |
| Settings 各节 | `settings-general`、`-appearance`、`-notifications`、`-keys`、`-engines`、`-voice`、`-about`、`-feedback`、`-dev` |
| 断线 | `bridge-lost` |

tour 没覆盖的：任务页的 Chat、Bot、Context、Files、Browser 面板，机器人的私聊和群聊，PRs、Session archive、Search、Machines、Usage、Update 页。第 14 轮在 app 里打开过 Browser 面板，其余没打开。

11-16 以来 web 手机版的变化（按提交标题）：按住说话改成录音交给电脑转写、手机自己的识别器出实时字幕（#2462、#2464）；终端里的链接在 app 里能打开、键盘能收起（#2463）；输入条回车即发、没有 Send 按钮（#2415）；Inbox 每个会话一行、图标按钮（#2426、#2429）；Chat 里折叠工具调用、图片小预览和弹窗（#2437、#2438、#2443），Chat 没有自己的输入框（#2445）；主题包能重画手机布局（#2451）；Settings 能搜索（#2440）、列出已配对的手机（#2419）；New session 能选文件夹（#2364）。这些在外壳里直接生效。

11-30 以来（第 10 轮）：rail 标题上的分组和排序菜单（#2591、#2578、#2579）；Chat 显示引擎对话里的图片、只对读得懂屏幕的引擎开放（#2622、#2575）；Routines、Kanban 改版（#2601、#2586）；New session 的波纹动画（#2577）；引擎图标可换成自选图片（#2565）；Browser 面板能经 bridge 和中继打开电脑上的 localhost 端口（#2589、#2599）；文案把 task 改称 session（#2611）。只有后两项碰到外壳能力，见下表。

12-03 以来（第 14 轮）：Bots 有了手机上的聊天页、群聊和搜索（#3477、#3508、#3618）；PRs 页有手机布局（#3542）；弹窗在手机上往下拖就关（#3443）；外部消息和 Webhooks（#3619、#3625）；Usage 的 Stats；终端默认用 Ghostty、能显示图片（#3464）；Browser 面板改版（#3657）。碰到外壳的是模组小组件（#3607、#3608、#3612，已接上）、原生附件面板（已接上）、输码配对（#3485，已接上）。

12-17 以来（第 15 轮）：手机底部改成 Sessions、Bots、+、Inbox、More 五格标签栏，高亮会滑动（#3709、#3717、#3720），Inbox 和 More 成了页面（#3719）；Chat 的 Markdown 换成 Streamdown，本机图片直接显示、图片查看器能翻页（#3743、#3750）；侧栏拖动换成 dnd-kit（#3746）；Safari 和 iPhone 上终端保住主题底色（#3737）；手机上能隐藏引擎自己的输入框（#3695）。这些都不需要新的外壳能力。这轮在 app 里用 visual fixture 打开了首页，标签栏、侧栏和底部安全区显示正常；没有重跑 tour。

12-21 以来（第 16 轮）：手机各页统一了标题、列表和标签栏（#3807、#3809），表单贴着底边弹出（#3821），New bot 是一整页（#3817），Machines 是能点进去的列表（#3852）；会话标题能点出菜单（#3839）；Chat 显示代理做到哪一步（#3816），能引用选中的话（#3814），能从对话的任意位置另起会话（#3937），能播放录音（#3888），能画 Mermaid（#3879）；文档源码视图在手机上能撤销和查找（#3966），格式化编辑器在 Safari 里和 Chrome 一致（#3954）；返回手势修了几处（#3976、#4006、#4012）；模组和代理能做空间，从侧栏打开，也能分享给别人（#4035、#4038、#4040、#4045、#4048）。这轮在 app 里打开过会话列表、终端、Files、Browser 面板、设置和一个空间；Files 里的 PDF、图片和链接碰到外壳，见下表。没有重跑 tour，也没试录音、Mermaid 和空间的分享链接。

## 外壳能力

状态：**已接上**、**有 PR**、**缺**（外壳能做）、**缺后端**、**不做**、**没验证**。

| web 用到的能力 | web 代码 | 外壳 |
|---|---|---|
| 麦克风（按住说话） | `voice/` | 已接上：本页 origin 直接授权，iOS 问一次（#2272） |
| 实时字幕（Web Speech） | — | 不用：iOS 同时只给一路麦克风，识别器会让录音变静音；按住时的文字来自电脑端 `voice.stream` |
| 触感反馈 | `packages/rove-ui/src/haptic.ts` → `messageHandlers.haptic` | 已接上 |
| 页面底色、状态栏 | `theme-color` meta | 已接上：外壳读 meta 涂边缘 |
| 外链 | `window.open`、`target=_blank`、主框架跳转 | 已接上（#3757）：装了对应 app（GitHub 等）就进那个 app，否则在 app 上盖一层 Safari 页，点完成回到 Rove |
| 键盘上的 ^ ∨ ✓ 条 | | 已接上：去掉了（#2413） |
| 中继加载页 | `relay-shell.ts` | 已接上：app 自带一份（#2465） |
| 下载（Chat 导出对话） | `transcript-view.tsx` 的 `<a download>` | 已接上：弹分享面板（#2466） |
| Files 里看 PDF | `artifact-view.tsx` 的 `<iframe src="blob:…">` 和 Open 链接 | **有 PR** [#4051](https://github.com/Sma1lboy/rove/pull/4051)：`WKWebView` 不画 iframe 里的 PDF，页面一直是空白，Open 只弹出名为 `Unknown` 的分享面板。PR 用 PDFKit 画在 iframe 的位置上，Open 进系统阅读器，文件名是真名 |
| 长按图片 | `<img>` | **有 PR** [#4051](https://github.com/Sma1lboy/rove/pull/4051)：以前没反应，代理给的截图存不下来。PR 之后有分享、存到照片、拷贝；要一项只能添加照片的新权限 |
| 长按链接 | `<a href>` | **有 PR** [#4051](https://github.com/Sma1lboy/rove/pull/4051)：以前没反应。PR 之后有打开、拷贝链接、分享。会话行自己的长按菜单不受影响 |
| 点状态栏回到顶部 | 页面里各自滚动的列表 | **有 PR** [#4051](https://github.com/Sma1lboy/rove/pull/4051)：以前没反应。PR 之后列表、文档和 PDF 都会回到顶部 |
| 附件选图、拍照 | `native-attach.ts` → `messageHandlers.attach` | 已接上：原生面板，有最近照片、相机和文件 |
| 引擎图标选图 | `settings-engines.tsx` 的 `<input type=file>` | 没验证：WebKit 自带选择器，要点按才弹 |
| 复制到剪贴板 | `navigator.clipboard.writeText` | 已接上（#2991）：局域网 `http://` 页由外壳补上 |
| 局域网 `http://` 下按住说话 | `dictation.ts`、`dictation-worklet.js` | 已接上（#3659）：WebKit 在这种页面上不给麦克风和 AudioWorklet，外壳用原生录音补上。用 440 Hz 合成音走完整条路，页面收到 440.0 Hz、没有断点；真麦克风没验证 |
| 终端粘贴图片 | `navigator.clipboard.read` | 已接上（#3659）：局域网页面读得到 iOS 剪贴板里的图片。中继页用 WebKit 自己的，没验证 |
| Browser 面板经中继开 localhost | `local-proxy-client.ts` 的 service worker | 已接上（#3659）：`WKWebView` 没有 service worker，外壳在面板位置盖一个原生网页视图，请求走页面自己的加密通道。图片、POST、重定向、流式响应、WebSocket、Vite 热更新、圈选元素都试过；在里面打字没试 |
| Browser 面板开不让嵌套的网站 | `browser-url.ts` 的 `refuses` | 已接上（#3757）：页面只给「在外部打开」，点了在 app 上盖一层 Safari 页。要像 Rove Desktop 那样画在面板里，还差 web 那边给一个入口 |
| 定位卡片 | `cards/location-card.tsx` | **缺**：app 没有声明定位权限。加一项系统权限会影响审核，先问他 |
| 通知 | `web-push.ts`（Web Push + service worker） | **缺后端**：`WKWebView` 没有 Web Push，bridge 没有 APNs 通道 |
| 换电脑、电脑名 | `rail-phone.tsx`、`relay-shell.ts` → `messageHandlers.shell` | 已接上：`computers` 打开原生电脑列表，`host:<名字>` 给列表命名 |
| Mac 宿主通道 | `mac-host.ts` → `messageHandlers.roveMac` | 不做：只给 Rove Desktop 用 |

## 外壳自己的页面

| 页面 | 状态 |
|---|---|
| 连接电脑、扫码、粘贴链接、输码 | 已接上（#3658）：主按钮是 Scan QR code，扫码页有取景框和说明 |
| 连不上 | 已接上（#3658）：每 3 秒问一次，电脑一应答就自动打开 |
| 电脑列表 | 已接上（#3658）：系统列表，忘记一台电脑之前会先确认 |

## 下一轮的顺序

1. [#4051](https://github.com/Sma1lboy/rove/pull/4051) 合入后把表里四行改成已接上。
2. 通知是现在最大的缺口：web 手机版在 Safari 里装到主屏能收 Web Push，而且 #3815 起默认打开，app 一条都收不到。要么 bridge 加 APNs，要么接受只有 app 在前台时的本地通知。仍要他定方向。
3. 真机上点一遍：扫码、按住说话（局域网和中继各一次）、在 localhost 页面里打字、引擎图标选图、点一个 GitHub 链接（装了 GitHub app 时应进 app）、存一张图片、横屏看 PDF。
4. web 侧要看一眼：手机首页侧栏顶上的 Bots 分组行（`rail-phone.tsx` 里点它打开 Bots 页）和底部标签栏的 Bots 做同一件事，没有 bot 时只剩一行标题。
5. web 侧的缺陷，手机浏览器经中继也会碰到：终端里点 `http://localhost:…` 直接 `window.open`，手机打开的是自己的 localhost，真机上打不开。文档里的同类链接会进 Browser 面板（`link-actions.tsx`），终端两处（`term-mount.ts`、`term-mount-ghostty.ts`）没有。模拟器和 Mac 共用网络，看不出这个问题。
6. web 侧的小问题：Files 开着一个文件标签时在 Views 里选 Browser，看到的还是那个文件；PDF 页的 Open 链接触摸区横向超出 6px，在那里不能滑动返回；设置的通知一节在 app 里还让人「添加到主屏幕」。

## 验证手法里的坑

- 模拟器和构建产物放外置盘：`xcrun simctl --set /Users/jacksonc/i/.simulators …`，`xcodebuild -destination 'generic/platform=iOS Simulator' -derivedDataPath /Users/jacksonc/i/.xcode-derived/rove-ios-r9`。xcodebuild 看不到这个设备集，构建完用 `simctl install`/`launch`。不带 `-derivedDataPath` 会报 `You don't have permission to save the file "repositories"`。
- 这个设备集里建了 `iPhone 17e r9`（390pt，`F27FC0CF…`）。Simulator.app 已经开着默认设备集时，`open -a Simulator --args -DeviceSetPath …` 不会切过去，所以点不了屏幕；`simctl io screenshot` 照样能截。
- 第 16 轮用 `cua-driver` 在后台点模拟器窗口，点、拖、长按和普通按键都能送到。送不到的是 shift，所以冒号打不出来；`simctl pbcopy` 在开机服务起的会话里会崩溃（退出码 139）。要打开一个 localhost 地址，就在文档里写一条链接去点。
- 用 `cua-driver` 在终端里按空格，每次出来两个字符。没查清是合成按键造成的还是 web 终端的问题，接了硬件键盘的真机上要看一眼。
- 单元测试不用 xcodebuild 也能在这个设备上跑：`build-for-testing` 后装上 app，用 `simctl launch --console` 启动，带上 `SIMCTL_CHILD_DYLD_FRAMEWORK_PATH=<同一目录>/Library/Frameworks`、`SIMCTL_CHILD_DYLD_LIBRARY_PATH=<同一目录>/usr/lib`（Xcode 26.6 起少了这两项会报找不到 `_Testing_Foundation`，而且退出码仍是 0，要看有没有 `Executed … tests`）、`SIMCTL_CHILD_DYLD_INSERT_LIBRARIES=<Xcode 的 iPhoneSimulator.platform/Developer>/usr/lib/libXCTestBundleInject.dylib`、`SIMCTL_CHILD_XCInjectBundleInto=unused` 和 `SIMCTL_CHILD_XCTestBundlePath=<app 容器>/PlugIns/RoveMobileTests.xctest`。UI 测试不行，留给 CI。
- 测中继不用碰线上的：`packages/rove-relay` 里 `bun run build` 后 `bunx wrangler@4 dev --local --port 8797`，再用 `dev-sandbox.ts --name <名字> run web --preset relay --relay-server http://127.0.0.1:8797` 起 bridge。同一个 home 里先起的 bridge 占住中继，要先起这个。更省事的是 `packages/rove-harness/e2e/away/relay.ts` 的 `localRelay(root)`，再把它的地址传给 `startBridge`。
- 测「不是安全上下文」的行为时，探针页要放在本机局域网 IP（`ipconfig getifaddr en0`）上：`127.0.0.1` 算安全上下文，会把问题藏起来。剪贴板结果用 `simctl pbpaste` 读。
- 不用点屏幕的验证办法：本机 `python3 -m http.server` 起一个测试页，`simctl launch … run.rove.app -resetPairing -pairLink "http://127.0.0.1:<port>/page.html#token=x"`，页面里用 `setTimeout` 跑要测的那段 web 代码。脚本开新窗口要用户手势，探针构建临时打开 `javaScriptCanOpenWindowsAutomatically`，别提交。
- 推送前跑 `packages/rove-ios/scripts/lint-colors.sh`：`pre-pr` 不跑它，iOS CI 第一步就跑，颜色写在 `Theme.swift` 之外会直接失败。
- 构建前先跑 `packages/rove-ios/scripts/build-demo-web.sh`，`xcodegen generate` 之后才有工程。
- 原生页面的坑（fixture bridge、`KeyboardStateTests` 等）见这个文件 `b2a443261` 版本的同名一节。
