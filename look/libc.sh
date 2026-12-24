D=/usr/lib/x86_64-linux-gnu
. /etc/os-release; echo "$PRETTY_NAME"; uname -r; dpkg-query -W libc6 libegl-mesa0 libgallium libglvnd0 libegl1 2>/dev/null
for n in libc.so.6 libGLdispatch.so.0 libEGL.so.1 libEGL_mesa.so.0 libGLESv2.so.2 libgallium-*.so; do
  f=$(ls $D/$n | head -1); id=$(readelf -n "$f" | awk '/Build ID/{print $3}'); echo "$f $id"
  p=$(DEBUGINFOD_URLS=https://debuginfod.ubuntu.com timeout 90 debuginfod-find debuginfo "$id") && sudo mkdir -p /usr/lib/debug/.build-id/${id:0:2} && sudo cp "$p" /usr/lib/debug/.build-id/${id:0:2}/${id:2}.debug && echo "  symbols ok" || echo "  no symbols"
done
L=$D/libc.so.6
g() { gdb -batch -nx -ex "set debuginfod enabled off" "$@" "$L" 2>&1 | grep -v "^warning"; }
echo "== same libc as the walks? 0xb93d7 should be cmp 0x10(%rdx),%rdi"; g -ex 'x/2i 0xb93d7'
for a in 0xabdc1 0xabdbc 0xabf2b 0x13f65c 0xa8e92 0x4a53f 0xba904; do g -ex "info symbol $a"; done
echo "== around abdc1"; g -ex 'disassemble /s 0xabd90,0xabde8' | cut -c1-150
echo "== the function that holds a8e92"; g -ex 'disassemble 0xa8e92' | cut -c1-150
echo "== who registers a thread key"
for f in $D/libgallium-*.so $D/libEGL_mesa.so.0 $D/libEGL.so.1 $D/libGLdispatch.so.0 $D/libGLESv2.so.2 $D/libglib-2.0.so.0 $D/libLLVM.so.22.1 ~/.cache/ms-playwright/webkit-*/minibrowser-wpe/lib/libWPEWebKit-2.0.so.1; do echo "$(basename $f): $(nm -D --undefined-only $f | grep -oE '(pthread_key_create|tss_create|__cxa_thread_atexit[_impl]*)' | tr '\n' ' ')"; done
exit 0
