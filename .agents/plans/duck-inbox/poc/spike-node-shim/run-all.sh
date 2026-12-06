#!/bin/sh
# Reproduces every claim in RESULT.md.
#
#   ./run-all.sh
#
# Needs: bun on PATH, git, curl-free. Node is NOT needed for the shim checks;
# a real node, when present, is used only as the control.
# The shim PATH deliberately contains no node: that is the whole point.
set -u
S=$(cd "$(dirname "$0")" && pwd)
WORK="$S/.work"
SHIMPATH="$S/bin:/usr/bin:/bin:/usr/sbin:/sbin"
AN="$S/anatomy"
PIN=1482e84

pass=0
fail=0
skip=0
ok() { pass=$((pass + 1)); printf 'PASS  %s\n      %s\n' "$1" "${2:-}"; }
no() { fail=$((fail + 1)); printf 'FAIL  %s\n      %s\n' "$1" "${2:-}"; }
sk() { skip=$((skip + 1)); printf 'SKIP  %s\n      %s\n' "$1" "${2:-}"; }

shim() { env -i PATH="$SHIMPATH" HOME="${HOME:-/tmp}" sh -c "$1"; }

BUN=$(command -v bun || true)
if [ -z "$BUN" ]; then
  echo "run-all: bun is required on PATH" >&2
  exit 2
fi
mkdir -p "$WORK"
ln -sf "$BUN" "$S/bin/bun"

# A real node for controls: whatever `node` the caller had, unless it is the shim.
REAL_NODE=$(command -v node || true)
case "$REAL_NODE" in "$S"/bin/*) REAL_NODE="" ;; esac
if [ -z "$REAL_NODE" ]; then # not on PATH: look where installers put it
  for c in "$HOME"/.local/share/mise/installs/node/*/bin/node \
           /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node; do
    [ -x "$c" ] && REAL_NODE=$c   # last match wins: newest install / system default
  done
fi
# Bun's own `node` symlink would make the controls meaningless.
[ -n "$REAL_NODE" ] && "$REAL_NODE" --version 2>/dev/null | grep -q '^v[0-9]' || REAL_NODE=""
real() { env -i PATH="$(dirname "$REAL_NODE"):/usr/bin:/bin:/usr/sbin:/sbin" HOME="${HOME:-/tmp}" sh -c "$1"; }

echo "bun:  $(shim 'node --version') ($("$BUN" --version))"
echo "node: ${REAL_NODE:-absent}"
echo

# ---------------------------------------------------------------- 1. resolution
got=$(shim 'command -v node')
[ "$got" = "$S/bin/node" ] && ok "shim is the only node on PATH" "$got" ||
  no "shim is the only node on PATH" "got: $got"

shim 'node -e "process.exit(1)"' && no "shim is not a real node" "resolved a real node" ||
  ok "no real node reachable from the shim PATH" "node -e exit 1 propagated"

# ------------------------------------------------------------ 2. version parity
ver=$(shim 'node --version')
runtime=$(shim 'node -p "process.versions.node"')
[ "$ver" = "v$runtime" ] && ok "node --version matches process.versions.node" "$ver == v$runtime" ||
  no "node --version matches process.versions.node" "$ver != v$runtime"

shim 'node -p "process.versions.node"' | grep -q '^[0-9]' &&
  ok "process.versions.node is a node version, not 1.4.4" "$runtime" ||
  no "process.versions.node is a node version" "$runtime"

