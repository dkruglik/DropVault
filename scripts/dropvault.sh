#!/usr/bin/env bash
# DropVault setup script (macOS and Linux, bash 3.2+). Twin of scripts/dropvault.ps1: the same
# subcommands, flags and exit codes (plan it-13). Run it as `bash scripts/dropvault.sh <subcommand>`.
# No `set -u`: bash 3.2 treats an empty "${arr[@]}" as unbound. Every read of an optional value is defaulted.
# shellcheck disable=SC2034  # the FLAGS_* tables are read through indirection
set -Eeo pipefail

EXIT_OK=0
EXIT_PROOF_FAILED=1
EXIT_MISSING_PREREQ=2
EXIT_PORT_CONFLICT=3
EXIT_USER_ACTION=4
EXIT_DECLINED=5
EXIT_STACK_FAILED=6
EXIT_ELEVATION_NEEDED=7
EXIT_NOTHING_INSTALLABLE=8
EXIT_USAGE=9
EXIT_UNEXPECTED=10

# shellcheck disable=SC2329
on_err() {
  local rc=$1 line=$2
  if [ "${BASH_SUBSHELL:-0}" -gt 0 ]; then exit "$rc"; fi
  echo "unexpected error at line $line" >&2
  exit "$EXIT_UNEXPECTED"
}
trap 'on_err $? $LINENO' ERR

SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
REPO_ROOT="$(dirname "$(dirname "$SELF")")"
SECRETS_DIR="$REPO_ROOT/.secrets"

SUBCOMMANDS="doctor install-prereqs up dev seed reset urls proof logs down"
VALUE_FLAGS="--mode --item --os"
FLAGS_doctor="--json --mode"
FLAGS_install_prereqs="--item --yes --dry-run --os"
FLAGS_up=""
FLAGS_dev=""
FLAGS_seed=""
FLAGS_reset="--all --yes"
FLAGS_urls="--json --show-password"
FLAGS_proof=""
FLAGS_logs=""
FLAGS_down="--volumes"

HANDLES="admin player1 player2 player3 player4 player5 player6 player7 player8 player9 player10"
MIN_ENGINE=25
MIN_COMPOSE=2.24
MIN_DISK_KB=4194304

usage() {
  cat >&2 <<'EOF'
usage: bash scripts/dropvault.sh <subcommand> [flags]
  doctor [--json] [--mode docker|dev]
  install-prereqs [--item <name>] [--yes] [--dry-run] [--os <windows|macos|linux-debian|linux-fedora>]
  up | dev | seed | reset [--all [--yes]]
  urls [--json] [--show-password]
  proof | logs [service] | down [--volumes]
EOF
}

die_usage() {
  echo "$1" >&2
  usage
  exit "$EXIT_USAGE"
}

flags_for() {
  local name="FLAGS_${1//-/_}"
  echo "${!name:-}"
}

OPT_JSON=0 OPT_MODE=docker OPT_ITEM="" OPT_YES=0 OPT_DRY=0 OPT_OS="" OPT_ALL=0 OPT_SHOWPW=0 OPT_VOLUMES=0 OPT_SERVICE=""

set_flag() {
  case "$1" in
    --json) OPT_JSON=1 ;;
    --yes) OPT_YES=1 ;;
    --dry-run) OPT_DRY=1 ;;
    --all) OPT_ALL=1 ;;
    --show-password) OPT_SHOWPW=1 ;;
    --volumes) OPT_VOLUMES=1 ;;
    --mode)
      case "$2" in docker | dev) OPT_MODE=$2 ;; *) die_usage "bad --mode: $2" ;; esac
      ;;
    --item) OPT_ITEM=$2 ;;
    --os)
      case "$2" in windows | macos | linux-debian | linux-fedora) OPT_OS=$2 ;; *) die_usage "bad --os: $2" ;; esac
      ;;
  esac
}

validate_pg_port() {
  [ -n "${DV_PG_PORT:-}" ] || return 0
  case "$DV_PG_PORT" in
    *[!0-9]*) die_usage "DV_PG_PORT: bad value $DV_PG_PORT" ;;
  esac
  if [ "$DV_PG_PORT" -lt 1 ] || [ "$DV_PG_PORT" -gt 65535 ]; then die_usage "DV_PG_PORT: bad value $DV_PG_PORT"; fi
  return 0
}

