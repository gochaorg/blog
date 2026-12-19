#!/usr/bin/env bash
set -euo pipefail

# Запускаем sshd, если не отключён через POSIX_LAB_START_SSH=0.
if [ "${POSIX_LAB_START_SSH:-1}" = "1" ]; then
    sudo mkdir -p /run/sshd
    sudo /usr/sbin/sshd
fi

# Запускаем vsftpd, если не отключён через POSIX_LAB_START_FTP=0.
if [ "${POSIX_LAB_START_FTP:-1}" = "1" ]; then
    sudo mkdir -p /var/run/vsftpd/empty
    sudo /usr/sbin/vsftpd /etc/vsftpd.conf
fi

if [ "$#" -eq 0 ]; then
    set -- bash
fi

exec "$@"
