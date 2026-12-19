# Практика 03. Процессы

**Окружение:** специальный контейнер `posix-lab-practice-03` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/03` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 03 подготовлен специальный образ `posix-lab-practice-03` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/03-processes/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/03` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./03-processes/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 03-processes/practice/practice.sh
./03-processes/practice/practice.sh
```

Windows PowerShell:

```powershell
.\03-processes\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\03-processes\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-03` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/03`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/03-processes/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-03 bash -lc 'pwd; ls -l /lab/plan.md /lab/03-processes/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/03
cd /tmp/posix-practice/03
```

---

## Уровень 1. Повторение и закрепление

### 3.1. Shell, PID, родитель и терминал

```bash
echo "PID shell: $$, PPID: $PPID"
ps -p $$ -o pid,ppid,user,tty,stat,cmd
ps -ef | head -n 20
pstree -p $$ 2>/dev/null || ps -ef --forest | head -n 30
tty
```

Обратите внимание: у процесса есть PID, родительский PID (PPID), пользователь, состояние (`STAT`) и терминал (`TTY`). Shell запускает дочерние команды, поэтому у них другой PID и PPID, указывающий на оболочку.

### 3.2. Что видно в `/proc` о процессе

```bash
ls /proc/$$ | head -n 30
cat /proc/$$/status | head -n 20
tr '\0' ' ' < /proc/$$/cmdline; echo
readlink /proc/$$/cwd
readlink /proc/$$/exe
ls -l /proc/$$/fd
tr '\0' '\n' < /proc/$$/environ | head -n 15
```

Посмотрите также на процесс 1:

```bash
cat /proc/1/status | grep -E '^(Name|Pid|PPid|Uid|Gid|Threads)'
tr '\0' ' ' < /proc/1/cmdline; echo
ls -l /proc/1/exe
```

В учебном контейнере PID 1 — это entrypoint стенда, а не systemd. В этом отличие контейнера от обычной Linux-системы.

### 3.3. Системные процессы и службы

```bash
ps -eo user,pid,ppid,stat,cmd --forest | head -n 40
ps -u root -o pid,cmd
sudo ss -ltnp
ps -ef | grep -E 'sshd|vsftpd' | grep -v grep
```

Ответьте: какие процессы работают от `root`, какие порты они слушают, кто является их родителем.

### 3.4. Фоновый запуск, `jobs`, `$!`, `wait`

```bash
sleep 300 &
pid=$!
echo "запущен PID=$pid"
jobs
ps -p "$pid" -o pid,ppid,stat,cmd
kill -TERM "$pid"
wait "$pid" 2>/dev/null
echo "код возврата после TERM: $?"
```

Интерактивно попробуйте: `sleep 300`, затем `Ctrl+Z`, посмотрите `jobs`, выполните `bg`, затем `fg` и завершите `Ctrl+C`.

### 3.5. Сигналы

```bash
kill -l | head -n 20
kill -l TERM KILL HUP INT STOP CONT
```

Демонстрация перехвата и игнорирования:

```bash
bash -c 'trap "echo поймал TERM; exit 0" TERM; sleep 60 & wait $!' &
pid=$!
sleep 1
kill -TERM "$pid"
wait "$pid" || true
echo "первый процесс завершился"

bash -c 'trap "" TERM; sleep 60' &
pid=$!
sleep 1
kill -TERM "$pid"
sleep 1
kill -0 "$pid" && echo "TERM проигнорирован, процесс жив"
kill -KILL "$pid"
wait "$pid" 2>/dev/null
echo "код после KILL: $?"
```

`SIGKILL` (9) нельзя перехватить или проигнорировать; `SIGTERM` (15) — вежливая просьба завершиться; `SIGSTOP`/`SIGCONT` — приостановка/продолжение.

### 3.6. Запуск от другого пользователя

```bash
sudo -u nobody id
sudo -u nobody sh -c 'sleep 5' &
sleep 1
ps -eo user,pid,cmd | grep -E 'nobody|sleep' | grep -v grep
wait
sudo -u nobody sh -c 'touch /root/forbidden' || echo "nobody не может писать в /root"
```

При необходимости принудительно уберите оставшиеся процессы `sleep` от `nobody`:

```bash
sudo pkill -u nobody sleep 2>/dev/null || true
```

### 3.7. Наследование переменных, прав, `export` и `source`

```bash
export EXPORTED_VAR=visible
LOCAL_VAR=hidden
bash -c 'echo "дочерний: EXPORTED_VAR=${EXPORTED_VAR:-пусто}, LOCAL_VAR=${LOCAL_VAR:-пусто}"'

