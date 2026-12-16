var ROVE_I18N = (function () {
  var zh = {
    'meta.title': 'Rove：一个工作台，调度所有编程 Agent',
    'meta.desc': '跨设备、多 Agent 协作工作台。把任务派发到你的多台电脑、云端沙箱和手机上，让 Claude Code、Codex、Gemini 等并行完成工作。',
    'hero.title': '一个工作台<span class="thin"><span class="nb">调度所有编程 Agent</span></span>',
    'hero.sub': 'Rove Bot 把接口交给 Claude Code，把页面交给 Codex。两个 Agent 在独立的 Git 工作树里并行开发，完成后由 Bot 汇总结果。',
    'hero.engines': '直接驱动你常用的编程 Agent',
    'hero.start': '快速开始 ↗', 'hero.get': '安装 Rove',
    'scene.triage': '收件箱',
    'scene.dispatch': 'Bot 分派', 'scene.preview': '实时预览',
    'scene.previewAlt': 'Rove 桌面端动画演示：Claude Code 起了开发服务器，一段一段写出夏季促销页；旁边的 Browser 面板里，标题、三件商品、邮箱订阅框依次出现，最后样式写完，整页换成成品的样子。',
    'scene.swap': '限额接力', 'scene.machines': '远程机器', 'scene.routine': '定时任务', 'scene.split': '分屏评审',
    'scene.inbox': 'Bot 消息', 'scene.mods': '制作模组',
    'scene.triageAlt': '打开收件箱，回复待决定的问题，再查看剩余两项。',
    'scene.inboxAlt': 'Muse 发现 Mac mini 降价，通过已配置的降价提醒例程发到 Rove Bot。左侧 Bot 收到提醒，核对历史价格并起草回复。',
    'scene.modsAlt': 'Rove 动画演示：你对 Claude Code 说「把我们管 GitHub issue 和 PR 的流程做成一个模组」；它写出三个文件，侧栏多出一行 GitHub Flow，旁边出现一个三列看板，列出待派发的 issue、要返工的 PR 和可以合并的 PR。',
    'looks.eyebrow': '外观包',
    'looks.h': '一句话，把整个 Rove 重画一遍。',
    'looks.sub': '你告诉 agent 想让 Rove 长成什么样。它写出一个外观包，再运行一条命令，你开着的 Rove 自己就变了，不用你去刷新。顶栏、每一行会话、大标题和整个右侧都被重画，不只是换颜色。下面十套都是 Rove 里真实在用的外观，拖动可以和默认界面对比。',
    'looks.tabs': '外观',
    'looks.before': '默认',
    'looks.range': '和默认界面对比',
    'looks.n.broadsheet': '老报纸',
    'looks.c.broadsheet': '一句话做的：「把 Rove 做成一份老报纸。」报头、带引导点的会话目录、大标题和右边的 Stop Press 栏，都是 agent 当场写的。',
    'looks.n.cyberpunk': '赛博朋克',
    'looks.c.cyberpunk': '一句话做的：「把 Rove 做成赛博朋克。」顶上多了一条状态栏，每个会话变成两行的卡片。',
    'looks.n.greenscreen': '绿屏终端',
    'looks.c.greenscreen': '也是一句话做的：一台老式绿屏终端，顶上一行显示会话数。',
    'looks.n.zen': '枯山水',
    'looks.c.zen': '自带。会话是一行行纯文字，右边是一座枯山水庭院，每个会话是一块石头。',
    'looks.n.receipt': '小票',
    'looks.c.receipt': '自带。会话是盖了章的票据，右边把选中的会话打成一张小票：每次工具调用一行，带时间、合计和条形码。',
    'looks.n.subway': '地铁线路图',
    'looks.c.subway': '自带。右边把分支画成一条地铁线：每个提交是一站，pull request 是换乘站。',
    'looks.n.swimlane': '时间泳道',
    'looks.c.swimlane': '自带。右边是一条时间线：每个会话一条泳道，每次工具调用是一个色块。',
    'looks.n.mahjong': '麻将桌',
    'looks.c.mahjong': '自带。右边变成一张能打的四人麻将桌，你本机的几个 agent 坐在桌边当对手。',
    'looks.n.ticket-cards': '卡片',
    'looks.c.ticket-cards': '自带。面板变成浮起的卡片，会话行按 agent 上色，底部多一条状态栏。',
    'looks.n.status-inspector': '状态检查',
    'looks.c.status-inspector': '自带。会话行变成两行，右边面板上方多一块状态表头。',
    'scene.look': '定制界面',
    'scene.lookAlt': 'Rove 动画演示：你对 Claude Code 说「把 Rove 换成老报纸排版的风格」；它写出一个主题文件和四个部件，运行 rove theme add；整个 Rove 窗口不用刷新就自己变成一张报纸：顶上是报头「The Rove Gazette」和各状态的会话数，会话列表变成带引导点的目录行，打开的会话上方是大标题和署名，右侧整栏变成列出提交的「Stop Press」，中间的终端没变。你说「换回去」，它运行 rove theme use claude，窗口恢复默认。',
    'scene.routineAlt': 'Rove 终端动画演示：定时任务页列出三条计划任务；早上 9 点「Dependency check」自动触发，查出三个过期依赖、跑过 212 项测试、提交 PR #412，结果进入收件箱。',
    'scene.dispatchAlt': 'Rove Bot 把收藏夹功能分派给 Claude Code 和 Codex。两个会话分别实现接口和页面，完成后 Bot 汇总结果。',
    'scene.swapAlt': 'Rove 终端动画演示：Claude Code 干到一半触及用量上限，任务切给 Codex；Codex 读取此前的对话记录，在同一分支上完成剩余步骤。',
    'scene.machinesAlt': 'Rove 动画演示：新建任务时的机器菜单里有本机、两台已登记的机器和 E2B 沙箱。第一个任务派到 gpu-box，训练命令在那边跑，结果回报到这里。第二个任务选了 E2B 沙箱：沙箱启动，跑完端到端测试，回报有一个用例失败。',
    'scene.splitAlt': 'Rove 终端动画演示：同一任务左右分屏，左侧 Claude Code 修改优惠券上限逻辑，右侧 Codex 审查 diff 并指出 NaN 和分位舍入两个问题，左侧随即一并修复。',

    'sheet.skip': '跳到正文',
    'sheet.nav.docs': '文档', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': '模组',
    'sheet.nav.themes': '主题', 'sheet.nav.changelog': '更新日志', 'sheet.nav.github': 'GitHub',

    'can.h': '在 Rove 里推进任务',
    'can.1': '多台机器和沙箱', 'can.1d': '一个任务的每一步，放到你的另一台电脑、GPU 主机或沙箱里跑，结果带回来。',
    'can.2': '额度接力', 'can.2d': 'Claude 用量满了，换 Gemini 或 Codex。它读完之前的对话，在同一分支接着干。',
    'can.3': 'agent 互派任务', 'can.3d': '一个 agent 把活拆开交给别家的 agent，它们做完会向它回报。',
    'can.4': 'Routines', 'can.4d': '按时间跑，或者 CI 挂了、有人请你 review 时自动跑。每次都是一条你能接着聊的会话。',
    'dist.eyebrow': '多台机器 · 沙箱',
    'dist.h': '一个任务，分给你的几台机器和沙箱。',
    'dist.sub': 'Rove 把每一步放到合适的地方跑：界面在本机写，性能在 GPU 主机测，测试在用完就清空的沙箱里跑。',
    'dist.s1': '你在电脑上发起任务。',
    'dist.s2': 'Claude 在本机写界面。',
    'dist.s3': 'Codex 在 GPU 主机测性能。',
    'dist.s4': '测试在隔离的沙箱里跑，结果带回来，沙箱清空。',
    'dist.prompt': '重构结账页并完成上线验证',
    'dist.dev1': '本机 MacBook',
    'dist.dev2': '远端 GPU 主机',
    'dist.dev3': '云端 Sandbox',
    'dist.hub.1': 'Rove Daemon 待命',
    'dist.hub.2': '派给本机 · Claude',
    'dist.hub.3': 'UI 已 pass back ✓',
    'dist.hub.4': '转交远端主机 · Codex',
    'dist.hub.5': '构建已 pass back ✓',
    'dist.hub.6': '转入云端沙箱 · Gemini',
    'dist.hub.7': 'E2E 结果回流 ✓',
    'dist.hub.8': '全部步骤完成 ✓',
    'dist.st1.idle': '待命 · 本地算力',
    'dist.st1.run': '编写结账页 UI…',
    'dist.st1.done': '✓ UI 已 pass back',
    'dist.st2.idle': '待命 · 远端电脑',
    'dist.st2.run': '远端构建与校验…',
    'dist.st2.done': '✓ 构建已 pass back',
    'dist.st3.idle': '按需隔离',
    'dist.st3.run': '跑 48 项 E2E…',
    'dist.st3.done': '✓ 48/48 通过 · 已清空',

    'mobile.eyebrow': '手机端',
    'mobile.h': '离开电脑，手机照样管 agent。',
    'mobile.sub': '电脑上的窗口全关了也没事，agent 还在跑。你用手机就能发任务、看进展、回复 agent。',
    'mobile.p1': '所有会话都在列表里',
    'mobile.p1d': '会话按项目排好，你随时可以给电脑发新任务。',
    'mobile.p2': '需要你的都在收件箱',
    'mobile.p2d': '等你回复、出错或做完的都在这，点开就能处理。',
    'mobile.p3': '点开就能跟 agent 聊',
    'mobile.p3d': '这是电脑上正在跑的会话，你直接发消息就行。',
    'handoff.eyebrow': '额度接力',
    'handoff.h': '额度用完？换个 agent 接着干。',
    'handoff.sub': 'Claude 用量满了，新 agent 读完对话，在同一分支继续。',
    'handoff.s1': 'Claude 干到一半用量满了。',
    'handoff.s2': 'Rove 收起刚才的对话记录。',
    'handoff.s3': 'Rove 把记录交给 Gemini。',
    'handoff.s4': 'Gemini 读完，在同一分支继续。',
    'handoff.fromRun': '用量 78%',
    'handoff.fromHit': '用量已满 · 3:40 PM 重置',
    'handoff.toIdle': '待命',
    'handoff.toRun': '接手中',
    'handoff.t1': '读取 Claude 的会话',
    'handoff.t2': '读取云端会话',
    'handoff.t3': '在 feat/checkout 上接着干',
    'disp.eyebrow': 'agent 互派',
    'disp.h': '活太大？agent 自己找帮手。',
    'disp.sub': '编排者可以把活交给 Claude、Gemini 和 Codex，不限同一家。它们做完向它回报，不用你来回传话。',
    'disp.s1': '你把一个大任务交给编排者。',
    'disp.s2': '它把任务拆成三份，交给三个 agent。',
    'disp.s3': '三个 agent 同时干，各用各的分支。',
    'disp.s4': '它们各自向编排者回报，编排者把结果合起来。',
    'disp.orch': 'Codex 编排者',
    'disp.role': '编排者只是你加的一个引擎：还是那个 Codex，启动时带上「只规划、派活、验收」的提示词。平时用的 Codex 不受影响，仓库和全局配置里也不用写什么。',
    'disp.roleLink': '怎么配 ↗',
    'disp.pIdle': '收到任务',
    'disp.pWait': '等 3 个 agent 回报',
    'disp.pDone': '3 份回报已收到',
    'disp.run': '运行中',
    'disp.back': '已回报',

    'footer.bots': 'Bots', 'footer.mods': '模组', 'footer.themesLink': '主题', 'footer.changelog': '更新日志', 'footer.docs': '文档', 'footer.keybindings': '快捷键',
    'ga.copyright': '© 2026 Sma1lboy。MIT 许可。',
  };
  var en = {
    'meta.title': 'Rove: One workspace for every coding agent',
    'meta.desc': 'Dispatch coding tasks across your computers, cloud sandboxes, and phone — with Claude Code, Codex, Gemini and more working in parallel.',
    'hero.title': 'One workspace <span class="thin">for <span class="nb">every coding agent.</span></span>',
    'hero.sub': 'Rove Bot gives Claude Code the API and Codex the UI. They work in separate Git worktrees and report back to the bot.',
    'hero.engines': 'Works with the coding agents you already use',
    'hero.start': 'Quick start ↗', 'hero.get': 'Get Rove',
    'scene.triage': 'Inbox',
    'scene.dispatch': 'Bot delegation', 'scene.preview': 'Preview',
    'scene.previewAlt': 'Animated Rove desktop demo: Claude Code starts a dev server and writes a summer sale page piece by piece. In the Browser panel beside it the headline, three products and an email signup appear one after another, and when the stylesheet lands the page takes its finished look.',
    'scene.swap': 'Handoff', 'scene.machines': 'Remote', 'scene.routine': 'Schedule', 'scene.split': 'Review',
    'scene.inbox': 'Bot messages', 'scene.mods': 'Mods',
    'scene.triageAlt': 'Open the inbox, answer a pending question, and return to the remaining two items.',
    'scene.inboxAlt': 'Muse sends a price drop through a configured routine to the Rove bot. The bot checks past prices and drafts a reply.',
    'scene.modsAlt': 'Animated Rove demo: you tell Claude Code to turn the GitHub issue and PR workflow into a mod. It writes three files, a GitHub Flow row appears in the sidebar, and a three-column board opens beside it listing issues to dispatch, PRs that need work and PRs ready to merge.',
    'looks.eyebrow': 'Appearance packages',
    'looks.h': 'One sentence redraws the whole of Rove.',
    'looks.sub': 'You tell the agent what you want Rove to look like. It writes an appearance package and runs one command, and the Rove you have open changes by itself. The top bar, every session row, the headline and the whole right side are redrawn, not recoloured. These ten looks all run in Rove today. Drag to compare each with the default.',
    'looks.tabs': 'Looks',
    'looks.before': 'Default',
    'looks.range': 'Compare with the default look',
    'looks.n.broadsheet': 'Broadsheet',
    'looks.c.broadsheet': 'Made from one sentence: "Make Rove look like an old newspaper." The agent wrote the masthead, the session index with leader dots, the headline and the Stop Press column on the spot.',
    'looks.n.cyberpunk': 'Cyberpunk',
    'looks.c.cyberpunk': 'Made from one sentence: "Make Rove look cyberpunk." A status bar appears on top and every session becomes a two-line card.',
    'looks.n.greenscreen': 'Green screen',
    'looks.c.greenscreen': 'Also made from one sentence: an old green-screen terminal with the session count on the top line.',
    'looks.n.zen': 'Zen',
    'looks.c.zen': 'Bundled. Sessions are plain lines of type, and the right side is a dry garden with one stone per session.',
    'looks.n.receipt': 'Receipt',
    'looks.c.receipt': 'Bundled. Sessions are stamped tickets, and the right side prints the selected session as a receipt: one line per tool call, with times, totals and a barcode.',
    'looks.n.subway': 'Subway',
    'looks.c.subway': 'Bundled. The right side draws the branch as a subway line: one station per commit, with the pull request as the interchange.',
    'looks.n.swimlane': 'Swimlane',
    'looks.c.swimlane': 'Bundled. The right side is a timeline: one lane per session and one block per tool call.',
    'looks.n.mahjong': 'Mahjong',
    'looks.c.mahjong': 'Bundled. The right side becomes a playable four-player mahjong table, with your local agents seated as opponents.',
    'looks.n.ticket-cards': 'Ticket cards',
    'looks.c.ticket-cards': 'Bundled. Panels become floating cards, session rows are tinted by agent, and a status strip sits at the bottom.',
    'looks.n.status-inspector': 'Status inspector',
    'looks.c.status-inspector': 'Bundled. Session rows take two lines and a status header sits above the right panel.',
    'scene.look': 'Themes',
    'scene.lookAlt': 'Animated Rove demo: you tell Claude Code to make Rove look like an old newspaper. It writes one theme file and four components and runs rove theme add. Without a refresh the whole Rove window turns into a newspaper: a masthead reading The Rove Gazette with the session counts, the session list as index lines with leader dots, a headline and byline over the open session, and the right column as a Stop Press listing commits. The terminal in the middle is unchanged. You say switch it back, it runs rove theme use claude, and the window returns to the default.',
    'scene.routineAlt': 'Animated Rove terminal demo: the Routines view lists three scheduled prompts; at 09:00 the dependency check fires automatically, updates three outdated packages, runs 212 tests, opens PR #412, and notifies the inbox.',
    'scene.dispatchAlt': 'The Rove bot delegates the wishlist API to Claude Code and the page to Codex, then summarizes both reports in chat.',
    'scene.swapAlt': 'Animated Rove terminal demo: Claude Code hits its usage limit mid-task; the task switches to Codex, which reads the prior transcript and finishes the remaining steps on the same branch.',
    'scene.machinesAlt': 'Animated Rove demo: the machine menu of a new task lists this Mac, two registered machines and an E2B sandbox. The first task is sent to gpu-box, where the training commands run and the score comes back. A second task picks the E2B sandbox, which starts, runs the end-to-end suite and reports one failing test.',
    'scene.splitAlt': 'Animated Rove terminal demo: one task split into two panes; Claude Code clamps coupon percentages on the left, Codex reviews the diff on the right and flags NaN input and cent rounding, and Claude Code fixes both.',

    'sheet.skip': 'Skip to content',
    'sheet.nav.docs': 'Docs', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': 'Mods',
    'sheet.nav.themes': 'Themes', 'sheet.nav.changelog': 'Changelog', 'sheet.nav.github': 'GitHub',

    'can.h': 'How work moves through Rove',
    'can.1': 'Machines and a sandbox', 'can.1d': 'Each step of a task runs on another computer of yours, a GPU box or a sandbox, and the result comes back.',
    'can.2': 'Quota handoff', 'can.2d': 'When Claude hits its limit, switch to Gemini or Codex. It reads the chat so far and continues on the same branch.',
    'can.3': 'Agent dispatch', 'can.3d': 'One agent splits the job and hands pieces to other vendors’ agents. They report back to it when done.',
    'can.4': 'Routines', 'can.4d': 'Run a prompt on a schedule, or when CI fails or a review is requested. Each run is a session you can keep talking to.',
    'dist.eyebrow': 'Machines · Sandbox',
    'dist.h': 'One task, split across your machines and a sandbox.',
    'dist.sub': 'Rove runs each step where it fits: the UI on this Mac, profiling on your GPU box, and tests in a sandbox that is wiped afterwards.',
    'dist.s1': 'You start a task on your computer.',
    'dist.s2': 'Claude builds the UI on this Mac.',
    'dist.s3': 'Codex profiles it on your GPU box.',
    'dist.s4': 'Tests run in an isolated sandbox. Results come back and the sandbox is wiped.',
    'dist.prompt': 'Redesign checkout & verify E2E',
    'dist.dev1': 'This Mac',
    'dist.dev2': 'GPU Box',
    'dist.dev3': 'Cloud Sandbox',
    'dist.hub.1': 'Rove Daemon ready',
    'dist.hub.2': 'Passing to This Mac · Claude',
    'dist.hub.3': 'UI passed back ✓',
    'dist.hub.4': 'Handing off to GPU Box · Codex',
    'dist.hub.5': 'Build passed back ✓',
    'dist.hub.6': 'Handing off to Sandbox · Gemini',
    'dist.hub.7': 'E2E passed back ✓',
    'dist.hub.8': 'All steps complete ✓',
    'dist.st1.idle': 'Ready · Local',
    'dist.st1.run': 'Building UI…',
    'dist.st1.done': '✓ Passed back',
    'dist.st2.idle': 'Ready · Remote',
    'dist.st2.run': 'Building & profiling…',
    'dist.st2.done': '✓ Passed back',
    'dist.st3.idle': 'On-demand',
    'dist.st3.run': '48 E2E tests…',
    'dist.st3.done': '✓ 48/48 · Clean',

    'mobile.eyebrow': 'Phone app',
    'mobile.h': 'Run your agents from your phone.',
    'mobile.sub': 'Your agents keep running after you close every window on your computer. Start tasks, check progress and reply from your phone.',
    'mobile.p1': 'Every session in one list',
    'mobile.p1d': 'You browse sessions by project and start tasks on your machines.',
    'mobile.p2': 'See which sessions need you',
    'mobile.p2d': 'The inbox shows agents waiting on you, finished, or stuck.',
    'mobile.p3': 'Open a session and chat',
    'mobile.p3d': 'You talk directly to the live agent running on your computer.',
    'handoff.eyebrow': 'Quota handoff',
    'handoff.h': 'Out of quota? Another agent takes over.',
    'handoff.sub': 'When Claude hits its limit mid-task, another agent reads the chat and continues on the same branch.',
    'handoff.s1': 'Claude hits its quota mid-task.',
    'handoff.s2': 'Rove collects the conversation so far.',
    'handoff.s3': 'Rove hands it over to Gemini.',
    'handoff.s4': 'Gemini picks up on the same branch.',
    'handoff.fromRun': 'Usage 78%',
    'handoff.fromHit': 'Limit hit · resets 3:40 PM',
    'handoff.toIdle': 'Standing by',
    'handoff.toRun': 'Picking up',
    'handoff.t1': 'Read Claude’s session',
    'handoff.t2': 'Read the cloud session',
    'handoff.t3': 'Keeps working on feat/checkout',
    'disp.eyebrow': 'Agent dispatch',
    'disp.h': 'Big job? Your agent brings in other agents.',
    'disp.sub': 'The orchestrator can hand pieces to Claude, Gemini and Codex, not only to its own kind. They report back to it, so you do not relay messages.',
    'disp.s1': 'You give the orchestrator one big task.',
    'disp.s2': 'It splits the task into three and hands them to three agents.',
    'disp.s3': 'The three work at the same time, each on its own branch.',
    'disp.s4': 'Each reports back to the orchestrator, and it puts the results together.',
    'disp.orch': 'Codex orchestrator',
    'disp.role': 'The orchestrator is just an engine you add: the same Codex, launched with a prompt that tells it to plan, dispatch and check. Plain Codex stays as it was, and nothing goes into your repo or global config.',
    'disp.roleLink': 'How to set it up ↗',
    'disp.pIdle': 'Got the task',
    'disp.pWait': 'Waiting on 3 agents',
    'disp.pDone': '3 reports received',
    'disp.run': 'Running',
    'disp.back': 'Reported back',

    'footer.bots': 'Bots', 'footer.mods': 'Mods', 'footer.themesLink': 'Themes', 'footer.changelog': 'Changelog', 'footer.docs': 'Docs', 'footer.keybindings': 'Keybindings',
    'ga.copyright': '© 2026 Sma1lboy. MIT license.',
  };
  var dicts = { en: en, zh: zh };
  var lang = 'en';
  try {
    var fromUrl = new URLSearchParams(location.search).get('lang');
    var stored = localStorage.getItem('rove_lang');
    var nav = (navigator.language || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
    lang = fromUrl === 'zh' || fromUrl === 'en' ? fromUrl : stored === 'zh' || stored === 'en' ? stored : nav;
  } catch (e) {}

  function t(key) { return dicts[lang][key] || dicts.en[key] || ''; }

  var scene = 'dispatch';
  function showScene(name) {
    scene = name;
    var wrap = document.getElementById('demoWrap');
    if (wrap) wrap.setAttribute('aria-label', t('scene.' + name + 'Alt'));
  }
  document.addEventListener('rove:scene', function (e) { showScene(e.detail); });

  function apply() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('meta.title');
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content', t('meta.desc'));
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = t(el.getAttribute('data-i18n'));
      if (v) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var v = t(el.getAttribute('data-i18n-html'));
      if (v) el.innerHTML = v;
    });
    showScene(scene);
    document.dispatchEvent(new Event('rove:language'));
    var toggle = document.getElementById('langToggle');
    if (toggle) {
      toggle.textContent = lang === 'zh' ? 'EN' : '中文';
      toggle.lang = lang === 'zh' ? 'en' : 'zh-CN';
    }
  }

  var toggleBtn = document.getElementById('langToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', function () {
      lang = lang === 'zh' ? 'en' : 'zh';
      try { localStorage.setItem('rove_lang', lang); } catch (e) {}
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
      else apply();
    });
  }
  apply();

  var mq = document.getElementById('engineMarquee');
  if (mq && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var track = mq.firstElementChild;
    var copy = track.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    mq.appendChild(copy);
    mq.classList.add('is-on');
    var w = track.offsetWidth;
    if (w) mq.style.setProperty('--mq-delay', -64 * (w - mq.clientWidth * 0.42) / w + 's');
  }

  return { t: t };
})();

(function () {
  var el = document.getElementById('starCount');
  if (!el) return;
  function render(n) {
    el.textContent = n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
  }
  var CACHE_KEY = 'rove_stars';
  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && typeof cached.n === 'number') render(cached.n);
  } catch (e) {}
  fetch('https://api.github.com/repos/Sma1lboy/rove')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || typeof d.stargazers_count !== 'number') return;
      render(d.stargazers_count);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ n: d.stargazers_count })); } catch (e) {}
    })
    .catch(function () { if (el.textContent === '–') el.textContent = '☆'; });
})();