validate_check_ports() {
  [ "${DV_TEST:-}" = 1 ] || return 0
  [ -n "${DV_CHECK_PORTS:-}" ] || return 0
  local entry
  for entry in $(echo "$DV_CHECK_PORTS" | tr ',' ' '); do
    case "$entry" in
      '' | *[!0-9]*) die_usage "DV_CHECK_PORTS: bad value $entry" ;;
    esac
    if [ "$entry" -lt 1 ] || [ "$entry" -gt 65535 ]; then die_usage "DV_CHECK_PORTS: bad value $entry"; fi
  done
  return 0
}

parse_args() {
  SUBCMD="${1:-}"
  [ -n "$SUBCMD" ] || die_usage "missing subcommand"
  case " $SUBCOMMANDS " in *" $SUBCMD "*) ;; *) die_usage "unknown subcommand: $SUBCMD" ;; esac
  shift
  local allowed flag value has_value
  allowed=$(flags_for "$SUBCMD")
  while [ $# -gt 0 ]; do
    flag=$1
    shift
    value=""
    has_value=0
    case "$flag" in --*=*)
      value=${flag#*=}
      flag=${flag%%=*}
      has_value=1
      ;;
    esac
    case "$flag" in
      -*) ;;
      *)
        if [ "$SUBCMD" = logs ] && [ -z "$OPT_SERVICE" ]; then
          OPT_SERVICE=$flag
          continue
        fi
        die_usage "unexpected argument: $flag"
        ;;
    esac
    case " $allowed " in *" $flag "*) ;; *) die_usage "unknown flag for $SUBCMD: $flag" ;; esac
    case " $VALUE_FLAGS " in
      *" $flag "*)
        if [ "$has_value" = 0 ]; then
          if [ $# -eq 0 ]; then die_usage "$flag needs a value"; fi
          value=$1
          shift
          case "$value" in --*) die_usage "$flag needs a value" ;; esac
        fi
        if [ -z "$value" ]; then die_usage "$flag needs a value"; fi
        ;;
      *)
        if [ "$has_value" = 1 ]; then die_usage "$flag takes no value"; fi
        ;;
    esac
    set_flag "$flag" "$value"
  done
  validate_check_ports
  validate_pg_port
  if [ -n "$OPT_OS" ] && [ "$OPT_DRY" = 0 ] && [ "${DV_TEST:-}" != 1 ] && [ "$OPT_OS" != "$(detect_os)" ]; then
    die_usage "--os $OPT_OS can only be used with --dry-run on this host"
  fi
  return 0
}

fail_hook() {
  if [ "${DV_TEST:-}" = 1 ] && [ "${DV_TEST_FAIL_IN:-}" = "$1" ]; then false; fi
  return 0
}

tty_in() {
  if [ "${DV_TEST:-}" = 1 ] && [ -n "${DV_TEST_TTY:-}" ]; then return 0; fi
  [ -t 0 ]
}

tty_out() {
  if [ "${DV_TEST:-}" = 1 ] && [ -n "${DV_TEST_TTY:-}" ]; then return 0; fi
  [ -t 1 ]
}

have() { command -v "$1" >/dev/null 2>&1; }

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | awk 'BEGIN{ORS=""} NR>1{print "\\n"} {print}'
}

detect_os() {
  local kind ids
  kind=$(uname -s 2>/dev/null) || kind=""
  case "$kind" in
    Darwin) echo macos ;;
    *)
      ids=""
      if [ -r /etc/os-release ]; then
        # shellcheck disable=SC1091
        ids=$( (. /etc/os-release; echo "${ID:-} ${ID_LIKE:-}") 2>/dev/null) || ids=""
      fi
      case "$ids" in *fedora* | *rhel* | *centos*) echo linux-fedora ;; *) echo linux-debian ;; esac
      ;;
  esac
}

