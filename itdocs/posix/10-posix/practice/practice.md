# Практика 10. POSIX: дескрипторы, потоки, процессы

**Окружение:** специальный контейнер `posix-lab-practice-10` (на базе `posix-lab`), пользователь `lab`. Скрипт запуска добавляет `--cap-add=SYS_PTRACE`, поэтому `strace` доступен сразу.
**Рабочий каталог:** `/tmp/posix-practice/10` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 10 подготовлен специальный образ `posix-lab-practice-10` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/10-posix/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/10` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./10-posix/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 10-posix/practice/practice.sh
./10-posix/practice/practice.sh
```

Windows PowerShell:

```powershell
.\10-posix\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\10-posix\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-10` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/10`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/10-posix/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-10 bash -lc 'pwd; ls -l /lab/plan.md /lab/10-posix/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/10
cd /tmp/posix-practice/10
```

---

## Уровень 1. Повторение и закрепление

### 10.1. `stdin`, `stdout`, `stderr` и код выхода

Программа с обеих сторон: запускаемый код и оболочка, которая смотрит на потоки и код возврата.

**C:**

```bash
cat > streams.c <<'EOF'
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
    int code = argc > 1 ? atoi(argv[1]) : 0;
    fprintf(stdout, "stdout: привет из C\n");
    fprintf(stderr, "stderr: диагностика C\n");
    fflush(stdout);
    fflush(stderr);
    return code;
}
EOF
gcc -Wall -Wextra -o streams streams.c
./streams 7 > c.out 2> c.err
echo "C exit=$?"
printf 'c.out: '; cat c.out
printf 'c.err: '; cat c.err
```

**Python:**

```bash
cat > streams.py <<'PY'
import sys

code = int(sys.argv[1]) if len(sys.argv) > 1 else 0
print("stdout: привет из Python")
print("stderr: диагностика Python", file=sys.stderr)
sys.exit(code)
PY
python3 streams.py 5 > py.out 2> py.err
echo "Python exit=$?"
printf 'py.out: '; cat py.out
printf 'py.err: '; cat py.err
```

**Java:**

```bash
cat > Streams.java <<'JAVA'
public class Streams {
    public static void main(String[] args) {
        int code = args.length > 0 ? Integer.parseInt(args[0]) : 0;
        System.out.println("stdout: привет из Java");
        System.err.println("stderr: диагностика Java");
        System.exit(code);
    }
}
JAVA
java Streams.java 3 > java.out 2> java.err
echo "Java exit=$?"
printf 'java.out: '; cat java.out
printf 'java.err: '; cat java.err
```

Оболочка видит код возврата через `$?`:

```bash
bash -c './streams 9; echo "внутри подоболочки: $?"'
echo "код внешней команды: $?"
bash -c './streams 42'
echo "код после вызова: $?"
```

`stdout` (fd 1) — обычный вывод, `stderr` (fd 2) — диагностика, `stdin` (fd 0) — вход. Код возврата `0` означает успех, ненулевой — ошибку или особый результат.

### 10.2. Кодировки и локаль

```bash
locale | head -n 8
python3 -c 'import sys; print("stdout:", sys.stdout.encoding, "fs:", sys.getfilesystemencoding())'
LC_ALL=C python3 -c 'import sys; print("LC_ALL=C stdout:", sys.stdout.encoding)'
printf 'Привет, мир\n' | od -An -tx1 | head -n 2
printf 'Привет, мир\n' | iconv -f UTF-8 -t UTF-8 >/dev/null && echo "UTF-8 корректен"
printf 'Привет\n' | LC_ALL=C wc -c
printf 'Привет\n' | LC_ALL=C.UTF-8 wc -c
```

Проверьте: `wc -c` считает байты; в UTF-8 кириллическая буква занимает 2 байта. В Python 3 кодировка потоков зависит от локали/окружения и режима UTF-8; явно задавайте `encoding=` при работе с файлами в скриптах.

### 10.3. Время исполнения, `timeout` и сигналы

