(function () {
  'use strict';

  var ICONS = {
    plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
    spark: 'M12 3l1.8 5.2l5.2 1.8l-5.2 1.8l-1.8 5.2l-1.8-5.2l-5.2-1.8l5.2-1.8zM19 16l.7 2.3l2.3.7l-2.3.7l-.7 2.3l-.7-2.3l-2.3-.7l2.3-.7z',
  };
  var FONT = {
    '[': [14, 8, 8, 8, 8, 8, 14],
    ']': [14, 2, 2, 2, 2, 2, 14],
    b: [16, 16, 22, 25, 17, 25, 22],
    d: [1, 1, 13, 19, 17, 19, 13],
    k: [16, 16, 18, 20, 24, 20, 18],
    l: [12, 4, 4, 4, 4, 4, 14],
    m: [0, 0, 26, 21, 21, 21, 21],
    o: [0, 0, 14, 17, 17, 17, 14],
    s: [0, 0, 15, 16, 14, 1, 30],
    t: [0, 4, 14, 4, 4, 4, 3],
  };
  var PATTERNS = {
    ripple: function (x, y, t) { return Math.sin(Math.hypot(x, y) * 8 - t * 2.4); },
    scan: function (x, y, t) { return Math.sin((x + y) * 3.2 - t * 2.8); },
    orbit: function (x, y, t) { return Math.cos(Math.atan2(y, x) - t * 1.8) * Math.min(1, Math.hypot(x, y) * 1.6); },
    wave: function (x, y, t) { return (Math.sin(x * 3.4 + t * 0.9) + Math.sin(y * 5 - t * 0.6 + x * 2.2)) / 2; },
  };
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var live = [];
  var hot = null;
  var frame = 0;

  function bitmap(text) {
    var cells = [];
    var at = 0;
    text.split('').forEach(function (ch) {
      (FONT[ch] || []).forEach(function (bits, row) {
        for (var col = 0; col < 5; col++) if (bits & (16 >> col)) cells.push([at + col, row]);
      });
      at += FONT[ch] ? 6 : 3;
    });
    return { cells: cells, cols: at - 1 };
  }

  function sample(fx, n) {
    var off = document.createElement('canvas');
    off.width = off.height = n;
    var c = off.getContext('2d', { willReadFrequently: true });
    var pad = fx.round ? Math.round(n * 0.16) : 0;
    var box = n - pad * 2;
    if (fx.img) {
      c.drawImage(fx.img, pad, pad, box, box);
    } else {
      c.translate(pad, pad);
      c.scale(box / 24, box / 24);
      c.lineWidth = 2.6;
      c.lineCap = c.lineJoin = 'round';
      c.stroke(new Path2D(ICONS[fx.cv.getAttribute('data-icon')] || ICONS.plug));
    }
    var data = c.getImageData(0, 0, n, n).data;
    function shade(i) {
      return data[i * 4 + 3] < 100 ? 'none' : (data[i * 4] >> 5) + ',' + (data[i * 4 + 1] >> 5) + ',' + (data[i * 4 + 2] >> 5);
    }
    var plate = 'none';
    var tally = {};
    if (fx.img) {
      for (var y = pad; y < pad + box; y++) {
        for (var x = pad; x < pad + box; x++) {
          var k = shade(y * n + x);
          tally[k] = (tally[k] || 0) + 1;
          if (tally[k] > (tally[plate] || 0)) plate = k;
        }
      }
    }
    var lit = {};
    for (var i = 0; i < n * n; i++) {
      if (data[i * 4 + 3] < 100 || (fx.img && shade(i) === plate)) continue;
      var r = data[i * 4];
      var g = data[i * 4 + 1];
      var b = data[i * 4 + 2];
      lit[i] = fx.img && Math.max(r, g, b) - Math.min(r, g, b) > 48 ? 'rgb(' + r + ',' + g + ',' + b + ')' : '';
    }
    return lit;
  }

  function build(fx, instant) {
    var cv = fx.cv;
    var w = cv.clientWidth;
    var h = cv.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = w * dpr;
    cv.height = h * dpr;
    fx.w = w;
    fx.h = h;
    fx.dpr = dpr;
    var text = cv.getAttribute('data-text');
    var lit = {};
    if (text) {
      var bm = bitmap(text);
      fx.cell = Math.max(5, Math.min(14, w / (bm.cols + 6)));
      fx.cols = Math.floor(w / fx.cell);
      fx.rows = Math.floor(h / fx.cell);
      fx.round = false;
      var c0 = Math.floor((fx.cols - bm.cols) / 2);
      var r0 = Math.floor((fx.rows - 7) / 2);
      bm.cells.forEach(function (p) { lit[(p[1] + r0) * fx.cols + p[0] + c0] = ''; });
    } else {
      var n = Number(cv.getAttribute('data-grid')) || 25;
      fx.cols = fx.rows = n;
      fx.cell = Math.min(w, h) / n;
      fx.round = n >= 9;
      if (fx.img || cv.hasAttribute('data-icon')) lit = sample(fx, n);
    }
    fx.pattern = PATTERNS[cv.getAttribute('data-pattern')] || (text ? PATTERNS.wave : PATTERNS.ripple);
    var ox = (w - fx.cols * fx.cell) / 2;
    var oy = (h - fx.rows * fx.cell) / 2;
    var half = Math.max(w, h) / 2;
    fx.dots = [];
    for (var row = 0; row < fx.rows; row++) {
      for (var col = 0; col < fx.cols; col++) {
        if (fx.round && Math.hypot(col + 0.5 - fx.cols / 2, row + 0.5 - fx.rows / 2) > fx.cols / 2) continue;
        var k = row * fx.cols + col;
        var x = ox + (col + 0.5) * fx.cell;
        var y = oy + (row + 0.5) * fx.cell;
        fx.dots.push({ x: x, y: y, nx: (x - w / 2) / half, ny: (y - h / 2) / half, lit: k in lit, c: lit[k] || '', d: Math.random() * 40 });
      }
    }
    fx.t0 = instant ? frame - 100 : frame;
    paint(fx);
    draw(fx);
  }

  function paint(fx) {
    var cs = getComputedStyle(fx.cv);
    fx.ink = cs.getPropertyValue('--fx-ink').trim() || '#CC785C';
    fx.dim = cs.getPropertyValue('--fx-dim').trim() || '#75706A';
  }

  function draw(fx) {
    var c = fx.cv.getContext('2d');
    var t = frame * 0.016;
    var age = frame - fx.t0;
    var reach = Math.max(fx.cell * 3.5, 28);
    c.setTransform(fx.dpr, 0, 0, fx.dpr, 0, 0);
    c.clearRect(0, 0, fx.w, fx.h);
    fx.dots.forEach(function (q) {
      var level = Math.max(0, fx.pattern(q.nx, q.ny, t));
      var near = fx.p ? Math.max(0, 1 - Math.hypot(q.x - fx.p.x, q.y - fx.p.y) / reach) : 0;
      var on = !q.lit ? 0 : still ? 1 : Math.min(1, Math.max(0, (age - q.d) / 18));
      var faint = 0.13 + 0.27 * level + 0.5 * near;
      c.globalAlpha = Math.min(1, faint + (0.82 + 0.18 * level - faint) * on);
      c.fillStyle = on > 0.5 ? q.c || fx.ink : near > 0.2 ? fx.ink : fx.dim;
      c.beginPath();
      c.arc(q.x, q.y, fx.cell * (0.3 + 0.05 * level + 0.1 * near + 0.08 * on), 0, 6.2832);
      c.fill();
    });
    c.globalAlpha = 1;
  }

  function tick() {
    frame++;
    live = live.filter(function (fx) { return fx.cv.isConnected; });
    live.forEach(function (fx) {
      if (!fx.seen || !fx.dots) return;
      if (frame % 90 === 0) paint(fx);
      draw(fx);
    });
    window.requestAnimationFrame(tick);
  }

  var seen = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.target.roveFx) e.target.roveFx.seen = e.isIntersecting; });
  }) : null;
  var sized = 'ResizeObserver' in window ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var fx = e.target.roveFx;
      if (fx && fx.w && fx.w !== e.target.clientWidth) build(fx, true);
    });
  }) : null;

  function scan(root, instant) {
    [].forEach.call((root || document).querySelectorAll('canvas[data-fx]'), function (cv) {
      if (cv.roveFx) return;
      var fx = cv.roveFx = { cv: cv, seen: !seen, p: null };
      live.push(fx);
      build(fx, instant);
      if (seen) seen.observe(cv);
      if (sized) sized.observe(cv);
      var src = cv.getAttribute('data-img');
      if (src) {
        fetch(src).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.blob(); }).then(function (blob) {
          var img = new Image();
          img.onload = function () { fx.img = img; build(fx, instant); };
          img.src = URL.createObjectURL(/\.svg$/.test(src) ? new Blob([blob], { type: 'image/svg+xml' }) : blob);
        }).catch(function () {});
      }
    });
  }

  document.addEventListener('pointermove', function (e) {
    var box = e.target.closest && e.target.closest('[data-glow]');
    if (hot && hot !== box) {
      var old = hot.querySelector('canvas[data-fx]');
      if (old && old.roveFx) old.roveFx.p = null;
    }
    hot = box;
    if (!box) return;
    var r = box.getBoundingClientRect();
    box.style.setProperty('--gx', (e.clientX - r.left) + 'px');
    box.style.setProperty('--gy', (e.clientY - r.top) + 'px');
    var cv = box.querySelector('canvas[data-fx]');
    if (cv && cv.roveFx) {
      var c = cv.getBoundingClientRect();
      cv.roveFx.p = { x: e.clientX - c.left, y: e.clientY - c.top };
    }
  });

  window.RoveFx = { scan: scan };
  scan(document);
  if (!still) window.requestAnimationFrame(tick);
})();
