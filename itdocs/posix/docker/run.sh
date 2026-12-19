#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAB_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
IMAGE="${POSIX_LAB_IMAGE:-posix-lab}"
SSH_PORT="${POSIX_SSH_PORT:-2222}"
FTP_PORT="${POSIX_FTP_PORT:-2121}"

if ! docker image inspect "${IMAGE}" >/dev/null 2>&1; then
    echo "Образ ${IMAGE} не найден — собираю..."
    docker build -t "${IMAGE}" "${SCRIPT_DIR}"
fi

exec docker run --rm -it \
    --cap-add=SYS_PTRACE \
    --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
    -p "127.0.0.1:${SSH_PORT}:22" \
    -p "127.0.0.1:${FTP_PORT}:21" \
    -p "127.0.0.1:21000-21010:21000-21010" \
    -e "POSIX_LAB_START_SSH=${POSIX_LAB_START_SSH:-1}" \
    -e "POSIX_LAB_START_FTP=${POSIX_LAB_START_FTP:-1}" \
    -v "${LAB_ROOT}:/lab" \
    -w /lab \
    "${IMAGE}" \
    bash
