#!/bin/sh
set -eu
check="bun --conditions=browser packages/rove-harness/e2e/git-install/check.ts"

if [ "$WHO" = root ]; then
  EXPECT_HOW=install exec $check
fi

if command -v apt-get >/dev/null; then
  apt-get update -qq && apt-get install -y -qq sudo >/dev/null 2>&1
else
  command -v sudo >/dev/null || dnf install -y -q sudo
fi
useradd -m -u 1001 -s /bin/bash person
echo "person:typed-by-hand" | chpasswd
case "$WHO" in
  *without*) rule="NOPASSWD: ALL" how=install ;;
  *) rule="ALL" how=terminal ;;
esac
echo "person ALL=(ALL) $rule" >/etc/sudoers.d/person
exec su person -c "cd /rove && HOME=/home/person EXPECT_HOW=$how TYPE_PASSWORD=typed-by-hand $check"
