import sys
p=sys.argv[1]+"/packages/rove-bridge/src/feeds/transcript-feed.ts"
s=open(p).read()
if "ROVE_FEED_TRACE" in s: sys.exit()
def sub(a,b):
    global s
    assert s.count(a)==1,a
    s=s.replace(a,b)
sub('const DEFAULT_DEBOUNCE_MS','const feedLog = (id: string, what: string) => { const to = process.env.ROVE_FEED_TRACE; if (to) require("node:fs").appendFileSync(to, `${Date.now()} ${id} ${what}\\n`) }\nconst DEFAULT_DEBOUNCE_MS')
sub('      if (!this.targets.has(target.key)) return\n      if (!nextPath ||','      feedLog(target.taskId, `watch path ${nextPath}, was ${target.watchedPath}, target ${this.targets.has(target.key)}, there ${!!nextPath && require("node:fs").existsSync(nextPath)}`)\n      if (!this.targets.has(target.key)) return\n      if (!nextPath ||')
sub('this.watchFile(nextPath, () => this.schedule(target))','this.watchFile(nextPath, () => { feedLog(target.taskId, "file changed"); this.schedule(target) })')
sub('    } catch {\n    } finally {','    } catch (err) { feedLog(target.taskId, `watch failed ${err}`)\n    } finally {')
sub('    const key = targetKey(opts.taskId, opts.tab)\n','    const key = targetKey(opts.taskId, opts.tab)\n    feedLog(opts.taskId, `subscribe ${opts.tab} cursor ${!!opts.cursor} known ${this.targets.has(key)}`)\n')
sub('      if (!current) return\n      current','      feedLog(opts.taskId, "unsubscribe")\n      if (!current) return\n      current')
sub('      if (target.taskId === taskId) this','      if (target.taskId === taskId) feedLog(taskId, "poke")\n      if (target.taskId === taskId) this')
open(p,"w").write(s)
