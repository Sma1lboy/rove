exec(open("common.py").read())
r=lambda n:int(gdb.selected_frame().read_register(n))&M
pc=r("rip"); lib=gdb.solib_name(pc)
print("CRASH",lib.split("/")[-1] if lib else "NOT IN ANY LIBRARY",hex(pc),"sp",hex(r("rsp")),"rbp",hex(r("rbp")))
print("\n".join(l[:170] for l in ex("bt 12").split("\n")))
if not lib:
    print(ex("info registers")[:1700])
    m=[l for l in ex("info proc mappings").split("\n") if re.match(r"\s*0x",l)]
    for l in m:
        a=[int(x,16) for x in re.findall(r"0x[0-9a-f]+",l)[:2]]
        if a[0]<=pc<a[1]: print("mapping",l)
    print("bytes at pc",ex("x/6gx %#x"%pc)); print("rdi",ex("x/12gx $rdi"))
    sp=r("rsp")
    for i in range(40):
        v=word(sp+8*i)
        if v is None: break
        if gdb.solib_name(v): print("  sp+%#x %#x %s"%(8*i,v,sym(v)))
    keys(); t=table(); k=r("r12"); d,e=divmod(k-8-t,16)
    print("R12 is key",d if e==0 and 0<=d<1024 else "none: %#x"%k)
    o=r("rdi"); w=[word(o+8*i) for i in range(8)]
    print("RDI words",[hex(x) if x is not None else None for x in w],"target is word",[i for i,x in enumerate(w) if x==pc])
    f=word(t+8)
    if f: print("KEY 0 function"); print(ex("x/70i %#x"%f))
    top=word(sp)
    if top: print("return address",hex(top),"libc+",hex(top-C)); print(ex("x/6i %#x"%(top-5)))
    print("ALL THREADS"); print("\n".join(l[:150] for l in ex("thread apply all bt 9").split("\n"))[:9000])
