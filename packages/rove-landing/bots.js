var ROVE_I18N = (function () {
  var zh = {
    'meta.title': 'Rove Bots：跑在你自己电脑上的个人助手',
    'meta.desc': 'Rove Bot 市场：跑在你自己电脑上的个人助手，有独立目录、SOUL.md 和 MEMORY.md。一条命令安装，也可以把别家的助手搬过来。',
    'sheet.skip': '跳到正文',
    'sheet.nav.docs': '文档', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': '模组', 'sheet.nav.themes': '主题', 'sheet.nav.changelog': '更新日志', 'sheet.nav.github': 'GitHub',
    'hero.h1': 'Bots <span class="thin">记得你的工作。</span>',
    'hero.lede': '把每天要做的一件事交给它。它跑在你的电脑上，有自己的对话和记忆。',
    'hero.hint': '复制命令',
    'cat.h': '挑一件事',
    'mk.firstParty': 'Rove 官方',
    'mk.community': '社区',
    'mk.by': '作者',
    'det.viewJson': '包文件 JSON ↗',
    'det.promptLoading': '正在读取包文件…',
    'det.promptFail': '暂时读不到这个包文件。',
    'det.routinesH': '它会建的定时任务',
    'det.precheck': '先跑',
    'det.events': '事件',
    'det.fireOn': '触发条件',
    'det.needsH': '安装前需要',
    'fmt.h': '一个 Bot 就是一个 JSON 文件。',
    'fmt.note': '要列在这里，包里需要有 <span class="mono">id</span>、<span class="mono">name</span>、<span class="mono">description</span>，以及 <span class="mono">prompt</span> 或 <span class="mono">soul</span>。<span class="mono">rove bot install</span> 只要求 <span class="mono">name</span>。<span class="mono">avatar</span> 和 <span class="mono">by</span> 可选。',
    'fmt.th1': '字段', 'fmt.th2': '状态', 'fmt.th3': '作用',
    'fmt.req': '必填', 'fmt.opt': '可选',
    'fmt.d1': '小写字母、数字、- 和 _，最多 32 个字符。',
    'fmt.d2': '在 Rove 里和卡片上展示的名字。',
    'fmt.d3': '一句话介绍，显示在市场卡片上。',
    'fmt.d4': '纯文本，最多 8000 个字符。写进 SOUL.md 的「What I am for」，说话方式和边界由 Rove 补上默认内容。',
    'fmt.d5': '相对路径或 HTTPS 图片地址，目前仅市场页使用。',
    'fmt.d6': '作者名，显示在卡片和详情页上。',
    'fmt.either': '没有 soul 时必填',
    'fmt.d7': '完整的 SOUL.md，最多 8000 个字符：一个 <span class="mono">#</span> 标题，下面是若干 <span class="mono">##</span> 小节，比如 Who I am、What I am for、How I talk、Boundaries。原样写入，有它时以它为准、不再用 <span class="mono">prompt</span>。Boundaries 里没有「I ask before merging, publishing, deleting, or messaging anyone else.」这条时，Rove 会补上。',
    'fmt.d8': '最多 5 个 <span class="mono">{ name, schedule?, events?, eventFilter?, prompt, precheck?, fireOn? }</span>。每个都会建成一个定时任务，按 cron <span class="mono">schedule</span>、或在 <span class="mono">events</span> 里的事件（ci_failed、pr_review_requested、issue_opened、webhook、local）发生时，把 <span class="mono">prompt</span> 发进 bot 的对话，两者至少写一个。<span class="mono">precheck</span> 是一条 shell 命令，在 bot 的家目录里跑（<span class="mono">$ROVE_ROUTINE_DIR</span> 就是这个目录），退出码非 0 就跳过这次；<span class="mono">fireOn</span> 改成在结果变化（change）、恢复（recover）或出错（break）时才触发。可以在定时任务里暂停或删除。',
    'fmt.d9': '<span class="mono">{ connectors?, mods?, cli? }</span>：connector 可选 github、lark、weixin，mod 写 id，CLI 写 PATH 上的命令名。缺了哪样，安装会先停下并列出来，什么都不会建。',
    'bring.h': '把别家的助手搬过来，或者发布你自己的。',
    'bring.th1': '步骤', 'bring.th2': '发生什么',
    'bring.n1': '包文件', 'bring.d1': '任何公开仓库的 Raw 链接、Gist，或你自己的 HTTPS 服务器。',
    'bring.n2': '安装', 'bring.d2': '<span class="mono">rove bot install &lt;url&gt;</span> 拉取 JSON 并校验字段。',
    'bring.n3': '写入目录', 'bring.d3': '创建 <span class="mono">~/.rove/bots/&lt;id&gt;/</span>，把提示词写入 <span class="mono">SOUL.md</span> 并新建 <span class="mono">MEMORY.md</span>。',
    'bring.n4': '打招呼', 'bring.d4': '打开它的固定会话，bot 自己先开口打招呼，不用你再发消息。',
    'bring.p1': '没有审核队列，也没有注册表。任何能用 HTTPS 取到的包文件都能直接装，而且它跑在你自己的电脑上，用你已有的引擎和订阅。',
    'bring.p2': '如果你在别的产品里（比如 Grok、ChatGPT 自定义助手之类）已经调好了一个助手，照下面三步就能搬过来：',
    'bring.s1': '<b>把指令贴进一个包文件。</b>把原来写好的人设、说话方式和边界贴到 JSON 的 <code>prompt</code> 字段里，补上 <code>id</code>、<code>name</code> 和 <code>description</code>。',
    'bring.s2': '<b>放到任何能直链访问的地方。</b>公开 GitHub 仓库（点 <b>Raw</b> 复制地址）、GitHub Gist 或你自己的服务器都可以。',
    'bring.s3': '<b>运行 <code>rove bot install &lt;地址&gt;</code>。</b>Rove 会在本机建好这个 bot，把提示词写进 <code>SOUL.md</code>，装完它就会自己开口打招呼。',
    'bring.p3': '想让更多人在这里看到？给公开的 GitHub 仓库加上 <span class="mono">rove-bot</span> topic，在根目录或每个子文件夹放一个 <span class="mono">rove-bot.json</span>；也可以提 PR 往 <a href="https://github.com/Sma1lboy/rove-bots">Sma1lboy/rove-bots</a> 加一个文件夹。下一次每日扫描后就会出现在这里，不符合上面格式的会被跳过。更多用法见 <a href="https://docs.rove.run/rove/bots">docs.rove.run/rove/bots</a>。',
    'footer.docs': '文档', 'footer.bots': 'Bots', 'footer.mods': '模组', 'footer.themesLink': '主题', 'footer.changelog': '更新日志', 'footer.keybindings': '快捷键',
    'ga.copyright': '© 2026 Sma1lboy。MIT 许可。',
    'cat.bring': '搬来你自己的 ↓',
    'pick.read': '查看指令 ↓',
    'pick.hide': '收起指令 ↑',
    'pick.risk': '用你本机的引擎和工具。',
    'pick.after': '在终端里运行，装好后打开它的固定会话。',
    'pick.offline': 'Bot 列表没读到。',
    'pick.retry': '重试',
    'pick.gone': '这个包文件已经不在了，装不了。',
    'pick.own': '搬来你自己的助手',
    'pick.ownd': '把写好的指令放进一个 JSON 文件',
    'pick.ownafter': '把 &lt;url&gt; 换成你的文件地址。<a href="#bring">看怎么做 ↓</a>',
    'ex.sample': '示例对话',
    'ex.what': '它做什么',
    'ex.other': '看看别的',
    'bot.tag.rove': '照看你的 Rove。',
    'bot.q.rove': '手机怎么配对？',
    'bot.a.rove': '在电脑上打开「连接器」，选「其他设备」，再点「显示配对码」。',
    'bot.tag.morning-brief': '看看哪些事等你决定。',
    'bot.q.morning-brief': '今天有什么要我处理？',
    'bot.a.morning-brief': '退款那个会话在等你回答。PR #228 有一项检查没过，PR #226 可以审了。',
    'bot.tag.pr-watch': '找出卡住的 PR。',
    'bot.q.pr-watch': '哪个 PR 卡住了？',
    'bot.a.pr-watch': '#228 的优惠券测试没过。要我开一个会话去修吗？',
    'bot.tag.lark-desk': '起草回复，等你确认。',
    'bot.q.lark-desk': '帮我回一下飞书？',
    'bot.a.lark-desk': '「优惠券的修复在审了，检查过了我再来更新。」就这样发吗？',
    'bot.tag.routine-keeper': '检查定时任务。',
    'bot.q.routine-keeper': '有没有漏跑的？',
    'bot.a.routine-keeper': '昨晚的测试没有启动。要我看一下它的时间设置吗？',
    'bot.tag.session-digest': '给一天收个尾。',
    'bot.q.session-digest': '今天做完了什么？',
    'bot.a.session-digest': '退款通过了评审，旧价格也修好了。优惠券测试还要再改。',
  };
  var en = {
    'meta.title': 'Rove bots: personal assistants on your own machine',
    'meta.desc': 'Personal bots for Rove that run on your machine with your own engine. Install one with a single command or bring one from another tool.',
    'sheet.skip': 'Skip to content',
    'sheet.nav.docs': 'Docs', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': 'Mods', 'sheet.nav.themes': 'Themes', 'sheet.nav.changelog': 'Changelog', 'sheet.nav.github': 'GitHub',
    'hero.h1': 'Bots <span class="thin">that remember your work.</span>',
    'hero.lede': 'Give a recurring job to a local assistant with its own chat and memory.',
    'hero.hint': 'Copy command',
    'cat.h': 'Choose a job',
    'mk.firstParty': 'By Rove',
    'mk.community': 'Community',
    'mk.by': 'By',
    'det.viewJson': 'Package JSON ↗',
    'det.promptLoading': 'Loading package…',
    'det.promptFail': 'Could not load this bot package.',
    'det.routinesH': 'Routines it sets up',
    'det.precheck': 'precheck',
    'det.events': 'on',
    'det.fireOn': 'fires on',
    'det.needsH': 'It needs',
    'fmt.h': 'A bot is one JSON file.',
    'fmt.note': 'To be listed here, a package needs <span class="mono">id</span>, <span class="mono">name</span>, <span class="mono">description</span>, and <span class="mono">prompt</span> or <span class="mono">soul</span>. <span class="mono">rove bot install</span> needs only <span class="mono">name</span>. <span class="mono">avatar</span> and <span class="mono">by</span> are optional.',
    'fmt.th1': 'Field', 'fmt.th2': 'Status', 'fmt.th3': 'What it does',
    'fmt.req': 'Required', 'fmt.opt': 'Optional',
    'fmt.d1': 'Lowercase letters, digits, - and _, up to 32 characters.',
    'fmt.d2': 'Display name shown in Rove and on the card.',
    'fmt.d3': 'One sentence shown on the market card.',
    'fmt.d4': 'Plain text up to 8,000 characters, written into SOUL.md under “What I am for”; Rove fills in how it talks and its boundaries.',
    'fmt.d5': 'Relative path or HTTPS image URL, used on the market page.',
    'fmt.d6': 'Author name shown on the card and detail page.',
    'fmt.either': 'Required without soul',
    'fmt.d7': 'A whole SOUL.md up to 8,000 characters: a <span class="mono">#</span> title, then <span class="mono">##</span> sections such as Who I am, What I am for, How I talk and Boundaries. Written as is and wins over <span class="mono">prompt</span>. If Boundaries lacks “I ask before merging, publishing, deleting, or messaging anyone else.”, Rove adds it.',
    'fmt.d8': 'Up to 5 of <span class="mono">{ name, schedule?, events?, eventFilter?, prompt, precheck?, fireOn? }</span>. Each becomes a routine that sends <span class="mono">prompt</span> into the bot’s chat on the cron <span class="mono">schedule</span>, when one of its <span class="mono">events</span> happens (ci_failed, pr_review_requested, issue_opened, webhook, local), or both; it needs at least one. A <span class="mono">precheck</span> shell command runs in the bot’s home (<span class="mono">$ROVE_ROUTINE_DIR</span> names it) and a non-zero exit skips the run; <span class="mono">fireOn</span> makes it fire only when the result changes (change), recovers (recover) or breaks (break). You can pause or delete them in Routines.',
    'fmt.d9': '<span class="mono">{ connectors?, mods?, cli? }</span>: connectors from github, lark and weixin, mod ids, and commands on PATH. Install stops and says what is missing before it makes anything.',
    'bring.h': 'Bring a bot from another tool, or publish your own.',
    'bring.th1': 'Step', 'bring.th2': 'What happens',
    'bring.n1': 'Package URL', 'bring.d1': 'Any public GitHub file (Raw link), gist, or server over HTTPS.',
    'bring.n2': 'Install', 'bring.d2': '<span class="mono">rove bot install &lt;url&gt;</span> fetches the JSON and validates its fields.',
    'bring.n3': 'Write SOUL.md', 'bring.d3': 'Creates <span class="mono">~/.rove/bots/&lt;id&gt;/</span> with your prompt in <span class="mono">SOUL.md</span> and a fresh <span class="mono">MEMORY.md</span>.',
    'bring.n4': 'First hello', 'bring.d4': 'Opens the bot\'s pinned session and the bot speaks first without needing a prompt from you.',
    'bring.p1': 'There is no registry or review queue. Any bot package reachable over HTTPS can be installed directly, and it runs on your own machine with your existing engine and subscription.',
    'bring.p2': 'Already have a personal assistant tuned in another product, such as Grok or a ChatGPT custom assistant? Move it over in three steps:',
    'bring.s1': '<b>Paste its instructions into a package JSON.</b> Copy the persona, tone and rules you wrote into the <code>prompt</code> field, along with an <code>id</code>, <code>name</code> and <code>description</code>.',
    'bring.s2': '<b>Put the file at any direct HTTPS link.</b> A public GitHub repository (click <b>Raw</b>), a GitHub Gist, or your own host all work.',
    'bring.s3': '<b>Run <code>rove bot install &lt;url&gt;</code>.</b> Rove creates the bot on your machine, writes your prompt into <code>SOUL.md</code>, and the bot greets you on its own.',
    'bring.p3': 'Want your bot listed here? Add the <span class="mono">rove-bot</span> topic to a public GitHub repo with a <span class="mono">rove-bot.json</span> at its root or in each folder, or open a PR adding a folder to <a href="https://github.com/Sma1lboy/rove-bots">Sma1lboy/rove-bots</a>. It shows up after the next daily scan; a package that breaks the format above is skipped. More on how bots work: <a href="https://docs.rove.run/rove/bots">docs.rove.run/rove/bots</a>.',
    'footer.docs': 'Docs', 'footer.bots': 'Bots', 'footer.mods': 'Mods', 'footer.themesLink': 'Themes', 'footer.changelog': 'Changelog', 'footer.keybindings': 'Keybindings',
    'ga.copyright': '© 2026 Sma1lboy. MIT license.',
    'cat.bring': 'Bring your own ↓',
    'pick.read': 'Read instructions ↓',
    'pick.hide': 'Hide instructions ↑',
    'pick.risk': 'Uses your local engine and tools.',
    'pick.after': 'Run in your terminal. Then open the pinned chat.',
    'pick.offline': 'The list of bots could not be loaded.',
    'pick.retry': 'Retry',
    'pick.gone': 'This package is gone, so it cannot be installed.',
    'pick.own': 'Bring your own',
    'pick.ownd': 'Put the instructions you already wrote in one JSON file',
    'pick.ownafter': 'Replace &lt;url&gt; with your file’s address. <a href="#bring">See how ↓</a>',
    'ex.sample': 'Sample chat',
    'ex.what': 'What it does',
    'ex.other': 'Try another',
    'bot.tag.rove': 'Manage your workspace.',
    'bot.q.rove': 'How do I pair my phone?',
    'bot.a.rove': 'Open Connectors on your computer, choose Other devices, then click Show code.',
    'bot.tag.morning-brief': 'See what needs a decision.',
    'bot.q.morning-brief': 'What needs my attention?',
    'bot.a.morning-brief': 'The refund session needs your answer. PR #228 failed a check. PR #226 is ready for review.',
    'bot.tag.pr-watch': 'Find stalled pull requests.',
    'bot.q.pr-watch': 'Which PR is blocked?',
    'bot.a.pr-watch': '#228 failed the coupon test. Want me to start a session to fix it?',
    'bot.tag.lark-desk': 'Draft replies for approval.',
    'bot.q.lark-desk': 'Can you draft a reply for Lark?',
    'bot.a.lark-desk': '“The coupon fix is in review. I’ll update this thread after checks pass.” Send this draft?',
    'bot.tag.routine-keeper': 'Check scheduled work.',
    'bot.q.routine-keeper': 'Did anything miss a run?',
    'bot.a.routine-keeper': 'The nightly test run didn’t start. Should I check the schedule?',
    'bot.tag.session-digest': 'Wrap up the day.',
    'bot.q.session-digest': 'What did we finish today?',
    'bot.a.session-digest': 'Refunds passed review. We fixed stale prices. The coupon test still needs work.',
  };
  var dicts = { en: en, zh: zh };
  var lang = 'en';
  try {
    var fromUrl = new URLSearchParams(location.search).get('lang');
    var stored = localStorage.getItem('rove_lang');
    var nav = (navigator.language || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
    lang = fromUrl === 'zh' || fromUrl === 'en' ? fromUrl : stored === 'zh' || stored === 'en' ? stored : nav;
  } catch (e) {}

  var listeners = [];
  function t(key) { return dicts[lang][key] || dicts.en[key] || ''; }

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
    var toggle = document.getElementById('langToggle');
    if (toggle) {
      toggle.textContent = lang === 'zh' ? 'EN' : '中文';
      toggle.lang = lang === 'zh' ? 'en' : 'zh-CN';
    }
    listeners.forEach(function (fn) { fn(); });
  }

  var toggleBtn = document.getElementById('langToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', function () {
      lang = lang === 'zh' ? 'en' : 'zh';
      try { localStorage.setItem('rove_lang', lang); } catch (e) {}
      apply();
    });
  }
  apply();
  return { t: t, lang: function () { return lang; }, onChange: function (fn) { listeners.push(fn); } };
})();