```bash
start=$(date +%s)
sleep 2
end=$(date +%s)
echo "заняло $((end - start)) с"

timeout 1 sleep 5
echo "timeout exit=$? (ожидается 124)"
timeout --signal=KILL 1 sleep 5
echo "timeout KILL exit=$? (ожидается 137)"

sleep 30 &
pid=$!
kill -0 "$pid" && echo "процесс $pid жив"
kill -TERM "$pid"
wait "$pid"
echo "wait после SIGTERM вернул: $? (обычно 143 = 128+15)"
```

`timeout` запускает команду с ограничением времени; по умолчанию посылает `SIGTERM`, а при `--signal=KILL` — `SIGKILL`. Код 124 означает срабатывание тайм-аута самого `timeout`.

### 10.4. Файловые дескрипторы и `/proc`

```bash
ls -l /proc/$$/fd
printf 'fd0 -> %s\n' "$(readlink /proc/$$/fd/0)"
printf 'fd1 -> %s\n' "$(readlink /proc/$$/fd/1)"
printf 'fd2 -> %s\n' "$(readlink /proc/$$/fd/2)"

exec 3> fd-demo.txt
echo "строка через fd 3" >&3
ls -l /proc/$$/fd/3
exec 3>&-
cat fd-demo.txt

python3 - <<'PY'
import os

with open("python-fd.txt", "w", encoding="utf-8") as f:
    fd = f.fileno()
    print("Python открыл fd =", fd)
    print("ссылка в /proc:", os.readlink(f"/proc/self/fd/{fd}"))
    print("все fd процесса:", sorted(int(x) for x in os.listdir("/proc/self/fd")))
    f.write("запись через файловый объект\n")

print("после закрытия файла fd освобождён")
PY

lsof -p $$ | head -n 20
```

Обратите внимание: `$$` в интерактивном shell — PID оболочки, а `/proc/$$/fd` — каталог её открытых дескрипторов. В Python `open()` создаёт файловый объект и файловый дескриптор; закрытие объекта освобождает fd.

### 10.5. Типы файлов и `lsof`

```bash
ls -l /dev/null /dev/zero /dev/random /dev/urandom
file /dev/null /lab/plan.md /bin/ls /tmp/posix-practice/10/streams

mkfifo demo.fifo
ls -l demo.fifo
file demo.fifo

mkdir -p www
echo "hello lsof" > www/index.html
python3 -m http.server 18082 --bind 127.0.0.1 --directory "$PWD/www" \
  > http.log 2>&1 &
srv=$!
sleep 1
ls -l /proc/"$srv"/fd | head -n 15
sudo lsof -p "$srv" | head -n 25
sudo lsof -iTCP:18082 -sTCP:LISTEN -P -n
kill "$srv"
wait "$srv" 2>/dev/null || true
rm -f demo.fifo
```

`lsof` показывает не только обычные файлы, но и каталоги, библиотеки, сокеты, pipe/FIFO. Сравните типы в первой колонке `ls -l`: `-`, `d`, `l`, `c`, `p` (FIFO), `s` (сокет).

### 10.6. `strace`: системные вызовы

```bash
strace -f -e trace=openat,read,write,close -o trace.log \
  python3 -c 'open("trace-demo.txt", "w").write("hello\n")'
head -n 25 trace.log

strace -e trace=file -o open-only.log cat /etc/hostname >/dev/null
grep -E 'openat|execve' open-only.log | head -n 10
```

Если `strace` выдаёт `Operation not permitted`, контейнер запущен без `--cap-add=SYS_PTRACE` — перезапустите стенд через `run.sh`/`run.ps1`. Присоединение к уже запущенному процессу: `sudo strace -f -p <PID> -e trace=network -o attach.log` (в некоторых окружениях может быть ограничено `ptrace_scope`). Аналог `btrace`/`bpftrace` в образ не входит; при желании осваивайте его отдельно.

### 10.7. Перенаправление `stdout` и `stderr`

```bash
bash -c 'echo out; echo err >&2' > out.txt 2> err.txt
printf 'out.txt: '; cat out.txt
printf 'err.txt: '; cat err.txt

bash -c 'echo out; echo err >&2' > both.txt 2>&1
printf 'both.txt:\n'; cat both.txt

{ bash -c 'echo out; echo err >&2' 2>&1 > order-wrong.txt; } > order-wrong-err.txt
printf 'order-wrong.txt: '; cat order-wrong.txt
printf 'order-wrong-err.txt: '; cat order-wrong-err.txt

bash -c 'echo out; echo err >&2' 2>&1 | tee pipe.log

printf 'one\ntwo\n' | wc -l
printf 'one\ntwo\n' > input.txt
wc -l < input.txt

set +o pipefail
false | true
echo "без pipefail код конвейера: $?"
( set -o pipefail; false | true; echo "с pipefail код конвейера: $?" )
```

