exec(open("common.py").read())
base=int(re.search(r"0x[0-9a-f]+",ex("info address __nptl_deallocate_tsd") )[0],16) if "0x" in ex("info address __nptl_deallocate_tsd") else 0
d=ex("disassemble 0x%x"%base) if base else ""
print("deallocate at %#x"%base); keys()
calls=[(int(m[1],16),m[2]) for m in re.finditer(r"0x([0-9a-f]+) <[^>]*>:\s+call\s+\*(%\w+|\S+)",d)]
print("calls through a pointer:",[(hex(a),o) for a,o in calls])
class B(gdb.Breakpoint):
    def __init__(s,a,op): super().__init__("*%#x"%a); s.op=op
    def stop(s):
        f=gdb.selected_frame(); r=s.op.lstrip("%")
        t=int(f.read_register(r))&(2**64-1) if r.isalnum() else 0
        print("EXIT %-16s sp %#x -> %s"%(gdb.selected_thread().name,int(f.read_register("rsp")),sym(t))); return False
for a,o in calls: B(a,o)
ex("handle all nostop noprint pass")
gdb.execute("continue")
