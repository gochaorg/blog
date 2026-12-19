#!/usr/bin/env bash
set -euo pipefail

# Скрипт запуска практики 02: собирает специальный образ на базе posix-lab
# и открывает интерактивный терминал в подготовленном контейнере.

PRACTICE_ID="02"
PRACTICE_MODULE="02-basic-operations"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
LAB_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BASE_IMAGE="${POSIX_LAB_IMAGE:-posix-lab}"
PRACTICE_IMAGE="${POSIX_PRACTICE_IMAGE:-posix-lab-practice-02}"
DOCKERFILE="${LAB_ROOT}/docker/Dockerfile.practice"
SSH_PORT="${POSIX_SSH_PORT:-2222}"
FTP_PORT="${POSIX_FTP_PORT:-2121}"

if ! command -v docker >/dev/null 2>&1; then
    echo "Ошибка: команда docker не найдена. Установите Docker и повторите запуск." >&2
    exit 1
fi

if ! docker image inspect "${BASE_IMAGE}" >/dev/null 2>&1; then
    echo "Базовый образ ${BASE_IMAGE} не найден — собираю..."
    docker build -t "${BASE_IMAGE}" "${LAB_ROOT}/docker"
fi

echo "Собираю образ практики 02: ${PRACTICE_IMAGE}..."
docker build --quiet \
    --build-arg "BASE_IMAGE=${BASE_IMAGE}" \
    --build-arg "PRACTICE_ID=${PRACTICE_ID}" \
    --build-arg "PRACTICE_MODULE=${PRACTICE_MODULE}" \
    -f "${DOCKERFILE}" \
    -t "${PRACTICE_IMAGE}" \
    "${LAB_ROOT}" >/dev/null

echo "Запускаю контейнер практики 02. Для выхода введите exit или нажмите Ctrl+D."
exec docker run --rm -it \
    --cap-add=SYS_PTRACE \
    --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
    -p "127.0.0.1:${SSH_PORT}:22" \
    -p "127.0.0.1:${FTP_PORT}:21" \
    -p "127.0.0.1:21000-21010:21000-21010" \
    "${PRACTICE_IMAGE}"
