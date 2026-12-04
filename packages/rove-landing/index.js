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

    'dist.eyebrow': '分布式派发 · Dispatch Agent · 云端沙箱',
    'dist.h': '从 New Task 出发，把任务传到任何设备。',
    'dist.sub': '把你的多台电脑和云端沙箱连进来。Rove Daemon 坐镇调度，拟人小角色把每一步派往合适的设备，完成后先 pass back 再无缝转交下一座岛。',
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

    'mobile.eyebrow': '手机 AI · iOS · Android · 网页',
    'mobile.h': '口袋里的编程 AI，离开电脑照样推进。',
    'mobile.sub': '通勤、喝咖啡或离开工位时，直接打开手机给 AI 发新任务、看多台机器的实时进展，或轻点一下回复与放行。',
    'mobile.p1': '手机上随时发新任务',
    'mobile.p1d': '有想法立刻在手机里说，Rove 自动派给你的电脑或云端沙箱去跑。',
    'mobile.p2': '专为手机设计的轻量交互',
    'mobile.p2d': '看清晰的进度卡片和改动摘要，点一下快捷按钮就能追问或放行，不用在手机上放大窄终端。',
    'mobile.p3': '桌面、网页与手机实时同步',
    'mobile.p3d': '手机上发出的每一句指令，所有设备上的任务状态都会即时更新。',
    'mobile.inboxTitle': '任务',
    'mobile.grpReady': '待你查看',
    'mobile.grpRun': '进行中',
    'mobile.t1': '结账页 UI 改版',
    'mobile.t2': '远端构建校验',
    'mobile.t3': '沙箱全量 E2E',
    'mobile.bDone': '已完成',
    'mobile.bRun': '运行中',
    'mobile.bPass': '48 项通过',
    'mobile.m1': '本机 MacBook · Claude',
    'mobile.m2': '远端 GPU · Codex',
    'mobile.m3': '云端 Sandbox · Gemini',
    'mobile.newBtn': '+ 发起新 AI 任务',
    'mobile.live': '实时同步中',
    'mobile.msg1': '结账页重构已完成，云端沙箱里的 48 项端到端测试全部通过。',
    'mobile.diffMeta': '4 个文件 · 预览就绪',
    'mobile.c1': '补深色模式',
    'mobile.c2': '直接开 PR',
    'mobile.c3': '重跑测试',
    'mobile.u.dark': '不错，把移动端深色模式也补上，顺便开个 PR。',
    'mobile.r.dark': '收到，已把深色样式派给本机 MacBook，完成后自动验证。',
    'mobile.u.pr': '没问题，整理改动直接帮我开一个 PR。',
    'mobile.r.pr': '好，已生成标题与改动摘要，正在推送分支并创建 PR #418。',
    'mobile.u.e2e': '换一台干净的云端沙箱再跑一遍完整回归测试。',
    'mobile.r.e2e': '已拉起新的 Cloud Sandbox，正在用 Gemini 复跑全量用例。',
    'mobile.runningTag': '正在本机 MacBook 执行',
    'mobile.placeholder': '直接向 Rove AI 发指令…',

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

    'dist.eyebrow': 'Distributed Pass Tasks · Dispatch Agent · Sandbox',
    'dist.h': 'Start from New Task. Pass work to any machine.',
    'dist.sub': 'Connect your computers and cloud sandboxes once. Rove Daemon anchors your desk while each step hops out to the right machine, passes results back, and hands off into the next.',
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

    'mobile.eyebrow': 'Mobile AI · iOS · Android · Web',
    'mobile.h': 'Your coding AI, right in your pocket.',
    'mobile.sub': 'Step away from your desk without stopping work. Talk to your AI from your phone, start new tasks on the go, and watch every connected computer stay in sync.',
    'mobile.p1': 'Start tasks from anywhere',
    'mobile.p1d': 'Type a quick idea on your phone — Rove routes it straight to your computer or a cloud sandbox.',
    'mobile.p2': 'Reply and approve in one tap',
    'mobile.p2d': 'Clean mobile summaries and quick replies instead of pinching a tiny terminal screen.',
    'mobile.p3': 'Every screen stays live together',
    'mobile.p3d': 'Phone, browser, and desktop always share the exact same running agents and results.',
    'mobile.inboxTitle': 'Tasks',
    'mobile.grpReady': 'Ready for review',
    'mobile.grpRun': 'Running now',
    'mobile.t1': 'Checkout UI',
    'mobile.t2': 'Remote build check',
    'mobile.t3': 'Sandbox E2E suite',
    'mobile.bDone': 'Done',
    'mobile.bRun': 'Running',
    'mobile.bPass': '48 passed',
    'mobile.m1': 'This Mac · Claude',
    'mobile.m2': 'GPU Box · Codex',
    'mobile.m3': 'Cloud Sandbox · Gemini',
    'mobile.newBtn': '+ New AI task',
    'mobile.live': 'Live · Synced',
    'mobile.msg1': 'Checkout redesign is ready and all 48 E2E tests passed in the sandbox.',
    'mobile.diffMeta': '4 files · Preview ready',
    'mobile.c1': 'Dark mode',
    'mobile.c2': 'Open PR',
    'mobile.c3': 'Re-run E2E',
    'mobile.u.dark': 'Add mobile dark mode and open a PR.',
    'mobile.r.dark': 'On it — passing dark-mode tokens to This Mac and re-running checks.',
    'mobile.u.pr': 'Looks great — bundle the changes and open a PR.',
    'mobile.r.pr': 'Done — pushing the branch with a summary and opening PR #418.',
    'mobile.u.e2e': 'Run the full regression suite once more in a fresh sandbox.',
    'mobile.r.e2e': 'Spinning up a clean Cloud Sandbox with Gemini to verify every check.',
    'mobile.runningTag': 'Running on This Mac',
    'mobile.placeholder': 'Ask Rove AI anything…',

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
