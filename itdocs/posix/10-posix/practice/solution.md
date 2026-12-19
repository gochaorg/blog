# Решение уровня 2. Практика 10. POSIX: процессы, потоки и мониторинг

Команды выполняются в контейнере `posix-lab-practice-10` в каталоге
`/tmp/posix-practice/10`.

## Задача 2.1. Управляемый запуск с разделением потоков и тайм-аутом

`worker.c`:

```c
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

static int parse_uint(const char *s, long min, long max, long *out)
{
    char *end = NULL;
    long value;

    errno = 0;
    value = strtol(s, &end, 10);
    if (errno != 0 || end == s || *end != '\0' || value < min || value > max) {
        return -1;
    }
    *out = value;
    return 0;
}

int main(int argc, char **argv)
{
    long exit_code;
    long delay_sec;

    if (argc != 4) {
        fprintf(stderr, "usage: %s <exit_code> <delay_seconds> <message>\n", argv[0]);
        return 2;
    }
    if (parse_uint(argv[1], 0, 255, &exit_code) != 0 ||
        parse_uint(argv[2], 0, 86400, &delay_sec) != 0) {
        fprintf(stderr, "error: invalid exit_code or delay_seconds\n");
        return 2;
    }

    printf("%s\n", argv[3]);
    fflush(stdout);
    fprintf(stderr, "warning: worker running\n");
    fflush(stderr);

    if (delay_sec > 0) {
        sleep((unsigned int)delay_sec);
    }
    return (int)exit_code;
}
```

`run-worker.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail
export LC_ALL=C.UTF-8

usage() {
  echo "usage: $0 <timeout_sec> <exit_code> <delay_seconds> <message>" >&2
}

if [[ $# -ne 4 ]]; then
  usage
  exit 2
fi

timeout_sec="$1"
exit_code="$2"
delay_sec="$3"
message="$4"

if [[ ! "${timeout_sec}" =~ ^[1-9][0-9]*$ ]] ||
   [[ ! "${exit_code}" =~ ^[0-9]+$ ]] || (( exit_code > 255 )) ||
   [[ ! "${delay_sec}" =~ ^[0-9]+$ ]]; then
  echo "error: invalid numeric argument" >&2
  exit 2
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKER="${SCRIPT_DIR}/worker"
if [[ ! -x "${WORKER}" ]]; then
  echo "error: worker not found or not executable: ${WORKER}" >&2
  exit 2
fi

run_dir="${SCRIPT_DIR}/runs/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p "${run_dir}"
stdout_file="${run_dir}/stdout.txt"
stderr_file="${run_dir}/stderr.txt"
result_file="${run_dir}/result.txt"

set +e
timeout -k 1 "${timeout_sec}" \
  "${WORKER}" "${exit_code}" "${delay_sec}" "${message}" \
  >"${stdout_file}" 2>"${stderr_file}"
rc=$?
set -e

status="failed"
wrapper_rc="${rc}"
if [[ "${rc}" -eq 124 || "${rc}" -eq 137 ]]; then
  status="timeout"
  wrapper_rc=124
elif [[ "${rc}" -eq 0 ]]; then
  status="ok"
  wrapper_rc=0
fi

stdout_bytes="$(wc -c < "${stdout_file}" | tr -d '[:space:]')"
stderr_bytes="$(wc -c < "${stderr_file}" | tr -d '[:space:]')"

{
  printf 'status=%s\n' "${status}"
  printf 'exit=%s\n' "${wrapper_rc}"
  printf 'stdout_bytes=%s\n' "${stdout_bytes}"
  printf 'stderr_bytes=%s\n' "${stderr_bytes}"
} > "${result_file}"

printf 'run_dir=%s\n' "${run_dir}"
cat "${result_file}"
exit "${wrapper_rc}"
```

Проверка трёх сценариев и `strace`:

