#!/usr/bin/env bash
set -uo pipefail

TRIES=3
browsers=(chromium ${WEBKIT:-})
packages=(fonts-noto-cjk ffmpeg elfutils ${X:-})

system() {
  sudo timeout -k 10 240 env "PATH=$PATH" DEBIAN_FRONTEND=noninteractive bash -ec '
    dpkg --configure -a
    apt-get update -qq
    apt-get install -y -qq "${@:2:$1}" > /dev/null
    shift $(($1 + 1))
    bunx playwright install-deps "$@"
  ' _ "${#packages[@]}" "${packages[@]}" "${browsers[@]}"
}

download() {
  timeout -k 10 120 bunx playwright install "${browsers[@]}"
}

for try in $(seq "$TRIES"); do
  what="the system packages"
  if system; then
    what="the browsers"
    download && exit 0
  fi
  echo "::warning::Installing $what failed or took too long (try $try of $TRIES)."
  sudo sed -i '/azure/d' /etc/apt/apt-mirrors.txt || true
done

said="Installing the browsers for the walks failed $TRIES times, last at $what. No walk ran on this machine; this says nothing about the product."
echo "::error::$said"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$said" >> "$GITHUB_STEP_SUMMARY"
exit 1
