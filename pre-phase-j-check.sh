#!/usr/bin/env bash
# pre-phase-j-check.sh: the gate before Phase J (achievements, True Ending, save schema v2).
#
# OK   (exit 0): Phases H and I are in, the save is still schema v1, and no
#                "Phase J" commit exists, so Phase J may run.
# STOP (exit 1): a check failed (including "Phase J already executed").
# STOP (exit 2): only environment checks failed (missing tool, no node_modules...).
#
# Run from anywhere; it changes to its own folder (the repo root).

set -u
cd "$(dirname "$0")" || exit 2

JSON=0
SUMMARY=0
FIX=0
QUICK=0

usage() {
    cat <<'EOF'
Usage: ./pre-phase-j-check.sh [--fix] [--quick] [--json] [--summary] [--help]

  --fix              repair what is safe to repair (npm install, chmod +x), then check
  --quick            skip the slow checks (npm run build, npm test)
  --json             print one JSON object instead of text
  --summary          print only the final OK / STOP line
  --json --summary   # JSON wins; --summary is ignored
  --help             show this help

Exit codes: 0 OK · 1 STOP (check failed) · 2 STOP (environment failures only)
EOF
}

for arg in "$@"; do
    case "$arg" in
        --json) JSON=1 ;;
        --summary) SUMMARY=1 ;;
        --fix) FIX=1 ;;
        --quick) QUICK=1 ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
    esac
done
[ "$JSON" -eq 1 ] && SUMMARY=0

FAILS=0
ENV_ERROR=0
CHECKS=0
FAILED_IDS=""
JSON_ITEMS=""

json_escape() {
    printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/ /g' | tr -d '\r\n'
}

record() { # level id message
    CHECKS=$((CHECKS + 1))
    local item
    item="{\"id\":\"$(json_escape "$2")\",\"level\":\"$1\",\"message\":\"$(json_escape "$3")\"}"
    if [ -z "$JSON_ITEMS" ]; then JSON_ITEMS="$item"; else JSON_ITEMS="$JSON_ITEMS,$item"; fi
    if [ "$JSON" -eq 0 ] && [ "$SUMMARY" -eq 0 ]; then
        case "$1" in
            ok) printf '  [ OK ] %-22s %s\n' "$2" "$3" ;;
            warn) printf '  [WARN] %-22s %s\n' "$2" "$3" ;;
            fail) printf '  [FAIL] %-22s %s\n' "$2" "$3" ;;
        esac
    fi
}

ok() { record ok "$1" "$2"; }
warn() { record warn "$1" "$2"; }
fail() {
    FAILS=$((FAILS + 1))
    FAILED_IDS="$FAILED_IDS $1"
    record fail "$1" "$2"
}
# Environment failures are normal failures with an [ENV] prefix; ENV_ERROR tells
# callers the problem is the machine, not the code.
env_fail() {
    ENV_ERROR=$((ENV_ERROR + 1))
    fail "$1" "[ENV] $2"
}

say() { [ "$JSON" -eq 0 ] && [ "$SUMMARY" -eq 0 ] && echo "$@"; }

say "pre-phase-j-check: gate before Phase J"

# ----- ENV: tools and install -----------------------------------------------
for tool in git node npm; do
    if command -v "$tool" >/dev/null 2>&1; then ok "env-$tool" "$tool found"; else env_fail "env-$tool" "$tool is not on PATH"; fi
done

if [ -f package.json ] && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    ok "env-repo" "repo root with package.json"
else
    env_fail "env-repo" "not a git repo root with package.json"
fi

if [ "$FIX" -eq 1 ] && [ ! -x "$0" ]; then chmod +x "$0" 2>/dev/null; fi

if [ ! -d node_modules ] && [ "$FIX" -eq 1 ] && command -v npm >/dev/null 2>&1; then
    say "  [FIX ] node_modules missing: running npm install"
    npm install >/dev/null 2>&1
fi
if [ -d node_modules/phaser ] && [ -d node_modules/@playwright/test ]; then
    ok "env-node-modules" "dependencies installed"
else
    env_fail "env-node-modules" "node_modules incomplete (run with --fix or npm install)"
fi

# ----- P0: clean working tree ------------------------------------------------
if [ -z "$(git status --porcelain 2>/dev/null)" ]; then
    ok "p0-clean-tree" "working tree clean"
else
    fail "p0-clean-tree" "uncommitted changes; commit or stash them first"
fi

# ----- P1: storage keys and Phase H / I markers ------------------------------
missing=""
grep -q "neon_katana_shards" src/config.js 2>/dev/null || missing="$missing shards"
grep -qE "neon_katana_weapon_[a-z_]+" src/config.js 2>/dev/null || missing="$missing weapons"
grep -qE "neon_katana_equipped(_weapon)?" src/config.js 2>/dev/null || missing="$missing equipped"
grep -qE "neon_katana_(sound_)?muted" src/config.js 2>/dev/null || missing="$missing muted"
grep -qE "getEquippedWeapon|equippedWeapon" src/upgrades.js 2>/dev/null || missing="$missing equippedWeapon()"
grep -qE "loadWeapons|weapons" src/upgrades.js 2>/dev/null || missing="$missing weapons()"
if [ -z "$missing" ]; then
    ok "p1-storage-keys" "neon_katana_* keys (shards, weapon_*, equipped_weapon, sound_muted) present"
