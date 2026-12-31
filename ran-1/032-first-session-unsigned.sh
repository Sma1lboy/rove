export PATH=$HOME/.bun/bin:$PATH
cat > /tmp/b.mjs <<'S'
const { c, T, clickRe } = await import(process.env.K + "/more.mjs")
await c.connect(); await c.scale(2)
if (!(await c.where("搜索工作区，或输入路径", "input"))) { await clickRe("/^选择文件夹$/"); await c.sleep(1000) }
await c.click("搜索工作区，或输入路径", "input"); await c.type("~/Documents/lin-noodles"); await c.sleep(1200); await c.shot("01-typed-path"); console.log("OPTS: " + (await T(400, /^.*?Claude /)))
await c.key("Enter", "Enter", 13); await c.sleep(1500); await c.shot("02-folder-chosen"); console.log("CHOSEN: " + (await T(400, /^.*?设置 /)))
await c.click("描述一个任务，或提个问题", "textarea,[contenteditable]"); await c.type("把营业时间改成每天 10:30–21:00"); await c.sleep(500); await c.shot("03-typed-job")
await clickRe("/^开始会话$/"); for (const [n, ms] of [[1,2500],[2,4000],[3,6000]]) { await c.sleep(ms); await c.shot("04-started-" + n) }
console.log("STARTED: " + (await T(900, /^.*?模组 /)))
console.log("BTN: " + (await c.buttons()).replace(/^.*?模组 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
rove api list --fields id,title,status,branch,worktreePath 2>&1 | head -c 900
