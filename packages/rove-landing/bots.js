var ROVE_I18N = (function () {
  var zh = {
    'meta.title': 'Rove Bots：跑在你自己电脑上的个人助手',
    'meta.desc': 'Rove Bot 市场：跑在你自己电脑上的个人助手，有独立目录、SOUL.md 和 MEMORY.md。一条命令安装，也可以把别家的助手搬过来。',
    'sheet.skip': '跳到正文',
    'sheet.nav.docs': '文档', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': '模组', 'sheet.nav.themes': '主题', 'sheet.nav.changelog': '更新日志', 'sheet.nav.github': 'GitHub',
    'hero.h1': 'Bots <span class="thin">常驻你电脑的<span class="nb">个人助手</span></span>',
    'hero.lede': '每个 bot 有自己的目录、SOUL.md 和 MEMORY.md，直接用你已有的引擎和订阅跑在本机。一条命令装好，它会自动开口跟你打招呼。',
    'hero.hint': '点击复制',
    'hero.altRove': '添加 Rove bot',
    'hero.altList': '列出已安装的',
    'cat.h': '现在就能装的',
    'cat.p1': '安装时会把 <span class="mono">SOUL.md</span> 写进 <span class="mono">~/.rove/bots/&lt;id&gt;/</span> 并打开它的固定会话，bot 会自己开口打招呼。遇到要改代码的事，它会开一个普通的 Rove 会话，做完再把结果带回来。',
    'caut.h': '安装前先看清提示词。',
    'caut.p': '点开任意一张卡片都能看到写进 SOUL.md 的完整内容。Bot 跑在你自己的电脑上，用的是你本机的引擎和工具。',
    'mk.filterPlaceholder': '搜索 Bots…',
    'mk.offline': 'Bot 列表暂时读不到，刷新页面再试一次。',
    'mk.copy': '复制安装命令',
    'mk.copied': '已复制',
    'mk.count': '个 Bot',
    'mk.count1': '个 Bot',
    'mk.none': '没有匹配的 Bot。',
    'mk.firstParty': 'Rove 官方',
    'mk.community': '社区',
    'mk.by': '作者',
    'det.back': '← 返回全部 Bots',
    'det.viewJson': '查看包文件 JSON',
    'det.promptH': '将写入 SOUL.md 的内容',
    'det.promptLoading': '正在读取包文件…',
    'det.promptFail': '暂时读不到这个包文件。',
    'det.routinesH': '它会建的定时任务',
    'det.precheck': '先跑',
    'det.events': '事件',
    'det.fireOn': '触发条件',
    'det.needsH': '安装前需要',
    'det.afterInstall': '装完之后 bot 会自动打开它的固定会话并先开口打招呼，不需要你再发第一条消息。',
    'bot.desc.rove': '管好本机的 Rove 会话、定时任务和模组，也能教你怎么用。',
    'bot.desc.morning-brief': '每天早上汇总等你回复的会话、可合并 PR 和停住的任务。',
    'bot.desc.pr-watch': '盯着打开的 PR、CI 和评审评论，要改代码时开会话去修。',
    'bot.desc.session-digest': '整理各项目的会话进展，傍晚给你一份简短小结。',
    'bot.desc.lark-desk': '核对同事在飞书里的代码和进度提问，起草回复等你确认。',
    'bot.desc.routine-keeper': '帮你建定时任务，把失败或停止触发的任务拎出来提醒你。',
    'fmt.h': '一个 Bot 就是一个 JSON 文件。',
    'fmt.note': '<span class="mono">id</span>、<span class="mono">name</span>、<span class="mono">description</span> 必填，<span class="mono">prompt</span> 和 <span class="mono">soul</span> 至少填一个；<span class="mono">avatar</span> 和 <span class="mono">by</span> 可选。',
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
  };
  var en = {
    'meta.title': 'Rove bots: personal assistants on your own machine',
    'meta.desc': 'Personal bots for Rove that run on your machine with your own engine. Install one with a single command or bring one from another tool.',
    'sheet.skip': 'Skip to content',
    'sheet.nav.docs': 'Docs', 'sheet.nav.bots': 'Bots', 'sheet.nav.mods': 'Mods', 'sheet.nav.themes': 'Themes', 'sheet.nav.changelog': 'Changelog', 'sheet.nav.github': 'GitHub',
    'hero.h1': 'Bots <span class="thin">that stay around on your machine</span>',
    'hero.lede': 'Personal assistants with their own folder, SOUL.md and MEMORY.md, running on the engine and subscription you already use. Install one with a single command and it greets you on its own.',
    'hero.hint': 'click to copy',
    'hero.altRove': 'Add the Rove bot',
    'hero.altList': 'List installed',
    'cat.h': 'Ready to install',
    'cat.p1': 'Installing writes the bot\'s <span class="mono">SOUL.md</span> into <span class="mono">~/.rove/bots/&lt;id&gt;/</span> and opens its pinned session, where it greets you on its own. When a request needs code changed, it starts a normal Rove session and brings the result back.',
    'caut.h': 'Read the prompt before you install.',
    'caut.p': 'Click any card to inspect what goes into SOUL.md. A bot runs on your machine using your local engine and tools.',
    'mk.filterPlaceholder': 'Search bots…',
    'mk.offline': 'The list of bots could not be loaded. Reload the page to try again.',
    'mk.copy': 'Copy install command',
    'mk.copied': 'Copied',
    'mk.count': 'bots',
    'mk.count1': 'bot',
    'mk.none': 'No bots match that filter.',
    'mk.firstParty': 'By Rove',
    'mk.community': 'Community',
    'mk.by': 'By',
    'det.back': '← All bots',
    'det.viewJson': 'View package JSON',
    'det.promptH': 'What gets written to SOUL.md',
    'det.promptLoading': 'Loading package…',
    'det.promptFail': 'Could not load this bot package.',
    'det.routinesH': 'Routines it sets up',
    'det.precheck': 'precheck',
    'det.events': 'on',
    'det.fireOn': 'fires on',
    'det.needsH': 'It needs',
    'det.afterInstall': 'Once installed, the bot opens its pinned session and greets you on its own, with no first message needed.',
    'fmt.h': 'A bot is one JSON file.',
    'fmt.note': '<span class="mono">id</span>, <span class="mono">name</span> and <span class="mono">description</span> are required, plus <span class="mono">prompt</span> or <span class="mono">soul</span>. <span class="mono">avatar</span> and <span class="mono">by</span> are optional.',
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
    var q = document.getElementById('q');
    if (q) { q.placeholder = t('mk.filterPlaceholder'); q.setAttribute('aria-label', t('mk.filterPlaceholder')); }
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
  var countEl = document.getElementById('count');
  var qEl = document.getElementById('q');
  var headSec = document.getElementById('top');
  var listSec = document.getElementById('marketplace');
  var guidesSec = document.getElementById('guides');
  var detailSec = document.getElementById('detail');
  if (!grid) return;

  var items = [];
  var packages = {};
  var timers = new WeakMap();

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopy(text) ? Promise.resolve() : Promise.reject();
      });
    }
    return legacyCopy(text) ? Promise.resolve() : Promise.reject();
  }

  function installCmd(it) {
    if (it.id === 'rove') return 'rove api bot-create --template rove';
    return 'rove bot install ' + (it.package.charAt(0) === '/' ? 'https://rove.run' + it.package : it.package);
  }

  function descOf(it) {
    if (ROVE_I18N.lang() === 'zh') {
      var localized = ROVE_I18N.t('bot.desc.' + it.id);
      if (localized) return localized;
    }
    return it.description || '';
  }

  function isOfficial(it) {
    return it.official === true;
  }

  function avatarHtml(it) {
    var src = it.avatar || '/assets/bots/rove.png';
    return '<span class="bot-face"><img src="' + esc(src) + '" width="128" height="128" alt="" loading="lazy" decoding="async"></span>';
  }

  function card(it) {
    var cmd = installCmd(it);
    var own = isOfficial(it);
    var cap = it.by ? ROVE_I18N.t('mk.by') + ' ' + it.by : '';
    return '<article class="mk-card is-link" data-glow data-id="' + esc(it.id) + '">' +
      '<div class="mk-art">' +
        '<span class="mk-kind' + (own ? ' is-own' : '') + '">' + esc(ROVE_I18N.t(own ? 'mk.firstParty' : 'mk.community')) + '</span>' +
        avatarHtml(it) +
        '<p class="card-desc">' + esc(descOf(it)) + '</p>' +
        '<button class="card-install" type="button" data-install="' + esc(cmd) + '" title="' + esc(ROVE_I18N.t('mk.copy')) + '">' +
          '<span class="ps" aria-hidden="true">$</span><span class="cmd">' + esc(cmd) + '</span></button>' +
      '</div>' +
      '<div class="mk-foot"><a class="mk-title" href="#' + esc(it.id) + '">' + esc(it.name) + '</a><span class="mk-cap">' + esc(cap) + '</span></div>' +
      '</article>';
  }

  function renderList() {
    var q = (qEl.value || '').trim().toLowerCase();
    var list = items.filter(function (it) {
      if (!q) return true;
      return (it.id + ' ' + it.name + ' ' + (it.description || '') + ' ' + descOf(it) + ' ' + (it.by || '')).toLowerCase().indexOf(q) !== -1;
    });
    countEl.textContent = list.length + ' ' + ROVE_I18N.t(list.length === 1 ? 'mk.count1' : 'mk.count');
    grid.innerHTML = list.length ? list.map(card).join('') : '<p class="empty">' + esc(ROVE_I18N.t('mk.none')) + '</p>';
  }

  function loadPackage(it) {
    var host = detailSec.querySelector('.det-prompt-body');
    if (!host) return;
    if (packages[it.id] !== undefined) {
      host.textContent = packages[it.id] ? packages[it.id].soul || packages[it.id].prompt : ROVE_I18N.t('det.promptFail');
      showExtra(packages[it.id]);
      return;
    }
    fetch(it.package)
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (pkg) {
        packages[it.id] = pkg;
        if (currentId() !== it.id) return;
        host.textContent = pkg.soul || pkg.prompt || '';
        showExtra(pkg);
      })
      .catch(function () {
        packages[it.id] = false;
        if (currentId() === it.id) host.textContent = ROVE_I18N.t('det.promptFail');
      });
  }

  function showExtra(pkg) {
    var box = detailSec.querySelector('.det-extra');
    if (!box || !pkg) return;
    var jobs = Array.isArray(pkg.routines) ? pkg.routines : [];
    var req = pkg.requires || {};
    var needs = [].concat(req.connectors || [], req.mods || [], req.cli || []);
    var html = '';
    if (jobs.length) {
      html += '<h3>' + esc(ROVE_I18N.t('det.routinesH')) + '</h3><pre>' + jobs.map(function (r) {
        var on = Array.isArray(r.events) ? r.events : [];
        var f = r.eventFilter || {};
        var filter = ['branch', 'name', 'action'].filter(function (k) { return f[k]; }).map(function (k) { return k + '=' + f[k]; });
        return esc(r.schedule || '') + (r.schedule ? '  ' : '') + esc(r.name) +
          (on.length ? '\n  ' + esc(ROVE_I18N.t('det.events')) + ': ' + esc(on.join(', ')) + (filter.length ? ' (' + esc(filter.join(', ')) + ')' : '') : '') +
          '\n  ' + esc(r.prompt) +
          (r.precheck ? '\n  ' + esc(ROVE_I18N.t('det.precheck')) + ': ' + esc(r.precheck) : '') +
          (r.fireOn ? '\n  ' + esc(ROVE_I18N.t('det.fireOn')) + ': ' + esc(r.fireOn) : '');
      }).join('\n\n') + '</pre>';
    }
    if (needs.length) html += '<h3>' + esc(ROVE_I18N.t('det.needsH')) + '</h3><p class="det-note">' + needs.map(esc).join(', ') + '</p>';
    box.innerHTML = html;
    box.hidden = !html;
  }

  function detailHtml(it) {
    var cmd = installCmd(it);
    var own = isOfficial(it);
    var facts = ['<span>' + esc(ROVE_I18N.t(own ? 'mk.firstParty' : 'mk.community')) + '</span>'];
    if (it.by && !own) facts.push('<span>' + esc(ROVE_I18N.t('mk.by') + ' ' + it.by) + '</span>');
    facts.push('<a href="' + esc(it.package) + '" target="_blank" rel="noopener">' + esc(ROVE_I18N.t('det.viewJson')) + ' ↗</a>');
    return '<a class="det-back" href="#">' + esc(ROVE_I18N.t('det.back')) + '</a>' +
      '<div class="det-head">' +
        avatarHtml(it) +
        '<div><h2 class="det-name">' + esc(it.name) + '</h2><span class="det-id">' + esc(it.id) + '</span></div>' +
      '</div>' +
      '<p class="det-desc">' + esc(descOf(it)) + '</p>' +
      '<div class="det-facts">' + facts.join('') + '</div>' +
      '<button class="card-install det-install" type="button" data-install="' + esc(cmd) + '" title="' + esc(ROVE_I18N.t('mk.copy')) + '">' +
        '<span class="ps" aria-hidden="true">$</span><span class="cmd">' + esc(cmd) + '</span></button>' +
      '<p class="det-note">' + esc(ROVE_I18N.t('det.afterInstall')) + '</p>' +
      '<div class="det-prompt"><h3>' + esc(ROVE_I18N.t('det.promptH')) + '</h3>' +
        '<pre class="det-prompt-body">' + esc(ROVE_I18N.t('det.promptLoading')) + '</pre></div>' +
      '<div class="det-prompt det-extra" hidden></div>';
  }

  function currentId() { try { return decodeURIComponent((location.hash || '').slice(1)); } catch (e) { return ''; } }

  function showList() {
    detailSec.hidden = true;
    headSec.hidden = false; listSec.hidden = false; guidesSec.hidden = false;
    document.title = ROVE_I18N.t('meta.title');
    renderList();
  }

  function showDetail(it) {
    headSec.hidden = true; listSec.hidden = true; guidesSec.hidden = true;
    detailSec.hidden = false;
    detailSec.innerHTML = detailHtml(it);
    document.title = it.name + ' | Rove';
    loadPackage(it);
  }

  function route(scroll) {
    var id = currentId();
    var it = id && items.filter(function (x) { return x.id === id; })[0];
    if (it) { showDetail(it); if (scroll) window.scrollTo(0, 0); }
    else showList();
  }

  qEl.addEventListener('input', renderList);
  ROVE_I18N.onChange(function () { if (items.length) route(false); });
  window.addEventListener('hashchange', function () { route(true); });

  grid.addEventListener('click', function (e) {
    if (!e.target.closest || e.target.closest('.card-install') || e.target.closest('a')) return;
    var art = e.target.closest('.mk-card[data-id]');
    if (art) location.hash = art.getAttribute('data-id');
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.card-install');
    if (!btn) return;
    var cmd = btn.getAttribute('data-install');
    var label = btn.querySelector('.cmd');
    copyText(cmd).then(function () {
      btn.classList.add('is-copied');
      label.textContent = ROVE_I18N.t('mk.copied');
      clearTimeout(timers.get(btn));
      timers.set(btn, setTimeout(function () {
        btn.classList.remove('is-copied');
        label.textContent = cmd;
      }, 1500));
    }).catch(function () {});
  });

  function notice(key) {
    var n = document.createElement('p');
    n.className = 'notice err';
    function say() { n.textContent = ROVE_I18N.t(key); }
    say();
    ROVE_I18N.onChange(say);
    grid.insertAdjacentElement('beforebegin', n);
  }

  fetch('/bots.json')
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (list) {
      items = Array.isArray(list) ? list : [];
      route(false);
    })
    .catch(function () { notice('mk.offline'); route(false); });
})();
