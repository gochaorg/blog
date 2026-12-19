# Решение уровня 2. Практика 06. Сервисы и мониторинг

Команды выполняются в контейнере `posix-lab-practice-06` в каталоге
`/tmp/posix-practice/06`.

## Задача 2.1. Свой сервис с PID-файлом, логом и корректной остановкой

```bash
cd /tmp/posix-practice/06
rm -rf svc
mkdir -p svc
```

`svc/worker.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG="${BASE_DIR}/worker.log"
RUNNING=1

exec 3>>"${LOG}"

log_line() {
  printf '%s pid=%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$$" "$1" >&3
}

on_signal() {
  log_line "stopping"
  RUNNING=0
}

trap on_signal TERM INT

log_line "alive"
while [[ "${RUNNING}" -eq 1 ]]; do
  sleep 1 &
  wait "$!" || true
  [[ "${RUNNING}" -eq 1 ]] && log_line "alive"
done
exit 0
```

`svc/start.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="${BASE_DIR}/worker.pid"

is_running() {
  local pid="$1"
  [[ "${pid}" =~ ^[0-9]+$ ]] || return 1
  kill -0 "${pid}" 2>/dev/null || return 1
  local state
  state="$(awk '{print $3}' "/proc/${pid}/stat" 2>/dev/null || true)"
  [[ "${state}" != "Z" ]]
}

if [[ -f "${PID_FILE}" ]]; then
  old_pid="$(cat "${PID_FILE}" 2>/dev/null || true)"
  if is_running "${old_pid}"; then
    echo "Сервис уже запущен (PID ${old_pid})" >&2
    exit 1
  fi
  echo "Удаляю устаревший PID-файл (PID ${old_pid:-?} не работает)" >&2
  rm -f "${PID_FILE}"
fi

nohup "${BASE_DIR}/worker.sh" >>"${BASE_DIR}/worker.out" 2>&1 &
pid=$!
printf '%s\n' "${pid}" > "${PID_FILE}"
sleep 0.2

if ! is_running "${pid}"; then
  rm -f "${PID_FILE}"
  echo "Не удалось запустить worker.sh" >&2
  exit 1
fi
echo "Сервис запущен (PID ${pid})"
```

`svc/stop.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="${BASE_DIR}/worker.pid"

if [[ ! -f "${PID_FILE}" ]]; then
  echo "PID-файл не найден: сервис не запущен" >&2
  exit 1
fi

pid="$(cat "${PID_FILE}" 2>/dev/null || true)"
if [[ ! "${pid}" =~ ^[0-9]+$ ]]; then
  echo "Некорректный PID в ${PID_FILE}: '${pid}'" >&2
  exit 1
fi

is_alive() {
  kill -0 "${pid}" 2>/dev/null || return 1
  local state
  state="$(awk '{print $3}' "/proc/${pid}/stat" 2>/dev/null || true)"
  [[ "${state}" != "Z" ]]
}

if ! is_alive; then
  echo "Процесс ${pid} не найден; удаляю устаревший PID-файл" >&2
  rm -f "${PID_FILE}"
  exit 1
fi

cmdline="$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)"
if [[ "${cmdline}" != *"worker.sh"* ]]; then
  echo "PID ${pid} не принадлежит worker.sh (${cmdline}); процесс не трогаю" >&2
  rm -f "${PID_FILE}"
  exit 1
fi

kill -TERM "${pid}"
for _ in $(seq 1 50); do
  if ! is_alive; then
    rm -f "${PID_FILE}"
    echo "Сервис остановлен (PID ${pid})"
    exit 0
  fi
  sleep 0.1
done

echo "Процесс ${pid} не завершился за 5 секунд" >&2
exit 1
```

Проверка сценария и отчёт:

