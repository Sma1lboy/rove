(function () {
  'use strict';

  var PX = window.RovePx;
  var SPECS = window.RoveIslands;
  var stage = document.getElementById('distStage');
  if (!PX || !SPECS || !stage) return;

  var INK = '#1A1D24';
  var WATER = { l: '#74B0EC', r: '#5E9BDD' };
  var CLAY2 = '#E08B66';

  function rng(s) {
    return function () {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
  }

  function build(spec) {
    var n = spec.map.length;
    var m = n / 2;
    var W = spec.w;
    var H = spec.h;
    var ox = W >> 1;
    var cliff = spec.cliff;
    var out = PX.layer(W, H);
    var sk = PX.layer(W, H);
    var is = PX.layer(W, H);
    var S = PX.pen(sk, ox, spec.oy);
    var P = PX.pen(is, ox, spec.oy);
    var r = rng(spec.seed);
    var items = [];
    var fx = { water: [], falls: [], glow: [] };
    var bx, by, e, d, f;

    for (by = -1; by <= m; by++) {
      for (bx = -1; bx <= m; bx++) {
        e = Math.min(bx, by, m - 1 - bx, m - 1 - by);
        if (e < 0) {
          d = 3 + Math.floor(r() * 6);
          S.box(bx < 0 ? -2 : bx * 4, by < 0 ? -2 : by * 4, -cliff - Math.floor(r() * 4) - d, bx < 0 || bx === m ? 2 : 4, by < 0 || by === m ? 2 : 4, d, '#FFFFFF', { l: '#EEF1FB', r: '#DCE2F6' });
        } else {
          d = 14 + e * 12 + Math.floor(r() * 5);
          S.box(bx * 4, by * 4, -cliff - d, 4, 4, d, '#C9CFEA', { l: '#B9C0E0', r: '#A3ABD0' });
        }
      }
    }

    spec.map.forEach(function (row, cy) {
      row.split('').forEach(function (ch, cx) {
        var t = spec.tiles[ch] || spec.tiles['.'];
        var x = cx * 2;
        var y = cy * 2;
        items.push({ k: x + y, fn: function () {
          var p, i;
          if (t.w) {
            P.box(x, y, -cliff, 2, 2, cliff - 1, '#7DB9F2', WATER);
            fx.water.push(P.at(x + 1, y + 1, -1));
            for (i = 0; i < 2; i++) {
              if (cy === n - 1) { p = P.lf(x, y + 2, -1, i, 0); fx.falls.push([p[0], p[1], cliff - 1]); }
              if (cx === n - 1) { p = P.rf(x + 2, y, -1, i, 0); fx.falls.push([p[0], p[1], cliff - 1]); }
            }
            return;
          }
          P.box(x, y, -cliff, 2, 2, cliff - 3, '#C7D0DC', { l: '#C7D0DC', r: '#AEBACB', band: 4 });
          P.box(x, y, -3, 2, 2, 3 + t.h, t.c);
          if (t.f && r() < 0.5) {
            p = P.at(x + 1, y + 1, t.h);
            P.px(p[0] - 1 + Math.floor(r() * 3), p[1], 1, 1, r() < 0.5 ? CLAY2 : '#FFFFFF');
          }
        } });
      });
    });

    spec.props(function (k, fn) { items.push({ k: k, fn: fn }); }, P, fx);
    items.sort(function (a, b) { return a.k - b.k; });
    items.forEach(function (it) { it.fn(); });

    PX.outline(sk, '#AEB6D6');
    PX.outline(is, INK);
    out.drawImage(sk.canvas, 0, 0);
    out.drawImage(is.canvas, 0, 0);
    f = PX.layer(W, H);
    e = PX.pen(f, ox, spec.oy);
    spec.puffs.forEach(function (c) {
      var p = e.at(c[0], c[1], -cliff - c[2]);
      e.puff(p[0], p[1]);
    });
    PX.outline(f, '#AEB6D6');
    out.drawImage(f.canvas, 0, 0);
    return { w: W, h: H, img: out.canvas, fx: fx, draw: spec.draw, stand: P.at(spec.stand[0], spec.stand[1], 0) };
  }

  var mascot = document.getElementById('roveMascot');
  var rails = [].slice.call(stage.querySelectorAll('.iso-svg path'));
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var seen = false;
  var last = -1;
  var isles = [].slice.call(stage.querySelectorAll('canvas[data-island]')).map(function (cv) {
    var b = build(SPECS[cv.getAttribute('data-island')]);
    cv.width = b.w;
    cv.height = b.h;
    b.cv = cv;
    b.id = cv.getAttribute('data-island');
    b.g = cv.getContext('2d');
    return b;
  });

  function fit() {
    var dpr = window.devicePixelRatio || 1;
    var feet = mascot ? mascot.offsetHeight * 0.27 : 0;
    var sr;
    isles.forEach(function (b) {
      var ratio = (b.cv.parentNode.clientWidth * dpr) / b.w;
      var k = ratio < 1 ? ratio : Math.floor(ratio + 0.35);
      b.cv.style.width = (k * b.w) / dpr + 'px';
    });
    sr = stage.getBoundingClientRect();
    isles.forEach(function (b, n) {
      var cr = b.cv.getBoundingClientRect();
      var s = cr.width / b.w;
      b.sx = (cr.left - sr.left + b.stand[0] * s) / sr.width;
      b.sy = (cr.top - sr.top + b.stand[1] * s) / sr.height;
      stage.style.setProperty('--m-' + b.id + '-x', b.sx * 100 + '%');
      stage.style.setProperty('--m-' + b.id + '-y', (b.sy - feet / sr.height) * 100 + '%');
      if (!n) return;
      rails.forEach(function (path, i) {
        if (i % 3 === n - 1) path.setAttribute('d', 'M' + isles[0].sx * 1080 + ' ' + isles[0].sy * 600 + 'L' + b.sx * 1080 + ' ' + b.sy * 600);
      });
    });
  }

  function paint(f) {
    var ph = Number(stage.getAttribute('data-phase')) || 0;
    isles.forEach(function (b) {
      b.g.clearRect(0, 0, b.w, b.h);
      b.g.drawImage(b.img, 0, 0);
      b.draw(b.g, f, ph, b.fx);
    });
  }

  function loop(now) {
    var f = Math.floor(now / 70);
    if (f !== last) {
      last = f;
      paint(f);
    }
    if (seen) requestAnimationFrame(loop);
  }

  fit();
  window.addEventListener('resize', fit);
  paint(0);

  if (still || !('IntersectionObserver' in window)) {
    new MutationObserver(function () { paint(0); }).observe(stage, { attributes: true, attributeFilter: ['data-phase'] });
  } else {
    new IntersectionObserver(function (entries) {
      var v = entries[0].isIntersecting;
      if (v && !seen) {
        seen = true;
        requestAnimationFrame(loop);
      } else if (!v) {
        seen = false;
      }
    }).observe(stage);
  }
})();
