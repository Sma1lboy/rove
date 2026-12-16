(function () {
  'use strict';

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function write(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopy(text) ? Promise.resolve() : Promise.reject();
      });
    }
    return legacyCopy(text) ? Promise.resolve() : Promise.reject();
  }

  function words() {
    return document.documentElement.lang === 'zh-CN'
      ? { done: '已复制', failed: '请手动复制' }
      : { done: 'Copied', failed: 'Copy manually' };
  }

  var timers = new WeakMap();
  var originals = new WeakMap();

  function flash(btn, text, done) {
    var hint = btn.querySelector('[data-hint]');
    if (hint && !timers.has(btn)) originals.set(btn, hint.textContent);
    if (hint) hint.textContent = text;
    btn.classList.toggle('is-copied', done);
    clearTimeout(timers.get(btn));
    timers.set(btn, setTimeout(function () {
      timers.delete(btn);
      btn.classList.remove('is-copied');
      if (hint) hint.textContent = originals.get(btn);
    }, 2200));
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-cmd]:not([data-install-copy])');
    if (!btn || btn.disabled) return;
    write(btn.getAttribute('data-cmd')).then(function () {
      flash(btn, words().done, true);
    }).catch(function () {
      window.getSelection().selectAllChildren(btn.querySelector('.cmd') || btn);
      flash(btn, words().failed, false);
    });
  });
})();