```bash
cd /tmp/posix-practice/06
chmod +x svc/worker.sh svc/start.sh svc/stop.sh

{
  echo '=== start.sh ==='
  svc/start.sh
  PID="$(cat svc/worker.pid)"
  echo "PID из worker.pid: ${PID}"
  sleep 1.2
  echo '=== ps и tail ==='
  ps -p "${PID}" -o pid,ppid,user,stat,cmd
  tail -n 3 svc/worker.log

  echo '=== повторный start.sh (ожидаем отказ) ==='
  svc/start.sh 2>&1 || echo "повторный запуск отклонён (код $?)"
  pgrep -af 'svc/worker.sh' | wc -l

  echo '=== stop.sh ==='
  svc/stop.sh

  echo '=== проверка после остановки ==='
  pgrep -af 'svc/worker.sh' || echo 'worker.sh не запущен'
  test ! -e svc/worker.pid && echo 'worker.pid удалён'
  tail -n 3 svc/worker.log

  echo '=== повторный stop.sh ==='
  svc/stop.sh 2>&1 || echo "повторный stop.sh вернул ошибку (код $?)"
} > svc/service-report.txt

cat > svc/README.txt <<'EOF'
Запуск:  ./start.sh
Статус:  cat worker.pid; ps -p "$(cat worker.pid)" -o pid,stat,cmd; tail -f worker.log
Стоп:    ./stop.sh

В контейнере нет systemd (PID 1 — не init-система, а оболочка/entrypoint),
поэтому управление сервисом сделано вручную: PID-файл, nohup, сигналы и trap.
start.sh защищён от двойного запуска, stop.sh проверяет /proc/<pid>/cmdline,
чтобы не завершить чужой процесс при устаревшем PID-файле.
EOF

cat svc/service-report.txt
```

## Задача 2.2. Мониторинг сервиса: собираем метрики из `/proc`

```bash
cd /tmp/posix-practice/06
svc/start.sh
PID="$(cat svc/worker.pid)"
sleep 1

printf '%s\n' 'timestamp,pid,vmrss_kb,threads,fd_count,log_lines,open_files' \
  > svc/metrics.csv

for i in 1 2 3; do
  ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  vmrss="$(awk '/^VmRSS:/{print $2}' "/proc/${PID}/status")"
  threads="$(awk '/^Threads:/{print $2}' "/proc/${PID}/status")"
  fd_count="$(ls "/proc/${PID}/fd" | wc -l)"
  log_lines="$(wc -l < svc/worker.log)"
  open_files="$(sudo lsof -p "${PID}" -Fn 2>/dev/null | awk '/^n/{print substr($0,2)}' | paste -sd ';' -)"
  printf '%s,%s,%s,%s,%s,%s,"%s"\n' \
    "${ts}" "${PID}" "${vmrss}" "${threads}" "${fd_count}" "${log_lines}" "${open_files}" \
    >> svc/metrics.csv
  sudo lsof -p "${PID}" | grep -E "COMMAND|worker|worker\\.log|worker\\.out|FIFO|pipe" \
    > "svc/lsof-${i}.txt" || true
  echo "замер ${i}: $(tail -n 1 svc/metrics.csv)"
  sleep 2
done

{
  echo '=== Метрики ==='
  cat svc/metrics.csv
  echo '=== Ссылки /proc/<pid>/fd ==='
  for fd in /proc/${PID}/fd/*; do
    printf '%s -> %s\n' "${fd##*/}" "$(readlink "${fd}")"
  done
  echo '=== lsof ==='
  cat svc/lsof-*.txt
  echo '=== Объяснение ==='
  echo 'VmRSS — резидентная память процесса (КБ); стабильное значение без роста говорит об отсутствии утечки.'
  echo 'Threads — число потоков; fd_count — открытые дескрипторы. Постоянный рост fd_count без роста нагрузки'
  echo 'указывает на утечку дескрипторов. log_lines растёт, потому что worker пишет alive раз в секунду.'
  echo 'worker.log и worker.out открыты процессом; lsof и /proc/<pid>/fd показывают, какие файлы и pipe используются.'
} > svc/monitoring-report.txt

svc/stop.sh
cat svc/monitoring-report.txt
pgrep -af 'svc/worker.sh' || echo 'worker.sh остановлен'
```