# Prints the commands (one per line) that install or fix one item on one OS.
# shellcheck disable=SC2016
install_cmds() {
  local item=$1 os=$2
  case "$item:$os" in
    git:windows) echo 'winget install -e --id Git.Git' ;;
    git:macos) echo 'brew install git' ;;
    git:linux-debian) echo 'sudo apt-get install -y git' ;;
    git:linux-fedora) echo 'sudo dnf install -y git' ;;
    wsl:windows) echo 'wsl --install' ;;
    compose:windows) echo 'winget upgrade -e --id Docker.DockerDesktop' ;;
    compose:macos) echo 'brew upgrade --cask docker' ;;
    compose:linux-debian) echo 'sudo apt-get install -y docker-compose-plugin' ;;
    compose:linux-fedora) echo 'sudo dnf install -y docker-compose-plugin' ;;
    docker:windows)
      echo 'wsl --install'
      echo 'winget install -e --id Docker.DockerDesktop'
      echo 'Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"'
      ;;
    docker:macos)
      echo 'brew install --cask docker'
      echo 'open -a Docker'
      ;;
    docker:linux-debian)
      echo 'sudo apt-get update'
      echo 'sudo apt-get install -y ca-certificates curl'
      echo 'sudo install -m 0755 -d /etc/apt/keyrings'
      echo 'sudo curl -fsSL "https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg" -o /etc/apt/keyrings/docker.asc'
      echo 'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null'
      echo 'sudo apt-get update'
      echo 'sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin'
      echo 'sudo systemctl enable --now docker'
      echo 'sudo usermod -aG docker "$USER"'
      ;;
    docker:linux-fedora)
      echo 'sudo dnf -y install dnf-plugins-core'
      echo 'sudo dnf config-manager addrepo --from-repofile=https://download.docker.com/linux/fedora/docker-ce.repo'
      echo 'sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin'
      echo 'sudo systemctl enable --now docker'
      echo 'sudo usermod -aG docker "$USER"'
      ;;
    docker-engine:windows) echo 'Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"' ;;
    docker-engine:macos) echo 'open -a Docker' ;;
    docker-engine:linux-*) echo 'sudo systemctl start docker' ;;
    node:windows)
      echo 'winget install -e --id Schniz.fnm'
      echo 'fnm install'
      ;;
    node:macos)
      echo 'brew install fnm'
      echo 'fnm install'
      ;;
    node:linux-*)
      echo 'curl -fsSL https://fnm.vercel.app/install | bash'
      echo 'fnm install'
      ;;
  esac
  return 0
}

join_cmds() { install_cmds "$1" "$2" | awk 'BEGIN{ORS=""} NR>1{print " && "} {print}'; }

ver_norm() { printf '%s' "$1" | sed -e 's/^v//' -e 's/[^0-9.].*$//'; }

ver_ge() {
  awk -v a="$(ver_norm "$1")" -v b="$2" 'BEGIN{split(a,x,".");split(b,y,".");for(i=1;i<=3;i++){if(x[i]+0>y[i]+0)exit 0;if(x[i]+0<y[i]+0)exit 1}exit 0}'
}

# ---------------------------------------------------------------- doctor

D_COUNT=0
D_ID=() D_STATUS=() D_DETAIL=() D_INST=() D_CMD=()
D_PORTS=() D_PORT_STATUS=() D_PORT_DETAIL=()
D_MISSING=0
D_BUSY=0

add_item() {
  D_ID[D_COUNT]=$1
  D_STATUS[D_COUNT]=$2
  D_DETAIL[D_COUNT]=$3
  D_INST[D_COUNT]=$4
  D_CMD[D_COUNT]=$5
  D_COUNT=$((D_COUNT + 1))
  if [ "$2" = fail ]; then D_MISSING=$((D_MISSING + 1)); fi
  return 0
}

check_git() {
  if have git; then add_item git ok installed true ""; else add_item git fail missing true "$(join_cmds git "$DOCTOR_OS")"; fi
  return 0
}

ENGINE_UP=0
check_docker() {
  if ! have docker; then
    add_item docker fail missing true "$(join_cmds docker "$DOCTOR_OS")"
    add_item docker-engine skip "needs the Docker CLI" true ""
    add_item compose skip "needs the Docker CLI" true ""
    return 0
  fi
  add_item docker ok "docker CLI found" true ""
  local version
  if version=$(docker version --format '{{.Server.Version}}' 2>/dev/null) && [ -n "$version" ]; then
    ENGINE_UP=1
    if ver_ge "$version" "$MIN_ENGINE"; then
      add_item docker-engine ok "engine $version" true ""
    else
      add_item docker-engine fail "engine $version is older than $MIN_ENGINE" true "$(join_cmds compose "$DOCTOR_OS")"
    fi
  else
    add_item docker-engine fail "engine not running" true "$(join_cmds docker-engine "$DOCTOR_OS")"
  fi
  local compose
  if compose=$(docker compose version --short 2>/dev/null) && [ -n "$compose" ]; then
    if ver_ge "$compose" "$MIN_COMPOSE"; then
      add_item compose ok "compose $compose" true ""
    else
      add_item compose fail "compose $compose is older than $MIN_COMPOSE" true "$(join_cmds compose "$DOCTOR_OS")"
    fi
  else
    add_item compose fail "compose v2 missing" true "$(join_cmds compose "$DOCTOR_OS")"
  fi
  return 0
}

