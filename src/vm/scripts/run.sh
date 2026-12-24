#!/bin/sh
set -eu
umask 077
mkdir -p .pi/agent
cat > .pi/agent/models.json
status=0
pi --session-dir .pi/sessions --model "local/$1" --thinking "$3" -p "$2" >/dev/null || status=$?
cat .pi/sessions/*.jsonl
exit "$status"
