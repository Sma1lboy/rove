#!/usr/bin/env sh
set -eu

# One-step install for Rove, for a machine that has nothing yet.
#
#   curl -fsSL https://rove.run/install.sh | sh
#   curl -fsSL https://rove.run/install.sh | sh -s -- 0.8.136   # pin
#   curl -fsSL https://rove.run/install.sh | sh -s -- --nightly # nightly preview
#   curl -fsSL https://rove.run/install.sh | sh -s -- --next    # every merge to main
#
# Rove's CLI is a Bun program, so this script installs Bun first when the
# machine has none, then installs the package with it. Updating later is
# `rove update` (scripts/update.sh), which reuses whichever package manager
# owns the binary on PATH.
PACKAGE="@sma1lboy/rove"
VERSION="${1:-}"

# Channel shorthands, so `--nightly` can never fall through to a stable install.
case "$VERSION" in
  --nightly) VERSION="nightly" ;;
  --next) VERSION="next" ;;
  --stable | --latest | stable | latest) VERSION="" ;;
  -*) echo "unknown option: $VERSION (expected a version, next, nightly, --next, --nightly or --stable)" >&2; exit 2 ;;
esac

# Oldest Bun Rove runs on. Must match `engines.bun` in packages/rove/package.json
# and MIN_BUN_VERSION in packages/rove/src/cli/bun-runtime.ts — the three are
# held together by test/architecture/bun-version-floor.test.ts.
#
# Checked because nobody else checks it: `bun install` ignores `engines`
# outright, so a machine with an old Bun installs Rove cleanly and then runs a
# build whose terminal tabs are silently dead (Bun's PTY spawn option arrived
# in 1.3.11; older Bun drops it without an error).
MIN_BUN="1.3.11"

if [ -t 1 ]; then
  BOLD='\033[1m'
  ACCENT='\033[38;2;204;120;92m'
  GREEN='\033[32m'
  RED='\033[31m'
  DIM='\033[2m'
  RESET='\033[0m'
else
  BOLD='' ACCENT='' GREEN='' RED='' DIM='' RESET=''
fi

say() { printf '%b\n' "$1"; }
die() { printf '%berror: %b%b\n' "$RED" "$1" "$RESET" >&2; exit 1; }

# `bun --version` reduced to a bare x.y.z (it can carry a `-canary…` tail).
bun_version_of() {
  "$1" --version 2>/dev/null | head -n 1 | tr -d '\r' | sed 's/^v//; s/[^0-9.].*$//'
}

# Prints 1 when $1 is older than $2, else 0. awk because `sort -V` is GNU-only
# and this script has to run on macOS's BSD userland too.
version_older() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    split(a, x, "."); split(b, y, ".")
    for (i = 1; i <= 3; i++) {
      av = x[i] + 0; bv = y[i] + 0
      if (av < bv) { print 1; exit }
      if (av > bv) { print 0; exit }
    }
    print 0
  }'
}

printf '%b\n' \
  "${ACCENT}${BOLD}██████╗  ██████╗ ██╗   ██╗███████╗" \
  "██╔══██╗██╔═══██╗██║   ██║██╔════╝" \
  "██████╔╝██║   ██║██║   ██║█████╗" \
  "██╔══██╗██║   ██║╚██╗ ██╔╝██╔══╝" \
  "██║  ██║╚██████╔╝ ╚████╔╝ ███████╗" \
  "╚═╝  ╚═╝ ╚═════╝   ╚═══╝  ╚══════╝${RESET}" \
  "${DIM}many sessions. one terminal.${RESET}" \
  ""

case "$(uname -s 2>/dev/null || echo unknown)" in
  Linux | Darwin | *BSD) ;;
  MINGW* | MSYS* | CYGWIN*)
    die "this script needs a POSIX shell. On Windows install Bun and Rove with npm:\n  npm install -g bun\n  npm install -g ${PACKAGE}"
    ;;
  *) say "${DIM}unrecognised platform — continuing anyway${RESET}" ;;
esac

command -v git >/dev/null 2>&1 || say "${DIM}note: git is not on PATH — Rove needs it to create task worktrees${RESET}"

# 1. Bun — the runtime Rove itself executes under.
BUN="$(command -v bun 2>/dev/null || true)"
if [ -z "$BUN" ] && [ -x "${BUN_INSTALL:-$HOME/.bun}/bin/bun" ]; then
  BUN="${BUN_INSTALL:-$HOME/.bun}/bin/bun"
fi

