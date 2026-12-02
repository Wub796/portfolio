#!/usr/bin/env bash
# Every suite in this directory, in the order they need to run, with one summary.
#
# Requires the workspace served and three isolated Chrome listeners:
#   python3 -m http.server 8000 --bind 127.0.0.1
#   Chrome --headless=new --disable-gpu            --remote-debugging-port=9227   (compositor path)
#   Chrome --headless=new --enable-unsafe-swiftshader --use-angle=swiftshader \
#                                              --remote-debugging-port=9228      (software WebGL)
#   Chrome --headless=new --enable-gpu --use-angle=metal --remote-debugging-port=9229
#                                                                                (real GPU)
#
# Usage: bash tests/run-all.sh
set -u

fail=0
run() {
  local name="$1"; shift
  printf '\n── %s\n' "$name"
  if "$@"; then
    printf '   ok\n'
  else
    printf '   FAILED\n'
    fail=1
  fi
}

run "static audit (links, ids, css)"   node tests/audit-static.mjs
run "js syntax"                        bash -c 'for f in js/*.js; do node --check "$f" || exit 1; done'
run "runtime audit (10 pages, router)" node tests/audit-runtime.mjs
run "orbit check (9 pages, metrics)"   node tests/orbit-check.mjs
run "orbit interactions"               node tests/orbit-interactions.mjs
run "orbit fallbacks (mobile, reduced)" node tests/orbit-fallbacks.mjs
run "orbit arrival (software WebGL)"   env ORBIT_CHROME_PORT=9228 node tests/orbit-arrival.mjs
run "sol hero (field, station, planets)" env SOL_CHROME_PORT=9228 node tests/sol-check.mjs
run "sol cold load (field, no-JS, reduced)" node tests/sol-cold-load.mjs
run "motion refinements"               node tests/motion-refinements.mjs
run "animation probe (compositor)"     node tests/anim-probe.mjs
run "portfolio checks (widgets)"       node tests/portfolio-check.mjs
run "accessibility tree and touch"     node tests/a11y-mobile.mjs
run "real-GPU motion and pacing"       node tests/gpu-motion.mjs

printf '\n'
if [ "$fail" -eq 0 ]; then
  printf 'ALL SUITES PASSED\n'
else
  printf 'SOME SUITES FAILED\n'
fi
exit "$fail"