```bash
cd /tmp/posix-practice/10
gcc -Wall -Wextra -O2 -o worker worker.c
chmod +x run-worker.sh

run_case() {
  local label="$1"; shift
  set +e
  ./run-worker.sh "$@" > "/tmp/${label}.out" 2>&1
  local rc=$?
  set -e
  local dir
  dir="$(sed -n 's/^run_dir=//p' "/tmp/${label}.out")"
  {
    echo "=== ${label} (код wrapper: ${rc}) ==="
    cat "/tmp/${label}.out"
    echo '--- stdout.txt ---'
    cat "${dir}/stdout.txt"
    echo '--- stderr.txt ---'
    cat "${dir}/stderr.txt"
  }
}

{
  run_case scenario-ok 5 0 0 'Привет, мир!'
  run_case scenario-fail 5 42 0 'Ошибка внутри worker'
  run_case scenario-timeout 1 0 5 'Слишком долго'
  echo '=== Проверка отсутствия оставшихся worker ==='
  pgrep -af "${PWD}/worker" || echo 'процессов worker нет'
} > report-streams.txt

# strace: worker пишет сообщение в fd 1 и диагностику в fd 2
strace -f -e trace=write -o strace-worker.log \
  ./worker 0 0 'trace me' >/tmp/strace-stdout.txt 2>/tmp/strace-stderr.txt || true
{
  echo '=== strace -f -e trace=write ==='
  cat strace-worker.log
  echo '=== Объяснение ==='
  echo 'stdout (fd 1) и stderr (fd 2) — независимые потоки: сообщение и диагностика разделены.'
  echo 'Код возврата — отдельный статус процесса; тайм-аут завершает процесс сигналом TERM,'
  echo 'а timeout -k 1 через секунду отправляет KILL, если процесс не реагирует.'
  echo 'Ошибку нельзя определять только по тексту stdout: программа может вернуть ненулевой код'
  echo 'без текста или напечатать слово error при успешном завершении. Нужно проверять код возврата'
  echo 'и отдельно анализировать stdout/stderr.'
  echo 'UTF-8 сообщение не искажается благодаря LC_ALL=C.UTF-8 и побайтовому подсчёту wc -c.'
} >> report-streams.txt

cat report-streams.txt
```

## Задача 2.2. Расследование утечки дескрипторов в UNIX-сокет-сервисе

`service.py`:

```python
#!/usr/bin/env python3
import argparse
import os
import signal
import socket
import sys
import time


def fd_count() -> int:
    # os.listdir открывает каталог /proc/self/fd и сам добавляет один fd в список
    return len(os.listdir("/proc/self/fd")) - 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--socket", default="service.sock")
    parser.add_argument("--requests", type=int, default=20)
    parser.add_argument("--mode", choices=("leak", "fixed"), default="leak")
    parser.add_argument("--hold", type=int, default=0)
    args = parser.parse_args()

    os.makedirs("work", exist_ok=True)
    try:
        os.unlink(args.socket)
    except FileNotFoundError:
        pass

    stop = False

    def on_signal(signum, frame):
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(args.socket)
    server.listen(16)
    print(f"ready pid={os.getpid()}", flush=True)

    leaked = []
    try:
        for index in range(1, args.requests + 1):
            conn, _ = server.accept()
            with conn:
                buf = b""
                while b"\n" not in buf:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
                text = buf.decode("utf-8", errors="replace").strip()
                try:
                    number = int(text.split()[1])
                except (IndexError, ValueError):
                    number = index

                path = os.path.join("work", f"req-{number}.tmp")
                f = open(path, "w", encoding="utf-8")
                f.write(text + "\n")
                f.flush()

                read_fd, write_fd = os.pipe()
                os.write(write_fd, b"pipe-data")
                os.read(read_fd, 64)

                if args.mode == "leak":
                    leaked.append((f, read_fd, write_fd))
                else:
                    f.close()
                    os.close(read_fd)
                    os.close(write_fd)

                response = f"ok {number} fd_count={fd_count()}\n"
                conn.sendall(response.encode("utf-8"))

        print(f"done fd_count={fd_count()}", flush=True)
        deadline = time.time() + args.hold
        while not stop and time.time() < deadline:
            time.sleep(0.1)
    finally:
        server.close()
        try:
            os.unlink(args.socket)
        except FileNotFoundError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

`client.py`:

```python
#!/usr/bin/env python3
import argparse
import socket


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--socket", default="service.sock")
    parser.add_argument("--requests", type=int, default=20)
    args = parser.parse_args()

    for number in range(1, args.requests + 1):
        client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        client.connect(args.socket)
        client.sendall(f"req {number}\n".encode("utf-8"))
        data = b""
        while b"\n" not in data:
            chunk = client.recv(4096)
            if not chunk:
                break
            data += chunk
        print(data.decode("utf-8", errors="replace").strip(), flush=True)
        client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

