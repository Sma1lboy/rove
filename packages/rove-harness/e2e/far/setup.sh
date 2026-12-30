#!/bin/bash
set -e
bin=$(dirname "$(command -v bun)")
code=$(cd "$(dirname "$0")/../../../.." && pwd)
sudo mkdir -p /srv/hub/tmp /srv/ctl /srv/farbin /srv/hubbin
sudo chown -R "$(id -u)" /srv/hub /srv/ctl /srv/farbin /srv/hubbin
sudo chmod 1777 /srv/hub/tmp
printf "127.0.0.1 deck hubmac\n10.77.0.5 nas.local\n" | sudo tee -a /etc/hosts >/dev/null
sudo hostname deck
sudo cp "$(command -v nsenter)" /srv/nsx
sudo setcap cap_sys_admin,cap_sys_chroot,cap_sys_ptrace+ep /srv/nsx
sudo ip netns add farnet
sudo ip netns exec farnet ip link set lo up
sudo ip netns exec farnet ip addr add 10.77.0.5/24 dev lo
sudo unshare -m -u bash -c 'mount --bind /srv/hub/tmp /tmp; hostname hubmac; echo $$ > /srv/ctl/hubpid; exec sleep infinity' </dev/null >/dev/null 2>&1 &
cat > /srv/farbin/carry.mjs <<'JS'
import { connect } from "node:net"
const [, host, port] = /^\[?([^\]]+)\]?:(\d+)$/.exec(process.argv[2])
const to = connect(Number(port), host)
to.on("error", () => {
  process.stderr.write("Stdio forwarding request failed: Session open refused by peer\n")
  process.exit(255)
})
to.on("close", () => process.exit(0))
process.stdin.pipe(to).pipe(process.stdout)
JS
cat > /srv/farbin/rove <<SH
#!/bin/bash
exec $bin/bun --conditions=browser $code/packages/rove/src/cli/rove.ts "\$@"
SH
cp /srv/farbin/rove /srv/hubbin/rove
cat > /srv/hubbin/ssh <<SH
#!/bin/bash
to=
while [[ \$1 == -* ]]; do
  case \$1 in
    -O) exit 0 ;;
    -G) exit 1 ;;
    --) shift; break ;;
    -W) to=\$2; shift 2 ;;
    -[opiSlFJLRE]) shift 2 ;;
    *) shift ;;
  esac
done
shift
echo "\$\$ \$*" >> /srv/ctl/ssh.log
if [ -e /srv/ctl/down ]; then echo "ssh: connect to host deck port 22: Connection refused" >&2; exit 255; fi
if [ -n "\$to" ]; then exec /srv/nsx --net=/run/netns/farnet $bin/bun /srv/farbin/carry.mjs "\$to"; fi
home=\$(cat /srv/ctl/home)
exec /srv/nsx --mount=/proc/1/ns/mnt --uts=/proc/1/ns/uts env -i -C "\$home" HOME="\$home" USER=user SHELL=/bin/bash LANG=en_US.UTF-8 PATH=/srv/farbin:$bin:/usr/local/bin:/usr/bin:/bin bash -c "\$*"
SH
chmod +x /srv/farbin/rove /srv/hubbin/rove /srv/hubbin/ssh
for _ in $(seq 50); do [ -s /srv/ctl/hubpid ] && break; sleep 0.1; done