check_disk() {
  local kb
  kb=$(df -Pk "$REPO_ROOT" 2>/dev/null | awk 'NR==2{print $4}') || kb=""
  case "$kb" in
    '' | *[!0-9]*) add_item disk ok "free space unknown (df unavailable)" false "" ;;
    *)
      if [ "$kb" -ge "$MIN_DISK_KB" ]; then
        add_item disk ok "$((kb / 1048576)) GB free" false ""
      else
        add_item disk fail "only $((kb / 1024)) MB free, need 4 GB: free disk space" false ""
      fi
      ;;
  esac
  return 0
}

check_node() {
  local version
  if ! have node || ! version=$(node --version 2>/dev/null); then
    add_item node fail missing true "$(join_cmds node "$DOCTOR_OS")"
  elif [ "$(ver_norm "$version" | cut -d. -f1)" != 24 ]; then
    add_item node fail "node $version, need 24" true "$(join_cmds node "$DOCTOR_OS")"
  elif ! have npm; then
    add_item node fail "npm missing" true "$(join_cmds node "$DOCTOR_OS")"
  else
    add_item node ok "node $version" true ""
  fi
  return 0
}

port_list() {
  if [ "${DV_TEST:-}" = 1 ] && [ -n "${DV_CHECK_PORTS:-}" ]; then
    echo "$DV_CHECK_PORTS" | tr ',' ' '
  else
    echo "5173 8080 8081 8025 ${DV_PG_PORT:-5432}"
  fi
}

probe_port() { ( exec 3<>"/dev/tcp/127.0.0.1/$1" ) 2>/dev/null; }

owner_tool() {
  if [ "${DV_TEST:-}" = 1 ] && [ -n "${DV_PORT_OWNER_TOOL:-}" ]; then echo "$DV_PORT_OWNER_TOOL"; return 0; fi
  case "$(uname -s 2>/dev/null)" in
    Darwin) echo lsof ;;
    *) if have ss; then echo ss; else echo lsof; fi ;;
  esac
}

OWNER_NAME="" OWNER_PID=""
port_owner() {
  local port=$1 tool out line
  OWNER_NAME="" OWNER_PID=""
  tool=$(owner_tool)
  if ! have "$tool"; then return 0; fi
  if [ "$tool" = lsof ]; then
    out=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -Fpc 2>/dev/null) || out=""
    OWNER_PID=$(printf '%s\n' "$out" | sed -n 's/^p\([0-9][0-9]*\)$/\1/p' | sed -n '1p')
    OWNER_NAME=$(printf '%s\n' "$out" | sed -n 's/^c\(.*\)$/\1/p' | sed -n '1p')
  else
    out=$(ss -ltnpH "sport = :$port" 2>/dev/null) || out=""
    line=$(printf '%s\n' "$out" | sed -n 's/.*users:(("\([^"]*\)",pid=\([0-9]*\).*/\1 \2/p' | sed -n '1p')
    if [ -n "$line" ]; then
      OWNER_NAME=${line% *}
      OWNER_PID=${line#* }
    fi
  fi
  return 0
}