Порядок перенаправлений важен: `> file 2>&1` отправляет оба потока в файл, а `2>&1 > file` сначала связывает `stderr` со старым `stdout` (терминалом/внешним потоком), а потом перенаправляет только `stdout`.

### 10.8. Как интерпретируется скрипт: shebang

```bash
cat > env-script.sh <<'EOF'
#!/usr/bin/env bash
printf 'shell=%s bash=%s args=%s\n' "$0" "${BASH_VERSION:-нет}" "$*"
EOF
chmod +x env-script.sh
head -n 1 env-script.sh
file env-script.sh

./env-script.sh one two
bash env-script.sh three
sh env-script.sh four
env -i PATH=/usr/bin:/bin ./env-script.sh clean-env

cat > plain.sh <<'EOF'
echo "plain script executed"
EOF
bash plain.sh

sh -c 'a=(1 2 3); echo "${a[@]}"' 2>&1 || echo "sh (dash) не поддерживает массивы"
bash -c 'a=(1 2 3); echo "bash: ${a[@]}"'
command -v sh bash dash zsh || true
```

Shebang (`#!`) — первые два байта файла: ядро запускает указанный интерпретатор и передаёт ему путь к скрипту. `#!/usr/bin/env bash` ищет `bash` в `PATH` — удобно для переносимости, но зависит от `PATH`. Если запустить `sh script.sh` или `bash script.sh`, shebang игнорируется и используется явно указанный интерпретатор. `zsh` в контейнер не установлен, но в нём другой синтаксис массивов и глоббинга — не рассчитывайте на переносимость без проверки.

### 10.9. Строгий режим оболочки

```bash
bash -c 'false; echo "без set -e: продолжили"'
echo "код=$?"
bash -c 'set -e; false; echo "не должно напечататься"'
echo "код=$?"
bash -c 'set -u; echo "$NO_SUCH_VAR"; echo "не должно напечататься"'
echo "код=$?"
bash -c 'set -o pipefail; false | true; echo "не должно напечататься"'
echo "код=$?"
bash -x -c 'a=1; echo "a=$a"' 2>&1 | head -n 10
```

Скрипт с ловушками:

```bash
cat > strict-demo.sh <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail

work=""
cleanup() {
    local code=$?
    if [[ -n "${work:-}" ]]; then
        rm -rf -- "$work"
        printf 'EXIT trap: code=%d, %s удалён\n' "$code" "$work" >&2
    fi
}
on_error() {
    local code=$?
    printf 'ERR trap: line=%s code=%d cmd=%s\n' "$LINENO" "$code" "$BASH_COMMAND" >&2
    return "$code"
}
trap cleanup EXIT
trap on_error ERR

work="$(mktemp -d)"
echo "work=$work" >&2
false
echo "недостижимо"
EOF
chmod +x strict-demo.sh
./strict-demo.sh
echo "код возврата strict-demo.sh: $?"
```

`set -e` завершает shell при ошибке (с исключениями для условий и т.п.), `set -u` — при обращении к не заданной переменной, `set -o pipefail` — возвращает ошибку конвейера, если упала любая его часть, `set -E` включает наследование `ERR`-ловушки функциями. `trap ... EXIT` гарантирует уборку временных файлов при любом выходе.

### 10.10. Открытие файлов, блокировки и удаление

```bash
python3 - <<'PY'
import os

path = "open-then-delete.txt"
with open(path, "w+", encoding="utf-8") as f:
    f.write("данные\n")
    f.flush()
    os.unlink(path)
    print("файл в каталоге существует:", os.path.exists(path))
    print("ссылка fd:", os.readlink(f"/proc/self/fd/{f.fileno()}"))
    f.seek(0)
    print("читаем через открытый fd:", f.read().strip())
PY

exec 8> lock-demo.lock
flock -n 8 && echo "блокировка взята"
( flock -n 9 || echo "второй процесс не получил блокировку" ) 9> lock-demo.lock
exec 8>&-
( flock -n 9 && echo "после освобождения блокировка снова доступна" ) 9> lock-demo.lock
lsof lock-demo.lock 2>/dev/null || true
```

