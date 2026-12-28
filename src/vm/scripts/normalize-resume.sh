#!/bin/sh
set -eu
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Remove fresh Gondolin boot/MITM artifacts without touching user files or mtimes.
umount -l /data 2>/dev/null || true
rmdir /data 2>/dev/null || true
rm -f /etc/resolv.conf /run/resolv.conf \
	/run/sandboxfs.ready /run/sandboxfs.binds /run/sandboxfs.failed \
	/etc/ssl/certs/ca-cert-gondolin-mitm-ca.pem \
	/usr/local/share/ca-certificates/gondolin-mitm-ca.crt

# Rebuild the system trust bundle cleanly and append the current session's CA cert.
if command -v update-ca-certificates >/dev/null 2>&1; then
	update-ca-certificates >/dev/null 2>&1 || true
fi
if [ -n "${WORLD_CA_CERT:-}" ] && [ -f /etc/ssl/certs/ca-certificates.crt ]; then
	printf '\n%s\n' "$WORLD_CA_CERT" >> /etc/ssl/certs/ca-certificates.crt
fi

# Refresh runtime DNS, hostname, and hosts.
cat > /etc/resolv.conf
chmod 644 /etc/resolv.conf
printf '%s\n' "$GUEST_HOSTNAME" > /etc/hostname
hostname "$GUEST_HOSTNAME" 2>/dev/null || true
printf '%s' "$HOSTS_CONTENT" > /etc/hosts
chmod 644 /etc/hosts
if ! id -u "$GUEST_USERNAME" >/dev/null 2>&1; then
	adduser -D -s /bin/bash "$GUEST_USERNAME"
fi

# Re-apply runtime proc/ICMP/device hardening.
mount -o remount,hidepid=2 /proc 2>/dev/null || true
sysctl -w net.ipv4.ping_group_range="0 2147483647" >/dev/null 2>&1 || true
chmod 700 /init /dev/virtio-ports 2>/dev/null || true
chmod 600 /dev/vport* 2>/dev/null || true
for p in /etc/gondolin /run/gondolin; do
	[ -e "$p" ] && chmod 700 "$p" 2>/dev/null || true
done
