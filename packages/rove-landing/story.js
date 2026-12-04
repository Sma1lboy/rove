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
  if (mobile) scrub(mobile, 3, function (n) { mobile.setAttribute('data-mbeat', String(n)); });

  var handoff = document.getElementById('handoff');
  if (handoff) scrub(handoff, 4, function (n) { handoff.setAttribute('data-hbeat', String(n)); });

  var dispatch = document.getElementById('dispatch');
  if (dispatch) scrub(dispatch, 4, function (n) { dispatch.setAttribute('data-pbeat', String(n)); });

  var inbox = document.getElementById('inbox');
  if (inbox) scrub(inbox, 4, function (n) { inbox.setAttribute('data-ibeat', String(n)); });

  var mods = document.getElementById('mods');
  if (mods) scrub(mods, 4, function (n) { mods.setAttribute('data-xbeat', String(n)); });

  measure();
})();
