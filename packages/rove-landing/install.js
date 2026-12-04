(function () {
  var select = document.getElementById('installOs');
  var button = document.getElementById('copyBtn');
  if (!select || !button) return;
  var hint = document.getElementById('copyLabel');
  var timer;
  var revision = 0;
  var copy = {
    en: {
      label: 'Install on', hint: 'click to copy', done: '✓ copied', failed: 'Copy manually',
      posix: 'macOS / Linux: use a POSIX shell. Requires git and a signed-in agent CLI, such as Claude Code. The installer sets up Bun if needed.',
      windows: 'Native Windows: install Node.js and Git for Windows including Git Bash, then restart your terminal. Run this npm command in PowerShell. Install and sign in to an agent CLI separately; Rove offers to set up Bun on first launch.',
      wsl: 'WSL: run this inside your Linux distribution. Install git and your agent CLI and sign in inside WSL too. Native Windows tools and login state do not replace these Linux prerequisites.',
    },
    zh: {
      label: '安装环境', hint: '点击复制', done: '✓ 已复制', failed: '请手动复制',
      posix: 'macOS / Linux：使用 POSIX shell。需要 git 和一个已登录的 agent CLI（比如 Claude Code）；安装脚本会在需要时配置 Bun。',
      windows: '原生 Windows：先安装 Node.js 和 Git for Windows（含 Git Bash），再重启终端。在 PowerShell 中运行下面的 npm 命令。另行安装并登录 agent CLI；首次启动 Rove 时可安装 Bun。',
      wsl: 'WSL：在 Linux 发行版内执行。git、agent CLI 和登录也须在 WSL 内准备；Windows 原生工具与登录状态不能代替这些 Linux 依赖。',
    },
  };
  function words() { return document.documentElement.lang === 'zh-CN' ? copy.zh : copy.en; }
  var segs = [];
  function render() {
    revision++;
    clearTimeout(timer);
    var command = select.value === 'windows' ? 'npm install -g @sma1lboy/rove' : 'curl -fsSL https://rove.run/install.sh | sh';
    button.setAttribute('data-cmd', command);
    button.setAttribute('aria-label', words().hint + ': ' + command);
    button.querySelector('.cmd').textContent = command;
    document.getElementById('installHelp').textContent = words()[select.value];
    document.getElementById('installOsLabel').textContent = words().label;
    hint.textContent = words().hint;
    button.classList.remove('is-copied');
    segs.forEach(function (seg) { seg.setAttribute('aria-pressed', String(seg.getAttribute('data-os') === select.value)); });
  }
  segs = document.querySelectorAll ? Array.prototype.slice.call(document.querySelectorAll('[data-os]')) : [];
  segs.forEach(function (seg) {
    seg.addEventListener('click', function () { select.value = seg.getAttribute('data-os'); render(); });
  });
  select.addEventListener('change', render);
  document.addEventListener('rove:language', render);
  button.addEventListener('click', async function () {
    var current = ++revision;
    clearTimeout(timer);
    button.classList.remove('is-copied');
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(button.getAttribute('data-cmd'));
      if (current !== revision) return;
      hint.textContent = words().done;
      button.classList.add('is-copied');
    } catch (error) {
      if (current !== revision) return;
      hint.textContent = words().failed;
    }
    timer = setTimeout(function () {
      hint.textContent = words().hint;
      button.classList.remove('is-copied');
    }, 2200);
  });
  if (/Windows/i.test(navigator.userAgent || '')) select.value = 'windows';
  render();
})();
(function () {
  var desk = document.getElementById('desk');
  if (!desk) return;
  var copy = {
    en: { mac: 'Download the desktop app for macOS', windows: 'Download the desktop app for Windows', linux: 'Download the desktop app for Linux', android: 'Download the Android app', other: 'CLI & other platforms' },
    zh: { mac: '下载 macOS 桌面版', windows: '下载 Windows 桌面版', linux: '下载 Linux 桌面版', android: '下载 Android app', other: '命令行与其他平台' },
  };
  var REL = 'https://github.com/Sma1lboy/rove/releases/download/';
  var FILE = { mac: 'desktop/Rove-mac-arm64.dmg', windows: 'desktop/Rove-win-x64.exe', linux: 'desktop/Rove-linux-x86_64.AppImage', android: 'android/Rove-android.apk' };
  var ua = navigator.userAgent || '';
  var kind = /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? null
    : /Windows/i.test(ua) ? 'windows' : /Linux|X11/i.test(ua) ? 'linux' : 'mac';
  if (!kind) { desk.hidden = true; return; }
  var link = document.getElementById('deskDl');
  link.href = REL + FILE[kind];
  if (kind === 'mac' && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(['architecture']).then(function (v) {
      if (v.architecture === 'x86') link.href = REL + 'desktop/Rove-mac-x64.dmg';
    }, function () {});
  }
  function render() {
    var w = document.documentElement.lang === 'zh-CN' ? copy.zh : copy.en;
    document.getElementById('deskLabel').textContent = w[kind];
    document.getElementById('deskOther').textContent = w.other;
  }
  document.addEventListener('rove:language', render);
  render();
})();
