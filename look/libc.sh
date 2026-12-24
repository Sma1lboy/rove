L=/usr/lib/x86_64-linux-gnu/libc.so.6
dpkg-query -W libc6 libc6-dbg
g() { gdb -batch -nx -ex "set debuginfod enabled off" "$@" "$L" 2>&1 | grep -v "^warning"; }
for a in 0xabdc1 0xa8de0 0xa8e92 0x13f65c 0xc0050; do g -ex "info symbol $a"; done
g -ex 'x/75i 0xa8de0' | cut -c1-120
exit 0
