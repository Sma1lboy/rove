set -x
K=/private/var/keep
sudo mkdir -p $K; sudo chown "$USER" $K; mkdir -p $K/bin $K/out $K/tools
cp tools/* $K/tools/
sw_vers; whoami; id; xcode-select -p; which -a node bun npm git claude rove brew python3
system_profiler SPDisplaysDataType | sed -n 1,30p
cp "$(command -v node)" $K/bin/node
sudo cp -Rc "$(xcode-select -p)" $K/dev 2>/dev/null || true
swiftc -O tools/click.swift -o $K/bin/click
swiftc -O tools/rec.swift -o $K/bin/rec || true
ls -la /Applications | head -40; ls -la ~ ; ls /etc/paths.d /usr/local/bin /opt/homebrew/bin | head -80
du -sh $K/dev; ls $K/dev/usr/bin/git && $K/dev/usr/bin/git --version
sudo sqlite3 "/Library/Application Support/com.apple.TCC/TCC.db" "select service,client,auth_value from access" | head -40
