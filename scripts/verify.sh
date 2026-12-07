#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."

failures=0
run() {
  echo ""
  echo "== $1 =="
  shift
  if "$@"; then
    echo "PASS"
  else
    echo "FAIL"
    failures=$((failures + 1))
  fi
}

run "TypeScript typecheck" npm run typecheck
run "Production build" npm run build
run "Node/API/frontend tests" npx vitest run
run "ASP.NET web host" node scripts/verify-webhost.mjs
run "PHP adapter tests" php services/provider-gateway/tests/run.php
run ".NET policy tests" dotnet test services/policy-engine/tests/HacingHub.PolicyEngine.Tests.csproj --nologo

if [ -x services/ai-worker/.venv/bin/python ]; then
  run "Python worker tests" bash -c 'cd services/ai-worker && .venv/bin/python -m pytest -q'
else
  echo ""
  echo "== Python worker tests =="
  echo "SKIP: create services/ai-worker/.venv to run pytest"
fi

echo ""
if [ "$failures" -eq 0 ]; then
  echo "All verification suites passed."
else
  echo "$failures verification suite(s) failed."
fi
exit "$failures"
