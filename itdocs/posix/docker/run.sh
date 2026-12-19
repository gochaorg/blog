#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAB_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
IMAGE="${POSIX_LAB_IMAGE:-posix-lab}"

if ! docker image inspect "${IMAGE}" >/dev/null 2>&1; then
    echo "Образ ${IMAGE} не найден — собираю..."
    docker build -t "${IMAGE}" "${SCRIPT_DIR}"
fi

exec docker run --rm -it \
    --cap-add=SYS_PTRACE \
    -v "${LAB_ROOT}:/lab" \
    -w /lab \
    "${IMAGE}" \
    bash
