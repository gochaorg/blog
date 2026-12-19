# Практика 06. Сервисы, логи и мониторинг

**Окружение:** специальный контейнер `posix-lab-practice-06` (на базе `posix-lab`), пользователь `lab`. Скрипт запуска выставляет `net.ipv4.ip_unprivileged_port_start=1024`, поэтому порт 80 требует прав. В контейнере нет systemd: PID 1 — entrypoint стенда, а `systemctl` отсутствует. Приёмы ниже переносимы на реальный Linux; команды systemd при желании повторите на Linux-хосте.
**Рабочий каталог:** `/tmp/posix-practice/06` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 06 подготовлен специальный образ `posix-lab-practice-06` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/06-services/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/06` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./06-services/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 06-services/practice/practice.sh
./06-services/practice/practice.sh
```

Windows PowerShell:

```powershell
.\06-services\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\06-services\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-06` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/06`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/06-services/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-06 bash -lc 'pwd; ls -l /lab/plan.md /lab/06-services/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/06
cd /tmp/posix-practice/06
```

---

## Уровень 1. Повторение и закрепление

### 6.1. «Загрузка» контейнера и процессы служб

```bash
ps -p 1 -o pid,ppid,user,stat,cmd
tr '\0' ' ' < /proc/1/cmdline; echo
pstree -p 1
ps -ef
command -v systemctl || echo "systemctl отсутствует — это контейнер без systemd"
ls /etc/init.d 2>/dev/null || true
cat /proc/1/environ | tr '\0' '\n' | head -n 10
```

Сравните: в обычной Linux-системе PID 1 — systemd или init, который запускает службы; здесь PID 1 — `/usr/local/bin/posix-lab-entrypoint`, который запускает `sshd` и `vsftpd`.

### 6.2. Как найти службу и её порт

```bash
ps -ef | grep -E 'sshd|vsftpd' | grep -v grep
sudo ss -ltnp
sudo lsof -iTCP:22 -sTCP:LISTEN -P -n
sudo lsof -iTCP:21 -sTCP:LISTEN -P -n
```

Обратите внимание на владельца процесса (`root`) и PID в выводе `ss -ltnp`.

### 6.3. Создание простого сервиса без systemd

```bash
cat > ticker.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

log="${1:-/tmp/posix-practice/06/ticker.log}"
while true; do
  printf '%s tick pid=%s\n' "$(date -u +%FT%TZ)" "$$"
  sleep 1
done
EOF
chmod +x ticker.sh

nohup ./ticker.sh "$PWD/ticker.log" >> ticker.log 2>&1 &
pid=$!
echo "$pid" > ticker.pid

sleep 2
echo "PID: $(cat ticker.pid)"
ps -p "$pid" -o pid,ppid,user,stat,cmd
tail -n 3 ticker.log
ls -l /proc/"$pid"/fd
sudo lsof -p "$pid" | grep ticker.log

kill -TERM "$pid"
sleep 1
ps -p "$pid" -o pid,stat,cmd || echo "сервис остановлен"
```

### 6.4. Логи: запись, просмотр, поиск

```bash
# снова запустим на несколько секунд
nohup ./ticker.sh "$PWD/ticker.log" >> ticker.log 2>&1 &
pid=$!
sleep 3
tail -n 5 ticker.log
wc -l ticker.log
grep "tick pid=$pid" ticker.log
# tail -f ticker.log   # Ctrl+C для выхода из режима слежения
kill -TERM "$pid"
```

Логи также можно писать в `stdout`/`stderr` процесса — тогда их собирает система логирования (в контейнере — Docker через `docker logs`, в обычной системе — journald/rsyslog). Для простого сервиса полезно явно перенаправлять вывод в файл, как в примере.

### 6.5. Мониторинг и метрики из `/proc`, `ps`, cgroup

```bash
ps -eo pid,user,pcpu,pmem,rss,stat,cmd --sort=-rss | head -n 10
cat /proc/loadavg
vmstat 1 3
top -b -n 1 | head -n 12
free -h
cat /proc/$$/status | grep -E '^(Name|Threads|VmRSS|VmSize)'
ls -l /sys/fs/cgroup | head
cat /sys/fs/cgroup/memory.max 2>/dev/null || true
cat /sys/fs/cgroup/memory.current 2>/dev/null || true
cat /sys/fs/cgroup/pids.max 2>/dev/null || true
```

### 6.6. Привилегированные порты и специальные адреса

```bash
cat /proc/sys/net/ipv4/ip_unprivileged_port_start

mkdir -p www
echo "root or capability needed" > www/index.html

# от имени lab порт 80 недоступен
timeout 2 python3 -m http.server 80 --bind 127.0.0.1 --directory "$PWD/www"
echo "код от lab: $?"

# с sudo порт 80 открывается
sudo python3 -m http.server 80 --bind 127.0.0.1 --directory "$PWD/www" > http80.log 2>&1 &
sleep 1
sudo ss -ltnp | grep ':80 '
curl -sI http://127.0.0.1:80/ | head -n 3
sudo pkill -f 'http.server 80' || true
```

