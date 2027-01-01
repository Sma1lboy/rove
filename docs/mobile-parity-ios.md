# Web 手机版 → iOS 对照

Web 手机版（`packages/rove-web`，390 宽）是功能和布局的参照，这份表记它和 iOS app（`packages/rove-ios`）的差距，由「rove · iOS 界面对齐」routine 每轮更新。另外两份对照的范围不同：[`packages/rove-ios/docs/PARITY.md`](../packages/rove-ios/docs/PARITY.md) 是原生页面 ↔ TUI，[`web/PARITY.md`](web/PARITY.md) 是 web ↔ TUI。

上次盘点：2026-12-31，第 18 轮，main `1b581dbd0f`。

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

tour 没覆盖的：任务页的 Chat、Bot、Context、Files、Browser 面板，机器人的私聊和群聊，PRs、Archived sessions、Search、Machines、Usage、Update 页。第 14 轮在 app 里打开过 Browser 面板，其余没打开。

11-16 以来 web 手机版的变化（按提交标题）：按住说话改成录音交给电脑转写、手机自己的识别器出实时字幕（#2462、#2464）；终端里的链接在 app 里能打开、键盘能收起（#2463）；输入条回车即发、没有 Send 按钮（#2415）；Inbox 每个会话一行、图标按钮（#2426、#2429）；Chat 里折叠工具调用、图片小预览和弹窗（#2437、#2438、#2443），Chat 没有自己的输入框（#2445）；主题包能重画手机布局（#2451）；Settings 能搜索（#2440）、列出已配对的手机（#2419）；New session 能选文件夹（#2364）。这些在外壳里直接生效。

11-30 以来（第 10 轮）：rail 标题上的分组和排序菜单（#2591、#2578、#2579）；Chat 显示引擎对话里的图片、只对读得懂屏幕的引擎开放（#2622、#2575）；Routines、Kanban 改版（#2601、#2586）；New session 的波纹动画（#2577）；引擎图标可换成自选图片（#2565）；Browser 面板能经 bridge 和中继打开电脑上的 localhost 端口（#2589、#2599）；文案把 task 改称 session（#2611）。只有后两项碰到外壳能力，见下表。

12-03 以来（第 14 轮）：Bots 有了手机上的聊天页、群聊和搜索（#3477、#3508、#3618）；PRs 页有手机布局（#3542）；弹窗在手机上往下拖就关（#3443）；外部消息和 Webhooks（#3619、#3625）；Usage 的 Stats；终端默认用 Ghostty、能显示图片（#3464）；Browser 面板改版（#3657）。碰到外壳的是模组小组件（#3607、#3608、#3612，已接上）、原生附件面板（已接上）、输码配对（#3485，已接上）。

12-17 以来（第 15 轮）：手机底部改成 Sessions、Bots、+、Inbox、More 五格标签栏，高亮会滑动（#3709、#3717、#3720），Inbox 和 More 成了页面（#3719）；Chat 的 Markdown 换成 Streamdown，本机图片直接显示、图片查看器能翻页（#3743、#3750）；侧栏拖动换成 dnd-kit（#3746）；Safari 和 iPhone 上终端保住主题底色（#3737）；手机上能隐藏引擎自己的输入框（#3695）。这些都不需要新的外壳能力。这轮在 app 里用 visual fixture 打开了首页，标签栏、侧栏和底部安全区显示正常；没有重跑 tour。

12-21 以来（第 16 轮）：手机各页统一了标题、列表和标签栏（#3807、#3809），表单贴着底边弹出（#3821），New bot 是一整页（#3817），Machines 是能点进去的列表（#3852）；会话标题能点出菜单（#3839）；Chat 显示代理做到哪一步（#3816），能引用选中的话（#3814），能从对话的任意位置另起会话（#3937），能播放录音（#3888），能画 Mermaid（#3879）；文档源码视图在手机上能撤销和查找（#3966），格式化编辑器在 Safari 里和 Chrome 一致（#3954）；返回手势修了几处（#3976、#4006、#4012）；模组和代理能做空间，从侧栏打开，也能分享给别人（#4035、#4038、#4040、#4045、#4048）。这轮在 app 里打开过会话列表、终端、Files、Browser 面板、设置和一个空间；Files 里的 PDF、图片和链接碰到外壳，见下表。没有重跑 tour，也没试录音、Mermaid 和空间的分享链接。

