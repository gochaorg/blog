#!/usr/bin/env bash
set -euo pipefail

# Единая точка входа для всех специальных образов практик.
# Образ собирается с ENV POSIX_PRACTICE_ID и POSIX_PRACTICE_MODULE.

PRACTICE_ID="${POSIX_PRACTICE_ID:-}"
PRACTICE_MODULE="${POSIX_PRACTICE_MODULE:-}"
BASE_ENTRYPOINT="/usr/local/bin/posix-lab-entrypoint"

if [ -z "${PRACTICE_ID}" ] || [ -z "${PRACTICE_MODULE}" ]; then
    echo "Ошибка: в образе не заданы POSIX_PRACTICE_ID/POSIX_PRACTICE_MODULE." >&2
    exit 1
fi

# Любая явная команда выполняется как обычно (удобно для проверок и отладки),
# но через entrypoint базового стенда — чтобы sshd и vsftpd тоже были запущены.
if [ "$#" -gt 0 ] && [ "$1" != "posix-practice-shell" ]; then
    exec "${BASE_ENTRYPOINT}" "$@"
fi

WORKDIR="/tmp/posix-practice/${PRACTICE_ID}"
mkdir -p "${WORKDIR}"
cd "${WORKDIR}"

printf '%s\n' \
    '============================================================' \
    "Практика ${PRACTICE_ID}" \
    'Материалы курса уже внутри образа: /lab' \
    "  /lab/${PRACTICE_MODULE}/practice/practice.md" \
    "  /lab/${PRACTICE_MODULE}/theory/theory.md" \
    '  /lab/plan.md' \
    "Рабочий каталог: ${WORKDIR}" \
    'Выход из контейнера: exit или Ctrl+D' \
    '============================================================'

if [ -t 0 ] && [ -t 1 ]; then
    exec "${BASE_ENTRYPOINT}" bash -i
fi
exec "${BASE_ENTRYPOINT}" bash