Запуск эксперимента в режиме `leak` и `fixed`:

```bash
cd /tmp/posix-practice/10

run_service_experiment() {
  local mode="$1"
  local label="$2"
  local sock="service-${mode}.sock"

  rm -f "${sock}" "${label}-service.out"
  rm -rf work
  mkdir -p work

  strace -f -e trace=openat,pipe,pipe2,close,socket,bind,listen,accept,accept4 \
    -o "${label}.strace" \
    python3 service.py --socket "${sock}" --requests 20 --mode "${mode}" --hold 60 \
    > "${label}-service.out" 2>&1 &
  local strace_pid=$!

  for _ in $(seq 1 50); do
    grep -q '^ready ' "${label}-service.out" 2>/dev/null && break
    sleep 0.1
  done

  local pid
  pid="$(sed -n 's/^ready pid=//p' "${label}-service.out")"
  local fd_before fd_after
  fd_before="$(ls "/proc/${pid}/fd" | wc -l)"

  echo "=== Режим ${mode}: PID=${pid} ==="
  echo '--- client.py ---'
  python3 client.py --socket "${sock}" --requests 20

  fd_after="$(ls "/proc/${pid}/fd" | wc -l)"
  echo '--- вывод сервиса ---'
  cat "${label}-service.out"
  echo "fd_before=${fd_before} fd_after=${fd_after}"

  echo '--- ссылки /proc/<pid>/fd (фрагмент) ---'
  local links
  links="$(for fd in /proc/${pid}/fd/*; do
    printf '%s -> %s\n' "${fd##*/}" "$(readlink "${fd}")"
  done | grep -E 'work/req-|pipe:|socket:' | head -n 30)"
  printf '%s\n' "${links}"

  echo '--- sudo lsof -p <pid> (фрагмент) ---'
  sudo lsof -p "${pid}" 2>/dev/null | grep -E 'COMMAND|work/req-|FIFO|pipe|socket' | head -n 30 || true

  echo '--- limits ---'
  grep -i 'open files' "/proc/${pid}/limits"
  echo "ulimit -n: $(ulimit -n)"

  echo '--- фрагмент strace ---'
  grep -E 'openat\(.*work/req-|pipe2?\(|accept4?\(|socket\(' "${label}.strace" | head -n 20 || true
  echo '--- число close в strace ---'
  echo "close: $(grep -c 'close(' "${label}.strace" || true)"

  kill "${pid}" 2>/dev/null || true
  wait "${strace_pid}" 2>/dev/null || true
}

{
  run_service_experiment leak leak
  run_service_experiment fixed fixed

  echo '=== Сводная таблица ==='
  echo 'режим | fd до | fd после | прирост'
  echo 'leak: прирост около 3 на запрос: файл work/req-*.tmp + два конца pipe.'
  echo 'fixed: прирост в пределах служебных дескрипторов, так как f.close() и os.close() вызываются сразу.'
  echo '=== Объяснение ==='
  echo 'Слушающий UNIX-сокет создаётся один раз; на каждый accept появляется клиентский сокет,'
  echo 'который закрывается контекстным менеджером with conn. Файл req-*.tmp и pipe создаются'
  echo 'на каждый запрос. В leak-режиме ссылки на них хранятся в списке leaked и не закрываются,'
  echo 'поэтому дескрипторы остаются открытыми до конца процесса. В fixed-режиме файл и оба конца'
  echo 'pipe закрываются сразу после обработки.'
  echo 'При достижении RLIMIT_NOFILE (ulimit -n) системные вызовы open/socket/pipe/accept начнут'
  echo 'падать с EMFILE, и сервис перестанет принимать новые подключения. Для долгоживущего сервиса'
  echo 'это постепенная деградация и отказ; утечку выявляют по росту /proc/<pid>/fd и lsof.'
} > leak-report.txt

cat leak-report.txt
pgrep -af 'service.py|strace.*service' || echo 'процессы service.py и strace остановлены'
```

## Задача 2.3. Монитор контейнера из `/proc` и `/sys`