В Linux `unlink` открытого файла разрешён: файл исчезает из каталога, но данные и inode живут, пока открыт fd. В Windows обычно нельзя удалить/переименовать открытый файл с запретом совместного доступа, а блокировки файлов часто обязательные (mandatory); в Linux `flock`/`fcntl`-блокировки, как правило, рекомендательные (advisory) — их соблюдают только те, кто сам запрашивает блокировку.

### 10.11. IPC: pipe, FIFO, UNIX-сокет

```bash
printf 'строка 1\nстрока 2\n' | grep '2' | wc -l

mkfifo my.fifo
ls -l my.fifo
( cat my.fifo > fifo.out ) &
reader=$!
printf 'сообщение через FIFO\n' > my.fifo
wait "$reader"
cat fifo.out
rm -f my.fifo

cat > unix_server.py <<'PY'
import os
import socket

path = "ipc.sock"
if os.path.exists(path):
    os.unlink(path)
s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
s.bind(path)
s.listen(1)
print("server ready", flush=True)
conn, _ = s.accept()
data = conn.recv(1024)
conn.sendall(b"echo:" + data)
conn.close()
s.close()
PY
python3 unix_server.py > server.log 2>&1 &
spid=$!
for _ in $(seq 1 20); do
    [ -S ipc.sock ] && break
    sleep 0.1
done
ls -l ipc.sock

python3 - <<'PY'
import socket

c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
c.connect("ipc.sock")
c.sendall(b"hello-unix")
print(c.recv(1024).decode())
c.close()
PY
wait "$spid"
cat server.log
lsof -U 2>/dev/null | head -n 10 || true
```

IPC (межпроцессное взаимодействие) бывает через pipe/FIFO, UNIX-сокеты, сигналы, разделяемую память, семафоры, очереди сообщений. В Linux многие IPC-объекты тоже видны как файлы или дескрипторы в `/proc/<pid>/fd`.

### 10.12. Фоновые процессы и их отслеживание

```bash
sleep 2 &
p1=$!
sleep 3 &
p2=$!
jobs -l
ps -o pid,ppid,stat,cmd -p "$p1","$p2"
wait -n
echo "один из процессов завершился, wait -n=$?"
wait "$p1" 2>/dev/null || true
wait "$p2" 2>/dev/null || true
jobs -l

bash -c 'trap "echo cleanup-TERM; exit 0" TERM; sleep 30 & wait $!' &
tp=$!
sleep 1
kill -TERM "$tp"
wait "$tp"
echo "код завершения после trap: $?"
```

`$!` — PID последнего фонового процесса, `jobs` — список заданий оболочки, `wait` — ожидание и получение кода возврата. Ловушка `trap` позволяет корректно завершиться и убрать ресурсы.

### 10.13. Переменные окружения, аргументы, `source`, `export`

```bash
cat > args-demo.sh <<'EOF'
#!/usr/bin/env bash
printf 'script=%s\n' "$0"
printf 'count=%d\n' "$#"
i=1
for arg in "$@"; do
    printf 'arg[%d]=<%s>\n' "$i" "$arg"
    i=$((i + 1))
done
printf 'first=%s\n' "${1:-нет}"
printf 'exported=%s\n' "${EXPORTED_VAR:-нет}"
EOF
chmod +x args-demo.sh
export EXPORTED_VAR=from-parent
./args-demo.sh "два слова" "" 'третье'

bash -c 'set -- a "b c" d; echo "до: $#"; shift; echo "после: $#; первый=$1"; printf "[%s]\n" "$@"'

cat > lib-env.sh <<'EOF'
LIB_VALUE=from-source
export LIB_EXPORTED=from-source-export
echo "lib-env.sh: BASH_SOURCE=${BASH_SOURCE[0]}"
EOF
cat > use-lib.sh <<'EOF'
#!/usr/bin/env bash
echo "до source: LIB_VALUE=${LIB_VALUE:-нет}"
source "$(dirname "$0")/lib-env.sh"
echo "после source: LIB_VALUE=$LIB_VALUE LIB_EXPORTED=$LIB_EXPORTED"
EOF
chmod +x use-lib.sh
./use-lib.sh
bash -c 'echo "новый процесс: LIB_EXPORTED=${LIB_EXPORTED:-нет}"'
env -i PATH=/usr/bin:/bin ./args-demo.sh clean
```