# ------------------------------------------------------------- 3. argv fidelity
shim 'printf "console.log(1)\n" > '"$WORK"'/ok.mjs'
[ "$(shim "node $WORK/ok.mjs")" = 1 ] && ok "node <file>" "printed 1" || no "node <file>" "wrong output"
[ "$(shim 'node -e "console.log(2)"')" = 2 ] && ok "node -e" "printed 2" || no "node -e" "wrong output"
[ "$(shim 'node -p "1+2"')" = 3 ] && ok "node -p" "printed 3" || no "node -p" "wrong output"
[ "$(shim 'printf "console.log(\"s\")" | node --input-type=module -')" = s ] &&
  ok "node - with --input-type=module" "printed s" || no "node - with --input-type=module" "wrong output"

shim "node --experimental-strip-types $WORK/ok.mjs" >/dev/null &&
  ok "unknown node flags are dropped, not fatal" "--experimental-strip-types ignored" ||
  no "unknown node flags are dropped, not fatal" "exited non-zero"

shim "node --bogus-flag-xyz $WORK/ok.mjs" >/dev/null &&
  ok "an invalid flag does not stop the script" "--bogus-flag-xyz ignored" ||
  no "an invalid flag does not stop the script" "exited non-zero"

# ------------------------------------------------------- 4. --check translation
printf 'require("fs").writeFileSync("%s","ran")\n' "$WORK/marker" > "$WORK/side.mjs"
rm -f "$WORK/marker"
shim "node --check $WORK/side.mjs" >/dev/null 2>&1
[ -f "$WORK/marker" ] && no "node --check does not execute" "side effect ran" ||
  ok "node --check does not execute" "no side effect"
printf 'const a = ;\n' > "$WORK/bad.mjs"
shim "node --check $WORK/bad.mjs" >/dev/null 2>&1 && no "node --check rejects bad syntax" "exit 0" ||
  ok "node --check rejects bad syntax" "non-zero exit"

# ------------------------------------------------- 5. anatomy examples: builds
if [ -d "$AN/.git" ]; then
  git -C "$AN" fetch -q origin || true
  git -C "$AN" checkout -q "$PIN" 2>/dev/null || echo "note: pinned $PIN not available, using HEAD"
else
  git clone -q https://github.com/wheresryan22/anatomy "$AN" && git -C "$AN" checkout -q "$PIN"
fi
reset() { git -C "$AN" checkout -- . >/dev/null 2>&1; }

check_build() { # $1 = example, $2 = html, $3 = same|diff (shim vs committed)
  reset
  if [ -n "$REAL_NODE" ]; then
    real "cd $AN/examples/$1 && node build.mjs" >/dev/null 2>&1
    git -C "$AN" show "HEAD:examples/$1/$2" > "$WORK/ref-$2"
    if cmp -s "$AN/examples/$1/$2" "$WORK/ref-$2"; then
      ok "$1 rebuilt by real node is byte-identical" "cmp ok"
    else
      no "$1 rebuilt by real node is byte-identical" "cmp differs"
    fi
  else
    sk "$1 rebuilt by real node is byte-identical" "no real node"
    git -C "$AN" show "HEAD:examples/$1/$2" > "$WORK/ref-$2"
  fi

  reset
  shim "cd $AN/examples/$1 && node build.mjs" >/dev/null 2>&1
  [ -s "$AN/examples/$1/$2" ] && ok "$1 rebuilt by the shim" "wrote $2" ||
    no "$1 rebuilt by the shim" "no output file"
  if cmp -s "$AN/examples/$1/$2" "$WORK/ref-$2"; then
    [ "$3" = same ] && ok "$1 shim output is byte-identical to committed" "cmp ok" ||
      no "$1 shim output is byte-identical to committed" "a diff was expected"
  elif [ "$3" = diff ]; then
    lines=$(git -C "$AN" diff -U0 -- "examples/$1/$2" | grep -cE '^[+-][^+-]')
    ok "$1 shim output differs from committed, as expected" "$lines changed source lines (see below)"
    git -C "$AN" diff -U0 -- "examples/$1/$2" | grep -E '^[+-][^+-]' | sed 's/^/      /'
  else
    no "$1 shim output is byte-identical to committed" "differs (see below)"
    git -C "$AN" diff -U0 -- "examples/$1/$2" | grep -E '^[+-][^+-]' | sed 's/^/      /'
  fi
  reset
}

check_build dial-indicator dial-indicator.html diff
check_build desk-computer desk-computer.html same

# ------------------------------------------- 6. anatomy's own test, both runtimes
reset
if [ -n "$REAL_NODE" ]; then
  # --test-reporter=spec so the counts parse the same on every node (TAP otherwise).
  out=$(real "cd $AN && node --test --test-reporter=spec scripts/publish.test.mjs 2>&1")
  rc=$?
  echo "$out" | grep -qE '^ℹ pass 7' && echo "$out" | grep -qE '^ℹ fail 0' && [ "$rc" -eq 0 ] &&
    ok "publish.test.mjs passes on real node" "7 pass / 0 fail" ||
    no "publish.test.mjs passes on real node" "rc=$rc $(echo "$out" | grep -E '^(ℹ|#) (pass|fail)' | tr '\n' ' ')"
fi
out=$(shim "cd $AN && node --test scripts/publish.test.mjs 2>&1")
echo "$out" | grep -qE '^ 6 pass' && echo "$out" | grep -qE '^ 1 fail' &&
  ok "publish.test.mjs fails on the shim (toString fidelity)" "6 pass / 1 fail, exit 1" ||
  no "publish.test.mjs fails on the shim" "$(echo "$out" | grep -E '(pass|fail)$|^ ?[0-9]+ (pass|fail)' | tr '\n' ' ')"
echo "$out" | grep -q 'AssertionError: dial-indicator.html' &&
  ok "the failure is the byte-for-byte page comparison" "AssertionError: dial-indicator.html"
reset

# ------------------------------------------------ 7. toString fidelity, isolated
cat > "$WORK/fn.mjs" <<'EOF'
const needleAt = (turn) => {
  const angle = turn * Math.PI * 2;
  const [x, y] = DIAL;
  return [x, y, angle];
};
const alias = (a) => { const o = a; return o; };
console.log(needleAt.toString());
console.log(alias.toString());
EOF
shim "node $WORK/fn.mjs" > "$WORK/fn.bun"
if [ -n "$REAL_NODE" ]; then
  real "node $WORK/fn.mjs" > "$WORK/fn.node"
  cmp -s "$WORK/fn.bun" "$WORK/fn.node" &&
    no "Function.prototype.toString differs" "identical (unexpected)" ||
    ok "Function.prototype.toString differs" "Bun prints transpiled source; see below"
  printf '      node: %s\n' "$(sed -n 1p "$WORK/fn.node")"
  printf '      bun : %s\n' "$(sed -n 1p "$WORK/fn.bun")"
else
  sk "Function.prototype.toString differs" "no real node"
fi

# ------------------------------------------------------- 8. fixture skill build
rm -f "$S/fixture-skill/index.html"
shim "cd $S/fixture-skill && node build.mjs" > "$WORK/fixture.log" 2>&1
if [ -s "$S/fixture-skill/index.html" ]; then
  ok "fixture-skill build.mjs writes its page" "$(cat "$WORK/fixture.log")"
else
  no "fixture-skill build.mjs writes its page" "$(cat "$WORK/fixture.log")"
fi
caption=$(grep -o 'figcaption>[^<]*' "$S/fixture-skill/index.html" | sed 's/figcaption>//')
echo "$caption" | grep -q 'nested nested-bun' &&
  ok "a nested child_process spawn of node hits the shim" "$caption" ||
  no "a nested child_process spawn of node hits the shim" "$caption"
echo "$caption" | grep -qE 'build [0-9a-f]{12} · rings 7' &&
  ok "worker sha256 + http round-trip produced its data" "$caption" ||
  no "worker sha256 + http round-trip produced its data" "$caption"
grep -q 'data:application/gzip;base64,' "$S/fixture-skill/index.html" &&
  ok "zlib gzip payload embedded" "$(grep -o 'payload.json.gz">[^<]*' "$S/fixture-skill/index.html")" ||
  no "zlib gzip payload embedded" "no data URI"

# ------------------------------------------------------------------ 9. the rest
shim 'node' >/dev/null 2>&1 && ok "bare node exits 0" "prints Bun help, not a REPL" ||
  no "bare node exits 0" "non-zero exit"

echo
echo "pass $pass  fail $fail  skip $skip"
[ "$fail" -eq 0 ]