`container-monitor.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail
export LC_ALL=C

usage() {
  echo "usage: $0 <PID> <SAMPLES> <INTERVAL_SEC> <OUT_TSV>" >&2
}

if [[ $# -ne 4 ]]; then
  usage
  exit 2
fi

pid="$1"
samples="$2"
interval="$3"
out_tsv="$4"

[[ "${pid}" =~ ^[1-9][0-9]*$ ]] || { echo "error: invalid PID: ${pid}" >&2; exit 2; }
[[ "${samples}" =~ ^[1-9][0-9]*$ ]] || { echo "error: SAMPLES must be positive integer" >&2; exit 2; }
[[ "${interval}" =~ ^(0|[1-9][0-9]*)$ ]] || { echo "error: INTERVAL_SEC must be non-negative integer" >&2; exit 2; }
[[ -n "${out_tsv}" ]] || { echo "error: empty OUT_TSV" >&2; exit 2; }
[[ -d "/proc/${pid}" ]] || { echo "error: PID ${pid} does not exist" >&2; exit 1; }

out_dir="$(dirname -- "${out_tsv}")"
if [[ ! -d "${out_dir}" ]]; then
  echo "error: output directory does not exist: ${out_dir}" >&2
  exit 1
fi

tmp_file=""
cleanup() {
  if [[ -n "${tmp_file}" && -e "${tmp_file}" ]]; then
    rm -f -- "${tmp_file}"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if ! tmp_file="$(mktemp "${out_dir}/.$(basename -- "${out_tsv}").tmp.XXXXXX")"; then
  echo "error: cannot create temporary file in ${out_dir}" >&2
  exit 1
fi

read_cgroup() {
  local primary="$1"
  local fallback="$2"
  local file value=""
  for file in "${primary}" "${fallback}"; do
    if [[ -r "${file}" ]]; then
      IFS= read -r value < "${file}" || true
      value="${value//$'\r'/}"
      printf '%s' "${value:-n/a}"
      return 0
    fi
  done
  printf 'n/a'
}

read_status_field() {
  local file="$1" key="$2"
  awk -v key="${key}:" '$1 == key { print $2; found=1; exit } END { if (!found) print "n/a" }' "${file}"
}

write_header() {
  local header=(timestamp pid state vmrss_kb threads fd_count mem_current mem_max pids_current pids_max load1)
  local IFS=$'\t'
  printf '%s\n' "${header[*]}"
}

write_header > "${tmp_file}"

for ((i = 0; i < samples; i++)); do
  status_file="/proc/${pid}/status"
  if [[ ! -r "${status_file}" ]]; then
    echo "error: process ${pid} disappeared during monitoring" >&2
    exit 1
  fi

  timestamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  state="$(read_status_field "${status_file}" "State")"
  vmrss_kb="$(read_status_field "${status_file}" "VmRSS")"
  threads="$(read_status_field "${status_file}" "Threads")"
  if [[ -d "/proc/${pid}/fd" ]]; then
    fd_count="$(ls -1 "/proc/${pid}/fd" 2>/dev/null | wc -l | tr -d ' ')"
  else
    echo "error: process ${pid} disappeared during monitoring" >&2
    exit 1
  fi

  mem_current="$(read_cgroup /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory/memory.usage_in_bytes)"
  mem_max="$(read_cgroup /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory/memory.limit_in_bytes)"
  pids_current="$(read_cgroup /sys/fs/cgroup/pids.current /sys/fs/cgroup/pids/pids.current)"
  pids_max="$(read_cgroup /sys/fs/cgroup/pids.max /sys/fs/cgroup/pids/pids.max)"
  load1="$(awk '{print $1}' /proc/loadavg)"

  row=("${timestamp}" "${pid}" "${state}" "${vmrss_kb}" "${threads}" "${fd_count}" \
       "${mem_current}" "${mem_max}" "${pids_current}" "${pids_max}" "${load1}")
  {
    local_ifs_saved="${IFS:-}"
    IFS=$'\t'
    printf '%s\n' "${row[*]}"
    IFS="${local_ifs_saved}"
  } >> "${tmp_file}"

  if ((i < samples - 1)); then
    sleep "${interval}"
  fi
done

mv -f -- "${tmp_file}" "${out_tsv}"
tmp_file=""
```

Проверка, ошибки и отчёт:

```bash
cd /tmp/posix-practice/10
chmod +x container-monitor.sh
bash -n container-monitor.sh

sleep 60 &
SLEEP_PID=$!
./container-monitor.sh "${SLEEP_PID}" 3 1 metrics.tsv

python3 -c 'import time; f=open("hold.txt","w"); time.sleep(60)' &
PY_PID=$!
./container-monitor.sh "${PY_PID}" 1 0 metrics-open-fd.tsv

{
  echo '=== Листинг container-monitor.sh ==='
  cat container-monitor.sh
  echo '=== metrics.tsv (sleep) ==='
  cat metrics.tsv
  echo '=== metrics-open-fd.tsv (python с открытым файлом) ==='
  cat metrics-open-fd.tsv
  echo "fd у sleep: $(ls /proc/${SLEEP_PID}/fd | wc -l), fd у python с hold.txt: $(ls /proc/${PY_PID}/fd | wc -l)"

  echo '=== Проверка локали: количество полей TSV ==='
  LC_ALL=C ./container-monitor.sh "${SLEEP_PID}" 1 0 locale-c.tsv
  LC_ALL=C.UTF-8 ./container-monitor.sh "${SLEEP_PID}" 1 0 locale-utf8.tsv
  echo "LC_ALL=C: $(awk -F'\t' '{print NF}' locale-c.tsv | paste -sd, -)"
  echo "LC_ALL=C.UTF-8: $(awk -F'\t' '{print NF}' locale-utf8.tsv | paste -sd, -)"

  echo '=== Проверки ошибок (существующий файл не должен измениться) ==='
  printf 'KEEP\n' > protected.tsv
  set +e
  ./container-monitor.sh 999999 1 0 protected.tsv 2>err-pid.txt; echo "нет PID: код $?"
  ./container-monitor.sh "${SLEEP_PID}" 0 0 protected.tsv 2>err-samples.txt; echo "SAMPLES=0: код $?"
  ./container-monitor.sh "${SLEEP_PID}" 1 -1 protected.tsv 2>err-interval.txt; echo "INTERVAL=-1: код $?"
  set -e
  cat err-pid.txt err-samples.txt err-interval.txt
  echo "protected.tsv: $(cat protected.tsv)"
  echo '=== Временные файлы рядом ==='
  ls -a | grep -E '\.tsv\.tmp\.|protected\.tsv\.tmp' || echo 'временных файлов нет'

  echo '=== Фрагменты /proc и /sys ==='
  grep -E '^(State|VmRSS|Threads):' "/proc/${SLEEP_PID}/status"
  echo "loadavg: $(cat /proc/loadavg)"
  for f in /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max \
           /sys/fs/cgroup/pids.current /sys/fs/cgroup/pids.max; do
    if [[ -r "$f" ]]; then echo "$f: $(cat "$f")"; else echo "$f: n/a"; fi
  done

  echo '=== Объяснение полей ==='
  echo 'timestamp — UTC-время; pid — наблюдаемый процесс; state/VmRSS/Threads — из /proc/<pid>/status;'
  echo 'fd_count — число записей в /proc/<pid>/fd; mem_current/mem_max/pids_current/pids_max — cgroup;'
  echo 'load1 — первое поле /proc/loadavg. При отсутствии cgroup-файлов выводится n/a.'
  echo 'LC_ALL=C нужен, чтобы awk/printf/sort не меняли десятичный разделитель и формат чисел.'
  echo '/dev/shm — tmpfs для разделяемой памяти POSIX; в контейнере обычно ограничен по размеру'
  echo 'и очищается при перезапуске, поэтому большие данные там не хранят.'
  echo 'cgroup-лимиты (memory.max, pids.max) ограничивают ресурсы контейнера; монитор показывает'
  echo 'текущее потребление и лимиты, чтобы заметить приближение к OOM или исчерпанию PID.'
} > monitor-report.txt

kill "${SLEEP_PID}" "${PY_PID}" 2>/dev/null || true
wait "${SLEEP_PID}" "${PY_PID}" 2>/dev/null || true

# Если в этом терминале доступен Docker (обычно на хосте), можно добавить docker stats
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  {
    echo '=== docker stats --no-stream (хост) ==='
    docker stats --no-stream
  } >> monitor-report.txt
fi

cat monitor-report.txt
```