## Задача 2.3. Аудит привилегированного порта и безопасные альтернативы

```bash
cd /tmp/posix-practice/06
mkdir -p www
printf '<h1>privileged port lab</h1>\n' > www/index.html

# 1. Текущее значение sysctl
PORT_START="$(cat /proc/sys/net/ipv4/ip_unprivileged_port_start)"
echo "net.ipv4.ip_unprivileged_port_start=${PORT_START}"

# 2. Запуск от lab (ожидаема ошибка)
set +e
python3 -m http.server 80 --bind 127.0.0.1 --directory "$PWD/www" \
  > port80-user.log 2>&1
USER_RC=$?
set -e

# 3. Запуск через sudo
sudo python3 -m http.server 80 --bind 127.0.0.1 --directory "$PWD/www" \
  > port80-root.log 2>&1 &
SUDO_PID=$!
sleep 0.5
ROOT_HTTP_PID="$(sudo lsof -t -iTCP:80 -sTCP:LISTEN | head -n 1)"

{
  echo '=== Значение sysctl ==='
  echo "net.ipv4.ip_unprivileged_port_start=${PORT_START}"
  echo '=== Ошибка запуска от lab ==='
  cat port80-user.log
  echo "код возврата: ${USER_RC}"
  echo '=== Успешный запуск через sudo ==='
  sudo ss -ltnp | grep ':80 '
  echo "PID веб-сервера от root: ${ROOT_HTTP_PID}"
  curl -sI http://127.0.0.1:80/ | head -n 5
  sudo lsof -iTCP:80 -sTCP:LISTEN -P -n

  echo '=== Почему порт 80 не открылся от lab ==='
  echo "Ядро разрешает непривилегированным пользователям слушать порты >= ${PORT_START}."
  echo 'Порт 80 меньше этого значения, поэтому bind возвращает EACCES (Permission denied).'

  echo '=== Чем опасен весь веб-сервер от root ==='
  echo 'Уязвимость в сервере или его модулях даёт атакующему права root в контейнере/системе.'
  echo 'Достаточно одной ошибки парсинга/загрузки файла, чтобы получить полный контроль.'

  echo '=== Безопасные альтернативы ==='
  echo '1. Обратный прокси: nginx/haproxy на непривилегированном порту 8080, а приложение — на 127.0.0.1:8000.'
  echo '2. Capability cap_net_bind_service только для бинарника:'
  echo '   sudo setcap cap_net_bind_service=+ep /usr/bin/python3.11 (или обёртка/копия бинарника).'
  echo '   Оговорка: capability наследуется всеми запусками этого бинарника; лучше отдельный бинарник/контейнер.'
  echo '3. Изменить net.ipv4.ip_unprivileged_port_start=80 (или ниже) через sysctl.'
  echo '   Уместно в изолированном контейнере/тестовом стенде; в общей системе снижает защиту от'
  echo '   захвата привилегированных портов непривилегированными процессами.'
} > privileged-port-report.txt

# 4. Остановка сервера и проверка, что порт свободен
if [[ -n "${ROOT_HTTP_PID}" ]]; then
  sudo kill "${ROOT_HTTP_PID}" 2>/dev/null || true
fi
kill "${SUDO_PID}" 2>/dev/null || true
wait "${SUDO_PID}" 2>/dev/null || true
sleep 0.3

{
  echo '=== Проверка после остановки ==='
  sudo ss -ltnp | grep ':80 ' || echo 'порт 80 свободен'
  pgrep -af 'http.server 80' || echo 'процессов http.server 80 нет'
} >> privileged-port-report.txt

cat privileged-port-report.txt
```
