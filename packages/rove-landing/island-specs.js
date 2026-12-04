(function () {
  'use strict';

  var PX = window.RovePx;
  if (!PX) return;

  var INK = '#1A1D24';
  var IVORY = '#FAF7F2';
  var CREAM = '#FDF6F2';
  var STONE = '#DFE4EC';
  var SAGE = '#7CD4A0';
  var LEAF = '#55B37E';
  var CLAY = '#CC785C';
  var CLAY2 = '#E08B66';
  var SKY = '#6C9BFF';
  var LAV = '#9A7DF8';
  var MINT = '#3DDC97';
  var STEEL = '#4A4F5C';
  var GLOW = '#FFD58A';
  var SPARK = '#EAF5FF';

  function tree(P, x, y, z, r) {
    P.sub(function (Q) {
      var p = Q.at(x + 0.5, y + 0.5, z + 2 + r);
      Q.box(x, y, z, 1, 1, 3, '#8A5A44');
      Q.disc(p[0], p[1], r, LEAF);
      Q.disc(p[0] - 1, p[1] - 1, r - 2, SAGE);
    }, INK);
  }

  function lantern(P, fx, x, y, z) {
    P.sub(function (Q) {
      Q.box(x, y, z, 1, 1, 4, STEEL);
      Q.box(x, y, z + 4, 1, 1, 3, GLOW, { l: GLOW, r: '#F5B95E' });
      Q.box(x, y, z + 7, 1, 1, 1, CLAY);
    }, INK);
    fx.glow.push(P.at(x + 0.5, y + 0.5, z + 6));
  }

  function pot(P, x, y, z, bloom) {
    P.sub(function (Q) {
      var p = Q.at(x + 0.5, y + 0.5, z + 4);
      Q.box(x, y, z, 1, 1, 2, CLAY);
      Q.disc(p[0], p[1], 2, LEAF);
      Q.px(p[0] - 1, p[1] - 2, 2, 2, bloom);
    }, INK);
  }

  function house(Q, x, y, z, w, d, h, wall, roof) {
    Q.box(x, y, z, w, d, h, wall, { l: PX.shade(wall, 0.94), r: PX.shade(wall, 0.84) });
    Q.rpaint(x + w, y, z + h, d - 3, d - 2, h - 4, h - 1, '#8A5A44');
    Q.rpaint(x + w, y, z + h, 1, 1, 2, 3, GLOW);
    Q.roof(x - 1, y, z + h, w + 2, d, roof, PX.shade(wall, 0.94));
  }

  function ambient(g, f, fx) {
    var v;
    g.fillStyle = SPARK;
    fx.water.forEach(function (p, i) {
      if ((i * 7 + (f >> 2)) % 5 === 0) g.fillRect(p[0] - 1 + (i % 2), p[1], 2, 1);
    });
    fx.falls.forEach(function (c, i) {
      for (v = 0; v < c[2]; v++) {
        if ((((v - f + i * 2) % 5) + 5) % 5 === 0) g.fillRect(c[0], c[1] + v, 2, 1);
      }
    });
    g.fillStyle = '#FFF6D2';
    fx.glow.forEach(function (p, i) {
      if ((f + i * 4) % 12 < 8) g.fillRect(p[0] - 1, p[1], 2, 2);
    });
  }

  function tick(g, cells, c) {
    g.fillStyle = c;
    cells.forEach(function (p) { g.fillRect(p[0], p[1], 2, 2); });
  }

  window.RoveIslands = {
    home: {
      w: 152, h: 146, oy: 32, cliff: 26, seed: 7, stand: [18, 24],
      puffs: [[2, 30, 12], [31, 6, 14], [22, 30, 20]],
      map: [
        'SSSSS:GGGG:MM:',
        'SSSSS:GGGG:MM:',
        'SSSSS:::::::::',
        'SSSSS....wwwww',
        'SSSSS....w....',
        '.........w.gg.',
        'gg...gg..w.gg.',
        'gg...gg..o....',
        '.........w..ss',
        'wwwwbwwwww..ss',
        'w......p.p....',
        'w..ss...p.p...',
        'w..ss..p.p..g.',
        'w.......p.p...'
      ],
      tiles: {
        '.': { h: 0, c: IVORY },
        g: { h: 0, c: SAGE, f: 1 },
        p: { h: 0, c: '#EADFCE' },
        ':': { h: 2, c: IVORY },
        G: { h: 2, c: SAGE, f: 1 },
        M: { h: 5, c: STONE },
        s: { h: 3, c: STONE },
        S: { h: 5, c: CREAM },
        o: { h: 0, c: STONE },
        b: { h: 1, c: '#D9A07E' },
        w: { w: 1 }
      },
      props: function (add, P, fx) {
        add(18, function () {
          P.sub(function (Q) {
            var p, i;
            house(Q, 2, 2, 5, 6, 6, 8, CREAM, CLAY);
            Q.box(4.5, 4.5, 17, 1, 1, 4, INK);
            Q.box(4.5, 4.5, 21, 1, 1, 2, '#24935E');
            p = Q.lf(2, 8, 13, 1, 1);
            p[0] += 2;
            ['1110', '1001', '1110', '1010', '1001'].forEach(function (row, v) {
              for (i = 0; i < 4; i++) if (row[i] === '1') Q.px(p[0] + i, p[1] + v + 1, 1, 1, INK);
            });
            Q.px(p[0] - 3, p[1], 1, 7, CLAY);
            Q.px(p[0] - 2, p[1], 1, 1, CLAY);
            Q.px(p[0] - 2, p[1] + 6, 1, 1, CLAY);
            Q.px(p[0] + 6, p[1], 1, 7, CLAY);
            Q.px(p[0] + 5, p[1], 1, 1, CLAY);
            Q.px(p[0] + 5, p[1] + 6, 1, 1, CLAY);
          }, INK);
          fx.beacon = P.at(5, 5, 23);
        });
        add(16, function () { tree(P, 13, 1, 2, 4); });
        add(21, function () { tree(P, 17, 2, 2, 3); });
        add(38, function () { tree(P, 24, 12, 0, 4); });
        add(16, function () { tree(P, 1, 13, 0, 3); });
        add(28, function () { tree(P, 12, 14, 0, 4); });
        add(50, function () { pot(P, 25, 24, 0, LAV); });
        add(15, function () { lantern(P, fx, 11, 2, 2); });
        add(15, function () { lantern(P, fx, 2, 11, 0); });
        add(48, function () { lantern(P, fx, 25, 21, 0); });
        add(26, function () { pot(P, 23, 1, 5, CLAY2); });
        add(46, function () {
          P.sub(function (Q) {
            Q.box(25, 17, 3, 2, 2, 2, CLAY2);
            Q.box(24, 18, 3, 1, 1, 1, SKY);
          }, INK);
        });
        add(34, function () { pot(P, 8, 24, 3, '#FFFFFF'); });
      },
      draw: function (g, f, ph, fx) {
        var b = fx.beacon;
        var on = f % 10 < 5;
        ambient(g, f, fx);
        g.fillStyle = on ? '#8DF5C0' : '#24935E';
        g.fillRect(b[0] - 1, b[1] - 1, 2, 2);
        if (on) {
          g.fillStyle = 'rgba(61,220,151,.45)';
          g.fillRect(b[0] - 4, b[1] - 1, 2, 2);
          g.fillRect(b[0] + 2, b[1] - 1, 2, 2);
          g.fillRect(b[0] - 1, b[1] - 4, 2, 2);
        }
      }
    },

    mac: {
      w: 120, h: 116, oy: 26, cliff: 20, seed: 21, stand: [18, 18],
      puffs: [[1, 22, 10], [23, 5, 12]],
      map: [
        'g...gSSSS.',
        '.....SSSS.',
        '.....SSSS.',
        '.....SSSS.',
        '..........',
        '...mmmmm..',
        '...mmmmm.g',
        '...mmmmm..',
        '.g.mmmmm..',
        'gg........'
      ],
      tiles: {
        '.': { h: 0, c: CREAM },
        g: { h: 0, c: SAGE, f: 1 },
        S: { h: 2, c: IVORY },
        m: { h: 1, c: '#EFE6D8' }
      },
      props: function (add, P, fx) {
        add(26, function () {
          P.sub(function (Q) {
            house(Q, 11, 1, 2, 6, 6, 6, IVORY, CLAY2);
            Q.box(15, 2, 10, 1, 1, 3, STONE);
          }, INK);
        });
        add(34, function () {
          P.sub(function (Q) {
            Q.box(6, 10, 1, 1, 8, 11, STONE, { r: '#C7D0DC' });
            Q.rpaint(7, 10, 12, 0, 7, 1, 8, '#20242D');
            Q.box(7, 10, 1, 9, 8, 1, STONE);
            Q.top(8, 11, 2, 5, 6, '#AEBACB');
            Q.top(14, 13, 2, 1, 2, '#C7D0DC');
          }, INK);
          fx.scr = function (j, v) { return P.rf(7, 10, 12, j, v); };
        });
        add(32, function () {
          P.sub(function (Q) {
            Q.box(17, 13, 0, 1, 1, 6, STEEL);
            Q.box(16.5, 12.5, 6, 2, 2, 2, CLAY);
          }, INK);
          fx.glow.push(P.at(18.5, 13.5, 5));
        });
        add(2, function () { tree(P, 0, 0, 0, 3); });
        add(10, function () { tree(P, 8, 0, 0, 3); });
        add(32, function () { tree(P, 18, 12, 0, 3); });
        add(22, function () { tree(P, 1, 18, 0, 4); });
        add(12, function () { pot(P, 4, 6, 0, LAV); });
        add(12, function () { pot(P, 1, 10, 0, CLAY2); });
        add(22, function () { pot(P, 3, 16, 0, '#FFFFFF'); });
      },
      draw: function (g, f, ph, fx) {
        var cols = [CLAY2, SAGE, SKY, LAV];
        var t = f % 40;
        var cells, v, j, len;
        ambient(g, f, fx);
        for (v = 0; v < 4; v++) {
          len = ph === 2 ? Math.min(3 + ((v * 3) % 4), t - v * 5) : 2 + ((v * 3) % 4);
          cells = [];
          for (j = 0; j < len; j++) cells.push(fx.scr(6 - j - (v % 2), 2 + v * 2));
          g.globalAlpha = ph === 2 ? 1 : 0.4;
          g.fillStyle = cols[v];
          cells.forEach(function (p) { g.fillRect(p[0], p[1], 2, 1); });
        }
        g.globalAlpha = 1;
        if (ph === 2 && (f >> 2) % 2) tick(g, [fx.scr(0, 7)], '#FFFFFF');
      }
    },

    gpu: {
      w: 120, h: 116, oy: 26, cliff: 20, seed: 33, stand: [8, 18],
      puffs: [[1, 22, 10], [23, 5, 12]],
      map: [
        '..HHHHHH..',
        '..HHHHHH..',
        '..HHHHHH..',
        '..HHHHHH..',
        '....ss....',
        'g...ss....',
        'ssssss....',
        '....ss....',
        '.g..ss....',
        '....ss....'
      ],
      tiles: {
        '.': { h: 0, c: '#E6ECF7' },
        g: { h: 0, c: SAGE, f: 1 },
        s: { h: 1, c: '#BFC9DA' },
        H: { h: 1, c: '#C7D0DC' }
      },
      props: function (add, P, fx) {
        add(24, function () {
          P.sub(function (Q) {
            Q.box(5, 1, 1, 10, 6, 12, '#EEF2F9');
            Q.rpaint(15, 1, 13, 1, 4, 7, 7, '#AEBACB');
            Q.rpaint(15, 1, 13, 1, 4, 9, 9, '#AEBACB');
            Q.box(4, 0, 13, 12, 8, 2, SKY);
            Q.box(7, 2, 15, 3, 3, 1, STEEL);
            Q.box(13, 2, 15, 1, 1, 4, INK);
            Q.px(Q.at(13.5, 2.5, 20)[0] - 1, Q.at(13.5, 2.5, 20)[1], 2, 2, SKY);
          }, INK);
          fx.fan = P.lf(5, 7, 13, 5, 6);
          P.disc(fx.fan[0], fx.fan[1], 5, STEEL);
          P.disc(fx.fan[0], fx.fan[1], 4, '#232833');
          fx.leds = [1, 3, 5].map(function (j) { return P.rf(15, 1, 13, j, 3); });
        });
        add(30, function () {
          P.sub(function (Q) {
            Q.box(17, 8, 0, 1, 1, 3, STEEL);
            Q.box(15, 3, 3, 3, 1, 1, CLAY);
            Q.box(17, 4, 3, 1, 8, 1, CLAY);
            Q.box(16, 12, 0, 2, 2, 5, CLAY2);
            Q.box(16.5, 12.5, 5, 1, 1, 1, SKY);
          }, INK);
        });
        add(14, function () { tree(P, 0, 10, 0, 3); });
        add(22, function () { tree(P, 2, 16, 0, 3); });
                add(4, function () { lantern(P, fx, 1, 1, 0); });
        add(40, function () {
          P.sub(function (Q) {
            Q.box(14, 15, 0, 3, 3, 4, '#EEF2F9');
            Q.box(14, 15, 4, 3, 3, 1, SKY);
            Q.rpaint(17, 15, 4, 1, 1, 1, 1, MINT);
          }, INK);
        });
      },
      draw: function (g, f, ph, fx) {
        var c = fx.fan;
        var spin = (ph === 4 ? f : f >> 3) % 2;
        var i;
        ambient(g, f, fx);
        g.fillStyle = ph === 4 ? '#DCE6FF' : '#8E99AD';
        for (i = -3; i <= 3; i++) {
          if (spin) {
            g.fillRect(c[0] + i, c[1], 1, 1);
            g.fillRect(c[0], c[1] + i, 1, 1);
          } else if (Math.abs(i) < 3) {
            g.fillRect(c[0] + i, c[1] + i, 1, 1);
            g.fillRect(c[0] + i, c[1] - i, 1, 1);
          }
        }
        g.fillStyle = SKY;
        g.fillRect(c[0], c[1], 1, 1);
        fx.leds.forEach(function (p, k) {
          var lit = ph === 4 ? (f + k * 2) % 4 < 2 : ph > 4 || k === 0;
          g.fillStyle = lit ? MINT : '#39424F';
          g.fillRect(p[0], p[1], 2, 2);
        });
      }
    },

    sandbox: {
      w: 128, h: 108, oy: 22, cliff: 12, seed: 52, stand: [18, 5],
      puffs: [[3, 22, 2], [12, 23, 6], [22, 12, 5], [23, 2, 2], [20, 20, 12]],
      map: [
        'g........g',
        '.ddddddd..',
        '.ddddddd..',
        '.ddddddd..',
        '.ddddddd..',
        '.ddddddd..',
        '.ddddddd..',
        '.ddddddd..',
        '..........',
        'g.........'
      ],
      tiles: {
        '.': { h: 0, c: '#F4F0FE' },
        g: { h: 0, c: SAGE, f: 1 },
        d: { h: 1, c: '#E4DCFB' }
      },
      props: function (add, P, fx) {
        add(30, function () {
          P.sub(function (Q) {
            Q.box(7, 7, 1, 4, 4, 6, IVORY);
            Q.rpaint(11, 7, 7, 1, 2, 1, 1, '#24935E');
            Q.lpaint(7, 11, 7, 1, 2, 1, 2, '#C9BDF6');
            Q.box(5, 11, 1, 1, 1, 7, SAGE);
            Q.box(12, 5, 1, 1, 1, 5, CLAY2);
          }, INK);
          P.sub(function (Q) {
            fx.dome = Q.dome(9, 9, 1, 7, LAV, 0.34);
          }, '#7A5FE0');
          P.px(fx.dome.x - 12, fx.dome.y - 10, 1, 6, '#FFFFFF');
          P.px(fx.dome.x - 11, fx.dome.y - 13, 1, 2, '#FFFFFF');
          P.px(fx.dome.x - 9, fx.dome.y - 16, 3, 1, '#FFFFFF');
        });
        add(2, function () { tree(P, 0, 0, 0, 3); });
        add(20, function () { tree(P, 18, 0, 0, 3); });
        add(20, function () { tree(P, 0, 18, 0, 3); });
        add(22, function () { pot(P, 4, 17, 0, LAV); });
        add(32, function () { lantern(P, fx, 12, 18, 0); });
      },
      draw: function (g, f, ph, fx) {
        var d = fx.dome;
        var i, x, y, s;
        ambient(g, f, fx);
        if (ph >= 7) {
          tick(g, [[d.x - 4, d.y - 14], [d.x - 2, d.y - 12], [d.x, d.y - 14], [d.x + 2, d.y - 16], [d.x + 4, d.y - 18]], MINT);
        }
        if (ph !== 6) return;
        for (i = 0; i < 8; i++) {
          x = d.x + ((i * 11) % 23) - 11;
          y = d.y + 2 - ((f * (1 + (i % 2)) + i * 9) % (d.h + 14));
          g.fillStyle = i % 3 ? MINT : '#C8FBE2';
          g.fillRect(x, y, 2, 2);
          if (i % 3 === 0) {
            g.fillRect(x - 1, y, 4, 1);
            g.fillRect(x, y - 1, 1, 4);
          }
        }
        s = (f * 2) % (d.a * 2) - d.a;
        g.fillStyle = 'rgba(255,255,255,.8)';
        g.fillRect(d.x + s, d.y - Math.round(d.h * Math.sqrt(1 - (s * s) / (d.a * d.a))) + 2, 1, 4);
      }
    }
  };
})();