(function () {
  var el = document.getElementById('starCount');
  if (!el) return;
  function render(n) { el.textContent = n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n); }
  try { var c = JSON.parse(localStorage.getItem('rove_stars') || 'null'); if (c && typeof c.n === 'number') render(c.n); } catch (e) {}
  fetch('https://api.github.com/repos/Sma1lboy/rove')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (!d || typeof d.stargazers_count !== 'number') return; render(d.stargazers_count); try { localStorage.setItem('rove_stars', JSON.stringify({ n: d.stargazers_count })); } catch (e) {} })
    .catch(function () { if (el.textContent === '–') el.textContent = '☆'; });
})();

(function () {
  var grid = document.getElementById('grid');
  var pickEl = document.getElementById('pick');
  var sampleEl = document.getElementById('sample');
  if (!grid) return;

  var FIRST = 'morning-brief';
  var GO = '<svg class="go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6l-6 6"/></svg>';
  var t = ROVE_I18N.t;

  var items = [];
  var state = 'loading';
  var packages = {};
  var picked = '';
  var open = false;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function installCmd(it) {
    if (it.id === 'rove') return 'rove api bot-create --template rove';
    return 'rove bot install ' + (it.package.charAt(0) === '/' ? 'https://rove.run' + it.package : it.package);
  }
  function tagOf(it) { return t('bot.tag.' + it.id) || it.description || ''; }
  function byOf(it) { return it.official === true ? t('mk.firstParty') : it.by ? t('mk.by') + ' ' + it.by : t('mk.community'); }
  function face(it, cls) { return '<img class="' + cls + '" src="' + esc(it.avatar || '/assets/bots/rove.png') + '" width="128" height="128" alt="" decoding="async">'; }
  function current() { return items.filter(function (it) { return it.id === picked; })[0]; }

  function copyBtn(cmd, off) {
    var at = cmd.lastIndexOf(' ') + 1;
    return '<button class="copy" type="button" data-cmd="' + esc(cmd) + '"' + (off ? ' disabled' : '') + '><span class="cmd">' + esc(cmd.slice(0, at)) + '<span>' + esc(cmd.slice(at)) + '</span></span><span class="hint" data-hint>' + esc(t('hero.hint')) + '</span></button>';
  }

  function routineText(r) {
    var on = Array.isArray(r.events) ? r.events : [];
    var f = r.eventFilter || {};
    var filter = ['branch', 'name', 'action'].filter(function (k) { return f[k]; }).map(function (k) { return k + '=' + f[k]; });
    return (r.schedule ? r.schedule + '  ' : '') + r.name +
      (on.length ? '\n  ' + t('det.events') + ': ' + on.join(', ') + (filter.length ? ' (' + filter.join(', ') + ')' : '') : '') +
      '\n  ' + r.prompt +
      (r.precheck ? '\n  ' + t('det.precheck') + ': ' + r.precheck : '') +
      (r.fireOn ? '\n  ' + t('det.fireOn') + ': ' + r.fireOn : '');
  }

  function instructions(it) {
    var pkg = packages[it.id];
    if (pkg === undefined) return '<p>' + esc(t('det.promptLoading')) + '</p>';
    if (pkg === 'gone') return '<p role="alert">' + esc(t('pick.gone')) + '</p>';
    if (pkg === 'failed') return '<p role="alert">' + esc(t('det.promptFail')) + ' <button class="linkish" type="button" data-again>' + esc(t('pick.retry')) + '</button></p>';
    var jobs = Array.isArray(pkg.routines) ? pkg.routines : [];
    var req = pkg.requires || {};
    var needs = [].concat(req.connectors || [], req.mods || [], req.cli || []);
    return '<pre>' + esc(pkg.soul || pkg.prompt || '') + '</pre>' +
      (jobs.length ? '<h3>' + esc(t('det.routinesH')) + '</h3><pre>' + esc(jobs.map(routineText).join('\n\n')) + '</pre>' : '') +
      (needs.length ? '<h3>' + esc(t('det.needsH')) + '</h3><p>' + esc(needs.join(', ')) + '</p>' : '') +
      '<p>' + esc(byOf(it)) + ' · <a href="' + esc(it.package) + '" target="_blank" rel="noopener">' + esc(t('det.viewJson')) + '</a></p>';
  }

  function renderPick() {
    var it = current();
    if (!it) {
      pickEl.innerHTML = state === 'loading' ? '' :
        (state === 'failed' ? '<p class="pick-err" role="alert">' + esc(t('pick.offline')) + ' <button class="linkish" type="button" data-retry>' + esc(t('pick.retry')) + '</button></p>' : '') +
        '<div class="pick-name"><div><h2>' + esc(t('pick.own')) + '</h2><p>' + esc(t('pick.ownd')) + '</p></div></div>' +
        copyBtn('rove bot install <url>') + '<p class="pick-after">' + t('pick.ownafter') + '</p>';
      return;
    }
    var hasPackage = typeof it.package === 'string' && it.package !== '';
    var installable = it.id === 'rove' || hasPackage;
    var gone = !installable || (it.id !== 'rove' && packages[it.id] === 'gone');
    pickEl.innerHTML = '<div class="pick-name">' + face(it, 'face') + '<div><h2>' + esc(it.name) + '</h2><p>' + esc(tagOf(it).replace(/[.。]$/, '') + ' · ' + byOf(it)) + '</p></div></div>' +
      '<p class="pick-trust">' + (hasPackage ? '<button class="linkish" type="button" data-read aria-expanded="' + open + '" aria-controls="instr">' + esc(t(open ? 'pick.hide' : 'pick.read')) + '</button>' : '') + '<span>' + esc(t('pick.risk')) + '</span></p>' +
      (open ? '<div class="instr" id="instr" tabindex="0">' + instructions(it) + '</div>' : '') +
      (installable ? copyBtn(installCmd(it), gone) : '') +
      '<p class="pick-after">' + esc(t(gone ? 'pick.gone' : 'pick.after')) + '</p>';
  }

  function renderSample() {
    var it = current() || { id: FIRST, name: 'Morning Brief', avatar: '/assets/bots/morning-brief.png' };
    var q = t('bot.q.' + it.id);
    var others = items.filter(function (x) { return x.id !== it.id && x.id !== 'rove' && t('bot.q.' + x.id); });
    others = [FIRST, 'pr-watch', 'lark-desk'].map(function (id) { return others.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean).slice(0, 2);
    sampleEl.innerHTML = '<div class="pane-top"><span>' + esc(t(q ? 'ex.sample' : 'ex.what')) + '</span></div>' +
      '<div class="swap">' + (q ? '<p class="say">' + esc(q) + '</p>' : '<br>') +
      '<div class="reply">' + face(it, '') + '<div><b>' + esc(it.name) + '</b><p>' + esc(q ? t('bot.a.' + it.id) : it.description) + '</p></div></div></div>' +
      (others.length ? '<div class="pane-foot"><span>' + esc(t('ex.other')) + '</span><span class="sp"></span>' + others.map(function (x) { return '<button class="linkish" type="button" data-id="' + esc(x.id) + '">' + esc(x.name) + ' →</button>'; }).join('') + '</div>' : '');
  }

  function renderGrid() {
    if (state === 'loading') return;
    grid.hidden = !items.length;
    grid.innerHTML = items.map(function (it) {
      return '<button class="mk-card mk-mini" type="button" data-glow data-id="' + esc(it.id) + '" aria-pressed="' + (it.id === picked) + '"><span class="mini-in">' + face(it, '') +
        '<span><b>' + esc(it.name) + '</b><small>' + esc(tagOf(it)) + '</small></span>' + GO + '</span></button>';
    }).join('');
  }

  function render() { renderPick(); renderSample(); renderGrid(); }

  function pick(id) {
    picked = id;
    open = false;
    renderPick();
    renderSample();
    Array.prototype.forEach.call(grid.children, function (c) { c.setAttribute('aria-pressed', String(c.getAttribute('data-id') === id)); });
  }

  function fromHash() {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    return items.some(function (it) { return it.id === id; }) ? id : '';
  }

  function loadPackage(it) {
    fetch(it.package)
      .then(function (r) {
        if (r.status === 404 || r.status === 410) return 'gone';
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      })
      .catch(function () { return 'failed'; })
      .then(function (pkg) {
        packages[it.id] = pkg;
        if (picked === it.id) renderPick();
      });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button');
    if (!btn) return;
    if (btn.hasAttribute('data-id')) {
      var id = btn.getAttribute('data-id');
      history.replaceState(null, '', '#' + id);
      pick(id);
      if (window.scrollY > document.getElementById('top').offsetTop) {
        document.getElementById('top').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    } else if (btn.hasAttribute('data-read') || btn.hasAttribute('data-again')) {
      var it = current();
      open = btn.hasAttribute('data-again') || !open;
      if (packages[it.id] === 'failed') delete packages[it.id];
      var fetchIt = open && packages[it.id] === undefined;
      renderPick();
      pickEl.querySelector('[data-read]').focus();
      if (fetchIt) loadPackage(it);
    } else if (btn.hasAttribute('data-retry')) load();
  });
  ROVE_I18N.onChange(render);
  window.addEventListener('hashchange', function () { var id = fromHash(); if (id) { pick(id); window.scrollTo(0, 0); } });

  function load() {
    state = 'loading';
    render();
    fetch('/bots.json')
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (list) {
        items = (Array.isArray(list) ? list : []).filter(function (it) { return it && typeof it.id === 'string' && it.id; });
        state = 'ready';
        picked = fromHash() || (items.some(function (it) { return it.id === FIRST; }) ? FIRST : items.length ? items[0].id : '');
      })
      .catch(function () { state = 'failed'; })
      .then(render);
  }
  load();
})();
