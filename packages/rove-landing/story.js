(function () {
  'use strict';

  var tracks = [];
  var queued = false;

  function measure() {
    var vh = window.innerHeight;
    tracks.forEach(function (tr) {
      var room = vh - 64;
      tr.sec.classList.remove('is-free');
      var h = tr.pin.offsetHeight;
      tr.free = h > room;
      tr.sec.classList.toggle('is-free', tr.free);
      tr.travel = parseFloat(getComputedStyle(tr.sec, '::after').height) || 1;
      tr.off = tr.sec.offsetHeight - tr.travel - h;
      tr.top = 64 + (room - h) / 2;
      tr.pin.style.setProperty('--pin-top', tr.top + 'px');
    });
    paint();
  }

  function paint() {
    var vh = window.innerHeight;
    queued = false;
    tracks.forEach(function (tr) {
      if (tr.free && tr.held) return;
      var box = tr.free ? tr.focus.getBoundingClientRect() : null;
      var done = box ? (vh * 0.85 - (box.top + box.height / 2)) / (vh * 0.6) : (tr.top - (tr.sec.getBoundingClientRect().top + tr.off)) / tr.travel;
      var beat = Math.max(1, Math.min(tr.beats, 1 + Math.floor(done * tr.beats)));
      tr.sec.style.setProperty('--p', Math.max(0, Math.min(1, done * tr.beats - (beat - 1))).toFixed(3));
      if (beat !== tr.beat) { tr.beat = beat; tr.set(beat); }
    });
  }

  function scrub(sec, beats, set) {
    var pin = sec && sec.querySelector('.scrolly-pin');
    if (!pin) { set(beats); return; }
    tracks.push({ sec: sec, pin: pin, beats: beats, set: set, beat: 0, top: 0, off: 0, travel: 1, free: false, focus: sec.querySelector('[data-focus]') || pin });
  }

  function jump(sec, beat) {
    var tr = tracks.filter(function (x) { return x.sec === sec; })[0];
    if (!tr) return;
    if (tr.free) { tr.held = true; tr.beat = beat; tr.set(beat); return; }
    window.scrollBy({ top: tr.sec.getBoundingClientRect().top + tr.off - tr.top + (beat - 0.5) / tr.beats * tr.travel, behavior: still ? 'auto' : 'smooth' });
  }

  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var idle = 0;
  window.addEventListener('scroll', function () {
    document.documentElement.classList.add('is-scrolling');
    clearTimeout(idle);
    idle = setTimeout(function () { document.documentElement.classList.remove('is-scrolling'); }, 220);
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  document.addEventListener('rove:language', function () { requestAnimationFrame(measure); });

  var frame = document.getElementById('distFrame');
  var stage = document.getElementById('distStage');
  var hubTag = document.getElementById('distHubTag');
  if (stage) {
    var phase = 1;

    function t(k) {
      return window.ROVE_I18N && window.ROVE_I18N.t ? window.ROVE_I18N.t(k) : '';
    }

    function devKey(dev, p) {
      if (dev === 1) return p < 2 ? 'idle' : p === 2 ? 'run' : 'done';
      if (dev === 2) return p < 4 ? 'idle' : p === 4 ? 'run' : 'done';
      return p < 6 ? 'idle' : p === 6 ? 'run' : 'done';
    }

    function paintCopy() {
      var p = phase || 1;
      if (hubTag) hubTag.textContent = t('dist.hub.' + p);
      [1, 2, 3].forEach(function (d) {
        var el = document.getElementById('distStatus' + d);
        if (el) el.textContent = t('dist.st' + d + '.' + devKey(d, p));
      });
    }

    function setPhase(n) {
      phase = n;
      stage.setAttribute('data-phase', String(n));
      stage.closest('section').setAttribute('data-step', String([1, 2, 2, 3, 3, 4, 4, 4][n - 1]));
      if (frame) frame.classList.add('is-seen');
      paintCopy();
    }

    document.addEventListener('rove:language', paintCopy);
    scrub(document.getElementById('distributed'), 8, setPhase);

    paintCopy();
  }

  var mobile = document.getElementById('mobile');
  if (mobile) {
    var points = mobile.querySelectorAll('[data-beat]');
    scrub(mobile, 3, function (n) {
      mobile.setAttribute('data-mbeat', String(n));
      points.forEach(function (p) { p.setAttribute('aria-pressed', String(Number(p.getAttribute('data-beat')) === n)); });
    });
    points.forEach(function (p) {
      p.addEventListener('click', function () { jump(mobile, Number(p.getAttribute('data-beat'))); });
    });
  }

  var handoff = document.getElementById('handoff');
  if (handoff) scrub(handoff, 4, function (n) { handoff.setAttribute('data-hbeat', String(n)); });

  var dispatch = document.getElementById('dispatch');
  if (dispatch) scrub(dispatch, 4, function (n) { dispatch.setAttribute('data-pbeat', String(n)); });

  var lookTabs = document.getElementById('lookTabs');
  if (lookTabs) {
    var lookFrame = document.getElementById('lookFrame');
    var lookNow = 'broadsheet';
    var lt = function (k) { return window.ROVE_I18N.t(k); };
    var paintLook = function () {
      var btn = lookTabs.querySelector('[data-look="' + lookNow + '"]');
      var bundled = /^Bundled|^自带/.test(lt('looks.c.' + lookNow));
      [].forEach.call(lookTabs.children, function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      lookFrame.classList.toggle('is-wide', btn.hasAttribute('data-wide'));
      document.getElementById('lookAfter').src = '/assets/look-' + lookNow + '.webp';
      document.getElementById('lookName').textContent = lt('looks.n.' + lookNow);
      lookTabs.setAttribute('aria-label', lt('looks.tabs'));
      document.getElementById('lookRange').setAttribute('aria-label', lt('looks.range'));
      document.getElementById('lookCap').textContent = lt('looks.c.' + lookNow);
      document.getElementById('lookCmd').textContent = bundled ? 'rove theme add https://rove.run/themes/' + lookNow + '.package.json --use' : '';
    };
    lookTabs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-look]');
      if (!b) return;
      lookNow = b.getAttribute('data-look');
      paintLook();
    });
    document.getElementById('lookRange').addEventListener('input', function (e) { lookFrame.style.setProperty('--x', e.target.value + '%'); });
    document.addEventListener('rove:language', paintLook);
    paintLook();
  }

  measure();
})();