if [ -z "$BUN" ]; then
  say "${BOLD}Installing Bun${RESET} ${DIM}(Rove's runtime — https://bun.sh)${RESET}"
  command -v curl >/dev/null 2>&1 || die "curl is required to install Bun"
  command -v unzip >/dev/null 2>&1 || say "${DIM}note: Bun's installer wants unzip; install it if the next step fails${RESET}"
  BUN_SCRIPT="$(curl -fsSL https://bun.sh/install)" && printf '%s\n' "$BUN_SCRIPT" | bash >/dev/null || die "Bun install failed — install it manually from https://bun.sh, then re-run this script"
  BUN="${BUN_INSTALL:-$HOME/.bun}/bin/bun"
  [ -x "$BUN" ] || die "Bun installed but no binary at $BUN"
  say ""
else
  say "${DIM}bun found: ${BUN} ($(bun_version_of "$BUN"))${RESET}"
fi

# 1b. …and new enough. A Bun below MIN_BUN installs Rove without complaint and
# then runs it with dead terminals, so this is the last place to catch it before
# the user hits that. Bun that installed itself is upgraded in place; a Bun
# owned by Homebrew/npm/asdf is left alone — upgrading someone else's package
# manager's package behind their back is not this script's call.
BUN_VERSION="$(bun_version_of "$BUN")"
if [ -n "$BUN_VERSION" ] && [ "$(version_older "$BUN_VERSION" "$MIN_BUN")" = "1" ]; then
  BUN_PREFIX="${BUN_INSTALL:-$HOME/.bun}"
  case "$BUN" in
    "$BUN_PREFIX"/*)
      say "${BOLD}Upgrading Bun${RESET} ${DIM}(${BUN_VERSION} is older than the ${MIN_BUN} Rove needs)${RESET}"
      "$BUN" upgrade >/dev/null 2>&1 || true
      BUN_VERSION="$(bun_version_of "$BUN")"
      [ -n "$BUN_VERSION" ] && [ "$(version_older "$BUN_VERSION" "$MIN_BUN")" = "0" ] ||
        die "bun is still ${BUN_VERSION:-unknown} after \`bun upgrade\` — Rove needs ${MIN_BUN}.\n  Upgrade it by hand, then re-run this script."
      say "${DIM}bun upgraded to ${BUN_VERSION}${RESET}"
      ;;
    *)
      die "bun ${BUN_VERSION} at ${BUN} is too old — Rove needs ${MIN_BUN} or newer.\n\n  Rove's terminals use Bun's PTY API; on an older Bun every terminal and\n  engine tab opens empty and stays empty.\n\n  Upgrade it, then re-run this script:\n    brew upgrade bun            # Homebrew\n    npm install -g bun@latest   # npm-managed Bun\n    curl -fsSL https://bun.sh/install | bash   # Bun's own installer"
      ;;
  esac
fi

# 2. Install Rove.
say "${BOLD}Installing ${PACKAGE}${VERSION:+@$VERSION}${RESET}"
"$BUN" install -g "${PACKAGE}@${VERSION:-latest}" >/dev/null 2>&1 ||
  die "install failed — retry with output: ${BUN} install -g ${PACKAGE}@${VERSION:-latest}"

# Bun's global bin, which is ~/.bun/bin even when Bun came from Homebrew or npm.
# `bun pm bin -g` fails until the first global install, so ask after it.
BUN_BIN_DIR="$("$BUN" pm bin -g 2>/dev/null || true)"
[ -n "$BUN_BIN_DIR" ] || BUN_BIN_DIR="${BUN_INSTALL:-$HOME/.bun}/bin"
[ -d "$BUN_BIN_DIR" ] || BUN_BIN_DIR="$(dirname "$BUN")"

# 2b. The rove bin starts with `#!/usr/bin/env node` and hands over to Bun. On a
# machine with no node, Bun answers to that name from beside the bin.
if ! command -v node >/dev/null 2>&1 && [ ! -e "${BUN_BIN_DIR}/node" ]; then
  ln -s "$BUN" "${BUN_BIN_DIR}/node" 2>/dev/null ||
    die "this machine has no node, and ${BUN_BIN_DIR} is not writable to stand Bun in for it.\n  Install Node.js, then re-run this script."
fi

# 3. Run it, then make new terminals find it. A script cannot change the terminal
# that started it, so the last line printed is the one command that does.
LINE=""
FAILED=""

says_path() {
  [ -f "$1" ] && grep -v '^[[:space:]]*#' "$1" 2>/dev/null |
    grep -F -e "$BUN_BIN_DIR" -e "$SHOWN_DIR" -e "~${BUN_BIN_DIR#"$HOME"}" -e "$BUN_BIN_IN_RC" -e "$BUN_BIN_IN_RC_BRACED" |
    grep -qi 'path'
}

add_to() {
  file="$1"
  shown="$file"
  case "$file" in "$HOME"/*) shown="~${file#"$HOME"}" ;; esac
  if says_path "$file"; then
    say "${shown} already puts Rove on your PATH."
  elif { mkdir -p "$(dirname "$file")" && printf '\n# rove\n%s\n' "$LINE" >>"$file"; } 2>/dev/null; then
    say "Added Rove to your PATH in ${BOLD}${shown}${RESET}."
  else
    FAILED="${FAILED:+$FAILED, }${shown}"
  fi
}

bash_login_file() {
  for file in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
    if [ -e "$file" ]; then
      printf '%s' "$file"
      return
    fi
  done
  printf '%s' "$HOME/.bash_profile"
}

hash -r 2>/dev/null || true
if command -v rove >/dev/null 2>&1; then
  ROVE_VERSION="$(rove -v 2>&1)" || die "installed, but rove does not start:\n  ${ROVE_VERSION}"
elif [ -x "${BUN_BIN_DIR}/rove" ]; then
  ROVE_VERSION="$(PATH="${BUN_BIN_DIR}:$PATH" "${BUN_BIN_DIR}/rove" -v 2>&1)" ||
    die "installed, but rove does not start:\n  ${ROVE_VERSION}"
  SHOWN_DIR="$BUN_BIN_DIR"
  case "$BUN_BIN_DIR" in "$HOME"/*) SHOWN_DIR="\$HOME${BUN_BIN_DIR#"$HOME"}" ;; esac
  # The two spellings Bun's own installer writes, when they mean this directory.
  BUN_BIN_IN_RC="$BUN_BIN_DIR"
  BUN_BIN_IN_RC_BRACED="$BUN_BIN_DIR"
  if [ "$BUN_BIN_DIR" = "${BUN_INSTALL:-$HOME/.bun}/bin" ]; then
    BUN_BIN_IN_RC="\$BUN_INSTALL/bin"
    BUN_BIN_IN_RC_BRACED="\${BUN_INSTALL}/bin"
  fi
  LINE="export PATH=\"${SHOWN_DIR}:\$PATH\""
else
  die "installed, but no rove binary landed in ${BUN_BIN_DIR}"
fi

say "${GREEN}✓ ${ROVE_VERSION}${RESET}"
say "${DIM}Rove needs at least one agent CLI on PATH (claude, codex, copilot, kimi).${RESET}"
say "${DIM}Update later with: rove update${RESET}"
say ""

if [ -z "$LINE" ]; then
  say "Next: ${BOLD}cd${RESET} into a git repo and run ${BOLD}rove${RESET}."
  exit 0
fi

LOGIN_SHELL="$(basename "${SHELL:-}")"
if [ -z "$LOGIN_SHELL" ]; then
  if [ "$(uname -s)" = Darwin ]; then LOGIN_SHELL=zsh; else LOGIN_SHELL=bash; fi
fi
case "$LOGIN_SHELL" in
  zsh) add_to "${ZDOTDIR:-$HOME}/.zshrc" ;;
  bash)
    # A login shell reads one login file, any other interactive one reads .bashrc.
    LOGIN_FILE="$(bash_login_file)"
    if [ "$(uname -s)" = Darwin ]; then
      add_to "$LOGIN_FILE"
    else
      add_to "$HOME/.bashrc"
      grep -v '^[[:space:]]*#' "$LOGIN_FILE" 2>/dev/null | grep -q bashrc || add_to "$LOGIN_FILE"
    fi
    ;;
  fish)
    LINE="set -gx PATH \"${SHOWN_DIR}\" \$PATH"
    add_to "${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish"
    ;;
  sh | dash | ash | ksh) add_to "$HOME/.profile" ;;
  *)
    say "${BOLD}${BUN_BIN_DIR} is not on your PATH.${RESET} Add it in ${LOGIN_SHELL}'s own config; this is the sh form:"
    say "  ${LINE}"
    exit 0
    ;;
esac

NEXT="then ${BOLD}cd${RESET} into a git repo and run ${BOLD}rove${RESET}"
if [ -n "$FAILED" ]; then
  say "${RED}Could not write to ${FAILED}${RESET}, so rove is not on your PATH in new terminals."
  say "Put this line in there. Run it here too, ${NEXT}:"
else
  say "New terminals will find ${BOLD}rove${RESET}. In this one, run this line first, ${NEXT}:"
fi
say ""
printf '%s\n' "$LINE"
