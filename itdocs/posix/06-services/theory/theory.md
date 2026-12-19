# Теория 06. Сервисы, логи и мониторинг

**Модуль:** [Сервисы](../../plan.md#модуль-6-сервисы)
**Практика:** [Практика 06. Сервисы, логи и мониторинг](../practice/practice.md)

Сервис (служба) — это программа, которая работает в фоне и выполняет полезную работу: принимает SSH-подключения, отдаёт HTTP, хранит данные, обрабатывает очереди. В этом модуле разберём, как операционная система загружается и запускает службы, чем отличаются systemd и старые SysV-скрипты, как сделать собственный управляемый сервис, как организовать логи и мониторинг, почему порты ниже 1024 требуют привилегий и что учитывать в контейнерах, где systemd нет.

---

## 1. Как загружается Linux и откуда берутся сервисы

Упрощённая последовательность загрузки обычной Linux-системы:

1. **Firmware (BIOS/UEFI)** инициализирует оборудование и выбирает загрузочное устройство.
2. **Загрузчик** (GRUB, systemd-boot, U-Boot) загружает ядро и initramfs (временную файловую систему с драйверами).
3. **Ядро** монтирует настоящую корневую файловую систему, передаёт управление первому процессу — **PID 1**.
4. **PID 1** (systemd, SysV `init`, OpenRC, s6, runit) запускает службы, монтирует ФС, настраивает сеть, поднимает getty/графическую сессию.
5. После завершения загрузки работают демоны и пользовательские сессии.

Пользовательские менеджеры systemd (`systemd --user`) отдельно запускают пользовательские сервисы при входе/включении lingering.

### А в контейнере?

В контейнере нет своей прошивки, загрузчика и ядра — используется ядро хоста. **PID 1** — это процесс, указанный в `ENTRYPOINT`/`CMD` образа (или переопределённый в `docker run`). В учебном образе `posix-lab` PID 1 — `/usr/local/bin/posix-lab-entrypoint`, который запускает `sshd` и `vsftpd`. `systemd` в контейнере не установлен, `systemctl` отсутствует.

Следствия:

- нельзя рассчитывать на `systemctl`/`systemd` внутри контейнера;
- если PID 1 завершится, контейнер остановится, и все процессы внутри будут завершены;
- фоновые процессы, запущенные через `docker exec`, живут, пока жив контейнер, но их жизненным циклом никто не управляет (кроме самого контейнера);
- для нескольких сервисов в одном контейнере используют супервизор (entrypoint-скрипт, `tini`, `supervisord`, `s6-overlay`), либо разносят сервисы по разным контейнерам (обычно лучше);
- логи процессов, пишущих в stdout/stderr, собирает Docker (`docker logs`), а не journald хоста (если не настроена интеграция).

В практике 6 мы отрабатываем переносимые приёмы: PID-файл, `nohup`, сигналы, лог-файл, проверка двойного запуска, метрики из `/proc`. На реальной Linux-системе те же идеи реализуются через unit systemd.

Пример вывода внутри учебного контейнера:

```text
$ ps -p 1 -o pid,ppid,user,stat,cmd
    PID    PPID USER     STAT CMD
      1       0 lab      Ss   /usr/local/bin/posix-lab-entrypoint
$ command -v systemctl
$ echo $?
1
```

**Как читать вывод.**

- `PID 1` с `PPID 0` — первый процесс пространства имён контейнера; `CMD` показывает `/usr/local/bin/posix-lab-entrypoint`. `STAT=Ss` означает, что процесс спит (`S`) и является лидером сессии (`s`).
- `command -v systemctl` ничего не печатает и возвращает код `1`: команда не найдена, systemd в образе нет. Если запустить `systemctl status`, вы увидите `bash: systemctl: command not found`.
- `ps --ppid 1` показывает дочерние процессы entrypoint'а — `sshd` и `vsftpd` (у них `PPID 1`). Когда PID 1 завершается, контейнер останавливается и все они получают сигналы. В контейнере, запущенном с другим entrypoint (например, `bash -lc ...`), PID 1 будет другим — это нормально.

---

## 2. Что такое сервис и его жизненный цикл

Хороший сервис — это не просто `sleep 1000 &`. У него есть:

- **точка входа** (исполняемый файл, команда запуска) и **рабочий каталог**;
- **пользователь/группа**, от которых он работает (лучше непривилегированный);
- **конфигурация** (файл в `/etc`, переменные окружения);
- **логи** (stdout/stderr или файл) и понятные сообщения об ошибках;
- **состояние**: запуск, готовность (readiness), работа, остановка, ошибка;
- **корректная остановка** по `SIGTERM`: завершить текущие операции, закрыть соединения, удалить PID-файл, выйти с кодом 0;
- **защита от двойного запуска** (PID-файл с проверкой процесса, `flock`, systemd сам следит);
- **перезапуск при сбое** (systemd `Restart=`, супервизор);
- **health-check** (HTTP `/healthz`, проверка порта, сокета, файла);
- **ограничения ресурсов** (память, CPU, дескрипторы, число процессов).

Типы сервисов:

- **долгоживущие** (демоны): sshd, nginx, база данных;
- **oneshot** — выполняют задачу и завершаются (монтирование, миграция БД, скрипт инициализации);
- **таймеры/cron** — запуск по расписанию;
- **сокет-активируемые** — systemd слушает сокет и запускает сервис при первом подключении;
- **notify** — сервис сообщает о готовности через `sd_notify`.

**Демон** (daemon) — процесс без управляющего терминала. Классические демоны «демонизируются» (делают `fork`, `setsid`, закрывают/перенаправляют stdin/stdout/stderr, меняют каталог на `/`). В современных системах с systemd программы часто работают на переднем плане (foreground), а systemd сам следит за ними и собирает логи — это проще и надёжнее.

---

## 3. systemd: юниты, `systemctl`, `journalctl`

### Что такое unit

Systemd управляет **юнитами** (units) — файлами с описанием объекта. Основные типы:

- `.service` — служба;
- `.socket` — сокет (socket activation);
- `.timer` — таймер (аналог cron с календарём);
- `.target` — группа юнитов/цель загрузки (аналог runlevel);
- `.mount`, `.automount` — монтирование;
- `.path` — слежение за файлами;
- `.slice` — группа для ресурсных ограничений (cgroups).

Файлы юнитов лежат в:

- `/etc/systemd/system/` — администраторские (приоритет выше);
- `/run/systemd/system/` — временные;
- `/usr/lib/systemd/system/` (или `/lib/systemd/system/`) — пакетные;
- `~/.config/systemd/user/` — пользовательские.

Проверка приоритета: `systemd-delta`, `systemctl cat <unit>`.

### Структура `.service`

```ini
[Unit]
Description=My demo service
After=network.target
Wants=network-online.target

[Service]
Type=simple
User=myservice
Group=myservice
WorkingDirectory=/opt/myapp
Environment=APP_ENV=production
EnvironmentFile=-/etc/myapp.env
ExecStart=/opt/myapp/bin/server --config /etc/myapp/config.yml
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
RestartSec=2
TimeoutStopSec=10
StandardOutput=journal
StandardError=journal
# Ограничения (cgroup):
MemoryMax=256M
CPUQuota=50%
TasksMax=64

[Install]
WantedBy=multi-user.target
```

Разбор секций:

- `[Unit]`: `Description`, `After`/`Before` (порядок запуска), `Requires`/`Wants` (зависимости; `Wants` мягкая, `Requires` жёсткая), `PartOf`, `Conflicts`.
- `[Service]`:
  - `Type=simple` — основной процесс запускается в `ExecStart` и остаётся на переднем плане (типично);
  - `Type=oneshot` — процесс завершается после выполнения; можно указать `RemainAfterExit=yes`;
  - `Type=forking` — программа сама демонизируется (нужен `PIDFile=`), устаревающий вариант;
  - `Type=notify` — ждёт уведомления `sd_notify(READY=1)`;
  - `ExecStart`, `ExecStartPre`, `ExecStartPost`, `ExecReload`, `ExecStop` — команды (в `ExecStart` можно использовать `$MAINPID` только в некоторых директивах; в `ExecStop`/`ExecReload` — да);
  - `Restart=no|on-success|on-failure|always` и `RestartSec`;
  - `User`, `Group`, `WorkingDirectory`, `Environment`, `EnvironmentFile`, `RuntimeDirectory`, `StateDirectory`, `LogsDirectory`;
  - `KillSignal`, `TimeoutStopSec`, `SendSIGKILL`;
  - `LimitNOFILE`, `MemoryMax`, `CPUQuota`, `TasksMax`, `PrivateTmp`, `ProtectSystem`, `ProtectHome`, `NoNewPrivileges`, `ReadOnlyPaths` — ограничения безопасности.
- `[Install]`: `WantedBy=multi-user.target` (включает сервис в цель), `RequiredBy`, `Alias`. Без `[Install]` `systemctl enable` не создаст ссылки.

После изменения unit-файла:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now myservice.service   # включить в автозагрузку и запустить
sudo systemctl status myservice
sudo systemctl restart myservice
sudo systemctl reload myservice                 # если есть ExecReload/HUP
sudo systemctl stop myservice
sudo systemctl disable myservice
systemctl is-enabled myservice
systemctl is-active myservice
systemctl list-units --type=service --state=running
systemctl list-unit-files --type=service | grep myservice
systemctl cat myservice
```

Пример вывода для systemd-хоста (не для учебного контейнера):

```text
$ systemctl status myservice
● myservice.service - My demo service
     Loaded: loaded (/etc/systemd/system/myservice.service; enabled; preset: enabled)
     Active: active (running) since Sat 2026-12-19 12:00:00 UTC; 5min ago
   Main PID: 4321 (server)
      Tasks: 4 (limit: 64)
     Memory: 24.5M (max: 256.0M)
        CPU: 120ms
     CGroup: /system.slice/myservice.service
             └─4321 /opt/myapp/bin/server --config /etc/myapp/config.yml
$ systemctl is-active myservice
active
$ systemctl is-enabled myservice
enabled
```

**Как читать вывод.**

- Первая строка — описание юнита и символ состояния (`●`). `Loaded:` показывает путь к unit-файлу, `enabled` — включён ли автозапуск, `preset` — начальное значение из политики дистрибутива.
- `Active: active (running)` — сервис запущен и работает; `Main PID` — PID основного процесса, `Tasks` — число процессов/потоков, `Memory` и `CPU` — потребление, `CGroup` — дерево процессов сервиса. Если сервис упал, было бы `Active: failed (Result: exit-code)` и код выхода; при остановке — `inactive (dead)`.
- `systemctl is-active` печатает одно слово `active`/`inactive`/`failed` и возвращает код 0 для `active`; `is-enabled` — `enabled`/`disabled`/`static`/`masked`. Эти команды удобны в скриптах и health-check.
- `systemctl list-units --type=service --state=running` печатает таблицу `UNIT LOAD ACTIVE SUB DESCRIPTION`; `journalctl -u myservice -n 5 --no-pager` — последние 5 строк журнала сервиса с временем, hostname, именем процесса и сообщением. В учебном контейнере `systemctl`/`journalctl` отсутствуют — там используются PID-файлы и лог-файлы.

**`enable` vs `start`:** `enable` создаёт симлинки для автозапуска при загрузке, но не запускает сервис сейчас; `start` запускает сейчас, но не включает автозагрузку; `enable --now` делает оба. `disable` убирает автозагрузку, `stop` останавливает. `mask` полностью запрещает запуск (симлинк на `/dev/null`), `unmask` снимает.

### `journalctl`: логи systemd

Службы, пишущие в stdout/stderr, systemd отправляет в journal (бинарный журнал). Просмотр:

```bash
journalctl -u myservice -n 50 --no-pager       # последние 50 строк
journalctl -u myservice -f                     # следить в реальном времени
journalctl -u myservice --since '10 minutes ago'
journalctl -u myservice --since today -p err
journalctl -b                                  # с текущей загрузки
journalctl -b -1                               # предыдущая загрузка
journalctl -k                                  # сообщения ядра
journalctl -xe                                 # ошибки и подсказки
journalctl --disk-usage
sudo journalctl --vacuum-time=7d               # очистка старых записей
```

Пример вывода:

```text
$ journalctl -u myservice -n 3 --no-pager
Dec 19 12:00:01 host systemd[1]: Started My demo service.
Dec 19 12:00:02 host server[4321]: listening on 0.0.0.0:8080
Dec 19 12:00:10 host server[4321]: GET /healthz 200 1ms
$ journalctl --disk-usage
Archived and active journals take up 12.0M in the file system.
$ journalctl -b -1 -n 1 --no-pager
-- Logs begin at ... --
...
```

**Как читать вывод.**

- Каждая строка журнала: `месяц день время`, `hostname`, `имя_процесса[PID]`, затем сообщение. `systemd[1]` — сообщения менеджера systemd (`Started ...`), `server[4321]` — вывод самого сервиса (`stdout`/`stderr`). Время в journal обычно локальное для системы; для сопоставления с другими узлами лучше настроить UTC.
- `-u myservice` фильтрует по юниту, `-n 50` ограничивает число строк, `--no-pager` не открывает `less` (удобно для копирования/скриптов), `-f` следит за журналом в реальном времени, `-p err` оставляет только ошибки и выше, `--since today`/`--since '10 minutes ago'` — по времени, `-b` — текущая загрузка, `-b -1` — предыдущая, `-k` — сообщения ядра.
- `--disk-usage` показывает, сколько занимает журнал (`12.0M` — пример); `--vacuum-time=7d` удаляет записи старше 7 дней, `--vacuum-size=100M` ограничивает размер. Точные цифры и сообщения зависят от системы; в контейнере `journalctl` может отсутствовать.

Журнал может быть энергонезависимым (`/var/log/journal`) или храниться только в памяти (`/run/log/journal`). Настройки — `/etc/systemd/journald.conf`. Для централизованного сбора используют `systemd-journald` → rsyslog/Vector/Fluent Bit → Elasticsearch/Loki и т.д.

### Таймеры вместо cron

```ini
# /etc/systemd/system/backup.timer
[Unit]
Description=Run backup daily

[Timer]
OnCalendar=daily
Persistent=true
Unit=backup.service

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl enable --now backup.timer
systemctl list-timers --all
```

`Persistent=true` догоняет пропущенный запуск после выключения. Для сложного расписания можно использовать `OnCalendar=*-*-* 03:30:00`, `OnBootSec=`, `OnUnitActiveSec=`.

---

## 4. SysV init и другие системы инициализации

До systemd в Debian/Ubuntu и RHEL использовались **SysV init-скрипты** в `/etc/init.d/` и уровни выполнения (runlevels 0–6). Скрипты поддерживают команды `start`, `stop`, `restart`, `status`, `reload` и заголовки `LSB` (`### BEGIN INIT INFO`). Управление автозагрузкой — симлинки в `/etc/rc*.d/` или `update-rc.d`/`chkconfig`.

```bash
ls /etc/init.d/
sudo service ssh status            # обёртка, которая может вызывать systemd или init-скрипт
sudo /etc/init.d/ssh restart
```

В современных системах `service` часто перенаправляет в `systemctl`; пакеты могут поставлять и unit, и старый init-скрипт. В контейнере `/etc/init.d` может содержать скрипты пакетов, но без systemd/init они не запускаются автоматически.

Другие менеджеры: OpenRC (Alpine, Gentoo), runit (Void, некоторые контейнеры), s6, upstart (исторически в Ubuntu). Идея похожа: PID 1 запускает и контролирует сервисы, но синтаксис конфигурации другой.

---

## 5. Собственный сервис без systemd

В контейнере или в простых сценариях можно сделать управляемый сервис вручную. Минимальные компоненты:

- **PID-файл** — хранит PID запущенного процесса;
- **лог-файл** — куда пишется вывод;
- **`nohup`/`setsid`** — чтобы процесс пережил закрытие терминала;
- **trap** — корректная обработка `SIGTERM`/`SIGINT`;
- **проверка PID** — не доверять PID-файлу слепо: процесс с таким PID мог завершиться, а номер — переиспользоваться другим процессом.

Пример скрипта-сервиса:

```bash
#!/usr/bin/env bash
set -euo pipefail

log="${1:-/tmp/posix-practice/06/ticker.log}"
running=1

cleanup() {
  printf '%s stopping pid=%s\n' "$(date -u +%FT%TZ)" "$$" >> "$log"
  exit 0
}
trap cleanup TERM INT

while (( running )); do
  printf '%s tick pid=%s\n' "$(date -u +%FT%TZ)" "$$" >> "$log"
  sleep 1 &
  wait $!
done
```

Запуск:

```bash
nohup ./ticker.sh "$PWD/ticker.log" >> ticker.log 2>&1 &
pid=$!
echo "$pid" > ticker.pid
```

Остановка:

```bash
pid="$(cat ticker.pid)"
kill -TERM "$pid"
# ждать завершения (не менее 5 секунд), проверить /proc/$pid
rm -f ticker.pid
```

Пример вывода при запуске и остановке:

```text
$ nohup ./ticker.sh "$PWD/ticker.log" >> ticker.log 2>&1 &
[1] 12345
$ echo "$pid" > ticker.pid
$ sleep 2
$ cat ticker.log
2026-12-19T12:00:00Z tick pid=12345
2026-12-19T12:00:01Z tick pid=12345
2026-12-19T12:00:02Z tick pid=12345
$ ps -p "$(cat ticker.pid)" -o pid,ppid,stat,cmd
    PID    PPID STAT CMD
  12345       1 S    bash ./ticker.sh /tmp/posix-practice/06/ticker.log
$ kill -TERM "$(cat ticker.pid)"
$ tail -n 2 ticker.log
2026-12-19T12:00:01Z tick pid=12345
2026-12-19T12:00:02Z stopping pid=12345
```

**Как читать вывод.**

- Строки лога начинаются с UTC-времени в формате ISO (`YYYY-MM-DDTHH:MM:SSZ`), затем `tick`/`stopping` и `pid=...`. `$$` внутри скрипта — PID самого скрипта (`12345`), совпадает с `$!` и PID в `ps`.
- В `ps`: `PPID 1` — процесс отвязан от терминала (родитель — PID 1/subreaper), `STAT S` — спящий, `CMD` — командная строка с путём скрипта. Из-за `nohup` вывод дополнительно перенаправлен в `ticker.log`; сообщение `nohup: ignoring input and appending output to 'nohup.out'` появляется, если не задать перенаправление явно.
- После `SIGTERM` в логе появляется строка `stopping`: сработал `trap cleanup TERM INT`, который записал сообщение и вышел с кодом 0. Если бы trap не было, процесс завершился бы без `stopping`, а `kill`/`wait` дали бы статус `143`. После успешной остановки PID-файл удаляют (`rm -f ticker.pid`); повторный `kill -0 $pid` вернёт ошибку, потому что процесс исчез.

**Ловушка с `sleep`:** если в bash-скрипте выполняется `sleep 1` и приходит `SIGTERM`, сигнал получит только сам bash, а `sleep` может продолжить работу; `wait` может быть прерван. В примере выше `sleep 1 & wait $!` позволяет обработать сигнал между итерациями, а `trap cleanup TERM INT` завершает скрипт. В реальных сервисах лучше использовать `exec` на основной программе (тогда сигнал получает она) или systemd с правильным `KillMode`.

### Надёжные start/stop/status

Практика 6 требует три скрипта: `worker.sh`, `start.sh`, `stop.sh`. Рекомендации:

- В `start.sh`:
  - прочитать PID-файл, если он есть, проверить `/proc/$pid/cmdline` (или `kill -0` и командную строку) — если процесс жив и это действительно ваш worker, отказаться запускать второй;
  - удалить устаревший PID-файл, если процесса нет;
  - запустить `nohup ./worker.sh >> worker.log 2>&1 &`, записать `$!` в PID-файл (атомарно: во временный файл и `mv`);
  - проверить, что процесс жив через секунду (`kill -0`), иначе вывести ошибку и очистить PID-файл.
- В `stop.sh`:
  - проверить существование PID-файла; если нет — сообщить и выйти с ненулевым кодом;
  - проверить, что процесс с этим PID — действительно `worker.sh` (сравнить `/proc/$pid/cmdline` или `pgrep -f`), чтобы не убить чужой процесс после переиспользования PID;
  - отправить `SIGTERM`, ждать до 5–10 секунд в цикле (`kill -0`), затем при необходимости `SIGKILL` (понимая риск);
  - удалить PID-файл.
- Для защиты от одновременного запуска нескольких `start.sh` используйте `flock` на lock-файл:

```bash
exec 9> /tmp/myservice.lock
flock -n 9 || { echo "уже выполняется"; exit 1; }
```

Пример вывода для двух одновременных запусков:

```text
$ ./start.sh
Сервис запущен (PID 12345)
$ ./start.sh
Сервис уже запущен (PID 12345)
$ echo $?
1
$ ./stop.sh
Сервис остановлен (PID 12345)
$ ./stop.sh
PID-файл не найден: сервис не запущен
$ echo $?
1
```

**Как читать вывод.**

- Первый `start.sh` создал PID-файл и вывел PID; второй нашёл живой процесс с тем же PID и командной строкой `worker.sh`, поэтому отказался запускать дубликат и вернул код `1`. Это защита от двойного запуска.
- `stop.sh` прочитал PID, проверил `/proc/$pid/cmdline`, отправил `SIGTERM` и дождался исчезновения процесса; после этого удалил PID-файл. Повторный `stop.sh` не нашёл PID-файл и вернул `1` — это ожидаемое поведение, а не сбой.
- Если PID-файл устарел и указывает на чужой процесс, корректный `stop.sh` выведет что-то вроде `PID 12345 не принадлежит worker.sh` и не станет убивать чужой процесс. `flock -n 9` не даёт двум `start.sh` одновременно пройти проверку и создание PID-файла; при занятом lock-файле второй скрипт печатает `уже выполняется` и выходит с кодом `1`.

- Для проверки статуса: `ps -p "$pid" -o pid,ppid,stat,etime,cmd`, `tail -n 5 worker.log`, `ls -l /proc/$pid/fd`.

---

## 6. Привилегированные порты и специальные адреса

### Порты < 1024

Исторически порты `0–1023` зарезервированы для системных служб и требуют привилегий (root или `CAP_NET_BIND_SERVICE`). В Linux это регулируется параметром:

```bash
cat /proc/sys/net/ipv4/ip_unprivileged_port_start
```

Пример вывода в учебном контейнере:

```text
1024
$ python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 80))'
Traceback (most recent call last):
  ...
PermissionError: [Errno 13] Permission denied
$ sudo python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 80)); print("bind 80 ok")'
bind 80 ok
```

**Как читать вывод.**

- Файл содержит одно число `1024`: порты с номером меньше 1024 считаются привилегированными. Попытка обычного пользователя `lab` привязать сокет к порту `80` завершается `PermissionError: [Errno 13] Permission denied` (в shell-команде `python3 -m http.server 80` было бы `OSError: [Errno 13] Permission denied`).
- С `sudo` тот же `bind` проходит: root имеет право на низкие порты (или процесс получает `CAP_NET_BIND_SERVICE`). Порт ровно `1024` уже не ниже порога и доступен без root — проверьте это, заменив `80` на `1024`.
- Если в вашем контейнере значение `0`, ограничение снято и `bind` на 80 пройдёт без `sudo`. Это зависит от `--sysctl net.ipv4.ip_unprivileged_port_start=...` при запуске контейнера; в учебном стенде выставляют `1024`, чтобы воспроизвести классическое поведение Linux.

- `1024` (или `0` в некоторых контейнерах/современных дистрибутивах, где ограничение снято) — порты ниже значения считаются привилегированными;
- `0` — все порты доступны непривилегированным пользователям.

В учебном стенде `run.sh`/`run.ps1` выставляют `--sysctl net.ipv4.ip_unprivileged_port_start=1024`, чтобы порт 80 в практике 6 требовал `sudo`/capability, как в классическом Linux. Если параметр `0`, запуск от `lab` на порту 80 не даст ошибки — это особенность контейнера, а не ошибка задания; проверьте значение и зафиксируйте.

### Специальные адреса

- `127.0.0.1` / `::1` — loopback, доступ только с этого же хоста/контейнера;
- `0.0.0.0` / `::` — при привязке сервера означает «все интерфейсы»; в таблице маршрутов `0.0.0.0/0` — маршрут по умолчанию;
- `localhost` — имя, обычно резолвится в `127.0.0.1`/`::1` через `/etc/hosts`; в контейнере это сам контейнер;
- `255.255.255.255` — ограниченный broadcast; адрес сети (например, `192.168.1.0`) — не узел;
- multicast (`224.0.0.0/4`, `ff00::/8`) — групповая рассылка.

### Как безопасно запускать сервис на порту 80

Варианты:

1. **Обратный прокси на непривилегированном порту** (nginx/haproxy на 8080/8443 или на 80 с capability) — приложение слушает `127.0.0.1:8080`, прокси терминирует TLS/принимает внешние соединения. Часто лучший вариант: одно место для TLS, логирования, rate limiting.
2. **Capability `CAP_NET_BIND_SERVICE`** на исполняемом файле:
   ```bash
   sudo setcap 'cap_net_bind_service=+ep' /usr/local/bin/myserver
   getcap /usr/local/bin/myserver
   ```

   Пример вывода:

   ```text
   $ sudo setcap 'cap_net_bind_service=+ep' /usr/local/bin/myserver
   $ getcap /usr/local/bin/myserver
   /usr/local/bin/myserver cap_net_bind_service=ep
   $ sudo setcap -r /usr/local/bin/myserver
   $ getcap /usr/local/bin/myserver
   $
   ```

   **Как читать вывод.**

   - `getcap` печатает путь и capability `cap_net_bind_service=ep`: флаги `e` (effective) и `p` (permitted) означают, что программа сразу при запуске получает право привязываться к портам < 1024. При этом полный root-доступ не выдаётся — только эта capability.
   - После `setcap -r` вывод пуст, capability удалена. Если ФС не поддерживает xattrs или смонтирована с `nosuid`, `setcap` завершится ошибкой `Operation not supported`/`Operation not permitted`; для скриптов-интерпретаторов capability может не сработать, поэтому применяйте её к бинарнику или используйте reverse proxy на непривилегированном порту.
   - В systemd тот же эффект дают директивы `AmbientCapabilities=CAP_NET_BIND_SERVICE` и `CapabilityBoundingSet=CAP_NET_BIND_SERVICE` в секции `[Service]`: они выдают capability только процессу сервиса, не меняя файл.
   Работает не на всех ФС и с оговорками (интерпретируемые скрипты, обновления файла сбрасывают capability, не даёт других root-прав). Всё равно запускайте от отдельного пользователя.
3. **`ip_unprivileged_port_start`** (`sysctl net.ipv4.ip_unprivileged_port_start=80` или ниже) — глобально разрешает непривилегированным процессам слушать низкие порты. Уместно на выделенных хостах/в контейнерах, где все процессы доверенные; снижает защиту от того, что непривилегированный пользователь подменит системный сервис на низком порту. Не делайте так на многопользовательской системе без понимания рисков.
4. **Запуск от root** — просто, но опасно: ошибка в веб-сервере = root. Если используете, применяйте `--cap-drop`, `User=`/`sudo -u` после привязки порта (некоторые серверы умеют сбрасывать права), chroot/контейнер, минимальные права.

В systemd можно выдать capability самому сервису:

```ini
[Service]
User=www-data
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
```

---

## 7. Логирование

### Куда писать логи

- **stdout/stderr** — лучший вариант для контейнеров и systemd: система сама собирает поток (Docker `json-file`/journald, systemd journal). Не буферизуйте вывод (в Python `PYTHONUNBUFFERED=1` или `flush=True`; в C `setvbuf`/`fflush`), иначе логи могут появляться с задержкой или потеряться при падении.
- **Файлы в `/var/log`** — классика для демонов и системных служб (`/var/log/syslog` в Debian, `/var/log/messages` в RHEL, `/var/log/auth.log`, `/var/log/nginx/`). Нужна ротация, иначе диск заполнится.
- **journald** — systemd-журнал; `journalctl -u`.
- **rsyslog/syslog-ng** — централизованный сбор по syslog (UDP/TCP/TLS, RELP).
- **Контейнеры** — `docker logs` читает stdout/stderr контейнера через log driver; по умолчанию `json-file` с ограничением размера лучше настроить (`max-size`, `max-file`). Для централизованного сбора — драйверы `journald`, `fluentd`, `gelf`, `awslogs` или sidecar-агент.

### Что логировать

- время в UTC (ISO 8601), уровень (`DEBUG`, `INFO`, `WARN`, `ERROR`), компонент, сообщение;
- идентификатор запроса/корреляции (`request-id`, `trace-id`) для распределённых систем;
- ошибки с контекстом (код, параметры, но **без паролей/токенов/PII**);
- ключевые бизнес-события (старт/остановка, миграция, вход, отказ);
- в структурированном виде (JSON) для машинной обработки, если логи собираются централизованно;
- не логируйте секреты, полные тела запросов с персональными данными, хеши паролей.

### Ротация логов

Без ротации лог-файл растёт бесконечно. Инструменты:

- **logrotate** — `/etc/logrotate.conf`, `/etc/logrotate.d/*`. Пример:
  ```text
  /var/log/myapp/*.log {
      daily
      rotate 14
      compress
      delaycompress
      missingok
      notifempty
      create 640 myservice adm
      sharedscripts
      postrotate
          systemctl reload myapp >/dev/null 2>&1 || true
      endscript
  }
  ```
  Проверка: `sudo logrotate -d /etc/logrotate.conf` (dry-run), принудительно — `logrotate -f`.
- В systemd/journald — `SystemMaxUse`, `MaxRetentionSec` в `journald.conf`, `journalctl --vacuum-*`.
- В Docker — опции log driver (`--log-opt max-size=10m --log-opt max-file=3`).
- Ротация должна быть атомарной/безопасной: после переименования файла процесс должен открыть новый (copytruncate имеет риски потери строк; лучше сигнал/переоткрытие или запись в stdout).

### Анализ логов

```bash
tail -n 50 /var/log/myapp.log
tail -f worker.log
grep -i error worker.log | tail
journalctl -u myservice --since '1 hour ago' -p warning
awk '{print $1}' app.log | sort | uniq -c | sort -nr | head
grep -o 'request_id=[^ ]*' app.log | sort -u | wc -l
```

Пример вывода:

```text
2026-12-19T12:00:05Z ERROR request_id=req-42 timeout
2026-12-19T12:00:07Z INFO request_id=req-44 ok
2026-12-19T12:00:08Z ERROR request_id=req-42 retry
$ awk '{print $2}' app.log | sort | uniq -c | sort -nr
      2 ERROR
      1 INFO
$ grep -o 'request_id=[^ ]*' app.log | sort -u | wc -l
3
```

**Как читать вывод.**

- `tail -n 50` печатает последние 50 строк лога; `tail -f` показывает новые строки по мере записи и не завершается сам (выход `Ctrl+C`). `grep -i error worker.log | tail` оставляет строки с `error` без учёта регистра и показывает последние из них.
- `awk '{print $1}' app.log | sort | uniq -c | sort -nr | head` группирует строки по первому полю и сортирует по убыванию счётчика. Если первый столбец — полная метка времени с секундами, почти каждая строка уникальна и счётчики будут `1`; в примере выше использовано второе поле (`$2` — уровень `ERROR`/`INFO`), чтобы получить осмысленную статистику `2 ERROR`, `1 INFO`. Формат зависит от вашего лога, поэтому сначала посмотрите его через `head`.
- `grep -o 'request_id=[^ ]*' app.log | sort -u | wc -l` извлекает только фрагменты `request_id=...`, убирает дубликаты (`sort -u`) и считает уникальные идентификаторы. В примере три уникальных значения: `request_id=req-42`, `req-44`, `req-42`? Нет — `req-42` встречается дважды, поэтому уникальных два: `req-42` и `req-44`; `wc -l` напечатал бы `2`. Чтобы не путаться, проверяйте промежуточный вывод без `wc -l`. `grep` возвращает код `1`, если совпадений нет, поэтому в пайплайнах с `set -e` учитывайте это или используйте `|| true`.

Для больших объёмов — `rg` (ripgrep), `jq` для JSON-логов, системы централизованного поиска (ELK/OpenSearch, Loki, Graylog). Важно уметь сопоставлять события по времени (часовые пояса!) и request-id.

---

## 8. Мониторинг и метрики

### Зачем мониторить

Логи отвечают на вопрос «что произошло в конкретном случае», метрики — «как система ведёт себя во времени и когда пора реагировать». Мониторинг нужен, чтобы замечать проблемы до жалоб пользователей, понимать тренды, планировать ресурсы и проводить postmortem.

### Что измерять

**Четыре золотых сигнала** (Google SRE):

- **Latency** — время ответа (разделять успешные и ошибки);
- **Traffic** — нагрузка (RPS, запросы/соединения);
- **Errors** — доля/число ошибок (5xx, исключения, отказы);
- **Saturation** — насыщение ресурсов (CPU, память, диск, сеть, очередь, дескрипторы).

**RED** (для сервисов): Rate, Errors, Duration. **USE** (для ресурсов): Utilization, Saturation, Errors.

Типы метрик:

- **counter** — монотонно растёт (число запросов, ошибок);
- **gauge** — текущее значение (память, число соединений);
- **histogram/summary** — распределение (латентность по перцентилям p50/p95/p99).

### Источники метрик в Linux

```bash
ps -eo pid,user,pcpu,pmem,rss,stat,cmd --sort=-rss | head
top -b -n 1 | head -n 20
vmstat 1 5
free -h
cat /proc/loadavg
cat /proc/meminfo | head
cat /proc/<pid>/status | grep -E '^(VmRSS|VmSize|Threads)'
cat /proc/<pid>/io
ls /proc/<pid>/fd | wc -l
cat /proc/<pid>/limits
cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/pids.max /sys/fs/cgroup/pids.current
cat /sys/fs/cgroup/memory.events   # OOM-события (oom, oom_kill)
```

Пример вывода в контейнере (часть значений зависит от хоста и ограничений cgroup):

```text
$ cat /proc/loadavg
1.74 1.76 2.02 2/1928 46
$ uptime
 18:03:40 up  9:49,  0 user,  load average: 1.74, 1.76, 2.02
$ free -h
               total        used        free      shared  buff/cache   available
Mem:            46Gi        12Gi        20Gi       2.4Gi        16Gi        34Gi
Swap:          1.9Gi          0B       1.9Gi
$ cat /sys/fs/cgroup/memory.max
max
$ cat /sys/fs/cgroup/memory.current
5242880
$ ps -eo pid,user,pcpu,pmem,rss,stat,cmd --sort=-rss | head -n 4
    PID USER     %CPU %MEM   RSS STAT CMD
     50 lab       0.0  0.0  4576 R    ps -eo pid,user,pcpu,pmem,rss,stat,cmd --sort=-rss
      1 lab       1.9  0.0  3936 Ss   /usr/local/bin/posix-lab-entrypoint
```

**Как читать вывод.**

- `/proc/loadavg`: три числа `1.74 1.76 2.02` — средняя нагрузка (число процессов в очереди на CPU плюс находящиеся в непрерываемом сне) за 1, 5 и 15 минут; `2/1928` — сейчас выполняется/в очереди 2 процесса из 1928 существующих; `46` — PID последнего созданного процесса. `uptime` печатает те же три значения load average и время работы.
- `free -h`: `total` — всего памяти, `used` — занято, `free` — свободно, `buff/cache` — кэш и буферы, `available` — доступно для новых приложений (с учётом освобождаемого кэша). В контейнере без cgroup-лимита эти числа могут быть памятью хоста; реальный лимит смотрите в `/sys/fs/cgroup/memory.max` (`max` означает отсутствие лимита), а текущее потребление — в `memory.current` (в байтах).
- `ps -eo ... --sort=-%mem` показывает процессы по убыванию памяти: `RSS` — резидентная память в КБ, `%MEM` — доля, `STAT` — состояние. Для конкретного процесса `cat /proc/<pid>/status | grep -E '^(VmRSS|VmSize|Threads)'` даёт память и число потоков, `ls /proc/<pid>/fd | wc -l` — число открытых файловых дескрипторов, `cat /proc/<pid>/io` — прочитанные/записанные байты.
- В cgroup: `cpu.max` обычно `100000 100000` (квота/период), `pids.max`/`pids.current` — лимит и текущее число процессов/потоков, `memory.events` содержит строки `low`, `high`, `max`, `oom`, `oom_kill` с числом событий; ненулевой `oom_kill` означает, что контейнер убивал процессы из-за памяти. Значения в вашем контейнере будут другими.

`/proc/loadavg` — средняя нагрузка (число процессов в очереди на CPU + uninterruptible); в контейнере она может отражать хост, а не только контейнер. `free -h` в контейнере без cgroup-ограничения может показывать память хоста; реальный лимит смотрите в `/sys/fs/cgroup/memory.max`. `docker stats` на хосте показывает CPU/память контейнеров.

Для полноценного мониторинга используют:

- **Prometheus** + экспортёры (`node_exporter`, `cAdvisor`, application `/metrics`) + **Grafana**;
- **Zabbix**, **Nagios/Icinga**, **VictoriaMetrics**, облачные мониторинги;
- **health-check** эндпоинты и внешние проверки (blackbox exporter, синтетические проверки);
- **алерты** по SLO/порогам (например, p95 latency > 1s 5 минут, error rate > 1%, диск > 85%, OOM kills > 0);
- **логи и трейсы** (OpenTelemetry) как дополнение к метрикам.

### На что смотреть в первую очередь

- CPU: load average, `%cpu`, throttling (`cpu.stat`), run queue;
- память: RSS, page cache, swap, OOM (`memory.events`), утечки (рост RSS без роста нагрузки);
- диск: свободное место, inode (`df -h`, `df -i`), I/O wait (`iostat`), рост логов;
- сеть: ошибки/drop на интерфейсах (`ip -s link`), число соединений, `TIME_WAIT`/`CLOSE_WAIT`;
- файловые дескрипторы: `ls /proc/<pid>/fd | wc -l`, `ulimit -n`, рост без стабилизации — утечка;
- процессы/потоки: зомби, `pids.max`, утечка потоков;
- доступность: успешность health-check, коды ответов, время ответа.

Метрики без привязки к логам/трейсам часто недостаточны: «CPU 100%» не говорит, почему. Хорошая observability = метрики + логи + трассировки + события (деплои, изменения конфигурации).

---

## 9. Контейнеры и сервисы: практические отличия

- **PID 1** — ваш entrypoint. Он должен запускать дочерние процессы и обрабатывать сигналы остановки (`SIGTERM`), передавая их детям, иначе `docker stop` будет ждать тайм-аут и делать `SIGKILL`. Используйте `exec` в конце entrypoint-скрипта или `tini`/`dumb-init`.
- **Логи** — в stdout/stderr, Docker сам собирает; не пишите в файлы внутри контейнера без ротации/томов.
- **Состояние** — данные, которые должны пережить перезапуск, выносите в volume/bind mount; не храните в слое контейнера.
- **Один процесс на контейнер** — упрощает масштабирование, логи, обновления, ограничения ресурсов. Несколько процессов возможны, но требуют супервизора.
- **Ограничения** — `--memory`, `--cpus`, `--pids-limit`, `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges`. Проверяйте cgroup-файлы внутри контейнера.
- **Сеть** — сервис должен слушать `0.0.0.0` (или адрес контейнера), чтобы быть доступным через опубликованный порт; `127.0.0.1` внутри контейнера — только сам контейнер.
- **Systemd в контейнере** — обычно не нужен и не рекомендуется; если очень нужен (например, для тестирования unit-файлов), запускают контейнер с `/sbin/init` и привилегиями/cgroup-настройками, но это отдельная тема.

---

## 10. Типичные ошибки

1. **`enable` вместо `start` (или наоборот).** Сервис не запущен сейчас или не стартует после перезагрузки.
2. **Забыть `systemctl daemon-reload` после правки unit.** Изменения не применяются.
3. **Неверный `Type=`.** `simple` для программы, которая демонизируется, или `forking` для foreground-программы — systemd теряет процесс/неверно определяет статус.
4. **Сервис пишет в файл, а systemd/journald его не видит.** Настройте `StandardOutput`/`StandardError` или используйте journald/файл с ротацией.
5. **Нет обработки `SIGTERM`.** `systemctl stop`/`docker stop` ждёт тайм-аут и убивает процесс; возможна потеря данных.
6. **PID-файл без проверки.** После перезагрузки/сбоя PID может принадлежать другому процессу; `kill` по нему опасен.
7. **Запуск сервиса от root «чтобы работало».** Лучше отдельный пользователь и минимальные capabilities.
8. **Логи без ротации.** Диск переполняется, сервис падает.
9. **Мониторинг только CPU/RAM.** Утечка дескрипторов, заполнение inode, медленный диск, OOM-killer и деградация latency могут не видны.
10. **Игнорирование тайм-зон в логах.** Логи из разных узлов в разных TZ невозможно сопоставить; используйте UTC.

---

## 11. Что запомнить

- Загрузка Linux: firmware → загрузчик → ядро → PID 1 → сервисы; в контейнере PID 1 — entrypoint, systemd обычно отсутствует.
- Сервис — это управляемый процесс с конфигурацией, логами, корректной остановкой, защитой от двойного запуска и (в идеале) супервизором.
- systemd: unit-файлы `.service`/`.timer`/`.socket`/`.target`, `systemctl enable/start/status`, `daemon-reload`, `journalctl -u`.
- SysV: `/etc/init.d`, `service`, runlevels; историческая альтернатива systemd.
- Без systemd: PID-файл + проверка процесса + `nohup`/`setsid` + `trap` + логи; для защиты от гонок — `flock`.
- Порты < 1024 требуют root/capability в зависимости от `ip_unprivileged_port_start`; безопаснее reverse proxy или `CAP_NET_BIND_SERVICE`.
- Логи — структурированные, в UTC, без секретов, с ротацией; в контейнерах — stdout/stderr.
- Метрики: latency/traffic/errors/saturation (RED/USE), источники `/proc`, `/sys/fs/cgroup`, `ps`, `vmstat`, `docker stats`, Prometheus/Grafana.

## 12. Проверьте себя

1. Чем отличаются `systemctl enable`, `start`, `restart` и `reload`? Что нужно сделать после изменения unit-файла?
2. Зачем нужен `Type=simple` vs `Type=forking`/`oneshot`? Приведите пример для каждого.
3. Почему в контейнере нельзя просто написать `systemctl start nginx`? Как запустить сервис в контейнере иначе?
4. Как организовать сервис без systemd: какие файлы/механизмы нужны для запуска, остановки и защиты от двойного запуска?
5. Почему PID-файл нельзя считать абсолютно надёжным? Как проверить, что процесс — ваш?
6. Почему порт 80 может не открыться от обычного пользователя? Назовите три безопасных способа решить задачу.
7. Почему опасно запускать весь веб-сервер от root? Что даёт `CAP_NET_BIND_SERVICE` и чем он ограничен?
8. Чем journald отличается от rsyslog и файлов в `/var/log`? Как посмотреть логи конкретного сервиса и за последний час?
9. Какие метрики вы бы снимали с сервиса, чтобы заметить утечку файловых дескрипторов? Утечку памяти? Переполнение диска логами?
10. Почему в контейнере `free -h` может показывать память хоста? Где посмотреть реальный лимит памяти контейнера?
