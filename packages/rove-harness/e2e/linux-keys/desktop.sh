#!/usr/bin/env bash
set -euo pipefail

[ "${GITHUB_ACTIONS:-}" = true ] || { echo "this walk adds a keyboard to the machine: GitHub's Linux only" >&2; exit 1; }
if [ -z "${LINUX_KEYS_BUS:-}" ]; then
  HOME=$(mktemp -d); export HOME XDG_CONFIG_HOME="$HOME/.config" LINUX_KEYS_BUS=1
  exec dbus-run-session -- bash "$0" "$@"
fi
XDG_RUNTIME_DIR=$(mktemp -d); export XDG_RUNTIME_DIR
sudo modprobe uinput
sudo seatd -g "$(id -gn)" > /dev/null 2>&1 &
sleep 1
printf 'output HEADLESS-1 resolution 1400x900\nxwayland disable\n' > "$XDG_RUNTIME_DIR/sway.conf"
LIBSEAT_BACKEND=seatd WLR_BACKENDS=headless,libinput WLR_RENDERER=pixman sway -c "$XDG_RUNTIME_DIR/sway.conf" &
for _ in $(seq 50); do ls "$XDG_RUNTIME_DIR"/wayland-? > /dev/null 2>&1 && break; sleep 0.2; done
WAYLAND_DISPLAY=$(basename "$(ls "$XDG_RUNTIME_DIR"/wayland-?)"); export WAYLAND_DISPLAY
unset DISPLAY
mkdir -p "$XDG_CONFIG_HOME/fcitx5"
printf '[Groups/0]\nName=Default\nDefault Layout=us\nDefaultIM=pinyin\n\n[Groups/0/Items/0]\nName=keyboard-us\n\n[Groups/0/Items/1]\nName=pinyin\n\n[GroupOrder]\n0=Default\n' > "$XDG_CONFIG_HOME/fcitx5/profile"
fcitx5 -d > /dev/null 2>&1
running() { dbus-send --session --print-reply --dest=org.freedesktop.DBus / org.freedesktop.DBus.NameHasOwner string:org.fcitx.Fcitx5 | grep -q true; }
for _ in $(seq 50); do running && break; sleep 0.2; done
exec "$@"
