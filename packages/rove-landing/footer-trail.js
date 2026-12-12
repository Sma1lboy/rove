(function () {
  'use strict';

  var CELL = 3;
  var LEVELS = 7;
  var FOCUS_Y = 0.42;
  var MARK = { w: 0.66, h: 0.36, top: 0.1, lift: 0.62 };
  var SHADOW = 0.22;
  var DEVELOP_MS = 1600;
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(function (v) { return (v + 0.5) / 16; });

  var box = document.querySelector('.trail');
  var canvas = box && box.querySelector('canvas');
  var pen = canvas && canvas.getContext('2d');
  if (!pen) return;

  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var photo = new Image();
  var mark = new Image();
  var src = null, mask = null, out = null, gw = 0, gh = 0;
  var start = 0, raf = 0, visible = false, mx = -1e3, my = -1e3;

  function hash(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }
  function noise(x, y) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function grab(draw) {
    var c = document.createElement('canvas');
    c.width = gw; c.height = gh;
    var p = c.getContext('2d', { willReadFrequently: true });
    draw(p);
    return p.getImageData(0, 0, gw, gh).data;
  }

  function layout() {
    var r = box.getBoundingClientRect();
    gw = Math.max(1, Math.round(r.width / CELL));
    gh = Math.max(1, Math.round(r.height / CELL));
    canvas.width = gw; canvas.height = gh;
    out = pen.createImageData(gw, gh);
    var s = Math.max(gw / photo.naturalWidth, gh / photo.naturalHeight);
    var pw = photo.naturalWidth * s, ph = photo.naturalHeight * s;
    src = grab(function (p) { p.drawImage(photo, (gw - pw) / 2, (gh - ph) * FOCUS_Y, pw, ph); });
    var ratio = mark.naturalWidth / mark.naturalHeight || 608 / 150;
    var mw = Math.min(gw * MARK.w, gh * MARK.h * ratio), mh = mw / ratio;
    mask = grab(function (p) { p.drawImage(mark, (gw - mw) / 2, gh * MARK.top, mw, mh); });
  }

  function frame(now) {
    raf = 0;
    if (!src) return;
    var t = still ? 0 : (now - start) / 1000;
    var grown = still ? 1 : Math.min(1, (now - start) / DEVELOP_MS);
    var d = out.data, step = 1 / (LEVELS - 1);
    for (var y = 0; y < gh; y++) {
      var gate = grown * 1.7 - (1 - y / gh) * 0.7;
      for (var x = 0; x < gw; x++) {
        var i = (y * gw + x) * 4, b = BAYER[(y & 3) * 4 + (x & 3)];
        if (b > gate) { d[i] = 250; d[i + 1] = 244; d[i + 2] = 234; d[i + 3] = 255; continue; }
        var cloud = noise(x * 0.025 - t * 0.12, y * 0.06 + t * 0.02);
        var light = 1 - SHADOW * Math.max(0, cloud - 0.45) * 2;
        var dx = x - mx, dy = y - my, near = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 26);
        light += near * near * 0.35;
        var m = mask[i + 3] / 255 * MARK.lift;
        for (var k = 0; k < 3; k++) {
          var v = src[i + k] / 255 * light;
          v = v + (1 - v) * m;
          v = Math.floor(Math.min(1, v) / step + b) * step;
          d[i + k] = Math.min(255, v * 255);
        }
        d[i + 3] = 255;
      }
    }
    pen.putImageData(out, 0, 0);
    if (!still && visible) raf = requestAnimationFrame(frame);
  }

  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  function boot() {
    if (!photo.complete || !mark.complete) return;
    layout();
    new ResizeObserver(function () { layout(); kick(); }).observe(box);
    new IntersectionObserver(function (e) {
      var was = visible;
      visible = e[0].isIntersecting;
      if (visible && !was && !start) start = performance.now();
      if (visible) kick();
    }, { threshold: 0.15 }).observe(box);
    if (still) kick();
  }

  if (matchMedia('(hover: hover)').matches) {
    box.addEventListener('pointermove', function (e) {
      var r = box.getBoundingClientRect();
      mx = (e.clientX - r.left) / CELL; my = (e.clientY - r.top) / CELL;
      kick();
    });
    box.addEventListener('pointerleave', function () { mx = my = -1e3; kick(); });
  }

  photo.onload = mark.onload = boot;
  photo.src = '/assets/footer-trail.webp';
  mark.src = '/assets/rove-wordmark.svg';
})();
