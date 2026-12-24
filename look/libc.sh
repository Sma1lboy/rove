L=/usr/lib/x86_64-linux-gnu/libc.so.6
readelf -n $L | grep -i "build id"; sha256sum $L
dpkg-query -W -f '${Package} ${Version} ${Architecture}\n' libc6 libc6-dbg; dpkg -s libc6 | grep -iE "^(arch|version|source)"; apt-cache policy libc6 | head -12
grep -rhiE "architecture-variants|amd64v3" /etc/apt /etc/dpkg 2>/dev/null | head; dpkg --print-architecture; dpkg-query -W libglvnd0 libegl1 libgl1 libegl-mesa0
g() { gdb -batch -nx -ex "set debuginfod enabled off" "$@" "$L" 2>&1 | grep -v "^warning"; }
for a in 0xabdc1 0xa8de0 0xa8e92 0x13f65c; do g -ex "info symbol $a"; done
echo "== before 0x13f65c"; objdump -d --start-address=0x13f620 --stop-address=0x13f670 $L | tail -25
echo "== around 0xabdc1"; objdump -d --start-address=0xabd90 --stop-address=0xabdd8 $L | tail -22
exit 0