`"$@"` сохраняет границы аргументов (включая пустые и с пробелами), `"$*"` склеивает их в одну строку. `export` передаёт переменную дочерним процессам, но не родителю; `source` выполняет файл в текущем shell, поэтому его переменные и функции остаются доступны.

### 10.14. Что видно в `/proc` о процессе

```bash
grep -E '^(Name|State|Pid|PPid|Uid|Gid|Threads|VmRSS|VmSize|CapEff)' /proc/$$/status
tr '\0' ' ' < /proc/$$/cmdline; echo
tr '\0' '\n' < /proc/$$/environ | head -n 10
cat /proc/$$/limits | head -n 15
cat /proc/$$/io 2>/dev/null | head -n 10 || true
head -n 5 /proc/$$/maps
readlink /proc/$$/cwd /proc/$$/exe /proc/$$/root
ls -l /proc/$$/ns
cat /proc/loadavg
head -n 3 /proc/meminfo
```

В `/proc/<pid>/` есть сведения о командной строке, окружении, памяти, лимитах, открытых дескрипторах, текущем каталоге, исполняемом файле, пространствах имён и многом другом. Часть файлов доступна только владельцу процесса или root.

### 10.15. Метрики контейнера: `/dev`, `/proc`, `/sys`

```bash
ls -l /dev | head -n 25
ls -l /dev/null /dev/zero /dev/random /dev/urandom
df -h /dev/shm

ls /sys/fs/cgroup | head -n 30
for f in memory.max memory.current pids.max pids.current cpu.max; do
    if [ -r "/sys/fs/cgroup/$f" ]; then
        printf '%s=' "$f"
        cat "/sys/fs/cgroup/$f"
    fi
done
cat /proc/loadavg
cat /proc/uptime
head -n 5 /proc/diskstats
```

В контейнере `/dev` содержит минимальный набор устройств, `/dev/shm` — разделяемую память, `/proc` — процессы и ядро, `/sys/fs/cgroup` — лимиты и текущее потребление ресурсов контейнера (в cgroup v2; в старых системах пути могут быть `/sys/fs/cgroup/memory/...`). На хосте сводку по контейнерам можно получить командой `docker stats` (выполняется в терминале хоста).

### 10.16. Локаль и переменные `LC_*`

```bash
locale
locale -a
printf 'LANG=%s LC_ALL=%s LC_TIME=%s LC_NUMERIC=%s\n' \
  "${LANG:-}" "${LC_ALL:-}" "${LC_TIME:-}" "${LC_NUMERIC:-}"

LC_ALL=C sort <<'EOF'
banana
Apple
apple
banana
Ёлка
ёлка
EOF

LC_ALL=C.UTF-8 sort <<'EOF'
banana
Apple
apple
banana
Ёлка
ёлка
EOF

LC_ALL=C date
LC_ALL=C.UTF-8 date
TZ=UTC date '+UTC: %F %T'
python3 -c 'import locale; print(locale.getpreferredencoding(False))'
```

Порядок приоритета: `LC_ALL` перекрывает конкретные `LC_*`, они перекрывают `LANG`. Для сортировки, разбора чисел и вывода в скриптах полезно явно задавать `LC_ALL=C` или `LC_ALL=C.UTF-8`, чтобы результат не зависел от локали пользователя.

### 10.17. Типичные каталоги программ и данных

```bash
printf '%s\n' "$PATH" | tr ':' '\n'
type -a python3
for d in /bin /sbin /usr/bin /usr/sbin /usr/local/bin /opt /etc /var/log /var/lib \
         /usr/lib /usr/local/lib /tmp "$HOME" "$HOME/.config" "$HOME/.local/bin"; do
    if [ -e "$d" ]; then
        ls -ld "$d"
    else
        echo "нет: $d"
    fi
done
env | grep -E '^(XDG_|HOME=|USER=)' || true
```