12-24 以来（第 17 轮）：会话标题栏有了 Share 按钮，Watch 和 Work together 的链接在一个面板里（#4358、#4366）；空间的地址能在手机上打开它所在的那台电脑（#4059），空间能放在会话的 Chat 上面（#4364），能从侧栏隐藏（#4375）；Chat 和 Markdown 画 LaTeX 公式（#4365），代理回复逐字平滑出现（#4201），能在 bot 的聊天里 @ 别的 bot 和会话（#4303）；中继下录音和视频边下边播（#3903）；别的电脑上的 localhost 页面能在 Browser 面板里打开（#4326、#4327）；手机可以设成默认进 Chat（#4129）；提问卡片能跳过（#4210）；所有地方共用一个引擎菜单，会话运行中也能换模型（#4163）；附件显示上传进度、断线后续传（#4317、#4256）；bot 的脸换成毛绒形象（#4106）；同一网络里浏览器和电脑直连（#4246）。碰到外壳的是录音和视频、分享链接、空间地址、直连，见下表。这轮在 app 里打开过首页、Files、视频、录音、Share 面板和一个空间；没有重跑 tour，LaTeX、bot 聊天、提问卡片和上传进度没在 app 里看。

12-28 以来（第 18 轮，150 个提交）：Browser 面板改得最多。localhost 和电脑所在网络的地址不用再点确认就打开（#4480），页面跳去别的网站时标签页跟着走（#4485），开发服务器重启后页面自己回来（#4518），视频能拖进度（#4495）；在页面上标注后 Add to chat 发的是画过的那一段，不再要求共享标签页（#4441、#4497），标注时页面能滚动（#4377）。别的：bot 能用表情回应（#4453、#4478），发给正在干活的 bot 的消息在它下一步送到（#4425），分享链接在聊天里是一张卡片（#4445），New session、聊天和群聊共用一个输入框（#4448），选模型或推理强度立刻生效（#4466），少了一批二次确认和重复的提示（#4467 到 #4475），首次打开时能在 Rove 里装引擎（#4503、#4505），页面语言跟着读者（#4507）。电脑上的会话改成能拖的分块（#4429），手机上没有。碰到外壳的是 Browser 面板的标注和局域网地址，见下表。这轮在 app 里打开过首页、Bots、Browser 面板（局域网配对和中继各一次），画过一笔并 Add to chat；没有重跑 tour，Inbox、More、表情回应、分享卡片没在 app 里看。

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
| Files 里看 PDF | `artifact-view.tsx` 的 `<iframe src="blob:…">` 和 Open 链接 | 已接上（#4051）：`WKWebView` 不画 iframe 里的 PDF，页面一直是空白，Open 只弹出名为 `Unknown` 的分享面板。现在用 PDFKit 画在 iframe 的位置上，Open 进系统阅读器，文件名是真名 |
| 长按图片 | `<img>` | 已接上（#4051）：以前没反应，代理给的截图存不下来。现在有分享、存到照片、拷贝；要一项只能添加照片的新权限 |
| 长按链接 | `<a href>` | 已接上（#4051）：以前没反应。现在有打开、拷贝链接、分享。会话行自己的长按菜单不受影响 |
| 点状态栏回到顶部 | 页面里各自滚动的列表 | 已接上（#4051）：以前没反应。现在列表、文档和 PDF 都会回到顶部 |
| 中继下边下边播 | `media.tsx`、`sw-media.js` 的 service worker | 已接上（#4397）：外壳没有 service worker，录音和视频要整个下完才能播，超过 200 MB 打不开。现在用 `rove-media:` 通道，从页面自己的加密通道里按 256 KB 一块读 |
| 别人分享的会话或空间的链接 | `window.open`、`<a>`，地址带自己的凭证 | 已接上（#4397）：现在盖一层 Safari 页，用 Safari 自己的存储，不动 app 的登录 |
| 另一台电脑上的空间地址 | `linked-computer.ts` 的 `?space=…&on=…` | 已接上（#4397）：页面自己换了电脑，电脑列表却把原来那台改成了新电脑的名字。现在外壳切到那台电脑再打开 |
| 同一网络直连（域名打开时） | `relay/direct/follow.ts` | **缺 web 入口**：web 在 app 里不启用它（`followDirect` 遇到 `appShell()` 就返回） |
| 附件选图、拍照 | `native-attach.ts` → `messageHandlers.attach` | 已接上：原生面板，有最近照片、相机和文件 |
| 引擎图标选图 | `settings-engines.tsx` 的 `<input type=file>` | 没验证：WebKit 自带选择器，要点按才弹 |
| 复制到剪贴板 | `navigator.clipboard.writeText` | 已接上（#2991）：局域网 `http://` 页由外壳补上 |
| 局域网 `http://` 下按住说话 | `dictation.ts`、`dictation-worklet.js` | 已接上（#3659）：WebKit 在这种页面上不给麦克风和 AudioWorklet，外壳用原生录音补上。用 440 Hz 合成音走完整条路，页面收到 440.0 Hz、没有断点；真麦克风没验证 |
| 终端粘贴图片 | `navigator.clipboard.read` | 已接上（#3659）：局域网页面读得到 iOS 剪贴板里的图片。中继页用 WebKit 自己的，没验证 |
| Browser 面板经中继开 localhost | `local-proxy-client.ts` 的 service worker | 已接上（#3659）：`WKWebView` 没有 service worker，外壳在面板位置盖一个原生网页视图，请求走页面自己的加密通道。图片、POST、重定向、流式响应、WebSocket、Vite 热更新、圈选元素都试过；在里面打字没试 |
| Browser 面板开不让嵌套的网站 | `browser-url.ts` 的 `refuses` | 已接上（#3757）：页面只给「在外部打开」，点了在 app 上盖一层 Safari 页。要像 Rove Desktop 那样画在面板里，还差 web 那边给一个入口 |
| Browser 面板里标注页面再 Add to chat | `browser-annotate.tsx`、`markup/`；按钮只在 `inIosApp()` 为假时出现 | 直连配对（局域网、Tailscale、隧道）：**有 PR** [#4528](https://github.com/Sma1lboy/rove/pull/4528)。web 靠外壳的 `port` 通道判断「在 app 里」，外壳以前每个页面都给这个通道，所以直连时铅笔也没了；PR 之后只在中继页给。中继：**缺 web 入口**，页面画在外壳自己的网页视图里，web 的页面代理进不去 |
| Browser 面板开电脑所在网络的地址（`192.168.x.x:3000`） | `browser-view.tsx` 的 `lan`，同样看 `inIosApp()` | 直连配对：**有 PR** [#4528](https://github.com/Sma1lboy/rove/pull/4528)，以前显示「Only https pages open here」。中继：**缺 web 入口**，而且 `rove.proxyRegisterGrant` 对这类地址报的端口是 0，外壳不知道该画哪台主机 |
| Browser 面板的地址栏跟着页面里的跳转走 | `frame-link.ts` 的 `watchOwn`、`page-keeper.ts` | 直连配对：和 Safari 一样。中继：**没验证**，读代码看是不跟的（`watchOwn` 要读 iframe 的文档，外壳那个 iframe 是空的） |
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

1. 中继是多数人用 app 的路，Browser 面板在这条路上还缺铅笔、局域网地址和地址栏跟随。根因是 `WKWebView` 没有 service worker，外壳只好自己画页面。第 18 轮在托管模拟器上试了 App-Bound Domains（见下一节）：列进 `WKAppBoundDomains` 的域名上，app 的页面、同站的 iframe 和外壳自带的中继加载页都能注册 service worker。照这个做，托管中继上 app 能走和 Safari 同一条路，不用 web 加入口。它会改 `Info.plist`，也改每个中继用户打开页面的方式，先要他点头。
2. 通知仍是最大的缺口：web 手机版在 Safari 里装到主屏能收 Web Push，app 一条都收不到，App-Bound Domains 也不带来 Push（`PushManager` 仍然没有）。要么中继加一个转发到 APNs 的口子（要他建 APNs 密钥、放进中继、给 app 开推送能力），要么像 Android 那样只在 app 还活着时发本地通知（离开 app 约半分钟内有效）。仍要他定方向。
3. [#4528](https://github.com/Sma1lboy/rove/pull/4528) 合入后把表里两行改成已接上。
4. 真机上点一遍：扫码、按住说话（局域网和中继各一次）、在 localhost 页面里打字、用手指在页面上标注、引擎图标选图、点一个 GitHub 链接（装了 GitHub app 时应进 app）、存一张图片、横屏看 PDF、经中继放一段视频（锁屏、画中画、静音键）。
5. web 侧要看一眼：`inIosApp()` 现在等于「中继下的 app」，`browser-view.tsx` 里两处用它关功能，直连在 app 里也是关着的（`followDirect` 遇到 `appShell()` 就返回）；设置的通知一节在 app 里还让人「添加到主屏幕」；没有自己底色的页面（纯文字的开发页）在深色主题的 Browser 面板里是黑字压黑底，Safari 里没对照过。
6. web 侧的小问题：手机首页侧栏顶上的 Bots 分组行和底部标签栏的 Bots 做同一件事；首页右下角的搜索按钮盖住最后一行的状态点；Files 开着一个文件标签时在 Views 里选 Browser，看到的还是那个文件；PDF 页的 Open 链接触摸区横向超出 6px，在那里不能滑动返回。

## App-Bound Domains 的试验（第 18 轮）

托管模拟器，iOS 26，运行 [52955225903](https://github.com/Sma1lboy/rove/actions/runs/52955225903)，脚本是 `probe/ios-r18` 分支的 `e2e/r18/sw-spike.sh`。一台 https 小服务器挂在 `app.rovetest.dev` 和 `frames.rovetest.dev`，页面注册一个 service worker，让它回答 `/__port/x`。

| | 现在的 app | `WKAppBoundDomains: [rovetest.dev]` 加 `limitsNavigationsToAppBoundDomains` |
|---|---|---|
| 页面里有 `navigator.serviceWorker` | 没有 | 有 |
| 页面自己注册后取 `/__port/x` | 注册不了 | 「from the worker」 |
| 另一个子域名的 iframe 里注册后取 | 注册不了 | 「from the worker」 |
| 外壳用 `loadSimulatedRequest` 给的中继加载页里注册后取 | 外壳的假 `serviceWorker` 应了注册，请求落到网络 | 「from the worker」 |
| `PushManager`、`Notification` | 没有 | 没有 |

没试的：真的中继和预览域名（bridge 要求预览域名和中继不在同一个域名下，两个都得列进去，跨站 iframe 没试）；列进去以后原来存的配对还在不在；自建中继和局域网的电脑要留在现在这条路上，两种电脑之间切换得换一个网页视图；`rove-media:` 和外壳别的脚本在这种页面上照不照常（探针自己的脚本能跑）；最多只能列 10 个域名。

## 验证手法里的坑

- **这台 Mac 上不开 iOS 模拟器**（owner 的规矩；第 17 轮开了一台，当时本机负载到了 160 以上）。本机只编译，走 `/tmp/heavy.sh`。运行和截图放 GitHub Actions：推一条 `probe/…` 分支，改那条分支上的 `ios.yml`，`gh workflow run ios.yml --ref <分支>`，图片当产物上传，一轮 15 到 25 分钟。第 18 轮的整套脚本在 [`probe/ios-r18` 分支的 `e2e/r18`](https://github.com/Sma1lboy/rove/tree/probe/ios-r18/packages/rove-harness/e2e/r18)（第 17 轮那条分支已经不在了）：本机 https 中继、局域网和中继各一台假电脑、在 app 页面里执行脚本的探针、新旧两版各走一遍。下面几条讲本机模拟器的，在那里也用得上。
- 探针走查里的几个坑：要让 Browser 面板一打开就停在某个地址，往 `localStorage` 写 `rove.web.panels` 和 `rove.web.phoneView` 再重启 app（照 `web-markup.ts`），但页面还开着时会把自己的状态写回去，先 `removeItem` 再写；更稳的是给 `input.browser-url` 赋值后发一个 Enter。底部标签栏带角标时按钮的文字是「Inbox7」，按文字找不到。要在面板里那个跨源的页面里动手，给探针加一条 `forMainFrameOnly: false` 的用户脚本，父页面 `postMessage` 叫它做事；在里面画线用 `PointerEvent`，和 `web-markup.ts` 在 WebKit 里的做法一样。
- 只查 `WKWebView` 的行为时不用模拟器：`swiftc` 编一个 macOS 命令行程序，把外壳的 Swift 文件和页面脚本直接带进去，几秒一轮。macOS 上 `navigator.serviceWorker` 存在，要先 `delete Navigator.prototype.serviceWorker`。
- iframe 的 `load` 事件不经过 `window`，要在 `document` 上用捕获阶段听。
- 模拟器和构建产物放外置盘：`xcrun simctl --set /Users/jacksonc/i/.simulators …`，`xcodebuild -destination 'generic/platform=iOS Simulator' -derivedDataPath /Users/jacksonc/i/.xcode-derived/rove-ios-r9`。xcodebuild 看不到这个设备集，构建完用 `simctl install`/`launch`。不带 `-derivedDataPath` 会报 `You don't have permission to save the file "repositories"`。
- 这个设备集里建了 `iPhone 17e r9`（390pt，`F27FC0CF…`）。Simulator.app 已经开着默认设备集时，`open -a Simulator --args -DeviceSetPath …` 不会切过去，所以点不了屏幕；`simctl io screenshot` 照样能截。
- 第 16 轮用 `cua-driver` 在后台点模拟器窗口，点、拖、长按和普通按键都能送到。送不到的是 shift，所以冒号打不出来；`simctl pbcopy` 在开机服务起的会话里会崩溃（退出码 139）。要打开一个 localhost 地址，就在文档里写一条链接去点。
- 终端里按一次空格出两个字符，是 web 在 Safari 里的缺陷，#4281 已修。
- 单元测试不用 xcodebuild 也能在这个设备上跑：`build-for-testing` 后装上 app，用 `simctl launch --console` 启动，带上 `SIMCTL_CHILD_DYLD_FRAMEWORK_PATH=<同一目录>/Library/Frameworks`、`SIMCTL_CHILD_DYLD_LIBRARY_PATH=<同一目录>/usr/lib`（Xcode 26.6 起少了这两项会报找不到 `_Testing_Foundation`，而且退出码仍是 0，要看有没有 `Executed … tests`）、`SIMCTL_CHILD_DYLD_INSERT_LIBRARIES=<Xcode 的 iPhoneSimulator.platform/Developer>/usr/lib/libXCTestBundleInject.dylib`、`SIMCTL_CHILD_XCInjectBundleInto=unused` 和 `SIMCTL_CHILD_XCTestBundlePath=<app 容器>/PlugIns/RoveMobileTests.xctest`。UI 测试不行，留给 CI。
- 测中继不用碰线上的：`packages/rove-relay` 里 `bun run build` 后 `bunx --package wrangler@4 wrangler dev --local --port 8797`，再用 `dev-sandbox.ts --name <名字> run web --preset relay --relay-server http://127.0.0.1:8797` 起 bridge。同一个 home 里先起的 bridge 占住中继，要先起这个。更省事的是 `packages/rove-harness/e2e/away/relay.ts` 的 `localRelay(root)`，再把它的地址传给 `startBridge`。
- 测「不是安全上下文」的行为时，探针页要放在本机局域网 IP（`ipconfig getifaddr en0`）上：`127.0.0.1` 算安全上下文，会把问题藏起来。剪贴板结果用 `simctl pbpaste` 读。
- 不用点屏幕的验证办法：本机 `python3 -m http.server` 起一个测试页，`simctl launch … run.rove.app -resetPairing -pairLink "http://127.0.0.1:<port>/page.html#token=x"`，页面里用 `setTimeout` 跑要测的那段 web 代码。脚本开新窗口要用户手势，探针构建临时打开 `javaScriptCanOpenWindowsAutomatically`，别提交。
- 推送前跑 `packages/rove-ios/scripts/lint-colors.sh`：`pre-pr` 不跑它，iOS CI 第一步就跑，颜色写在 `Theme.swift` 之外会直接失败。
- 构建前先跑 `packages/rove-ios/scripts/build-demo-web.sh`，`xcodegen generate` 之后才有工程。
- 原生页面的坑（fixture bridge、`KeyboardStateTests` 等）见这个文件 `b2a443261` 版本的同名一节。
