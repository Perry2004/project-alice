#!/bin/sh
set -e
resize2fs /dev/vda
sed -i '/community/s/^#//' /etc/apk/repositories
apk add --no-cache fd ripgrep iproute2 bind-tools procps-ng jq file less lsof
npm install --prefix /opt/pi --ignore-scripts --no-audit --no-fund @earendil-works/pi-coding-agent@1.10.0
ln -s /opt/pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js /usr/bin/pi
rm -rf /root/.npm /root/.cache
# alpine-base ships these outside the package database.
rm -rf /usr/lib/python* /usr/lib/libpython* /usr/lib/node_modules /usr/lib/ssh /usr/bin/python* /usr/bin/uv* /usr/bin/npm /usr/bin/npx /usr/bin/ssh* /usr/sbin/sshd /usr/bin/scp /usr/bin/sftp
adduser -D -s /bin/bash alice
sync
