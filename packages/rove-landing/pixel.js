(function () {
  'use strict';

  function rgb(c) {
    var n = parseInt(c.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  function shade(c, f) {
    return 'rgb(' + rgb(c).map(function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); }).join(',') + ')';
  }

  function layer(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d');
  }

  function outline(g, c) {
    var w = g.canvas.width;
    var h = g.canvas.height;
    var im = g.getImageData(0, 0, w, h);
    var d = im.data;
    var a = new Uint8Array(w * h);
    var p = rgb(c);
    var i, x, y;
    for (i = 0; i < w * h; i++) a[i] = d[i * 4 + 3] > 40 ? 1 : 0;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        i = y * w + x;
        if (a[i]) continue;
        if ((x > 0 && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y > 0 && a[i - w]) || (y < h - 1 && a[i + w])) {
          d[i * 4] = p[0];
          d[i * 4 + 1] = p[1];
          d[i * 4 + 2] = p[2];
          d[i * 4 + 3] = 255;
        }
      }
    }
    g.putImageData(im, 0, 0);
  }

  function pen(g, ox, oy) {
    var P = {};

    P.at = function (x, y, z) {
      return [ox + (x - y) * 2, oy + x + y - (z || 0)];
    };

    P.px = function (sx, sy, w, h, c) {
      g.fillStyle = c;
      g.fillRect(Math.round(sx), Math.round(sy), w, h);
    };

    P.top = function (x, y, z, dx, dy, c) {
      var i, j;
      g.fillStyle = c;
      for (i = 0; i < dx; i++) {
        for (j = 0; j < dy; j++) g.fillRect(ox + (x + i - y - j) * 2 - 2, oy + x + i + y + j - z, 4, 2);
      }
    };

    function column(sx, sy, h, c, band, z1) {
      var v;
      g.fillStyle = c;
      g.fillRect(sx, sy, 2, h);
      if (!band) return;
      g.fillStyle = shade(c, 1.07);
      g.fillRect(sx, sy, 2, Math.min(2, h));
      g.fillStyle = shade(c, 0.86);
      for (v = 3; v < h; v++) {
        if ((((z1 - v) % band) + band) % band === 0) g.fillRect(sx, sy + v, 2, 1);
      }
    }

    P.lf = function (x, y1, z1, i, v) {
      return [ox + (x + i - y1) * 2, oy + x + i + y1 - z1 + 1 + v];
    };

    P.rf = function (x1, y, z1, j, v) {
      return [ox + (x1 - y - j) * 2 - 2, oy + x1 + y + j - z1 + 1 + v];
    };

    P.lpaint = function (x, y1, z1, i0, i1, v0, v1, c) {
      var i, p;
      for (i = i0; i <= i1; i++) {
        p = P.lf(x, y1, z1, i, v0);
        P.px(p[0], p[1], 2, v1 - v0 + 1, c);
      }
    };

    P.rpaint = function (x1, y, z1, j0, j1, v0, v1, c) {
      var j, p;
      for (j = j0; j <= j1; j++) {
        p = P.rf(x1, y, z1, j, v0);
        P.px(p[0], p[1], 2, v1 - v0 + 1, c);
      }
    };

    P.box = function (x, y, z, dx, dy, dz, c, o) {
      var z1 = z + dz;
      var l, r, i, p;
      o = o || {};
      l = o.l || shade(c, 0.87);
      r = o.r || shade(c, 0.73);
      for (i = 0; i < dx; i++) {
        p = P.lf(x, y + dy, z1, i, 0);
        column(p[0], p[1], dz, l, o.band, z1);
      }
      for (i = 0; i < dy; i++) {
        p = P.rf(x + dx, y, z1, i, 0);
        column(p[0], p[1], dz, r, o.band, z1);
      }
      P.top(x, y, z1, dx, dy, o.t || c);
    };

    P.roof = function (x, y, z, dx, dy, c, wall) {
      var k;
      for (k = 0; dx - 2 * k > 0; k++) {
        P.box(x + k, y, z + k, dx - 2 * k, dy, 1, c, { t: shade(c, 1.12), l: wall, r: shade(c, 0.86) });
      }
    };

    P.disc = function (sx, sy, r, c) {
      var dy, w;
      g.fillStyle = c;
      for (dy = -r; dy <= r; dy++) {
        w = Math.round(Math.sqrt(r * r - dy * dy));
        g.fillRect(sx - w, sy + dy, 2 * w + 1, 1);
      }
    };

    P.dome = function (x, y, z, r, c, alpha) {
      var p = P.at(x, y, z);
      var a = Math.round(r * 2.3);
      var d, k;
      g.globalAlpha = alpha;
      g.fillStyle = c;
      for (d = -a; d <= a; d++) {
        k = Math.sqrt(1 - (d * d) / (a * a + 1));
        g.fillRect(p[0] + d, p[1] - Math.round(r * 2.8 * k), 1, Math.round(r * 2.8 * k) + Math.round(r * 1.15 * k) + 1);
      }
      g.globalAlpha = 1;
      return { x: p[0], y: p[1], a: a, h: Math.round(r * 2.8) };
    };

    P.puff = function (sx, sy) {
      [[-8, 2, 4], [-2, -1, 6], [6, 1, 5], [12, 3, 3]].forEach(function (d) { P.disc(sx + d[0], sy + d[1] + 1, d[2], '#DCE2F6'); });
      [[-8, 2, 4], [-2, -1, 6], [6, 1, 5], [12, 3, 3]].forEach(function (d) { P.disc(sx + d[0], sy + d[1] - 1, d[2], '#FFFFFF'); });
    };

    P.sub = function (fn, c) {
      var t = layer(g.canvas.width, g.canvas.height);
      fn(pen(t, ox, oy));
      outline(t, c);
      g.drawImage(t.canvas, 0, 0);
    };

    return P;
  }

  window.RovePx = { layer: layer, pen: pen, outline: outline, shade: shade };
})();
