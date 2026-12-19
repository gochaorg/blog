#!/usr/bin/env bash
set -euo pipefail

# Практика 09 выполняется в терминале хоста, где доступен Docker-демон.
# Скрипт проверяет Docker, собирает базовый образ и образ материалов практики,
# создаёт рабочую папку на хосте и открывает интерактивную оболочку.

PRACTICE_ID="09"
PRACTICE_MODULE="09-docker"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
LAB_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BASE_IMAGE="${POSIX_LAB_IMAGE:-posix-lab}"
PRACTICE_IMAGE="${POSIX_PRACTICE_IMAGE:-posix-lab-practice-09}"
DOCKERFILE="${LAB_ROOT}/docker/Dockerfile.practice"
WORKDIR="${POSIX_DOCKER_PRACTICE_DIR:-${HOME}/posix-docker-practice}"

if ! command -v docker >/dev/null 2>&1; then
    echo "Ошибка: команда docker не найдена. Установите Docker и повторите запуск." >&2
    exit 1
fi

if ! docker info >/dev/null 2>&1; then
    echo "Ошибка: Docker-демон недоступен. Запустите Docker и повторите." >&2
    exit 1
fi

if ! docker image inspect "${BASE_IMAGE}" >/dev/null 2>&1; then
    echo "Базовый образ ${BASE_IMAGE} не найден — собираю..."
    docker build -t "${BASE_IMAGE}" "${LAB_ROOT}/docker"
fi

echo "Собираю образ материалов практики 09: ${PRACTICE_IMAGE}..."
docker build --quiet \
    --build-arg "BASE_IMAGE=${BASE_IMAGE}" \
    --build-arg "PRACTICE_ID=${PRACTICE_ID}" \
    --build-arg "PRACTICE_MODULE=${PRACTICE_MODULE}" \
    -f "${DOCKERFILE}" \
    -t "${PRACTICE_IMAGE}" \
    "${LAB_ROOT}" >/dev/null

mkdir -p "${WORKDIR}"
cd "${WORKDIR}"

printf '%s\n' \
    '============================================================' \
    'Практика 09. Docker' \
    "Образ материалов: ${PRACTICE_IMAGE} (материалы курса в /lab)" \
    "Базовый образ для заданий: ${BASE_IMAGE}" \
    "Рабочий каталог на хосте: ${WORKDIR}" \
    'Практика выполняется в терминале хоста: доступ к Docker проверен.' \
    'Выход из подготовленной оболочки: exit или Ctrl+D' \
    '============================================================'

if [ -t 0 ] && [ -t 1 ]; then
    exec bash -i
fi
exec bash
