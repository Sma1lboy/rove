import gdb,re
def ex(c):
    try: return gdb.execute(c,to_string=True).strip()
    except gdb.error as e: return "("+str(e).split("\n")[0][:90]+")"
def sym(a):
    s=ex("info symbol %#x"%a); o=gdb.solib_name(a)
    return (s if not s.startswith("No symbol") else "no symbol")+(" ["+o.split("/")[-1]+"]" if o else " [NOT IN ANY LIBRARY]")
def keys():
    try: t=gdb.parse_and_eval("__pthread_keys")
    except gdb.error as e: return print("no key table",e)
    for i in range(80):
        q=int(t[i]["seq"]); d=int(t[i]["destr"].cast(gdb.lookup_type("long")))&(2**64-1)
        if q&1 or d: print("  key %d %s %#x %s"%(i,"in use" if q&1 else "DELETED",d,sym(d) if d else "no function"))
