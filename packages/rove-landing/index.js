var ROVE_I18N = (function () {
  var zh = {
    'meta.title': 'Rove：一个工作台，调度所有编程 Agent',
    'meta.desc': '跨设备、多 Agent 协作工作台。把任务派发到你的多台电脑、云端沙箱和手机上，让 Claude Code、Codex、Gemini 等并行完成工作。',
    'hero.title': '一个工作台<span class="thin">，<span class="nb">调度所有编程 Agent。</span></span>',
    'hero.sub': '把任务派发到你的多台电脑、云端沙箱和手机上，让 Claude Code、Codex、Gemini 等并行协作。',
    'hero.engines': '直接驱动你常用的编程 Agent',
    'scene.dispatch': 'agent 互派任务', 'scene.preview': '边写边预览',
    'scene.previewAlt': 'Rove 桌面端动画演示：Claude Code 起了开发服务器，一段一段写出夏季促销页；旁边的 Browser 面板里，标题、三件商品、邮箱订阅框依次出现，最后样式写完，整页换成成品的样子。',
    'scene.swap': '限额换 agent', 'scene.machines': '远程机器', 'scene.routine': '定时任务', 'scene.split': '分屏评审',
    'scene.routineAlt': 'Rove 终端动画演示：定时任务页列出三条计划任务；早上 9 点「Dependency check」自动触发，查出三个过期依赖、跑过 212 项测试、提交 PR #412，结果进入收件箱。',
    'scene.dispatchAlt': 'Rove 终端动画演示：Claude Code 把「收藏夹」功能拆成两个子任务，接口交给另一个 Claude Code，页面交给 Codex。两个子任务并排同时干活，各用各的终端界面；然后回到最初的 agent，两边回报结果，它把前后端接起来。',
    'scene.swapAlt': 'Rove 终端动画演示：Claude Code 干到一半触及用量上限，任务切给 Codex；Codex 读取此前的对话记录，在同一分支上完成剩余步骤。',
    'scene.machinesAlt': 'Rove 动画演示：新建任务时的机器菜单里有本机、两台已登记的机器和 E2B 沙箱。第一个任务派到 gpu-box，训练命令在那边跑，结果回报到这里。第二个任务选了 E2B 沙箱：沙箱启动，跑完端到端测试，回报有一个用例失败。',
    'scene.splitAlt': 'Rove 终端动画演示：同一任务左右分屏，左侧 Claude Code 修改优惠券上限逻辑，右侧 Codex 审查 diff 并指出 NaN 和分位舍入两个问题，左侧随即一并修复。',

    'sheet.skip': '跳到正文',
    'sheet.nav.docs': '文档', 'sheet.nav.plugins': '插件',
    'sheet.nav.themes': '主题', 'sheet.nav.changelog': '更新日志', 'sheet.nav.github': 'GitHub',

    'can.h': '别家没有，或者没做全的',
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
    'disp.sub': 'Claude 可以把活交给 Gemini 和 Codex，不限同一家。它们做完向 Claude 回报，不用你来回传话。',
    'disp.s1': '你把一个大任务交给 Claude。',
    'disp.s2': 'Claude 把它拆成三份，交给另外三个 agent。',
    'disp.s3': '三个 agent 同时干，各用各的分支。',
    'disp.s4': '它们各自向 Claude 回报，Claude 把结果合起来。',
    'disp.pIdle': '收到任务',
    'disp.pWait': '等 3 个 agent 回报',
    'disp.pDone': '3 份回报已收到',
    'disp.run': '运行中',
    'disp.back': '已回报',
    'inbox.eyebrow': '收件箱',
    'inbox.h': '别的 agent 也能给 Rove 发消息。',
    'inbox.sub': '你在别处用的私人 agent 干完活，把结果发进 Rove。这台电脑不需要公网地址，消息全程加密。',
    'inbox.s1': '你的私人 agent 每天早上看二手市场。',
    'inbox.s2': '它发现降价，给 Rove 发一条消息。',
    'inbox.s3': '消息出现在 Rove 侧栏，带图和链接。',
    'inbox.s4': '你点一下，Rove 里的 agent 接着处理。',
    'inbox.from': '你的私人 agent',
    'inbox.job': '每天早上看二手市场',
    'inbox.look': '查看中',
    'inbox.found': '发现降价，已发给 Rove',
    'inbox.empty': '还没有消息',
    'inbox.row': '降了 $40 · 3 张图',
    'inbox.give': '交给 agent 分析',
    'inbox.read': '正在读这条消息',
    'mods.eyebrow': '模组',
    'mods.h': '说一句话，Rove 多一个功能。',
    'mods.sub': '想要的面板 Rove 没有？告诉 agent，它当场给 Rove 做一个模组。不满意就接着说，它接着改。',
    'mods.s1': '你说：把 GitHub 的 issue 和 PR 做成一个看板。',
    'mods.s2': 'agent 写出一个模组，一共三个文件。',
    'mods.s3': 'Rove 侧栏多出一行，点开就是这个看板。',
    'mods.s4': '终端和网页里看到的是同一个看板。',
    'mods.ask': '把我们管 GitHub issue 和 PR 的流程做成一个模组',
    'mods.f3': '一个派发脚本',
    'mods.tui': '终端',
    'mods.web': '网页',

    'footer.plugins': '插件', 'footer.themesLink': '主题', 'footer.changelog': '更新日志', 'footer.docs': '文档', 'footer.keybindings': '快捷键',
    'ga.copyright': '© 2026 Sma1lboy。MIT 许可。',
  };
  var en = {
    'meta.title': 'Rove: One workspace for every coding agent',
    'meta.desc': 'Dispatch coding tasks across your computers, cloud sandboxes, and phone — with Claude Code, Codex, Gemini and more working in parallel.',
    'hero.title': 'One workspace <span class="thin">for <span class="nb">every coding agent.</span></span>',
    'hero.sub': 'Dispatch tasks across your computers, cloud sandboxes, and phone — with Claude Code, Codex, Gemini and more.',
    'hero.engines': 'Works with the coding agents you already use',
    'scene.dispatch': 'Delegate to agents', 'scene.preview': 'Live preview',
    'scene.previewAlt': 'Animated Rove desktop demo: Claude Code starts a dev server and writes a summer sale page piece by piece. In the Browser panel beside it the headline, three products and an email signup appear one after another, and when the stylesheet lands the page takes its finished look.',
    'scene.swap': 'Switch on quota', 'scene.machines': 'Remote machines', 'scene.routine': 'Scheduled runs', 'scene.split': 'Side-by-side review',
    'scene.routineAlt': 'Animated Rove terminal demo: the Routines view lists three scheduled prompts; at 09:00 the dependency check fires automatically, updates three outdated packages, runs 212 tests, opens PR #412, and notifies the inbox.',
    'scene.dispatchAlt': 'Animated Rove terminal demo: Claude Code splits a wishlist feature into two child tasks, the API on another Claude Code and the page on Codex. The two children run side by side, each in its own terminal, then the view returns to the first agent as both report back and it wires the two together.',
    'scene.swapAlt': 'Animated Rove terminal demo: Claude Code hits its usage limit mid-task; the task switches to Codex, which reads the prior transcript and finishes the remaining steps on the same branch.',
    'scene.machinesAlt': 'Animated Rove demo: the machine menu of a new task lists this Mac, two registered machines and an E2B sandbox. The first task is sent to gpu-box, where the training commands run and the score comes back. A second task picks the E2B sandbox, which starts, runs the end-to-end suite and reports one failing test.',
    'scene.splitAlt': 'Animated Rove terminal demo: one task split into two panes; Claude Code clamps coupon percentages on the left, Codex reviews the diff on the right and flags NaN input and cent rounding, and Claude Code fixes both.',

    'sheet.skip': 'Skip to content',
    'sheet.nav.docs': 'Docs', 'sheet.nav.plugins': 'Plugins',
    'sheet.nav.themes': 'Themes', 'sheet.nav.changelog': 'Changelog', 'sheet.nav.github': 'GitHub',

    'can.h': 'What you get that others leave out',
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
    'disp.sub': 'Claude can hand pieces to Gemini and Codex, not only to more Claudes. They report back to it, so you do not relay messages.',
    'disp.s1': 'You give Claude one big task.',
    'disp.s2': 'Claude splits it into three and hands them to three other agents.',
    'disp.s3': 'The three work at the same time, each on its own branch.',
    'disp.s4': 'Each reports back to Claude, and Claude puts the results together.',
    'disp.pIdle': 'Got the task',
    'disp.pWait': 'Waiting on 3 agents',
    'disp.pDone': '3 reports received',
    'disp.run': 'Running',
    'disp.back': 'Reported back',
    'inbox.eyebrow': 'Inbox',
    'inbox.h': 'Other agents can message Rove.',
    'inbox.sub': 'An agent you run elsewhere sends its results into Rove. This computer needs no public address, and messages are encrypted end to end.',
    'inbox.s1': 'Your personal agent checks the second-hand market every morning.',
    'inbox.s2': 'It spots a price drop and sends Rove a message.',
    'inbox.s3': 'The message shows up in Rove’s sidebar with pictures and a link.',
    'inbox.s4': 'One click, and an agent in Rove takes it from there.',
    'inbox.from': 'Your personal agent',
    'inbox.job': 'Checks the second-hand market every morning',
    'inbox.look': 'Looking',
    'inbox.found': 'Found a price drop, sent to Rove',
    'inbox.empty': 'No messages yet',
    'inbox.row': 'Down $40 · 3 pictures',
    'inbox.give': 'Give to an agent',
    'inbox.read': 'Reading the message',
    'mods.eyebrow': 'Mods',
    'mods.h': 'Say one sentence, get a new feature in Rove.',
    'mods.sub': 'Missing a panel you want? Tell the agent and it builds a mod for Rove on the spot. Not right yet? Keep talking and it keeps changing it.',
    'mods.s1': 'You say: turn our GitHub issues and PRs into a board.',
    'mods.s2': 'The agent writes a mod, three files in all.',
    'mods.s3': 'Rove’s sidebar gets a new row that opens the board.',
    'mods.s4': 'The terminal and the browser show the same board.',
    'mods.ask': 'Turn our GitHub issue and PR workflow into a mod',
    'mods.f3': 'a dispatch script',
    'mods.tui': 'Terminal',
    'mods.web': 'Browser',

    'footer.plugins': 'Plugins', 'footer.themesLink': 'Themes', 'footer.changelog': 'Changelog', 'footer.docs': 'Docs', 'footer.keybindings': 'Keybindings',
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
    var copy = mq.firstElementChild.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    mq.appendChild(copy);
    mq.classList.add('is-on');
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