OWN_PORTS=""
add_port() {
  D_PORTS[${#D_PORTS[@]}]=$1
  D_PORT_STATUS[${#D_PORT_STATUS[@]}]=$2
  D_PORT_DETAIL[${#D_PORT_DETAIL[@]}]=$3
  return 0
}

check_one_port() {
  local port=$1
  if ! probe_port "$port"; then add_port "$port" ok free; return 0; fi
  case "$OWN_PORTS" in *":$port->"*) add_port "$port" ok "in use by dropvault (OK)"; return 0 ;; esac
  D_BUSY=$((D_BUSY + 1))
  port_owner "$port"
  if [ -z "$OWNER_NAME" ]; then
    add_port "$port" fail "in use; owner unknown (run as the owning user or with sudo to see it)"
  elif [ "$OWNER_NAME" = node ]; then
    add_port "$port" fail "in use by node (pid $OWNER_PID); a dev session may already be running: stop it with Ctrl+C in its terminal"
  else
    add_port "$port" fail "in use by $OWNER_NAME (pid $OWNER_PID)"
  fi
  return 0
}

check_ports() {
  local port
  if [ "$ENGINE_UP" = 1 ]; then
    OWN_PORTS=$(docker ps --filter label=com.docker.compose.project=dropvault --format '{{.Ports}}' 2>/dev/null) || OWN_PORTS=""
  fi
  for port in $(port_list); do check_one_port "$port"; done
  return 0
}

print_doctor_json() {
  local i out="" sep=""
  for ((i = 0; i < D_COUNT; i++)); do
    out="$out$sep{\"id\":\"${D_ID[i]}\",\"status\":\"${D_STATUS[i]}\",\"detail\":\"$(json_escape "${D_DETAIL[i]}")\",\"installable\":${D_INST[i]},\"command\":\"$(json_escape "${D_CMD[i]}")\"}"
    sep=","
  done
  local ports="" psep=""
  for ((i = 0; i < ${#D_PORTS[@]}; i++)); do
    ports="$ports$psep{\"port\":${D_PORTS[i]},\"status\":\"${D_PORT_STATUS[i]}\",\"detail\":\"$(json_escape "${D_PORT_DETAIL[i]}")\"}"
    psep=","
  done
  printf '{"os":"%s","mode":"%s","exit":%s,"items":[%s],"ports":[%s]}\n' "$DOCTOR_OS" "$OPT_MODE" "$1" "$out" "$ports"
}

print_doctor_text() {
  local i label
  echo "DropVault doctor (os: $DOCTOR_OS, mode: $OPT_MODE)"
  for ((i = 0; i < D_COUNT; i++)); do
    case "${D_STATUS[i]}" in ok) label=" OK " ;; fail) label=FAIL ;; *) label=SKIP ;; esac
    echo "  [$label] ${D_ID[i]}: ${D_DETAIL[i]}"
    if [ -n "${D_CMD[i]}" ] && [ "${D_STATUS[i]}" = fail ]; then echo "         fix: ${D_CMD[i]}"; fi
  done
  for ((i = 0; i < ${#D_PORTS[@]}; i++)); do
    case "${D_PORT_STATUS[i]}" in ok) label=" OK " ;; *) label=FAIL ;; esac
    echo "  [$label] port ${D_PORTS[i]}: ${D_PORT_DETAIL[i]}"
  done
}

cmd_doctor() {
  fail_hook doctor
  DOCTOR_OS=$(detect_os)
  check_git
  check_docker
  check_disk
  if [ "$OPT_MODE" = dev ]; then check_node; fi
  check_ports
  local rc=$EXIT_OK
  if [ "$D_BUSY" -gt 0 ]; then rc=$EXIT_PORT_CONFLICT; fi
  if [ "$D_MISSING" -gt 0 ]; then rc=$EXIT_MISSING_PREREQ; fi
  if [ "$OPT_JSON" = 1 ]; then print_doctor_json "$rc"; else print_doctor_text; fi
  exit "$rc"
}

# ---------------------------------------------------------------- install-prereqs

ITEM_RC=0
ELEV_CHECKED=""
INSTALLABLE_IDS="git docker docker-engine wsl compose node"

needs_elevation() { case "$1" in *sudo*) return 0 ;; esac; return 1; }

elevation_ok() {
  if tty_in; then return 0; fi
  if [ -z "$ELEV_CHECKED" ]; then
    if sudo -n true >/dev/null 2>&1; then ELEV_CHECKED=yes; else ELEV_CHECKED=no; fi
  fi
  [ "$ELEV_CHECKED" = yes ]
}

confirm_item() {
  if [ "$OPT_YES" = 1 ]; then return 0; fi
  if ! tty_in; then echo "no terminal and no --yes: nothing was run" >&2; return 1; fi
  local ans
  printf 'Run these commands? [y/N] '
  read -r ans || ans=n
  case "$ans" in y | Y | yes | YES) return 0 ;; esac
  return 1
}

run_item_commands() {
  local cmds=$1 line
  # The command list is read on fd 3 so the commands themselves cannot swallow it through stdin.
  while IFS= read -r line <&3; do
    if [ -z "$line" ]; then continue; fi
    if needs_elevation "$line" && ! elevation_ok; then
      echo "elevation needed: run the commands above in a sudo shell, then rerun doctor" >&2
      ITEM_RC=$EXIT_ELEVATION_NEEDED
      return 0
    fi
    if ! bash -c "$line"; then
      echo "command failed: $line" >&2
      ITEM_RC=$EXIT_MISSING_PREREQ
      return 0
    fi
  done 3<<EOF
$cmds
EOF
  return 0
}

item_commands() {
  local item=$1 os=$2
  if [ "$item" = docker-engine ] && [ -z "$OPT_OS" ] && have docker && docker version --format '{{.Server.Version}}' >/dev/null 2>&1; then
    install_cmds compose "$os"
  else
    install_cmds "$item" "$os"
  fi
  return 0
}

run_item() {
  local item=$1 os=$2 cmds
  ITEM_RC=$EXIT_OK
  cmds=$(item_commands "$item" "$os")
  echo "== $item ($os)"
  printf '%s\n' "$cmds" | sed 's/^/  $ /'
  if [ "$OPT_DRY" = 1 ]; then return 0; fi
  if [ "$os" = windows ]; then echo "use scripts/dropvault.ps1 on Windows" >&2; ITEM_RC=$EXIT_USAGE; return 0; fi
  if [ "$os" = macos ] && ! have brew; then
    # shellcheck disable=SC2016
    echo 'Homebrew is missing. Install it first: /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"' >&2
    ITEM_RC=$EXIT_USER_ACTION
    return 0
  fi
  if ! confirm_item; then ITEM_RC=$EXIT_DECLINED; return 0; fi
  run_item_commands "$cmds"
  if [ "$ITEM_RC" != 0 ]; then return 0; fi
  case "$item" in
    docker | wsl) echo "user action needed: reboot or re-login, accept the Docker first run, then rerun doctor"; ITEM_RC=$EXIT_USER_ACTION ;;
    docker-engine)
      if ! docker info >/dev/null 2>&1; then echo "the engine does not answer yet: wait for it to start, then rerun doctor"; ITEM_RC=$EXIT_USER_ACTION; fi
      ;;
  esac
  return 0
}

report_only_advice() {
  case "$1" in
    disk) echo "disk: free at least 4 GB on the drive that holds the repository; the script cannot do that for you" ;;
    ports) echo "ports: stop the program that holds the port (doctor names it), or set DV_PG_PORT for PostgreSQL" ;;
    *) echo "unknown item: $1; valid ids: $INSTALLABLE_IDS (report-only: disk ports)" ;;
  esac
}