Ориентиры: `/usr/bin`, `/bin` — системные программы; `/usr/local/bin` — программы, установленные вручную; `/opt` — отдельные прикладные пакеты; `/etc` — конфигурация; `/var/log`, `/var/lib` — логи и данные служб; `/usr/lib` — библиотеки; `~/.config`, `~/.local/share`, `~/.local/bin` — пользовательские конфиги, данные и исполняемые файлы; `/tmp` — временные файлы.

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Управляемый запуск с разделением потоков и тайм-аутом

**Ситуация.** Вам нужно запускать пользовательскую утилиту из скрипта, сохранять её `stdout` и `stderr` раздельно, не терять код возврата, поддерживать UTF-8 и не допускать зависания дольше заданного времени.

**Задание.**

1. Напишите `worker.c` — программу со следующим интерфейсом:

   ```text
   ./worker <exit_code> <delay_seconds> <message>
   ```

   - печатает в `stdout` строку с сообщением в UTF-8 и сбрасывает буфер;
   - печатает в `stderr` диагностическую строку (например, `warning: worker running`);
   - ждёт `delay_seconds` секунд (если задержка больше 0);
   - завершается с кодом `exit_code`; при неверных аргументах печатает ошибку в `stderr` и возвращает `2`.

2. Напишите `run-worker.sh` с интерфейсом:

   ```text
   ./run-worker.sh <timeout_sec> <exit_code> <delay_seconds> <message>
   ```

   Требования:

   - скрипт сам находит свой каталог через `BASH_SOURCE` (не зависит от текущего каталога) и запускает `./worker`;
   - потоки `stdout` и `stderr` пишутся в отдельные файлы `stdout.txt` и `stderr.txt` внутри нового каталога запуска `runs/<UTC-время>-<pid>/`;
   - запуск ограничен по времени (`timeout`); при превышении тайм-аута процесс должен быть завершён, даже если не реагирует на `SIGTERM` (используйте `timeout -k`);
   - wrapper записывает `result.txt` со строками `status=ok|failed|timeout`, `exit=<код>`, `stdout_bytes=<N>`, `stderr_bytes=<N>`;
   - wrapper возвращает `0` при `status=ok`, код процесса при `status=failed`, `124` при тайм-ауте;
   - используйте строгий режим, но корректно обрабатывайте ожидаемый ненулевой код `worker` и тайм-аут; не допускайте появления осиротевших процессов `worker`;
   - локаль для запуска и подсчёта байтов задайте явно (`C.UTF-8` или `C`), чтобы UTF-8-сообщение не искажалось.

3. Проверьте три сценария:
   - `timeout=5`, `exit_code=0`, `delay=0`, сообщение `Привет, мир!` — `status=ok`, `exit=0`, `stdout.txt` содержит сообщение, `stderr.txt` содержит диагностику;
   - `timeout=5`, `exit_code=42`, `delay=0` — `status=failed`, `exit=42`, wrapper вернул `42`;
   - `timeout=1`, `exit_code=0`, `delay=5` — `status=timeout`, wrapper вернул `124`, выполнение заняло около секунды, `pgrep -af worker` не находит оставшихся процессов.

4. Сравните поведение с `strace`: покажите, что `worker` пишет в fd 1 и fd 2 (фрагмент `strace -f -e trace=write`).

5. Оформите `report-streams.txt`: исходники, команды, содержимое `result.txt`/`stdout.txt`/`stderr.txt` для трёх сценариев, фрагмент `strace`, объяснение разницы между потоками, кодом возврата и тайм-аутом.

**Критерии приёмки:**

- все три сценария дают ожидаемые `status`, коды возврата и раздельные файлы потоков;
- UTF-8-сообщение не повреждено;
- при тайм-ауте не остаётся процессов `worker`;
- в отчёте есть фрагмент `strace` и объяснение, почему нельзя определять ошибку только по тексту в `stdout`.

### Задача 2.2. Расследование утечки дескрипторов в UNIX-сокет-сервисе

**Ситуация.** Небольшой сервис на UNIX-сокете обрабатывает запросы, но со временем перестаёт работать из-за нехватки файловых дескрипторов. Нужно воспроизвести утечку, найти её инструментами POSIX и исправить.

**Задание.**

