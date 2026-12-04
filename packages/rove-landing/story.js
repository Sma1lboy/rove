(function () {
  'use strict';

  var frame = document.getElementById('distFrame');
  var stage = document.getElementById('distStage');
  var hubTag = document.getElementById('distHubTag');
  if (stage) {
    var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var DURATIONS = [950, 1950, 1150, 1950, 1150, 2050, 1300, 2200];
    var phase = still ? 8 : 1;
    var visible = false;
    var timer = 0;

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
      paintCopy();
      clearTimeout(timer);
      if (still || !visible) return;
      timer = setTimeout(function () { setPhase((phase % 8) + 1); }, DURATIONS[n - 1] || 1500);
    }

    document.addEventListener('rove:language', paintCopy);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        var nowVisible = entries[0].isIntersecting;
        if (nowVisible && !visible) {
          visible = true;
          if (frame) frame.classList.add('is-seen');
          setPhase(still ? 8 : 1);
        } else if (!nowVisible && visible) {
          visible = false;
          clearTimeout(timer);
        }
      }, { threshold: 0.22 }).observe(stage);
    } else {
      visible = true;
      if (frame) frame.classList.add('is-seen');
      setPhase(still ? 8 : 1);
    }

    paintCopy();
  }

  var phone = document.getElementById('phoneFront');
  if (phone) {
    var mStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var mBeat = mStill ? 3 : 1;
    var mTimer = 0;
    var mVisible = false;
    var chips = [].slice.call(phone.querySelectorAll('.ai-chip'));
    var userMsg = document.getElementById('phoneUserMsg');
    var botReply = document.getElementById('phoneBotReply');

    function mt(k) {
      return window.ROVE_I18N && window.ROVE_I18N.t ? window.ROVE_I18N.t(k) : '';
    }

    var activeChip = 'dark';
    function paintChipCopy() {
      if (userMsg) userMsg.textContent = mt('mobile.u.' + activeChip);
      if (botReply) botReply.textContent = mt('mobile.r.' + activeChip);
      chips.forEach(function (c) {
        c.classList.toggle('is-active', c.getAttribute('data-chip') === activeChip);
      });
    }

    function setMBeat(n) {
      mBeat = n;
      phone.setAttribute('data-mbeat', String(n));
      clearTimeout(mTimer);
      if (mStill || !mVisible) return;
      var wait = n === 1 ? 1800 : n === 2 ? 1500 : 3400;
      mTimer = setTimeout(function () { setMBeat((mBeat % 3) + 1); }, wait);
    }

    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        activeChip = c.getAttribute('data-chip') || 'dark';
        paintChipCopy();
        setMBeat(2);
        clearTimeout(mTimer);
        if (!mStill) {
          mTimer = setTimeout(function () { setMBeat(3); }, 600);
        } else {
          phone.setAttribute('data-mbeat', '3');
        }
      });
    });

    document.addEventListener('rove:language', paintChipCopy);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        var nowVisible = entries[0].isIntersecting;
        if (nowVisible && !mVisible) {
          mVisible = true;
          setMBeat(mStill ? 3 : 1);
        } else if (!nowVisible && mVisible) {
          mVisible = false;
          clearTimeout(mTimer);
        }
      }, { threshold: 0.25 }).observe(phone);
    } else {
      mVisible = true;
      setMBeat(mBeat);
    }

    paintChipCopy();
  }
})();
