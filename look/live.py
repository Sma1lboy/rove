exec(open("common.py").read())
calls=[]
for l in code:
    m=re.search(r"(0x[0-9a-f]+)\S*.*:\s+call\s+\*(\S+)",l)
    if m: calls.append((int(m[1],16),m[2]))
    if int(re.search(r"0x[0-9a-f]+",l)[0],16)>F+0x120: break
print("CALLS",[(hex(a-C),o) for a,o in calls])
class B(gdb.Breakpoint):
    def __init__(s,a,op): super().__init__("*%#x"%a,internal=True); s.op=op
    def stop(s):
        try:
            f=gdb.selected_frame(); r=lambda n:int(f.read_register(n))&M
            m=re.match(r"(-?0x\w+)?\(%(\w+)\)",s.op)
            t=word(r(m[2])+int(m[1] or "0",16)) if m else r(s.op.lstrip("%"))
            print("EXIT %s sp-after-call %03x -> %s | arg words: %s"%(gdb.selected_thread().name,(r("rsp")-8)&0xfff,sym(t)," , ".join(sym(word(r("rdi")+8*i)) for i in range(4))))
        except Exception as e: print("EXIT error",e)
        return False
for a,o in calls: B(a,o)
ex("handle all nostop noprint pass")
gdb.execute("continue")