1. Реализуйте `service.py` и `client.py` со следующим поведением.

   `service.py` запускается как:

   ```text
   python3 service.py --socket service.sock --requests 20 --mode leak --hold 60
   ```

   - создаёт UNIX-потоковый сокет `service.sock` и слушает его;
   - печатает в `stdout` строку `ready pid=<PID>` и сбрасывает буфер;
   - принимает ровно `--requests` подключений; в каждом подключении читает одну строку-запрос;
   - для каждого запроса создаёт временный файл `work/req-<номер>.tmp` (записывает туда текст запроса) и создаёт pipe (`os.pipe()`), записывает в pipe и читает из него;
   - отвечает клиенту строкой `ok <номер> fd_count=<текущее число fd процесса>` и закрывает клиентский сокет;
   - в режиме `leak` намеренно не закрывает файл и оба конца pipe до завершения работы сервиса;
   - в режиме `fixed` закрывает файл и оба конца pipe сразу после обработки запроса;
   - после обработки всех запросов печатает `done fd_count=<N>` и ждёт `--hold` секунд (или завершения по `SIGTERM`).

   `client.py` запускается как `python3 client.py --socket service.sock --requests 20` и для каждого номера открывает новое подключение, отправляет `req <номер>\n`, читает ответ и печатает его.

2. Запустите сервис в режиме `leak` **под `strace`** так, чтобы можно было одновременно наблюдать системные вызовы и изучать процесс:

   ```bash
   mkdir -p work
   strace -f -e trace=openat,pipe,pipe2,close,socket,bind,listen,accept,accept4 \
     -o leak.strace python3 service.py --socket service.sock --requests 20 --mode leak --hold 60 &
   ```

   Дождитесь `ready pid=<PID>` и запишите PID из вывода (это PID Python-процесса, а не обязательно PID `strace`). До запросов зафиксируйте базовое число дескрипторов:

   ```bash
   ls /proc/<PID>/fd | wc -l
   ```

3. Запустите `client.py` на 20 запросов. После его завершения (пока сервис ещё жив) зафиксируйте:

   - число дескрипторов в `/proc/<PID>/fd`;
   - вывод `sudo lsof -p <PID>` (достаточно фрагмента с файлами `work/req-*`, `FIFO`/pipe и сокетом);
   - несколько ссылок `readlink /proc/<PID>/fd/*` (какие из них ведут на `work/req-...`, какие на `pipe:[...]`, какие на `socket:[...]`);
   - `cat /proc/<PID>/limits | grep -i 'open files'` и `ulimit -n`;
   - фрагмент `leak.strace`, где видны `openat`, `pipe`/`pipe2`, `socket`, `accept` и отсутствие `close` для соответствующих дескрипторов.

   Затем завершите сервис (`kill <PID>` или `SIGTERM`) и убедитесь, что он остановлен.

4. Повторите тот же эксперимент в режиме `fixed` (новый сокет-файл, новый `work`, новый `strace`-журнал): сравните число дескрипторов до и после 20 запросов. В исправленном режиме прирост должен быть в пределах нескольких служебных дескрипторов, а не пропорционален числу запросов.

5. Оформите `leak-report.txt`:

   - таблицу: режим / fd до / fd после / прирост / вывод `lsof` / фрагмент `strace`;
   - объяснение, какой fd за что отвечает (слушающий сокет, клиентский сокет, файл, pipe) и почему утекают именно файл и pipe;
   - что произойдёт при исчерпании лимита `RLIMIT_NOFILE` и почему утечка дескрипторов опасна для долгоживущего сервиса;
   - какие изменения в коде исправили проблему.

**Критерии приёмки:**

- в режиме `leak` число fd растёт примерно на 3 за запрос (файл + два конца pipe), в `fixed` — остаётся стабильным;
- в отчёте есть реальные выводы `/proc/<PID>/fd`, `lsof` и фрагмент `strace` для обоих режимов;
- все запущенные процессы `service.py`/`strace` остановлены, временные файлы можно оставить только в `/tmp/posix-practice/10`.

### Задача 2.3. Монитор контейнера из `/proc` и `/sys`

**Ситуация.** Нужно наблюдать за выбранным процессом в контейнере без внешних систем мониторинга и получать машиночитаемый отчёт, не зависящий от локали пользователя.