ITEMS=""
REPORT_ONLY_MISSING=0

select_missing() {
  DOCTOR_OS=$1
  check_git
  check_docker
  check_disk
  local i
  for ((i = 0; i < D_COUNT; i++)); do
    if [ "${D_STATUS[i]}" != fail ]; then continue; fi
    if [ "${D_INST[i]}" = true ]; then ITEMS="$ITEMS ${D_ID[i]}"; else REPORT_ONLY_MISSING=$((REPORT_ONLY_MISSING + 1)); fi
  done
  return 0
}

select_items() {
  local os=$1 item
  if [ -n "$OPT_ITEM" ]; then
    case " $INSTALLABLE_IDS " in
      *" $OPT_ITEM "*) ;;
      *) report_only_advice "$OPT_ITEM"; exit "$EXIT_NOTHING_INSTALLABLE" ;;
    esac
    if [ "$OPT_ITEM" = wsl ] && [ "$os" != windows ]; then echo "wsl: Windows only"; exit "$EXIT_NOTHING_INSTALLABLE"; fi
    ITEMS=$OPT_ITEM
  elif [ -n "$OPT_OS" ] && [ "$OPT_DRY" = 1 ]; then
    for item in git docker docker-engine compose node; do ITEMS="$ITEMS $item"; done
    if [ "$os" = windows ]; then ITEMS="$ITEMS wsl"; fi
  else
    select_missing "$os"
  fi
  return 0
}

