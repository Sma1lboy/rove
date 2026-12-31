export PATH=$HOME/.bun/bin:$PATH
cat > /tmp/b.mjs <<'S'
const { c, T, clickRe } = await import(process.env.K + "/more.mjs")
await c.connect(); await c.scale(2)
await c.shot("01-two-minutes-later"); console.log("NOW: " + (await T(600, /^.*?设置 /)))
console.log("TABS: " + await c.ev(`[...document.querySelectorAll("[role=tab]")].map(t=>t.innerText.trim()).join(" | ")`))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
ID=$(rove api list --fields id,title 2>/dev/null | grep -oE '"id":"01[A-Z0-9]{24}","title":"把营业' | grep -oE '01[A-Z0-9]{24}'); rove api get-task --task-id $ID 2>&1 | grep -oE '"(running|status|activity|state|attention)":[^,]{0,60}' | head -8
rove api read-output --task-id $ID --final 2>&1 | head -c 500; echo; rove api context --text 2>&1 | head -20
