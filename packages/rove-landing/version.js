(function () {
  'use strict';

var liveRev = null;

function paintVersion() {
  var v = liveRev;
  if (!v) return;
  document.querySelectorAll('[data-rev]').forEach(function (el) {
    el.textContent = el.hasAttribute('data-rev-v') ? 'v' + v : v;
  });
  var patch = v.split('.')[2];
  document.querySelectorAll('[data-rev-patch]').forEach(function (el) {
    el.textContent = patch;
  });
}

function stampVersion() {
  if (!document.querySelector('[data-rev]') || !window.fetch) return;
  fetch('https://registry.npmjs.org/@sma1lboy/rove/latest')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var v = d && d.version;
      if (!v || !/^\d+\.\d+\.\d+/.test(v)) return;
      liveRev = v;
      paintVersion();
      document.dispatchEvent(new CustomEvent('rove:version', { detail: v }));
    })
    .catch(function () {});

  var toggle = document.getElementById('langToggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      requestAnimationFrame(function () { requestAnimationFrame(paintVersion); });
    });
  }
}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', stampVersion, { once: true });
  } else {
    stampVersion();
  }
})();