cmd_install_prereqs() {
  fail_hook install-prereqs
  local os=${OPT_OS:-$(detect_os)} item
  select_items "$os"
  if [ -z "$ITEMS" ]; then
    if [ "$REPORT_ONLY_MISSING" -gt 0 ]; then
      echo "only report-only items are missing (free disk space); the script cannot fix them"
      exit "$EXIT_NOTHING_INSTALLABLE"
    fi
    echo "nothing to install"
    exit "$EXIT_OK"
  fi
  local declined=0 failed=0 action=0
  for item in $ITEMS; do
    run_item "$item" "$os"
    case "$ITEM_RC" in
      "$EXIT_ELEVATION_NEEDED") exit "$EXIT_ELEVATION_NEEDED" ;;
      "$EXIT_USAGE") exit "$EXIT_USAGE" ;;
      "$EXIT_MISSING_PREREQ") failed=1 ;;
      "$EXIT_USER_ACTION") action=1 ;;
      "$EXIT_DECLINED") declined=1 ;;
    esac
  done
  if [ "$failed" = 1 ]; then exit "$EXIT_MISSING_PREREQ"; fi
  if [ "$action" = 1 ]; then exit "$EXIT_USER_ACTION"; fi
  if [ "$declined" = 1 ]; then exit "$EXIT_DECLINED"; fi
  exit "$EXIT_OK"
}

# ---------------------------------------------------------------- stack subcommands

dc() { docker compose "$@"; }

# Runs a sibling subcommand as a subprocess, so its own ERR trap and exit code stay intact.
SUB_RC=0
run_sub() {
  SUB_RC=0
  bash "$SELF" "$@" || SUB_RC=$?
  return 0
}

