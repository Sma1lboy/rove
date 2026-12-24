import gdb,re,struct
M=2**64-1
def ex(c):
    try: return gdb.execute(c,to_string=True).strip()
    except gdb.error as e: return "("+str(e).split("\n")[0][:90]+")"
def word(a):
    try: return struct.unpack("<Q",bytes(gdb.selected_inferior().read_memory(a,8)))[0]
    except gdb.error: return None
libs=[]
for l in ex("info sharedlibrary").split("\n"):
    m=re.match(r"(0x\w+)\s+(0x\w+).*?(/\S+)$",l)
    if m: libs.append((int(m[1],16),int(m[2],16),m[3]))
def sym(a):
    if a is None: return "unreadable"
    s=ex("info symbol %#x"%a); o=gdb.solib_name(a)
    if s.startswith("No symbol"): s=""
    return (s+" ["+o.split("/")[-1]+"]") if o else (s or "NOT IN ANY LIBRARY")
C=None
for l in ex("info proc mappings").split("\n"):
    m=re.match(r"\s*(0x\w+)\s+0x\w+\s+0x\w+\s+(0x\w+).*libc\.so\.6",l)
    if m and int(m[2],16)==0: C=int(m[1],16); break
if C is None:
    t=[a for a,b,n in libs if n.endswith("/libc.so.6")]
    C=t[0]&~0xfff if t else 0
    while C and (word(C) or 0)&0xffffffff!=0x464c457f: C-=0x1000
F=C+0xa8de0
code=ex("x/110i %#x"%F).split("\n")
def table():
    try: return int(gdb.parse_and_eval("(long)&__pthread_keys"))&M
    except gdb.error: pass
    for l in code:
        m=re.search(r"lea\s+.*\(%rip\).*#\s*(0x\w+)",l)
        if m: return int(m[1],16)-8
def keys():
    t=table(); print("libc at %#x, key table at %s"%(C,hex(t) if t else None))
    for i in range(128):
        q,d=word(t+16*i),word(t+16*i+8)
        if q or d: print("KEY %d seq %s %s -> %s"%(i,q,"in use" if q and q&1 else "deleted",sym(d) if d else "no function"))
