(function () {
  var grid = document.getElementById('grid');
  var headSec = document.getElementById('top');
  var listSec = document.getElementById('marketplace');
  var detailSec = document.getElementById('detail');
  var pickEl = document.getElementById('pick');
  var board = document.getElementById('board');
  var makePane = document.getElementById('makePane');
  if (!grid) return;

  var buildSec = document.getElementById('build');
  var OFFICIAL = 'Sma1lboy';
  var KIND = { process: 'page', pages: 'page', panes: 'tab', actions: 'actions', events: 'events', engines: 'agent' };

  var FEATURED = 'Sma1lboy/rove-mods/github-flow';

  var items = [];
  var state = 'loading';
  var readmes = {};

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function repoOf(it) { return it.ref.split('/').slice(0, 2).join('/'); }
  function subdirOf(it) { return it.ref.split('/').slice(2).join('/'); }
  function urlOf(it) {
    var sub = subdirOf(it);
    return 'https://github.com/' + repoOf(it) + (sub ? '/tree/HEAD/' + sub : '');
  }
  function descOf(it) { return it.desc || ''; }
  function starsOf(it) { return typeof it.stars === 'number' ? it.stars.toLocaleString() : '–'; }

  function relTime(iso) {
    if (!iso) return '';
    var days = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
    var loc = ROVE_I18N.lang() === 'zh' ? 'zh-CN' : 'en';
    try {
      var rtf = new Intl.RelativeTimeFormat(loc, { numeric: 'auto' });
      if (Math.abs(days) < 31) return rtf.format(-days, 'day');
      if (Math.abs(days) < 365) return rtf.format(-Math.round(days / 30), 'month');
      return rtf.format(-Math.round(days / 365), 'year');
    } catch (e) { return days + 'd'; }
  }

  function fromScan(m) {
    var parts = m.ref.split('/');
    return { ref: m.ref, name: m.name || parts[parts.length - 1], desc: m.description || '', needs: m.minRove, icon: m.icon, kinds: m.kinds || [], firstParty: parts[0] === OFFICIAL };
  }

  function ratingHtml(it) {
    if (!it.stars) return '';
    var n = starsOf(it);
    return '<span class="rating" title="' + esc(n + ' ' + ROVE_I18N.t('mk.stars')) + '">★' + esc(n) + '</span>';
  }

  function kindsOf(it) {
    var seen = {};
    return it.kinds.map(function (k) { return KIND[k]; }).filter(function (k) { return k && !seen[k] && (seen[k] = 1); })
      .map(function (k) { return ROVE_I18N.t('kind.' + k); });
  }

  var DRAW = {
    play: 'M7 4v16l13-8z',
    bell: 'M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6M9 17v1a3 3 0 0 0 6 0v-1',
    book: 'M19 4v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM19 16H7a2 2 0 0 0-2 2M9 8h6',
    go: 'M17 7L7 17M8 7h9v9',
  };
  function svg(name, cls) {
    return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + DRAW[name] + '"/></svg>';
  }
  function copyBtn(cmd, label) {
    return '<button class="copy" type="button" data-cmd="' + esc(cmd) + '"><span class="cmd">' + cmd.split(' ').map(function (w) { return '<span>' + esc(w) + '</span>'; }).join(' ') + '</span><span class="hint" data-hint>' + esc(label || ROVE_I18N.t('hero.hint')) + '</span></button>';
  }
  function mini(href, art, name, sub) {
    return '<a class="mk-card mk-mini" data-glow href="' + esc(href) + '"><span class="mini-in">' + art +
      '<span><b>' + esc(name) + '</b><small>' + esc(sub) + '</small></span>' + svg('go', 'go') + '</span></a>';
  }
  function featured() { return items.filter(function (it) { return it.ref === FEATURED; })[0]; }

  function renderPick() {
    var t = ROVE_I18N.t;
    var it = featured();
    board.hidden = state !== 'loading' && !it;
    makePane.hidden = !board.hidden;
    if (it) {
      pickEl.innerHTML = '<div class="pick-name">' + (it.icon ? '<img src="' + esc(it.icon) + '" width="36" height="36" alt="">' : svg('play')) +
        '<div><h2>' + esc(it.name) + '</h2><p>' + esc(t('feat.d')) + '</p></div></div>' +
        '<p class="pick-trust"><a href="' + esc('https://github.com/' + repoOf(it) + '/blob/HEAD/' + subdirOf(it) + '/rove-mod.toml') + '" target="_blank" rel="noopener">' + esc(t('feat.manifest')) + '</a><span>' + esc(t('feat.risk')) + '</span></p>' +
        copyBtn('rove mod install ' + it.ref) +
        '<p class="pick-after">' + (it.needs ? 'Rove ≥ ' + esc(it.needs) + ' · ' : '') + esc(t('feat.needs')) + ' · <a href="#' + esc(it.ref) + '">' + esc(t('feat.gh')) + '</a></p>';
      return;
    }
    if (state === 'loading') { pickEl.innerHTML = ''; return; }
    pickEl.innerHTML = (state === 'failed' ? '<p class="pick-err" role="alert">' + esc(t('pick.offline')) + ' <button class="linkish" type="button" data-retry>' + esc(t('pick.retry')) + '</button></p>' : '') +
      '<div class="pick-name">' + svg('bell') + '<div><h2>' + esc(t('pick.make')) + '</h2><p>' + esc(t('pick.maked')) + '</p></div></div>' +
      copyBtn(t('make.e2'), t('pick.copy')) +
      '<p class="pick-after"><a href="#make">' + esc(t('pick.go')) + '</a></p>';
  }

  function renderList() {
    var t = ROVE_I18N.t;
    renderPick();
    var rest = items.filter(function (it) { return it.ref !== FEATURED; });
    rest.sort(function (a, b) {
      return (b.firstParty ? 1 : 0) - (a.firstParty ? 1 : 0) || (b.stars || 0) - (a.stars || 0) || a.ref.localeCompare(b.ref);
    });
    grid.innerHTML = rest.map(function (it) {
      return mini('#' + it.ref, it.icon ? '<img src="' + esc(it.icon) + '" width="52" height="52" alt="" loading="lazy">' : svg('play'), it.name, t(it.firstParty ? 'mk.firstParty' : 'mk.community') + ' · ' + descOf(it));
    }).join('') + mini('#make', svg('bell'), t('more.make'), t('more.maked')) + mini('#publish', svg('book'), t('more.pub'), t('more.pubd'));
  }

  function mdInline(src) {
    var codes = [];
    var s = String(src).replace(/`([^`]+)`/g, function (m, c) { codes.push(c); return '\uE000' + (codes.length - 1) + '\uE001'; });
    s = esc(s);
    s = s.replace(/!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, function (m, text, href) {
      return /^https?:\/\//.test(href)
        ? '<a href="' + href + '" target="_blank" rel="noopener nofollow">' + text + '</a>'
        : text;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return s.replace(/\uE000(\d+)\uE001/g, function (m, i) { return '<code>' + esc(codes[i]) + '</code>'; });
  }

  var BLOCK_START = /^(?:```|#{1,6}\s|\s*(?:[-*+]|\d+[.)])\s|\s*(?:---+|===+|\*\*\*+)\s*$)/;

  function md(src) {
    var lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    var out = [], i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (/^```/.test(line)) {
        var buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push('<pre class="md-pre"><code>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }
      var h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) { out.push('<h' + h[1].length + '>' + mdInline(h[2]) + '</h' + h[1].length + '>'); i++; continue; }
      if (/^\s*(?:---+|===+|\*\*\*+)\s*$/.test(line)) { out.push('<hr class="md-hr">'); i++; continue; }
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
        var ordered = /^\s*\d/.test(line), li = [];
        while (i < lines.length && /^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[i]) && ordered === /^\s*\d/.test(lines[i])) {
          li.push('<li>' + mdInline(lines[i++].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')) + '</li>');
        }
        var tag = ordered ? 'ol' : 'ul';
        out.push('<' + tag + ' class="md-list">' + li.join('') + '</' + tag + '>');
        continue;
      }
      if (!line.trim()) { i++; continue; }
      var para = [];
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) para.push(lines[i++]);
      out.push('<p>' + mdInline(para.join(' ')) + '</p>');
    }
    return out.join('');
  }

  function readmeUrl(it) {
    var sub = subdirOf(it);
    return 'https://raw.githubusercontent.com/' + repoOf(it) + '/HEAD/' + (sub ? sub + '/' : '') + 'README.md';
  }

  function readmeFallback(it) {
    return '<p class="md-fail">' + esc(ROVE_I18N.t('det.readmeFail')) +
      ' <a href="' + esc(urlOf(it)) + '" target="_blank" rel="noopener">' + esc(ROVE_I18N.t('det.viewGithub')) + ' ↗</a></p>';
  }

  function loadReadme(it) {
    var host = detailSec.querySelector('.det-readme-body');
    if (!host) return;
    if (readmes[it.ref] !== undefined) {
      host.innerHTML = readmes[it.ref] || readmeFallback(it);
      return;
    }
    fetch(readmeUrl(it))
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); })
      .then(function (text) {
        readmes[it.ref] = md(text);
        if (currentRef() === it.ref) host.innerHTML = readmes[it.ref];
      })
      .catch(function () {
        readmes[it.ref] = false;
        if (currentRef() === it.ref) host.innerHTML = readmeFallback(it);
      });
  }

  function detailHtml(it) {
    var cmd = 'rove mod install ' + it.ref;
    var facts = [ratingHtml(it)];
    facts.push('<span>' + esc(ROVE_I18N.t(it.firstParty ? 'mk.firstParty' : 'mk.community')) + '</span>');
    kindsOf(it).forEach(function (k) { facts.push('<span>' + esc(k) + '</span>'); });
    if (it.needs) facts.push('<span>' + esc(ROVE_I18N.t('mk.needs') + ' ' + it.needs + '+') + '</span>');
    if (it.pushed) facts.push('<span>' + esc(ROVE_I18N.t('det.pushed')) + ' ' + esc(relTime(it.pushed)) + '</span>');
    facts.push('<a class="det-gh" href="' + esc(urlOf(it)) + '" target="_blank" rel="noopener">' + esc(ROVE_I18N.t('det.viewGithub')) + ' ↗</a>');
    return '<a class="det-back" href="#">' + esc(ROVE_I18N.t('det.back')) + '</a>' +
      '<h2 class="det-name">' + esc(it.name) + '</h2>' +
      '<p class="det-desc">' + esc(descOf(it)) + '</p>' +
      '<div class="det-facts">' + facts.join('') + '</div>' +
      '<div class="pick det-install">' + copyBtn(cmd) + '<p class="pick-after">' + esc(ROVE_I18N.t('feat.risk')) + '</p></div>' +
      '<div class="det-readme"><div class="det-readme-body md"><p class="md-fail">' + esc(ROVE_I18N.t('det.readmeLoading')) + '</p></div></div>';
  }

  function currentRef() { try { return decodeURIComponent((location.hash || '').slice(1)); } catch (e) { return ''; } }

  function showList() {
    detailSec.hidden = true;
    headSec.hidden = false; listSec.hidden = false; buildSec.hidden = false;
    document.title = ROVE_I18N.t('meta.title');
    renderList();
  }

  function showDetail(it) {
    headSec.hidden = true; listSec.hidden = true; buildSec.hidden = true;
    detailSec.hidden = false;
    detailSec.innerHTML = detailHtml(it);
    document.title = it.name + ' | Rove';
    loadReadme(it);
  }

  function route(scroll) {
    var ref = currentRef();
    var it = ref && items.filter(function (x) { return x.ref === ref; })[0];
    if (it) { showDetail(it); if (scroll) window.scrollTo(0, 0); return; }
    var back = !detailSec.hidden;
    showList();
    var at = /^[a-z]+$/.test(ref) && document.getElementById(ref);
    if (scroll && back && at) at.scrollIntoView();
  }

  ROVE_I18N.onChange(function () { route(false); paintBoard(); });
  window.addEventListener('hashchange', function () { route(true); });

  var cards = Array.prototype.slice.call(board.querySelectorAll('[data-next]'));
  var next = document.getElementById('boardNext');
  function paintBoard() {
    var on = cards.filter(function (c) { return c.getAttribute('aria-pressed') === 'true'; })[0];
    next.textContent = ROVE_I18N.t(on ? on.getAttribute('data-next') : 'ex.n0');
  }
  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      var was = card.getAttribute('aria-pressed') === 'true';
      cards.forEach(function (c) { c.setAttribute('aria-pressed', String(c === card && !was)); });
      next.classList.remove('swap');
      paintBoard();
      void next.offsetWidth;
      next.classList.add('swap');
    });
  });

  pickEl.addEventListener('click', function (e) {
    if (e.target.closest('[data-retry]')) load();
  });

  function searchTopic(topic) {
    return fetch('https://api.github.com/search/repositories?q=topic:' + topic + '&sort=stars&order=desc&per_page=100')
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) { return (d && d.items) || []; })
      .catch(function () { return null; });
  }

  function load() {
    state = 'loading';
    route(false);
    fetch('/mods.json')
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (mods) {
        items = mods.map(fromScan);
        state = 'ready';
        route(false);
        return searchTopic('rove-mod');
      })
      .then(function (found) {
        if (!found) return;
        found.forEach(function (r) {
          var repo = String(r.full_name || '').toLowerCase();
          items.forEach(function (it) {
            if ((it.ref.toLowerCase() + '/').indexOf(repo + '/') !== 0) return;
            it.stars = r.stargazers_count; it.pushed = r.pushed_at;
          });
        });
        route(false);
      })
      .catch(function () { if (state === 'ready') return; state = 'failed'; route(false); });
  }
  load();
})();