hash_secrets() {
  local f
  for f in "$SECRETS_DIR"/*/*; do
    if [ -f "$f" ]; then
      printf '%s ' "${f#"$SECRETS_DIR"/}"
      cksum <"$f"
    fi
  done
  return 0
}

print_failure_logs() {
  local svcs svc
  svcs=$(dc ps --all --format '{{.Service}} {{.State}} {{.ExitCode}} {{.Health}}' 2>/dev/null | awk '($2=="exited" && $3!="0") || $4=="unhealthy" || $2=="restarting" {print $1}') || svcs=""
  if [ -z "$svcs" ]; then
    dc logs --tail 50 --no-color || true
    return 0
  fi
  for svc in $svcs; do
    echo "--- $svc (last 50 log lines)"
    dc logs --tail 50 --no-color "$svc" || true
  done
  return 0
}

stack_failed() {
  echo "$1" >&2
  print_failure_logs
  exit "$EXIT_STACK_FAILED"
}

cmd_up() {
  fail_hook up
  run_sub doctor --mode docker
  if [ "$SUB_RC" != 0 ]; then exit "$SUB_RC"; fi
  mkdir -p "$SECRETS_DIR"
  local before after
  before=$(hash_secrets)
  if ! dc up -d --build --wait; then stack_failed "docker compose up failed"; fi
  after=$(hash_secrets)
  if [ -n "$before" ] && [ "$before" != "$after" ]; then
    echo "secrets changed: recreating backend and mock-pay with the new values"
    if ! dc up -d --wait --force-recreate --no-deps backend mock-pay; then stack_failed "recreating backend and mock-pay failed"; fi
  fi
  cmd_urls_body
  exit "$EXIT_OK"
}

load_fnm() {
  if have fnm; then
    eval "$(fnm env)"
    if ! fnm use; then stack_failed "fnm use failed"; fi
  fi
  return 0
}

cmd_dev() {
  fail_hook dev
  run_sub doctor --mode dev
  if [ "$SUB_RC" != 0 ]; then exit "$SUB_RC"; fi
  mkdir -p "$SECRETS_DIR"
  if ! dc stop web backend mock-pay; then stack_failed "could not stop the Docker web, backend and mock-pay"; fi
  load_fnm
  if ! npm ci; then stack_failed "npm ci failed"; fi
  if ! dc up -d --wait postgres mailpit; then stack_failed "docker compose up failed"; fi
  if ! node scripts/with-host-env.mjs npm run db:migrate -w backend; then stack_failed "db:migrate failed"; fi
  if ! node scripts/with-host-env.mjs npm run db:seed -w backend; then stack_failed "db:seed failed"; fi
  local rc=0
  node scripts/dev.mjs || rc=$?
  exit "$rc"
}

cmd_seed_reset() {
  fail_hook "$SUBCMD"
  local script=db:seed
  if [ "$SUBCMD" = reset ]; then script=demo:reset; fi
  if ! dc run --rm migrate npm run "$script"; then stack_failed "$script failed"; fi
  exit "$EXIT_OK"
}

confirm_reset_all() {
  if [ "$OPT_YES" = 1 ]; then return 0; fi
  if ! tty_in; then echo "reset --all deletes the database and .secrets/. No terminal and no --yes: nothing was done" >&2; return 1; fi
  local ans
  printf 'Delete the database volume and .secrets/ and start fresh? [y/N] '
  read -r ans || ans=n
  case "$ans" in y | Y | yes | YES) return 0 ;; esac
  return 1
}

cmd_reset_all() {
  fail_hook reset
  run_sub doctor --mode docker
  if [ "$SUB_RC" != 0 ]; then exit "$SUB_RC"; fi
  if ! confirm_reset_all; then exit "$EXIT_DECLINED"; fi
  if ! dc down --volumes; then stack_failed "docker compose down failed"; fi
  rm -rf "${REPO_ROOT:?}/.secrets"
  run_sub up
  exit "$SUB_RC"
}

cmd_urls_body() {
  if [ "$OPT_JSON" = 1 ]; then
    local h list="" sep=""
    for h in $HANDLES; do list="$list$sep\"$h\""; sep=","; done
    printf '{"frontend":"http://localhost:5173","backend":"http://localhost:8080","backendHealth":"http://localhost:8080/healthz","mockPay":"http://localhost:8081","mailpit":"http://localhost:8025","handles":[%s]}\n' "$list"
    return 0
  fi
  echo "Frontend     http://localhost:5173"
  echo "Backend API  http://localhost:8080 (health: http://localhost:8080/healthz)"
  echo "Mock pay     http://localhost:8081"
  echo "Mailpit      http://localhost:8025"
  echo "Logins       ${HANDLES// /, }"
  if [ "$OPT_SHOWPW" = 1 ] || tty_out; then
    if [ -r "$SECRETS_DIR/demo_password" ]; then
      echo "Password     $(cat "$SECRETS_DIR/demo_password")"
    else
      echo "Password     (not generated yet: run up first)"
    fi
  else
    echo "Password     not shown here; run 'bash scripts/dropvault.sh urls' in your own terminal or read .secrets/demo_password"
  fi
  return 0
}

cmd_urls() {
  fail_hook urls
  cmd_urls_body
  exit "$EXIT_OK"
}

service_healthy() {
  local rows
  rows=$(docker ps --filter label=com.docker.compose.project=dropvault --filter "label=com.docker.compose.service=$1" --filter health=healthy --format '{{.Names}}' 2>/dev/null) || rows=""
  [ -n "$rows" ]
}

cmd_proof() {
  fail_hook proof
  local svc
  for svc in backend mock-pay; do
    if ! service_healthy "$svc"; then
      echo "stack not running, run up" >&2
      echo "the proof tests run against the Docker stack: in dev mode stop dev with Ctrl+C, then run up" >&2
      exit "$EXIT_STACK_FAILED"
    fi
  done
  if dc --profile tools run --rm proof; then exit "$EXIT_OK"; fi
  exit "$EXIT_PROOF_FAILED"
}

cmd_logs() {
  fail_hook logs
  if [ -n "$OPT_SERVICE" ]; then dc logs --tail 200 --no-color "$OPT_SERVICE"; else dc logs --tail 200 --no-color; fi
  exit "$EXIT_OK"
}

cmd_down() {
  fail_hook down
  if [ "$OPT_VOLUMES" = 1 ]; then
    if ! dc down --volumes; then stack_failed "docker compose down failed"; fi
  elif ! dc down; then
    stack_failed "docker compose down failed"
  fi
  exit "$EXIT_OK"
}

main() {
  parse_args "$@"
  cd "$REPO_ROOT"
  case "$SUBCMD" in
    doctor) cmd_doctor ;;
    install-prereqs) cmd_install_prereqs ;;
    up) cmd_up ;;
    dev) cmd_dev ;;
    seed) cmd_seed_reset ;;
    reset)
      if [ "$OPT_ALL" = 1 ]; then cmd_reset_all; else cmd_seed_reset; fi
      ;;
    urls) cmd_urls ;;
    proof) cmd_proof ;;
    logs) cmd_logs ;;
    down) cmd_down ;;
  esac
  exit "$EXIT_OK"
}

main "$@"