Порт `< 1024` традиционно привилегированный: обычному пользователю он недоступен без capabilities/прав root. Адрес `127.0.0.1` означает «только этот компьютер», `0.0.0.0` — «все сетевые интерфейсы».

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Свой сервис с PID-файлом, логом и корректной остановкой

**Ситуация.** Нужно превратить учебный скрипт в управляемый сервис без systemd: запуск, статус, остановка, защита от двойного запуска.

**Задание.** Создайте три исполняемых скрипта в каталоге `svc`:

- `worker.sh` — бесконечный цикл раз в секунду пишет в лог `worker.log` строку с UTC-временем, PID и словом `alive`; по `SIGTERM`/`SIGINT` пишет `stopping` и завершается с кодом 0;
- `start.sh` — проверяет, что сервис ещё не запущен (PID из `worker.pid` жив), запускает `worker.sh` в фоне с `nohup`, записывает PID в `worker.pid`, выводит сообщение;
- `stop.sh` — читает PID из `worker.pid`, отправляет `SIGTERM`, ждёт завершения (не менее 5 секунд), удаляет `worker.pid`, выводит статус; если процесса нет — сообщает об этом и выходит с ненулевым кодом.

Требования к надёжности:

- `start.sh` при повторном запуске не создаёт второй процесс;
- `stop.sh` не «убивает» чужие процессы, если PID-файл устарел (проверьте `/proc/<pid>/cmdline`);
- все скрипты используют `set -euo pipefail` и понятные сообщения об ошибках.

Проверьте сценарий: `start.sh` → `status` через `ps`/`tail` → повторный `start.sh` (отказ) → `stop.sh` → `ps` не находит процесс → в логе есть строка `stopping` → `stop.sh` повторно (ошибка/сообщение).

**Критерии приёмки:**

- после `stop.sh` в `worker.log` есть `stopping`, процесс завершён, `worker.pid` удалён;
- повторный старт не плодит процессы;
- в `svc/README.txt` описаны команды запуска/остановки и объяснение, почему в контейнере нет systemd.

### Задача 2.2. Мониторинг сервиса: собираем метрики из `/proc`

**Ситуация.** Нужно наблюдать за запущенным `svc/worker.sh` без готовых систем мониторинга.

**Задание.**

1. Запустите `svc/start.sh`.
2. Сделайте три замера с интервалом 2 секунды. Для каждого замера в `svc/metrics.csv` (или `.txt`) сохраните:
   - время (UTC);
   - PID;
   - `VmRSS` из `/proc/<pid>/status`;
   - число потоков `Threads`;
   - количество открытых файловых дескрипторов (`ls /proc/<pid>/fd | wc -l`);
   - число строк в `worker.log`;
   - открытые процессом файлы (`sudo lsof -p <pid>` — хотя бы путь к логу и stdout/stderr).
3. Проверьте, что лог растёт, а число дескрипторов не увеличивается бесконечно.
4. Остановите сервис `svc/stop.sh`.
5. В `svc/monitoring-report.txt` опишите: какие метрики вы снимали, какие команды использовали, какие значения получили, как по этим метрикам заметить утечку дескрипторов или рост памяти.

**Критерии приёмки:**

- в файле метрик 3 строки с осмысленными значениями;
- видно, что размер лога растёт;
- есть вывод `lsof`/ссылок на лог через `/proc/<pid>/fd`;
- после завершения задачи процессы `worker.sh` не работают.

### Задача 2.3. Аудит привилегированного порта и безопасные альтернативы

**Ситуация.** Разработчик хочет запускать HTTP-сервис на порту `80` от обычного пользователя. Нужно показать проблему и предложить безопасные варианты.

**Задание.**

1. Зафиксируйте значение `net.ipv4.ip_unprivileged_port_start`.
2. Запустите `python3 -m http.server 80 --bind 127.0.0.1 --directory www` от пользователя `lab` и сохраните текст ошибки и код возврата.
3. Запустите тот же сервер через `sudo` в фоне. Проверьте:
   - `sudo ss -ltnp | grep ':80 '` — кто владелец процесса;
   - `curl -sI http://127.0.0.1:80/` — сервис работает;
   - `sudo lsof -iTCP:80 -sTCP:LISTEN -P -n`.
4. Остановите сервер.
5. Подготовьте `privileged-port-report.txt`:
   - почему порт 80 не открылся от `lab`;
   - чем опасен запуск всего веб-сервера от `root`;
   - минимум три безопасных варианта: обратный прокси на непривилегированном порту (например, nginx на 8080), выдача процессу capability `cap_net_bind_service` (команда `setcap`, с оговорками), изменение `net.ipv4.ip_unprivileged_port_start` (когда это уместно и какие риски);
   - проверка, что небезопасных процессов от root с сервером на порту 80 не осталось.

**Критерии приёмки:**

- в отчёте есть реальный вывод ошибки от `lab` и успешного запуска через `sudo`;
- перечислены и объяснены три альтернативы;
- после задачи порт 80 свободен.
---

Файл с решением: [solution.md](solution.md).
