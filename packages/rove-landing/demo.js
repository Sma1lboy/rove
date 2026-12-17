(function () {
  'use strict';

  var root = document.getElementById('demo');
  var tabs = document.getElementById('scenes');
  if (!root || !tabs) return;

  var SPEED = 0.55;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var run = 0;
  var visible = true;

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  var NAMES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
  function icon(name) {
    return '<svg class="d-ic d-ic-' + name + '" aria-hidden="true"><use href="#ic-' + name + '"/></svg>';
  }
  var STEP_MS = 80;
  var SHAPE = { done: { dots: [3, 7, 5, 2], bright: 1 }, idle: { dots: [1, 2, 5, 8, 7, 6, 3, 0], bright: 0.6 } };
  function dotLevels(look, step, held, slow) {
    var levels = [], dot;
    if (look === 'work') {
      var t = step * STEP_MS / 1000 / slow;
      for (dot = 0; dot < 9; dot++) {
        var lag = Math.hypot(dot % 3 - 1, Math.floor(dot / 3) - 1) * 0.3;
        levels.push(0.35 + 0.65 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (t - lag) / 1.2)));
      }
      return levels;
    }
    if (look === 'wait') {
      var dip = [0, 1, 4, 5].indexOf(Math.floor(step / slow) % 20) >= 0;
      for (dot = 0; dot < 9; dot++) levels.push(dip ? 0.25 : 1);
      return levels;
    }
    for (dot = 0; dot < 9; dot++) levels.push(0.12);
    SHAPE[look].dots.forEach(function (d, rank) {
      var lit = Math.min(Math.max(held - rank, 0), 2) / 2;
      levels[d] = SHAPE[look].bright * lit + 0.12 * (1 - lit);
    });
    return levels;
  }
  function dots(look) {
    return '<span class="d-dots" data-s="' + look + '" data-began="' + Math.floor(performance.now() / STEP_MS) +
      '"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
  }
  setInterval(function () {
    if (!visible) return;
    var step = Math.floor(performance.now() / STEP_MS);
    [].forEach.call(root.querySelectorAll('.d-dots'), function (m) {
      var held = still ? Infinity : step - Number(m.getAttribute('data-began'));
      dotLevels(m.getAttribute('data-s'), step, held, still ? 3 : 1).forEach(function (level, i) {
        m.children[i].style.opacity = level.toFixed(3);
      });
    });
  }, STEP_MS);

  var CLOUD = ['..##..', '##..#.', '#....#', '.####.'].map(function (row, y) {
    return row.split('').map(function (cell, x) {
      return cell === '#' ? '<circle cx="' + (x * 2 + 0.75) + '" cy="' + (y * 2 + 0.75) + '" r=".75"/>' : '';
    }).join('');
  }).join('');
  function cloud(machine) {
    return '<svg class="d-cloud" viewBox="0 0 11.5 7.5" aria-hidden="true"><title>' + machine + '</title>' + CLOUD + '</svg>';
  }

  var stage = document.getElementById('demoStage');
  function build() {
    root.removeAttribute('data-look');
    stage.removeAttribute('data-phone');
    document.getElementById('dChat').innerHTML = '';
    root.innerHTML =
      '<aside class="d-side">' +
        document.getElementById('demoRail').innerHTML +
        '<div class="d-rows" id="dRows"></div>' +
        '<div class="d-usage" id="dUsage"></div>' +
      '</aside>' +
      '<div class="d-main" id="dMain"></div>';
    root.querySelectorAll('.bot-row').forEach(function (row) {
      row.insertAdjacentHTML('beforeend', dots(row.dataset.state || 'idle'));
    });
  }
  function head(o) {
    return icon(o.label) + '<b>' + NAMES[o.label] + '</b>' + (o.where ? '<span>' + o.where + '</span>' : '') +
      (o.machine ? '<em class="d-chip' + (o.remote ? ' is-remote' : '') + '">' + cloud(o.machine) + o.machine + '</em>' : '');
  }

  function makeKit(id, dry) {
    var total = 0;
    var kit = {
      total: function () { return total; },
      w: function (ms) {
        ms *= SPEED;
        total += ms;
        if (dry || still) return Promise.resolve();
        return new Promise(function (resolve, reject) {
          var left = ms;
          var last = performance.now();
          (function tick() {
            if (id !== run) return reject(new Error('stale'));
            var now = performance.now();
            if (visible) { left -= now - last; kit.onTime(now - last); }
            last = now;
            if (left <= 0) resolve(); else setTimeout(tick, 40);
          })();
        });
      },
      onTime: function () {},
      group: function (name) {
        if (dry) return;
        document.getElementById('dRows').appendChild(el('div', 'd-group', name));
      },
      row: function (o) {
        if (dry) return;
        var s = o.status || 'idle';
        var r = el('div', 'd-row' + (o.child ? ' is-child' : '') + (o.child || o.flash ? ' is-new' : ''),
          (o.child ? '<span class="d-guide"></span>' : '') +
          icon(o.icon || (NAMES[o.tag] ? o.tag : 'claude')) + '<span class="d-title">' + o.title + '</span>' +
          (o.tag && !NAMES[o.tag] ? cloud(o.tag) : '') +
          (o.pr ? '<span class="pr-mark"><svg class="rail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8v9M18 17v-7q0-5-5-5M13 2l-3 3 3 3M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg> ' + o.pr + '</span>' : '') +
          (o.pinned ? '<svg class="rail-icon pin" viewBox="0 0 24 24" fill="currentColor"><path d="M14 2l8 8-2 1-4 3-1 5-4-4-8 7-1-1 7-8-4-4 5-1 3-4z"/></svg>' : '') + dots(s));
        r.id = 'dRow-' + o.id;
        var after = o.after && document.getElementById('dRow-' + o.after);
        var rows = document.getElementById('dRows');
        if (after) rows.insertBefore(r, after.nextSibling); else rows.appendChild(r);
      },
      status: function (rowId, s) {
        if (dry) return;
        document.querySelector('#dRow-' + rowId + ' .d-dots').outerHTML = dots(s);
      },
      select: function (rowId) {
        if (dry) return;
        [].forEach.call(root.querySelectorAll('.d-row'), function (r) {
          r.classList.toggle('is-on', r.id === 'dRow-' + rowId);
        });
      },
      inbox: function (n) { if (!dry) document.getElementById('dInbox').textContent = n; },
      usage: function (name, pct, note) {
        if (dry) return;
        var u = document.getElementById('dUse-' + name);
        if (!u) {
          u = el('div', 'd-use', '<span>' + name + '</span><i><b></b></i><em></em>');
          u.id = 'dUse-' + name;
          document.getElementById('dUsage').appendChild(u);
        }
        u.querySelector('b').style.width = pct + '%';
        u.querySelector('em').textContent = note || pct + '%';
        u.classList.toggle('is-full', pct >= 100);
      },
      pane: function (o) {
        if (dry) return;
        var p = el('section', 'd-pane is-' + o.label,
          '<header>' + head(o) + '</header><div class="d-lines"></div><div class="d-input"><i></i></div><div class="d-foot"></div>');
        p.id = 'dPane-' + o.id;
        document.getElementById('dMain').appendChild(p);
      },
      web: function (url) {
        if (dry) return;
        var p = el('section', 'd-pane d-web', '<header><b>Browser</b><span>' + url + '</span></header><div class="d-page" id="dPage"></div>');
        document.getElementById('dMain').appendChild(p);
      },
      page: function (html, cls, into) {
        if (dry) return;
        var pg = document.getElementById('dPage');
        var n = el('div', (into ? '' : 'd-pg ') + (cls || ''), html);
        if (!into) n.style.viewTransitionName = 'd-pg' + pg.children.length;
        (into ? pg.querySelector(into) : pg).appendChild(n);
        pg.scrollTop = pg.scrollHeight;
      },
      pageStyle: function () {
        if (dry) return;
        var pg = document.getElementById('dPage');
        var on = function () { pg.classList.add('is-styled'); pg.scrollTop = 0; };
        if (document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches) document.startViewTransition(on);
        else on();
      },
      show: function (ids) {
        if (dry) return;
        [].forEach.call(root.querySelectorAll('.d-pane'), function (p) {
          var on = ids.indexOf(p.id.slice(6)) >= 0;
          if (on && p.hidden) p.style.animation = 'd-fade .3s both';
          p.hidden = !on;
        });
        [].forEach.call(root.querySelectorAll('.d-row'), function (r) {
          r.classList.toggle('is-on', ids.indexOf(r.id.slice(5)) >= 0);
        });
      },
      spin: function (paneId, label) {
        if (dry || still) return function () {};
        var box = document.querySelector('#dPane-' + paneId + ' .d-lines');
        var p = el('p', 'd-line is-think', '<i></i>' + (label || 'Working…'));
        box.appendChild(p);
        return function () { if (p.parentNode) p.parentNode.removeChild(p); };
      },
      paneHead: function (paneId, o) {
        if (dry) return;
        var h = document.querySelector('#dPane-' + paneId + ' header');
        h.innerHTML = head(o);
        h.parentNode.className = 'd-pane is-' + o.label;
        var ic = document.querySelector('#dRow-' + paneId + ' .d-ic');
        if (ic) ic.outerHTML = icon(o.label);
        h.classList.remove('is-new');
        void h.offsetWidth;
        h.classList.add('is-new');
      },
      pick: async function (paneId, items, chosen) {
        var m = null;
        if (!dry && !still) {
          m = el('div', 'd-menu', items.map(function (it) {
            return '<p>' + cloud(it[0]) + '<b>' + it[0] + '</b><span>' + it[1] + '</span></p>';
          }).join(''));
          document.getElementById('dPane-' + paneId).appendChild(m);
        }
        await kit.w(500);
        for (var i = 0; i <= chosen; i++) {
          if (m) [].forEach.call(m.children, function (p, n) { p.classList.toggle('is-on', n === i); });
          await kit.w(i === chosen ? 550 : 260);
        }
        if (m) m.parentNode.removeChild(m);
      },
      line: function (paneId, html, cls) {
        if (dry) return;
        var box = document.querySelector('#dPane-' + paneId + ' .d-lines');
        box.appendChild(el('p', 'd-line ' + (cls || ''), html));
        box.scrollTop = box.scrollHeight;
      },
      list: function (o) {
        if (dry) return;
        var p = el('section', 'd-pane d-list', '<header><b>' + o.title + '</b><span id="dClock">' + o.clock + '</span></header>' +
          o.rows.map(function (r, i) {
            return '<div class="d-item" id="dItem-' + i + '"><b>' + r.name + '</b><span>' + r.when + '</span><span>' + r.on +
              '</span><em>' + r.state + '</em></div>';
          }).join(''));
        document.getElementById('dMain').appendChild(p);
        document.getElementById('dNavRoutines').classList.add('is-on');
      },
      item: function (i, state, cls) {
        if (dry) return;
        var it = document.getElementById('dItem-' + i);
        it.className = 'd-item ' + (cls || '');
        it.querySelector('em').textContent = state;
      },
      clock: function (text) { if (!dry) document.getElementById('dClock').textContent = text; },
      panel: function (o) {
        if (dry) return;
        document.getElementById('dMain').appendChild(el('section', 'd-pane ' + o.cls,
          '<header><b>' + o.title + '</b>' + (o.sub ? '<span>' + o.sub + '</span>' : '') + '</header><div class="d-body" id="' + o.id + '"></div>'));
      },
      put: function (id, html, cls) {
        if (dry) return;
        var box = document.getElementById(id);
        box.appendChild(el('div', cls, html));
        box.scrollTop = box.scrollHeight;
      },
      bot: function (state, label) {
        if (dry) return;
        const row = document.getElementById('roveBot');
        row.dataset.state = state;
        row.querySelector('.d-dots').outerHTML = dots({ working: 'work', received: 'wait' }[state] || state);
        row.querySelector('small').textContent = label;
        if (state === 'working' && !document.getElementById('dPane-bot')) {
          stage.removeAttribute('data-phone');
          document.getElementById('dMain').innerHTML =
            '<section id="dPane-bot" class="d-pane bot-chat"><header><i class="bot-face"></i><b>Rove</b><span>Chat</span></header><div class="d-lines"></div><div class="bot-compose">Message Rove…</div></section>';
        }
      },
      triage: function (includeDecision) {
        if (dry) return;
        root.querySelector('.triage')?.remove();
        if (includeDecision == null) return;
        const decision = '<small>Decisions</small><p class="active">Verify refund signatures <em>needs input</em></p>';
        const rest = '<small>Exceptions</small><p>Flaky test hunter <em class="error">routine needs you</em></p><small>Ready for review</small><p>Document API keys <em>ready</em></p>';
        root.appendChild(el('div', 'triage', '<div><b>inbox</b><span>×</span>' + (includeDecision ? decision : '') + rest + '</div>'));
      },
      phone: function () { if (!dry) stage.setAttribute('data-phone', ''); },
      phoneType: async function (text) {
        var box = dry ? null : document.getElementById('dPhoneInput');
        for (var i = 3; i < text.length + 3; i += 3) {
          if (box) box.textContent = text.slice(0, i);
          await kit.w(40);
        }
        await kit.w(400);
        if (box) box.textContent = '';
        kit.put('dChat', text, 'd-msg is-me');
      },
      look: function (name) {
        if (dry) return;
        [].forEach.call(root.querySelectorAll('.d-lk'), function (n) { n.parentNode.removeChild(n); });
        root.setAttribute('data-look', name);
        if (!name) return;
        var rows = [].slice.call(root.querySelectorAll('.d-row'));
        var count = function (s) { return root.querySelectorAll('.d-dots[data-s="' + s + '"]').length; };
        var slug = function (r) { return r.querySelector('.d-title').textContent.toLowerCase().replace(/ /g, '-'); };
        var on = root.querySelector('.d-row.is-on');
        root.appendChild(el('div', 'd-lk d-mast', '<b>The Rove Gazette</b><p><span>' +
          new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + rows.length +
          ' sessions in this edition</span><span><u>All</u> Needs you ' + count('wait') + ' Running ' + count('work') + ' Ready ' + count('done') +
          ' Idle ' + count('idle') + '</span><span>+ New &nbsp; Inbox &nbsp; Settings &nbsp; Night</span></p>'));
        rows.forEach(function (r) { r.appendChild(el('em', 'd-lk d-by', slug(r) + ' · claude')); });
        var pane = root.querySelector('.d-pane');
        pane.insertBefore(el('div', 'd-lk d-head', '<h4>' + on.querySelector('.d-title').textContent + '</h4><p>By Claude Code &nbsp; storefront / ' +
          slug(on) + ' &nbsp; running</p><nav><u>Engine</u><span>Context</span><span>Files</span><span>Diff</span><span>Chat</span><span>Browser</span></nav>'), pane.firstChild);
        document.getElementById('dMain').appendChild(el('section', 'd-lk d-press', '<h6>Stop Press: ' + slug(on) + '</h6>' +
          [['a41c9e2', 'Add the wishlist table'], ['7be03d1', 'Save from the product page'], ['19fd6a0', 'List saved items at /wishlist']].map(function (c) {
            return '<p><i>' + c[0] + '</i>' + c[1] + '</p>';
          }).join('')));
      },
      nav: function (name) {
        if (dry) return;
        var after = document.getElementById('dNavRoutines');
        after.parentNode.insertBefore(el('div', 'd-nav is-on is-new', name), after.nextSibling);
      },
      say: async function (paneId, text, cls) {
        var words = text.split(' ');
        var p = null;
        if (!dry) {
          var box = document.querySelector('#dPane-' + paneId + ' .d-lines');
          p = el('p', 'd-line ' + (cls || 'is-say'), '');
          box.appendChild(p);
        }
        for (var i = 1; i <= words.length; i++) {
          if (p) { p.textContent = words.slice(0, i).join(' '); p.parentNode.scrollTop = p.parentNode.scrollHeight; }
          await kit.w(38);
        }
      },
      burst: async function (paneId, lines) {
        for (var i = 0; i < lines.length; i++) {
          kit.line(paneId, lines[i][0], lines[i][1]);
          await kit.w(120);
        }
      },
      think: async function (paneId, ms, label) {
        var p = null;
        if (!dry && !still) {
          var box = document.querySelector('#dPane-' + paneId + ' .d-lines');
          p = el('p', 'd-line is-think', '<i></i>' + (label || 'Working…'));
          box.appendChild(p);
          box.scrollTop = box.scrollHeight;
        }
        try { await kit.w(ms); } finally { if (p && p.parentNode) p.parentNode.removeChild(p); }
      },
      type: async function (paneId, text) {
        var box = dry ? null : document.querySelector('#dPane-' + paneId + ' .d-input i');
        for (var i = 3; i < text.length + 3; i += 3) {
          if (box) box.textContent = text.slice(0, i);
          await kit.w(40);
        }
        await kit.w(300);
        if (box) box.textContent = '';
        kit.line(paneId, text, 'is-prompt');
      },
    };
    return kit;
  }

  var scenes = window.RoveDemoScenes.scenes;

  var order = window.RoveDemoScenes.order;
  var lengths = {};
  order.forEach(function (name) {
    var k = makeKit(-1, true);
    scenes[name](k);
    lengths[name] = k;
  });

  function play(name) {
    var id = ++run;
    root.classList.remove('is-out');
    build();
    var pressed;
    [].forEach.call(tabs.querySelectorAll('button'), function (b) {
      var on = b.getAttribute('data-scene') === name;
      b.setAttribute('aria-pressed', String(on));
      b.style.setProperty('--p', '0');
      if (on) pressed = b;
    });
    root.setAttribute('data-scene', name);
    document.dispatchEvent(new CustomEvent('rove:scene', { detail: name }));
    var k = makeKit(id, false);
    var spent = 0;
    k.onTime = function (ms) {
      spent += ms;
      if (pressed) pressed.style.setProperty('--p', String(Math.min(1, spent / lengths[name].total())));
    };
    scenes[name](k).then(function () {
      if (still || id !== run) return;
      if (name === 'dispatch' && location.hash === '#bot-delegation') return;
      root.classList.add('is-out');
      setTimeout(function () {
        if (id === run) play(order[(order.indexOf(name) + 1) % order.length]);
      }, 320);
    }, function () {});
  }

  tabs.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (!visible) tabs.scrollIntoView({ block: 'start' });
    play(b.getAttribute('data-scene'));
  });
  if ('IntersectionObserver' in window) {
    var inView = false;
    var sync = function () { visible = inView && !document.hidden; };
    sync();
    new IntersectionObserver(function (entries) {
      var entry = entries[0];
      inView = entry.isIntersecting && (entry.intersectionRatio >= 0.4 || entry.boundingClientRect.height > window.innerHeight * 2);
      sync();
    }, { threshold: [0, 0.4] }).observe(root);
    document.addEventListener('visibilitychange', sync);
  }

  window.addEventListener('hashchange', function () {
    if (location.hash === '#bot-delegation') play('dispatch');
  });
  play(order[0]);
})();
