#!/bin/sh
set -eu
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
mode="$1"
model="$2"
thinking="$3"
session_file="${4:-}"
shift 4
if [ "$mode" = "rpc" ]; then
	if [ -n "$session_file" ]; then
		exec pi --mode rpc --session ".pi/sessions/$session_file" --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking"
	fi
	exec pi --mode rpc --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking"
fi
if [ -n "$session_file" ]; then
	exec pi --mode json --session ".pi/sessions/$session_file" --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking" -- "$1" </dev/null
fi
exec pi --mode json --session-dir .pi/sessions --provider local --model "$model" --thinking "$thinking" -- "$1" </dev/null
