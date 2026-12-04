(function () {
  'use strict';

  var ICONS = {
    plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
    spark: 'M12 3l1.8 5.2l5.2 1.8l-5.2 1.8l-1.8 5.2l-1.8-5.2l-5.2-1.8l5.2-1.8zM19 16l.7 2.3l2.3.7l-2.3.7l-.7 2.3l-.7-2.3l-2.3-.7l2.3-.7z',
  };
  var REPEL = 64;
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var live = [];
  var hot = null;
  var frame = 0;

  function shade(cell) {
    return cell[5] < 90 ? 'none' : (cell[2] >> 5) + ',' + (cell[3] >> 5) + ',' + (cell[4] >> 5);
  }

  function sample(fx, w, h) {
    var cv = fx.cv;
    var off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    var c = off.getContext('2d', { willReadFrequently: true });
    var text = cv.getAttribute('data-text');
    var box = Math.min(w * 0.6, h * 0.74);
    if (fx.img) {
      c.drawImage(fx.img, (w - box) / 2, (h - box) / 2, box, box);
    } else if (text) {
      var size = Math.min(h * 0.5, w / (text.length * 0.62));
      c.font = '500 ' + size + 'px "IBM Plex Mono", ui-monospace, Menlo, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, w / 2, h / 2);
    } else {
      c.translate((w - box) / 2, (h - box) / 2);
      c.scale(box / 24, box / 24);
      c.lineWidth = 2.6;
      c.lineCap = c.lineJoin = 'round';
      c.stroke(new Path2D(ICONS[cv.getAttribute('data-icon')] || ICONS.plug));
    }
    var step = Number(cv.getAttribute('data-step')) || (fx.img ? 3 : 5);
    var data = c.getImageData(0, 0, w, h).data;
    var cells = [];
    for (var y = step / 2; y < h; y += step) {
      for (var x = step / 2; x < w; x += step) {
        var i = ((y | 0) * w + (x | 0)) * 4;
        cells.push([x, y, data[i], data[i + 1], data[i + 2], data[i + 3]]);
      }
    }
    fx.size = step * 0.52;
    if (!fx.img) return cells.filter(function (cell) { return cell[5] > 90; });
    var tally = {};
    var plate = 'none';
    cells.forEach(function (cell) {
      if (Math.abs(cell[0] - w / 2) > box / 2 || Math.abs(cell[1] - h / 2) > box / 2) return;
      var k = shade(cell);
      tally[k] = (tally[k] || 0) + 1;
      if (tally[k] > (tally[plate] || 0)) plate = k;
    });
    return cells.filter(function (cell) { return cell[5] > 90 && shade(cell) !== plate; });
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
    fx.parts = sample(fx, w, h).map(function (t) {
      var home = instant || still;
      var own = fx.img && t[2] + t[3] + t[4] > 200 ? 'rgb(' + t[2] + ',' + t[3] + ',' + t[4] + ')' : '';
      return { x: home ? t[0] : Math.random() * w, y: home ? t[1] : Math.random() * h, vx: 0, vy: 0, tx: t[0], ty: t[1], ph: Math.random() * 6.28, c: own };
    });
    for (var i = Math.round(w * h / 3200); i > 0; i--) {
      fx.parts.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, drift: true, ph: Math.random() * 6.28 });
    }
    paint(fx);
    draw(fx);
  }

  function paint(fx) {
    var cs = getComputedStyle(fx.cv);
    fx.ink = cs.getPropertyValue('--fx-ink').trim() || '#CC785C';
    fx.dim = cs.getPropertyValue('--fx-dim').trim() || '#75706A';
  }

  function step(fx) {
    var p = fx.p;
    fx.parts.forEach(function (q) {
      if (q.drift) {
        q.x = (q.x + q.vx + fx.w) % fx.w;
        q.y = (q.y + q.vy + fx.h) % fx.h;
      } else {
        q.vx = (q.vx + (q.tx - q.x) * 0.045) * 0.86;
        q.vy = (q.vy + (q.ty - q.y) * 0.045) * 0.86;
      }
      if (p) {
        var dx = q.x - p.x;
        var dy = q.y - p.y;
        var d = Math.hypot(dx, dy) || 1;
        if (d < REPEL) {
          var f = (1 - d / REPEL) * (q.drift ? 0.6 : 3.2);
          if (q.drift) { q.x += dx / d * f; q.y += dy / d * f; } else { q.vx += dx / d * f; q.vy += dy / d * f; }
        }
      }
      if (!q.drift) { q.x += q.vx; q.y += q.vy; }
    });
  }

  function draw(fx) {
    var c = fx.cv.getContext('2d');
    c.setTransform(fx.dpr, 0, 0, fx.dpr, 0, 0);
    c.clearRect(0, 0, fx.w, fx.h);
    fx.parts.forEach(function (q) {
      var tw = 0.5 + 0.5 * Math.sin(frame * 0.03 + q.ph);
      c.globalAlpha = q.drift ? 0.25 + tw * 0.35 : 0.7 + tw * 0.3;
      c.fillStyle = q.drift ? fx.dim : q.c || fx.ink;
      var s = q.drift ? 1.6 : fx.size;
      c.fillRect(q.x - s / 2, q.y - s / 2, s, s);
    });
    c.globalAlpha = 1;
  }

  function tick() {
    frame++;
    live = live.filter(function (fx) { return fx.cv.isConnected; });
    live.forEach(function (fx) {
      if (!fx.seen || !fx.parts) return;
      if (frame % 90 === 0) paint(fx);
      step(fx);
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
      if (cv.hasAttribute('data-text') && document.fonts && document.fonts.load) {
        document.fonts.load('500 40px "IBM Plex Mono"').then(function () { build(fx, instant); });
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
