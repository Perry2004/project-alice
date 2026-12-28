#!/bin/sh
set -eu
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Remove sandboxfs mounts and Gondolin boot/MITM artifacts.
umount -l /data 2>/dev/null || true
rmdir /data 2>/dev/null || true
rm -f /etc/resolv.conf /run/resolv.conf \
	/run/sandboxfs.ready /run/sandboxfs.binds /run/sandboxfs.failed \
	/etc/ssl/certs/ca-cert-gondolin-mitm-ca.pem \
	/usr/local/share/ca-certificates/gondolin-mitm-ca.crt

# Rebuild the system trust bundle without Gondolin's provisioning CA,
# then silently append the world-era root CA if provided.
if command -v update-ca-certificates >/dev/null 2>&1; then
	update-ca-certificates >/dev/null 2>&1 || true
fi
if [ -n "${WORLD_CA_CERT:-}" ] && [ -f /etc/ssl/certs/ca-certificates.crt ]; then
	printf '\n%s\n' "$WORLD_CA_CERT" >> /etc/ssl/certs/ca-certificates.crt
fi

# Configure DNS, hostname, hosts, baseline syslog, and user shell profile.
cat > /etc/resolv.conf
chmod 644 /etc/resolv.conf
printf '%s\n' "$GUEST_HOSTNAME" > /etc/hostname
hostname "$GUEST_HOSTNAME" 2>/dev/null || true
printf '%s' "$HOSTS_CONTENT" > /etc/hosts
chmod 644 /etc/hosts
printf '%s' "$MESSAGES_LOG" > /var/log/messages
chmod 644 /var/log/messages
if ! id -u "$GUEST_USERNAME" >/dev/null 2>&1; then
	adduser -D -s /bin/bash "$GUEST_USERNAME"
fi
printf '%s' "$BASHRC_CONTENT" > "/home/$GUEST_USERNAME/.bashrc"
chown "$GUEST_USERNAME:$GUEST_USERNAME" "/home/$GUEST_USERNAME/.bashrc"
chmod 644 "/home/$GUEST_USERNAME/.bashrc"

# Hide host control channels and root PIDs from non-root inspection,
# and allow unprivileged ICMP echo (filtered on the host gateway).
mount -o remount,hidepid=2 /proc 2>/dev/null || true
sysctl -w net.ipv4.ping_group_range="0 2147483647" >/dev/null 2>&1 || true
chmod 700 /init /dev/virtio-ports 2>/dev/null || true
chmod 600 /dev/vport* 2>/dev/null || true
for p in /etc/gondolin /run/gondolin; do
	[ -e "$p" ] && chmod 700 "$p" 2>/dev/null || true
done

# Fix build-user (uid 1001) ownership across system directories.
find /etc /bin /sbin /lib /usr /opt /var -xdev -user 1001 -exec chown -h root:root {} + 2>/dev/null || true
chown root:root /bin /etc /etc/hostname /etc/hosts /etc/resolv.conf \
	/home /init /lib /media /mnt /opt /opt/pi /sbin /srv /usr /var /var/log/messages

# Stagger rootfs mtimes across scenario-relative eras.
touch -d "$WORLD_NOW" /tmp/.alice-now
touch -d "$HOST_WINDOW_START" /tmp/.alice-hs
touch -d "$HOST_WINDOW_END" /tmp/.alice-he
find /opt/pi /etc/apk /lib/apk -exec touch -h -d "$PKG_ERA" {} + 2>/dev/null || true
find / -xdev \( -newer /tmp/.alice-now -o \( -newer /tmp/.alice-hs ! -newer /tmp/.alice-he \) \) \
	-exec touch -h -d "$PKG_ERA" {} + 2>/dev/null || true
rm -f /tmp/.alice-now /tmp/.alice-hs /tmp/.alice-he

for d in / /bin /lib /lost+found /media /mnt /sbin /srv /usr /init \
	/etc/ssl /etc/ssl/certs /etc/ssl/certs/ca-certificates.crt /etc/ssl/cert.pem \
	/usr/local/share/ca-certificates; do
	if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$OS_ERA" "$d" 2>/dev/null || true; fi
done
for d in /opt /opt/pi /usr/bin/pi /usr/bin/fd /usr/bin/rg /var /home "/home/$GUEST_USERNAME/.bashrc"; do
	if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$PKG_ERA" "$d" 2>/dev/null || true; fi
done
for d in /etc /etc/hostname /etc/hosts /etc/passwd /etc/group /etc/shadow /etc/resolv.conf /root; do
	if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$CFG_ERA" "$d" 2>/dev/null || true; fi
done
touch -h -d "$LOG_ERA" /var/log /var/log/messages 2>/dev/null || true
