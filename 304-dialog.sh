export PATH=$HOME/.bun/bin:$PATH
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
const { T } = await import("$K/more.mjs")
console.log(await c.connect()); await c.sleep(800)
await c.shot("d1")
console.log("DIALOG " + await c.ev(\`[...document.querySelectorAll("dialog[open], [role=dialog]")].map(e => e.innerText.replace(/\\\\s+/g, " ").slice(0, 700)).join(" ## ")\`))
console.log("BTN " + await c.buttons())
console.log("ROWS " + await c.ev(\`[...document.querySelectorAll("[data-check]")].map(e => (e.dataset.ok === "true" ? "✓" : "✕") + e.innerText.replace(/\\\\s+/g, " ")).join(" | ")\`))
process.exit(0)
S
$K/bin/node /tmp/a.mjs 2>&1 | cut -c1-2600
sips -s format jpeg -s formatOptions 70 $O/d1.png --out $O/d1.jpg >/dev/null 2>&1; rm -f $O/d1.png; ls -la $O | tail -2
ls /private/var/keep/out/takes/g7/ 2>&1 | tr '\n' ' '; ls /private/var/keep/out/takes/g7/05 | wc -l
which claude; ls ~/.local/bin 2>&1 | head -3; ls /Library/Developer/CommandLineTools 2>&1 | head -2
pgrep -lf "setup.ts|screencapture|Install Command Line" | cut -c1-120