**Задание.**

1. Напишите исполняемый скрипт `container-monitor.sh` со строгим режимом и интерфейсом:

   ```text
   ./container-monitor.sh <PID> <SAMPLES> <INTERVAL_SEC> <OUT_TSV>
   ```

   Требования:

   - проверяет аргументы: PID существует и доступен в `/proc`, `SAMPLES` — положительное целое, `INTERVAL_SEC` — неотрицательное целое, путь вывода можно создать; при ошибке печатает сообщение в `stderr`, возвращает ненулевой код и не создаёт частичный итоговый файл;
   - заголовок TSV (один раз):

     ```text
     timestamp	pid	state	vmrss_kb	threads	fd_count	mem_current	mem_max	pids_current	pids_max	load1
     ```

   - для каждого замера выводит строку с UTC-временем, PID, состоянием (`State` из `/proc/<PID>/status`), `VmRSS`, `Threads`, числом открытых fd (`/proc/<PID>/fd`), значениями из `/sys/fs/cgroup` (`memory.current`, `memory.max`, `pids.current`, `pids.max`, если файлы есть) и первым полем `/proc/loadavg`;
   - отсутствующие файлы cgroup не должны ломать скрипт: выводите `n/a`; учитывайте также возможный путь cgroup v1 (например, `/sys/fs/cgroup/memory/memory.usage_in_bytes`, `/sys/fs/cgroup/memory/memory.limit_in_bytes`, `/sys/fs/cgroup/pids/pids.current`) — достаточно поддержать оба варианта или явно документировать, что скорость ограничена cgroup v2;
   - все числовые поля и заголовок формируются независимо от локали (принудительно `LC_ALL=C` или `C.UTF-8` внутри скрипта), без запятых в качестве десятичного разделителя и без переводов строк внутри полей;
   - используйте `set -Eeuo pipefail`, функции с `local`, массивы для заголовка/строки или аккуратное формирование TSV без `eval`; временный файл при записи результата создавайте рядом с `OUT_TSV` и переименовывайте только после успешного завершения; по `EXIT`/`INT`/`TERM` убирайте временный файл;
   - каждый замер отделён `INTERVAL_SEC` секундами; при исчезновении процесса во время наблюдения скрипт завершается с понятной ошибкой.

2. Проверьте работу:

   - запустите фоновый процесс `sleep 60 & pid=$!` и соберите 3 замера с интервалом 1 секунда в `metrics.tsv`; проверьте, что строк ровно 3 + заголовок и все поля заполнены;
   - проверьте `fd_count` у процесса с открытым файлом: запустите `python3 -c 'import time; f=open("hold.txt","w"); time.sleep(60)' &` и убедитесь, что число fd больше базового;
   - проверьте, что при `LC_ALL=C` и `LC_ALL=C.UTF-8` формат TSV одинаков (различаться может только текстовое время/состояние, но не разделители и числа);
   - проверьте ошибки: несуществующий PID, `SAMPLES=0`, `INTERVAL_SEC=-1` — ненулевой код, сообщение в `stderr`, итоговый `OUT_TSV` не перезаписан мусором;
   - остановите фоновые процессы, убедитесь, что временных файлов рядом с `metrics.tsv` не осталось.

3. Дополнительно (в терминале хоста, если доступен Docker) выполните `docker stats --no-stream` и сравните, какие метрики контейнера показывает Docker; в отчёте отметьте, какие из них вы получали из `/proc` и `/sys/fs/cgroup`.

4. Оформите `monitor-report.txt`: листинг скрипта, пример `metrics.tsv`, вывод проверок ошибок, фрагменты `/proc` и `/sys/fs/cgroup`, объяснение роли `/dev/shm`, локали и cgroup-лимитов.

**Критерии приёмки:**

- `metrics.tsv` содержит заголовок и 3 корректные строки;
- скрипт работает при `LC_ALL=C` и `LC_ALL=C.UTF-8`, не падает при отсутствии отдельных файлов cgroup;
- ошибочные аргументы дают ненулевой код и не портят существующий выходной файл;
- в отчёте объяснено, откуда взято каждое поле и почему для парсинга чисел нужна фиксированная локаль.
---

Файл с решением: [solution.md](solution.md).
