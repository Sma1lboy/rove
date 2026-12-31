export PATH=$HOME/.bun/bin:$PATH
mkdir -p ~/Documents/lin-noodles ~/Documents/plain-site; cd ~/Documents/lin-noodles
printf '<!doctype html><meta charset=utf-8><title>林记面馆</title><h1>林记面馆</h1><p>营业时间：周一至周五 11:00–20:00</p>\n' > index.html; cp index.html ~/Documents/plain-site/
git init -q -b main . 2>&1 | head -2; git add -A; git -c user.email=lin@example.com -c user.name=Lin commit -qm "menu page" 2>&1 | head -2; git log --oneline | head -1
cat > /tmp/b.mjs <<'S'
const { c, T, clickRe } = await import(process.env.K + "/more.mjs")
await c.connect(); await c.scale(2)
await clickRe("/^新建会话$/"); await c.sleep(1500)
await clickRe("/^选择文件夹$/"); await c.sleep(1200); await c.shot("01-folder-menu"); console.log("MENU: " + (await T(500, /^.*?设置 /)))
console.log("BTN: " + (await c.buttons()).replace(/^.*?设置 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
