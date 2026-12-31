#!/bin/zsh
# Checks the package in the current folder. Prints only the output of what fails.
set -u
failed=0

check() {
  local name=$1 out
  shift
  if out=$("$@" 2>&1); then
    print "ok    $name"
  else
    failed=1
    print "FAIL  $name"
    print -r -- "$out" | tail -n 80
  fi
}

pnpm exec oxlint --fix . >/dev/null 2>&1 # What it cannot fix is reported below.
check format pnpm exec oxfmt --no-error-on-unmatched-pattern .
check typecheck pnpm typecheck
check test pnpm test
check test:types pnpm test:types
check lint pnpm lint
exit $failed
