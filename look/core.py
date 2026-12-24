exec(open("common.py").read())
r=lambda n:int(gdb.selected_frame().read_register(n))&(2**64-1)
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
        try: v=int(gdb.parse_and_eval("*(unsigned long*)%#x"%(sp+8*i)))
        except gdb.error: break
        if gdb.solib_name(v): print("  sp+%#x %#x %s"%(8*i,v,sym(v)))
    top=int(gdb.parse_and_eval("*(unsigned long*)%#x"%sp)); print(ex("x/14i %#x"%(top-40))); keys()
