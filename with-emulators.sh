#!/bin/bash
# Démarre les simulateurs (comptes + base de données), lance la commande donnée, puis les arrête.
#   ./with-emulators.sh node --test tests/rules.test.js
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
LOG="${EMU_LOG:-${TMPDIR:-/tmp}/seuil-simulateurs.log}"
cd "$HERE" || exit 1
up() { curl -s -m 2 -o /dev/null http://127.0.0.1:8080/ && curl -s -m 2 -o /dev/null http://127.0.0.1:9099/; }
started=0
if ! up; then
  "$HERE/node_modules/.bin/firebase" emulators:start --only auth,firestore --project demo-seuil > "$LOG" 2>&1 &
  EMU_PID=$!
  started=1
  for i in $(seq 1 90); do
    sleep 1
    if up; then break; fi
    if ! kill -0 "$EMU_PID" 2>/dev/null; then echo "simulateurs arrêtés au démarrage"; tail -5 "$LOG"; exit 1; fi
  done
fi
"$@"
code=$?
if [ "$started" = 1 ]; then
  kill -INT "$EMU_PID" 2>/dev/null
  for i in $(seq 1 20); do kill -0 "$EMU_PID" 2>/dev/null || break; sleep 0.5; done
  kill -KILL "$EMU_PID" 2>/dev/null
fi
exit $code
