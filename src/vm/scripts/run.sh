#!/bin/sh
set -eu
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
mode="$1"
model="$2"
thinking="$3"
shift 3
if [ "$mode" = "tui" ]; then
	TERM="$1"
	COLORTERM="$2"
	export TERM COLORTERM
	shift 2
	if [ "$#" -gt 0 ]; then
		exec pi --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking" -- "$1"
	fi
	exec pi --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking"
fi
exec pi --mode json --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking" -- "$1" </dev/null
