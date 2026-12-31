export PATH=$HOME/.bun/bin:$PATH
date -u +%T; osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to get {value of every static text of window 1, name of every button of window 1}' 2>&1 | cut -c1-200; xcode-select -p 2>&1 | head -1; /usr/bin/git --version 2>&1 | head -1
cat > /tmp/b.mjs <<'S'
const { c, T, clickRe } = await import(process.env.K + "/more.mjs")
await c.connect(); await c.scale(2)
await c.shot("00-dialog")
await clickRe("/^添加$/"); 
for (const [n, ms] of [[1,2000],[2,4000],[3,6000],[4,8000]]) { await c.sleep(ms); await c.shot("01-after-add-" + n); }
console.log("AFTER: " + (await T(1400, /^.*?模组/)))
console.log("BTN: " + (await c.buttons()).replace(/^.*?模组 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
rove bot list 2>&1 | head -5; ls ~/.rove/bots 2>&1 | head
