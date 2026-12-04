(function () {
  'use strict';

  var stage = document.getElementById('distStage');
  if (!stage) return;

  var W = 240;
  var H = 224;
  var STAND = [120, 120];
  var PAPER = 'var(--paper)';
  var SHADE = 'var(--paper-2)';
  var INK = 'var(--ink)';
  var RULE = 'var(--rule)';
  var ACCENT = 'var(--accent)';

  function P(x, y, z) {
    return [120 + (x - y) * 10, 40 + (x + y) * 5 - (z || 0)];
  }

  function pts(list) {
    return list.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
  }

  function poly(list, fill, stroke) {
    return '<polygon points="' + pts(list) + '" fill="' + fill + '" stroke="' + (stroke || INK) + '"/>';
  }

  function line(a, b, stroke, extra) {
    return '<path d="M' + pts([a]) + 'L' + pts([b]) + '" fill="none" stroke="' + (stroke || INK) + '"' + (extra || '') + '/>';
  }

  function box(x, y, z, w, d, h, top, left, right) {
    return (
      poly([P(x + w, y, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x + w, y, z)], right || SHADE) +
      poly([P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x, y + d, z)], left || PAPER) +
      poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], top || PAPER)
    );
  }

  function tree(x, y, r) {
    var foot = P(x, y, 0);
    var head = P(x, y, 13);
    return line(foot, head) + '<circle cx="' + head[0] + '" cy="' + (head[1] - r + 2) + '" r="' + r + '" fill="' + SHADE + '" stroke="' + INK + '"/>';
  }

  function cloud(x, y, s) {
    return (
      '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M0 12a7 7 0 0 1 3-13 10 10 0 0 1 19-2 8 8 0 0 1 12 7 6 6 0 0 1-2 8Z" fill="' +
      PAPER + '" stroke="' + RULE + '" vector-effect="non-scaling-stroke"/>'
    );
  }

  function ground() {
    var rock =
      poly([[220, 108], [120, 158], [120, 206], [150, 182], [172, 170], [196, 138]], SHADE) +
      poly([[20, 108], [120, 158], [120, 206], [92, 178], [70, 172], [46, 140]], PAPER) +
      '<path d="M42 126l62 31M64 150l46 23M198 126l-62 31M176 150l-46 23" fill="none" stroke="' + RULE + '"/>';
    var slab = box(0, 0, -18, 10, 10, 18, PAPER, PAPER, SHADE);
    var inset = '<polygon points="' + pts([P(0.8, 0.8), P(9.2, 0.8), P(9.2, 9.2), P(0.8, 9.2)]) + '" fill="none" stroke="' + RULE + '" stroke-dasharray="3 4"/>';
    return cloud(2, 150, 1.25) + cloud(176, 156, 1.1) + rock + slab + inset + cloud(86, 190, 0.9);
  }

  var TOPS = {
    home: function () {
      var r1 = P(2, 4, 50);
      var r2 = P(6, 4, 50);
      var pole = P(7.6, 2.2, 0);
      var tip = P(7.6, 2.2, 46);
      return (
        tree(1.3, 6.6, 7) +
        box(2, 2, 0, 4, 4, 28) +
        poly([P(6, 2, 28), P(6, 6, 28), r2], SHADE) +
        poly([P(2, 6, 28), P(6, 6, 28), r2, r1], ACCENT) +
        poly([P(3.3, 6, 0), P(4.7, 6, 0), P(4.7, 6, 17), P(3.3, 6, 17)], INK) +
        line(pole, tip) +
        '<circle class="isle-led" cx="' + tip[0] + '" cy="' + tip[1] + '" r="3" fill="' + ACCENT + '" stroke="' + INK + '"/>' +
        '<path d="M' + (tip[0] + 7) + ' ' + (tip[1] - 6) + 'a9 9 0 0 1 0 12M' + (tip[0] + 12) + ' ' + (tip[1] - 10) + 'a15 15 0 0 1 0 20" fill="none" stroke="' + INK + '"/>' +
        tree(8.4, 5.4, 6)
      );
    },
    mac: function () {
      var a = P(2.4, 3, 3);
      var b = P(7.6, 3, 3);
      var c = P(7.6, 3, 38);
      var d = P(2.4, 3, 38);
      var rows = [30, 24, 18, 12].map(function (z, i) {
        return line(P(3, 3, z), P(i % 2 ? 5.6 : 6.6, 3, z), i === 1 ? ACCENT : PAPER, ' class="' + (i === 1 ? 'isle-led' : '') + '"');
      }).join('');
      return (
        tree(1.1, 4.6, 7) +
        poly([a, b, c, d], INK) +
        rows +
        box(2.4, 3, 0, 5.2, 3.8, 3) +
        line(P(4.2, 5.9, 3), P(5.8, 5.9, 3), RULE) +
        box(8, 1.4, 0, 1.1, 1.1, 9, ACCENT, PAPER, SHADE) +
        tree(1.6, 8.2, 6)
      );
    },
    gpu: function () {
      var racks = [44, 36, 28, 20, 12].map(function (z) { return line(P(3.5, 6.2, z), P(5.6, 6.2, z), RULE); }).join('');
      var leds = [44, 36, 28].map(function (z, i) {
        var p = P(5.9, 6.2, z);
        return '<circle class="isle-led" cx="' + p[0] + '" cy="' + p[1] + '" r="1.8" fill="' + ACCENT + '" stroke="none" style="animation-delay:' + i * 0.18 + 's"/>';
      }).join('');
      return (
        tree(8.6, 4.4, 7) +
        box(3, 3, 0, 3.2, 3.2, 54) +
        racks + leds +
        line(P(6.2, 3.6, 46), P(6.2, 5.6, 46), RULE) + line(P(6.2, 3.6, 40), P(6.2, 5.6, 40), RULE) +
        box(0.9, 5.4, 0, 2.2, 2.2, 20, ACCENT, PAPER, SHADE) +
        line(P(1.3, 7.6, 12), P(2.7, 7.6, 12), RULE) +
        tree(7.6, 1.6, 6)
      );
    },
    sandbox: function () {
      var c = P(5, 5, 0);
      return (
        tree(1.4, 3, 6) +
        '<ellipse cx="' + c[0] + '" cy="' + c[1] + '" rx="56" ry="28" fill="' + SHADE + '" stroke="' + INK + '"/>' +
        box(4, 4, 0, 2, 2, 20, ACCENT, PAPER, SHADE) +
        '<path d="M' + (c[0] - 56) + ' ' + c[1] + 'a56 56 0 0 1 112 0a56 28 0 0 1-112 0Z" fill="' + PAPER + '" fill-opacity=".55" stroke="' + INK + '"/>' +
        '<path d="M' + (c[0] - 38) + ' ' + (c[1] - 22) + 'a40 40 0 0 1 22-20" fill="none" stroke="' + INK + '"/>' +
        '<circle class="isle-led" cx="' + c[0] + '" cy="' + (c[1] - 56) + '" r="3" fill="' + ACCENT + '" stroke="' + INK + '"/>' +
        tree(8.8, 7, 6)
      );
    }
  };

  var mascot = document.getElementById('roveMascot');
  var rails = [].slice.call(stage.querySelectorAll('.iso-svg path'));
  var isles = [].slice.call(stage.querySelectorAll('svg[data-island]')).map(function (el) {
    var id = el.getAttribute('data-island');
    el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    el.innerHTML = '<g stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">' + ground() + TOPS[id]() + '</g>';
    return { el: el, id: id, sx: 0, sy: 0 };
  });

  function fit() {
    var feet = mascot ? mascot.offsetHeight * 0.27 : 0;
    var sr = stage.getBoundingClientRect();
    isles.forEach(function (b, n) {
      var cr = b.el.getBoundingClientRect();
      var s = cr.width / W;
      b.sx = (cr.left - sr.left + STAND[0] * s) / sr.width;
      b.sy = (cr.top - sr.top + STAND[1] * s) / sr.height;
      stage.style.setProperty('--m-' + b.id + '-x', b.sx * 100 + '%');
      stage.style.setProperty('--m-' + b.id + '-y', (b.sy - feet / sr.height) * 100 + '%');
      if (!n) return;
      rails.forEach(function (path, i) {
        if (i % 3 === n - 1) path.setAttribute('d', 'M' + isles[0].sx * 1080 + ' ' + isles[0].sy * 600 + 'L' + b.sx * 1080 + ' ' + b.sy * 600);
      });
    });
  }

  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
})();
