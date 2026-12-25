#!/bin/sh
set -eu
qemu_bin="$1"
rtc_opt="$2"
shift 2
n=$#
i=0
expect_append=0
while [ "$i" -lt "$n" ]; do
	arg="$1"
	shift
	i=$((i + 1))
	if [ "$expect_append" -eq 1 ]; then
		clean=""
		for tok in $arg; do
			case "$tok" in
				sandboxfs.mount=*|sandboxfs.bind=*) continue ;;
			esac
			clean="${clean:+$clean }$tok"
		done
		set -- "$@" "$clean"
		expect_append=0
	else
		set -- "$@" "$arg"
		if [ "$arg" = "-append" ]; then expect_append=1; fi
	fi
done
if [ -n "$rtc_opt" ]; then
	exec "$qemu_bin" -rtc "$rtc_opt" "$@"
fi
exec "$qemu_bin" "$@"
