(function () {
  var grid = document.getElementById('grid');
  var countEl = document.getElementById('count');
  var qEl = document.getElementById('q');
  var sortEl = document.getElementById('sort');
  var headSec = document.getElementById('top');
  var listSec = document.getElementById('marketplace');
  var pubSec = document.getElementById('publish');
  var detailSec = document.getElementById('detail');
  if (!grid) return;

  var buildSec = document.getElementById('build');
  var OFFICIAL = 'Sma1lboy';
  var KIND = { mod: 'page', pages: 'page', panes: 'tab', actions: 'actions', events: 'events', engines: 'agent' };

  var items = [];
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
    return { ref: m.ref, name: m.name || parts[parts.length - 1], owner: parts[0], desc: m.description || '', needs: m.minRove, icon: m.icon, kinds: m.kinds || [], firstParty: parts[0] === OFFICIAL };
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

  var PATTERNS = ['ripple', 'scan', 'orbit'];
  function patternOf(ref) {
    var n = 0;
    for (var i = 0; i < ref.length; i++) n += ref.charCodeAt(i);
    return PATTERNS[n % PATTERNS.length];
  }

  function capOf(it) {
    var parts = [];
    if (it.stars) parts.push('★' + starsOf(it));
    if (it.needs) parts.push(ROVE_I18N.t('mk.needs') + ' ' + it.needs + '+');
    return parts.join(' · ');
  }

  function card(it) {
    var cmd = 'rove plugin install ' + it.ref;
    var pattern = patternOf(it.ref);
    var chips = kindsOf(it).map(function (k) {
      return '<span class="mk-chip"><canvas data-fx data-grid="3" data-pattern="' + pattern + '" aria-hidden="true"></canvas>' + esc(k) + '</span>';
    }).join('');
    return '<article class="mk-card is-link" data-glow data-ref="' + esc(it.ref) + '">' +
      '<div class="mk-art">' +
        '<span class="mk-kind' + (it.firstParty ? ' is-own' : '') + '">' + esc(ROVE_I18N.t(it.firstParty ? 'mk.firstParty' : 'mk.community')) + '</span>' +
        '<canvas class="mk-dots" data-fx data-pattern="' + pattern + '" data-icon="plug"' + (it.icon ? ' data-img="' + esc(it.icon) + '"' : '') + ' aria-hidden="true"></canvas>' +
        (chips ? '<div class="mk-chips">' + chips + '</div>' : '') +
        '<p class="card-desc">' + esc(descOf(it)) + '</p>' +
        '<button class="card-install" type="button" data-install="' + esc(cmd) + '" title="' + esc(ROVE_I18N.t('mk.copy')) + '">' +
          '<span class="ps" aria-hidden="true">$</span><span class="cmd">' + esc(cmd) + '</span></button>' +
      '</div>' +
      '<div class="mk-foot"><a class="mk-title" href="#' + esc(it.ref) + '">' + esc(it.name) + '</a><span class="mk-cap">' + esc(capOf(it)) + '</span></div>' +
      '</article>';
  }

  function makeCard() {
    return '<a class="mk-card is-make" data-glow href="#make">' +
      '<div class="mk-art"><canvas class="mk-dots" data-fx data-pattern="orbit" data-icon="spark" aria-hidden="true"></canvas>' +
        '<p class="card-desc">' + esc(ROVE_I18N.t('make.card.d')) + '</p>' +
        '<p class="mk-say">' + esc(ROVE_I18N.t('make.e2')) + '</p>' +
        '<span class="mk-go">' + esc(ROVE_I18N.t('make.card.go')) + '</span></div>' +
      '<div class="mk-foot"><span class="mk-title">' + esc(ROVE_I18N.t('make.card.t')) + '</span></div></a>';
  }

  var painted = false;
  function renderList() {
    var q = (qEl.value || '').trim().toLowerCase();
    var mode = sortEl.value;
    var list = items.filter(function (it) {
      return !q || (it.ref + ' ' + descOf(it)).toLowerCase().indexOf(q) !== -1;
    });
    var key = mode === 'pushed' ? 'pushed' : mode === 'newest' ? 'created' : 'stars';
    list.sort(function (a, b) {
      var av = key === 'stars' ? (a.stars || 0) : Date.parse(a[key] || 0) || 0;
      var bv = key === 'stars' ? (b.stars || 0) : Date.parse(b[key] || 0) || 0;
      return (b.firstParty ? 1 : 0) - (a.firstParty ? 1 : 0) || bv - av || a.ref.localeCompare(b.ref);
    });
    countEl.textContent = list.length + ' ' + ROVE_I18N.t(list.length === 1 ? 'mk.count1' : 'mk.count');
    grid.innerHTML = (list.length ? list.map(card).join('') : '<p class="empty">' + esc(ROVE_I18N.t('mk.none')) + '</p>') + makeCard();
    window.RoveFx.scan(grid, painted);
    painted = true;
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
    var cmd = 'rove plugin install ' + it.ref;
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
      '<button class="card-install det-install" type="button" data-install="' + esc(cmd) + '" title="' + esc(ROVE_I18N.t('mk.copy')) + '">' +
        '<span class="ps" aria-hidden="true">$</span><span class="cmd">' + esc(cmd) + '</span></button>' +
      '<div class="det-readme"><div class="det-readme-body md"><p class="md-fail">' + esc(ROVE_I18N.t('det.readmeLoading')) + '</p></div></div>';
  }

  function currentRef() { try { return decodeURIComponent((location.hash || '').slice(1)); } catch (e) { return ''; } }

  function showList() {
    detailSec.hidden = true;
    headSec.hidden = false; listSec.hidden = false; pubSec.hidden = false; buildSec.hidden = false;
    document.title = ROVE_I18N.t('meta.title');
    renderList();
  }

  function showDetail(it) {
    headSec.hidden = true; listSec.hidden = true; pubSec.hidden = true; buildSec.hidden = true;
    detailSec.hidden = false;
    detailSec.innerHTML = detailHtml(it);
    document.title = it.name + ' | Rove';
    loadReadme(it);
  }

  function route(scroll) {
    var ref = currentRef();
    var it = ref && items.filter(function (x) { return x.ref === ref; })[0];
    if (it) { showDetail(it); if (scroll) window.scrollTo(0, 0); }
    else showList();
  }

  qEl.addEventListener('input', renderList);
  sortEl.addEventListener('change', renderList);
  ROVE_I18N.onChange(function () { if (items.length) route(false); });
  window.addEventListener('hashchange', function () { route(true); });

  grid.addEventListener('click', function (e) {
    if (!e.target.closest || e.target.closest('.card-install') || e.target.closest('a')) return;
    var art = e.target.closest('.mk-card[data-ref]');
    if (art) location.hash = art.getAttribute('data-ref');
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.card-install');
    if (!btn) return;
    var cmd = btn.getAttribute('data-install');
    try { if (navigator.clipboard) navigator.clipboard.writeText(cmd); } catch (err) {}
    var label = btn.querySelector('.cmd');
    label.textContent = ROVE_I18N.t('mk.copied');
    setTimeout(function () { label.textContent = cmd; }, 1500);
  });

  function notice(key) {
    var n = document.createElement('p');
    n.className = 'notice err';
    function say() { n.textContent = ROVE_I18N.t(key); }
    say();
    ROVE_I18N.onChange(say);
    grid.insertAdjacentElement('beforebegin', n);
  }

  function searchTopic(topic) {
    return fetch('https://api.github.com/search/repositories?q=topic:' + topic + '&sort=stars&order=desc&per_page=100')
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) { return (d && d.items) || []; })
      .catch(function () { return null; });
  }

  fetch('/plugins.json')
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (mods) {
      items = mods.map(fromScan);
      route(false);
      return searchTopic('rove-plugin');
    })
    .then(function (found) {
      if (!found) return;
      found.forEach(function (r) {
        var repo = String(r.full_name || '').toLowerCase();
        items.forEach(function (it) {
          if ((it.ref.toLowerCase() + '/').indexOf(repo + '/') !== 0) return;
          it.stars = r.stargazers_count; it.pushed = r.pushed_at; it.created = r.created_at;
        });
      });
      route(false);
    })
    .catch(function () { notice('mk.offline'); route(false); });
})();
