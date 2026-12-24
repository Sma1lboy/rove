import pathlib,sys
t=pathlib.Path(sys.argv[1])/"packages/rove-web/src/transcript"
note='void ((window as unknown as { __pins?: string[] }).__pins ??= []).push(`${Math.round(performance.now())} %s`)'
def put(name,a,b):
    p=t/name; s=p.read_text(); assert s.count(a)==1,(name,a,s.count(a)); p.write_text(s.replace(a,b))
put("transcript-view.tsx","  const pinned = useRef(true)\n",'''  const pinned = useRef(true)
  if (!Object.getOwnPropertyDescriptor(pinned, "current")?.get) {
    let now = true
    Object.defineProperty(pinned, "current", {
      get: () => now,
      set: (next: boolean) => {
        const el = thread.current
        if (next !== now) '''+note%'following ${next} top ${el?.scrollTop} last ${lastTop.current} end ${el && el.scrollHeight - el.clientHeight} box ${el?.clientHeight}'+'''
        now = next
      },
    })
  }
''')
f=(t/"transcript-follow.ts").read_text()
line=next(l for l in f.split("\n") if l.startswith("    if (!shown ||") and "list) return" in l and "onTool" not in l)+"\n"
put("transcript-follow.ts",line,"    if (shown) "+note%'composer of its own: ${over ? "yes" : "no"}'+"\n"+line)
put("transcript-place.ts","    places.set(key, { index:",'    '+note%'place kept, offset ${offset}, top ${el.scrollTop}'+'\n    places.set(key, { index:')
put("transcript-place.ts","  if (place && row) {\n",'  '+note%'place read ${JSON.stringify(place ?? null)}'+'\n  if (place && row) {\n')
put("transcript-follow.ts","    const fit = () => {\n","    const fit = () => {\n      "+note%'fit, following ${pinned.current}, top ${list.scrollTop} end ${list.scrollHeight - list.clientHeight}'+"\n")