cat > child.sh <<'EOF'
echo "child.sh: EXPORTED_VAR=${EXPORTED_VAR:-пусто}, LOCAL_VAR=${LOCAL_VAR:-пусто}"
EOF
bash ./child.sh
source ./child.sh
```

Права и `umask`:

```bash
umask
umask 027
touch umask-demo.txt
ls -l umask-demo.txt
umask 022
```

Проверьте наследование окружения через `/proc` дочернего процесса:

```bash
sleep 30 &
pid=$!
tr '\0' '\n' < /proc/$pid/environ | grep -E '^(HOME|USER|PATH|EXPORTED_VAR)='
kill $pid; wait $pid 2>/dev/null || true
```

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Найти и обезвредить зависший процесс

**Ситуация.** В контейнере остался процесс-«демо», который не реагирует на обычный `SIGTERM`. Нужно безопасно его найти и завершить, не задев остальные процессы.

**Задание.**

1. Запустите подопытный процесс:

   ```bash
   bash -c 'trap "" TERM; exec -a sleepy-demo sleep 600' &
   ```

2. Найдите его PID через `pgrep -a -f sleepy-demo` и запишите в переменную/файл.
3. Проверьте, что он жив, отправьте `SIGTERM`, подождите 1–2 секунды и убедитесь через `ps`, что процесс не завершился.
4. Завершите его через `SIGKILL`, дождитесь завершения и проверьте, что `pgrep -f sleepy-demo` больше ничего не находит.
5. Оформите `incident.txt`: PID, отправленные сигналы, вывод `ps` до/после, объяснение, почему `SIGTERM` не сработал и почему `SIGKILL` сработал.

**Критерии приёмки:**

- после выполнения `pgrep -a -f sleepy-demo` ничего не выводит;
- в `incident.txt` есть все шаги и объяснение разницы между `SIGTERM` и `SIGKILL`;
- другие процессы и SSH/FTP не пострадали (`sudo ss -ltnp` по-прежнему показывает порты 21 и 22).

### Задача 2.2. Расследование окружения дочернего процесса

**Ситуация.** Нужно доказать, какие переменные и права реально передаются от shell к дочернему процессу.

**Задание.**

1. Создайте скрипт `env-probe.sh`:

   ```bash
   #!/usr/bin/env bash
   echo "PID=$$ PPID=$PPID UID=$(id -u)"
   echo "PUBLIC=${PUBLIC:-пусто} PRIVATE=${PRIVATE:-пусто}"
   sleep 60
   ```

2. Запустите его в фоне двумя способами:
   - с `PRIVATE=secret` перед вызовом (без `export`);
   - с `export PUBLIC=public-value` и `PRIVATE=secret`.
3. Для каждого запущенного процесса изучите:
   - `/proc/<PID>/cmdline`;
   - `/proc/<PID>/status` (PPid, Uid, Gid);
   - `/proc/<PID>/environ` (отфильтруйте по `PUBLIC`, `PRIVATE`);
   - цепочку родителей через `ps -o pid,ppid,cmd -p <PID>` и `ps -p <PPID>`.
4. Завершите процессы, сохраните выводы и вывод `env-probe.sh` в `env-report.txt`.

**Критерии приёмки:**

- в отчёте видно, что без `export` переменная `PRIVATE` не попала в `/proc/<PID>/environ`, а с `export` — попала;
- описано, чем отличаются `bash script.sh` и `source script.sh`;
- все запущенные `env-probe.sh`/`sleep` завершены.

### Задача 2.3. Дерево процессов и настройка прав для другого пользователя

**Ситуация.** Нужно продемонстрировать, что процесс, запущенный от `nobody`, не наследует лишних прав и не может писать в защищённый каталог.

**Задание.**

1. Создайте каталог `shared` с правами `755`, принадлежащий `lab:lab`.
2. Попробуйте от имени `nobody` создать там файл через `sudo -u nobody sh -c 'touch shared/test'`. Зафиксируйте ошибку.
3. Измените права так, чтобы `nobody` мог писать только в подкаталог `shared/nobody-drop`, но не в `shared/secret` (создайте оба каталога; `secret` — `700`, `nobody-drop` — `1777`).
4. Запустите от `nobody` процесс `sleep 30` в фоне и покажите с помощью `ps` и `pstree`, где он находится в дереве процессов, а также его `UID` в `/proc/<PID>/status`.
5. Уберите процесс и сохраните протокол в `nobody-report.txt`.

**Критерии приёмки:**

- до изменения прав запись в `shared` от `nobody` запрещена;
- после изменения `nobody` может писать в `nobody-drop`, но не в `secret`;
- в отчёте есть вывод `ps`/`pstree`/`/proc` и объяснение, почему права проверяются для реального UID.
---

Файл с решением: [solution.md](solution.md).