else
    fail "p1-storage-keys" "missing storage markers:$missing"
fi

waves=$(node -e "import('./src/config.js').then((m) => console.log(m.CONFIG.WAVES.length)).catch(() => console.log(-1))" 2>/dev/null)
if [ "$waves" = "30" ]; then
    ok "p1-phase-h-waves" "CONFIG.WAVES defines 30 waves"
elif [ "$waves" = "-1" ] || [ -z "$waves" ]; then
    if grep -qE "Wave ?30|wave: ?30|WAVES\.length" src/config.js 2>/dev/null; then
        warn "p1-phase-h-waves" "could not load config.js in Node; grep marker found"
    else
        fail "p1-phase-h-waves" "no 30-wave marker in src/config.js"
    fi
else
    fail "p1-phase-h-waves" "CONFIG.WAVES has $waves waves (Phase H needs 30)"
fi

if grep -qE "class[[:space:]]+VanceBoss" src/enemy.js 2>/dev/null; then
    ok "p1-phase-i-vance" "VanceBoss class in src/enemy.js"
else
    fail "p1-phase-i-vance" "no VanceBoss class in src/enemy.js (Phase I missing)"
fi

# Phase J hooks into Dr. Vance's defeat through this event.
if grep -q "boss:defeated" src/scenes/game.js 2>/dev/null && grep -q "kind === 'vance'" src/scenes/game.js 2>/dev/null; then
    ok "p1-phase-i-hook" "'boss:defeated' is dispatched when Dr. Vance falls"
else
    fail "p1-phase-i-hook" "no 'boss:defeated' dispatch for Dr. Vance in src/scenes/game.js"
fi

# ----- P1c: save schema still v1 ----------------------------------------------
if grep -rqE "schemaVersion[\"']?[[:space:]]*[:=][[:space:]]*2|SAVE_SCHEMA_VERSION[[:space:]]*[:=][[:space:]]*2" src/ 2>/dev/null; then
    fail "p1c-schema-v1" "save schema is already v2"
else
    ok "p1c-schema-v1" "save schema is still v1"
fi

# ----- P1d: Phase J not yet executed (git history is the source of truth) -----
if git log --oneline --all 2>/dev/null | grep -qiE "Phase J"; then
    fail "phase-j-committed" "Commit 'Phase J' found in git history — Phase J already executed"
else
    ok "phase-j-committed" "No 'Phase J' commit — Phase J not yet executed"
fi

# ----- P2 / P3: build and tests -------------------------------------------------
if [ "$QUICK" -eq 1 ]; then
    warn "p2-build" "skipped (--quick)"
    warn "p3-tests" "skipped (--quick)"
elif [ -d node_modules ]; then
    build_out=$(npm run build 2>&1)
    build_rc=$?
    if [ $build_rc -ne 0 ]; then
        fail "p2-build" "npm run build failed (exit $build_rc)"
    elif printf '%s' "$build_out" | grep -qiE "warn|\(!\)|error"; then
        fail "p2-build" "npm run build printed warnings or errors"
    else
        ok "p2-build" "npm run build: 0 warnings, 0 errors"
    fi

    test_out=$(npm test 2>&1)
    test_rc=$?
    passed=$(printf '%s' "$test_out" | grep -oE "[0-9]+ passed" | tail -1)
    if [ $test_rc -eq 0 ]; then
        ok "p3-tests" "npm test: ${passed:-passed}"
    elif printf '%s' "$test_out" | grep -qiE "Executable doesn't exist|browserType.launch|EADDRINUSE"; then
        env_fail "p3-tests" "npm test could not start (browser missing or port 3000 busy)"
    else
        failed=$(printf '%s' "$test_out" | grep -oE "[0-9]+ failed" | tail -1)
        fail "p3-tests" "npm test failed (${failed:-exit $test_rc})"
    fi
else
    env_fail "p2-build" "skipped: no node_modules"
fi

# ----- Result -------------------------------------------------------------------
if [ "$FAILS" -eq 0 ]; then
    STATUS="OK"; EXIT=0
elif [ "$FAILS" -eq "$ENV_ERROR" ]; then
    STATUS="STOP"; EXIT=2
else
    STATUS="STOP"; EXIT=1
fi

if [ "$JSON" -eq 1 ]; then
    printf '{"status":"%s","exit":%d,"checks":%d,"fails":%d,"env_errors":%d,"results":[%s]}\n' \
        "$STATUS" "$EXIT" "$CHECKS" "$FAILS" "$ENV_ERROR" "$JSON_ITEMS"
elif [ "$STATUS" = "OK" ]; then
    echo "pre-phase-j-check: OK ($CHECKS checks) — Phase J may run"
else
    echo "pre-phase-j-check: STOP ($FAILS failed, $ENV_ERROR env:$FAILED_IDS)"
fi
exit $EXIT
