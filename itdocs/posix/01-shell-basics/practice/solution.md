# Решение уровня 2. Практика 01. Осознание различий

Команды выполняются в контейнере `posix-lab-practice-01` из рабочего каталога
`/tmp/posix-practice/01`. Решения показывают, какими командами получить данные,
и что должно быть записано в отчёт.

## Задача 2.1. Карта окружения

```bash
cd /tmp/posix-practice/01
{
  echo '=== USER ==='
  id
  echo "HOME=$HOME"
  echo '=== SHELL / TTY ==='
  echo "shell=$0"
  echo "shell_pid=$$"
  ps -p $$ -o pid,ppid,tty,comm,args
  tty
  echo '=== FILESYSTEM ==='
  df -T /
  echo '=== SPECIAL FILES ==='
  ls -l /dev/null /proc/version
  file /dev/null /proc/version
  echo '=== PLAN PATHS ==='
  echo "absolute: $(readlink -f /lab/plan.md)"
  echo 'from /: lab/plan.md'
  echo "relative: ../../../lab/plan.md"
  ls -l ../../../lab/plan.md
  echo '=== /etc/shadow ==='
  ls -l /etc/shadow
  stat -c '%A %a %U:%G %n' /etc/shadow
  cat /etc/shadow 2>&1 || true
  echo "cat /etc/shadow exit=$?"
} > /tmp/posix-practice/01/report.txt

cat /tmp/posix-practice/01/report.txt
```

Пояснения для отчёта:

- Shell — программа, читающая команды и запускающая процессы, а терминал —
  устройство ввода-вывода (`/dev/pts/...`). Один терминал может обслуживать
  разные shell, и наоборот, shell может работать без интерактивного терминала.
- `/dev/null` — символьное устройство, `/proc/version` — файл виртуальной
  файловой системы procfs с версией ядра.
- Три пути к `plan.md`: абсолютный `/lab/plan.md`, от корня `/` —
  `lab/plan.md`, относительно `/tmp/posix-practice/01` —
  `../../../lab/plan.md` (три `..` ведут к `/`: `01` → `posix-practice` →
  `tmp` → `/`).
- `/etc/shadow` доступен только владельцу `root` и группе `shadow`, обычно с
  правами `640`. Пользователь `lab` не входит ни в одну из этих категорий,
  поэтому `cat /etc/shadow` получает `Permission denied`.
- `cd /` меняет текущий рабочий каталог процесса shell, а не физический диск:
  путь текущего каталога хранится в состоянии shell и проверяется при открытии
  относительных путей.

## Задача 2.2. Лабиринт путей

```bash
cd /tmp/posix-practice/01
mkdir -p /tmp/posix-practice/01/lab/{docs,bin,data/nested}
touch /tmp/posix-practice/01/lab/docs/readme.txt
touch "/tmp/posix-practice/01/lab/docs/файл с пробелом.txt"

{
  echo '# Переход к docs/readme.txt по относительному пути'
  cd /tmp/posix-practice/01/lab/data/nested
  pwd
  cd ../../docs
  pwd
  ls -l readme.txt
  echo '# Проверка абсолютного пути'
  readlink -f readme.txt
  echo '# Возврат в / и переход по абсолютному пути'
  cd /
  pwd
  cd /tmp/posix-practice/01/lab/data/nested
  pwd
  echo '# ls с относительным путём и пробелом в имени'
  ls -l ../../docs
  ls -l "../../docs/файл с пробелом.txt"
} > /tmp/posix-practice/01/path-log.txt

cat /tmp/posix-practice/01/path-log.txt
```

`readlink -f` должен вывести `/tmp/posix-practice/01/lab/docs/readme.txt`.
Имя с пробелом обязательно заключается в кавычки или экранируется.

## Задача 2.3. Песочница с правами и типами файлов

```bash
cd /tmp/posix-practice/01
rm -rf sandbox
mkdir -p sandbox/docs sandbox/bin

chmod 750 sandbox/docs
chmod 755 sandbox/bin
printf 'secret\n' > sandbox/docs/secret.txt
chmod 600 sandbox/docs/secret.txt
printf 'data\n' > sandbox/data.txt
chmod 644 sandbox/data.txt

cat > sandbox/bin/hello.sh <<'EOF'
#!/usr/bin/env bash
echo "Привет из песочницы!"
EOF
chmod 755 sandbox/bin/hello.sh
ln -s data.txt sandbox/link-to-data

{
  echo '=== ls -la ==='
  ls -la sandbox sandbox/docs sandbox/bin
  echo '=== find ==='
  find sandbox -maxdepth 2 -printf '%M %y %p -> %l\n'
  echo '=== stat ==='
  stat -c '%a %F %n' \
    sandbox/docs \
    sandbox/docs/secret.txt \
    sandbox/data.txt \
    sandbox/bin/hello.sh \
    sandbox/link-to-data
  echo '=== hello.sh ==='
  sandbox/bin/hello.sh
  echo '=== Ответы ==='
  echo '1. secret.txt имеет права 600: читать и писать может только владелец.'
  echo '   Участник группы владельца и остальные не имеют ни r, ни w, ни x.'
  echo '   Каталог docs (750) даёт группе доступ к списку и входу, но не чтение secret.txt.'
  echo '2. link-to-data — символическая ссылка: отдельный inode, содержащий путь data.txt.'
  echo '   Она не содержит копию данных и ломается/меняется вместе с целью.'
  echo '3. find -type f проверяет тип inode; символическая ссылка имеет тип l, поэтому не считается обычным файлом.'
} > /tmp/posix-practice/01/sandbox/report.txt

cat /tmp/posix-practice/01/sandbox/report.txt
```

Проверка критериев:

```bash
stat -c '%a %F %n' \
  /tmp/posix-practice/01/sandbox/docs \
  /tmp/posix-practice/01/sandbox/docs/secret.txt \
  /tmp/posix-practice/01/sandbox/bin/hello.sh \
  /tmp/posix-practice/01/sandbox/link-to-data
```
