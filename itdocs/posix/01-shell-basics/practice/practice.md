# Практика 01. Осознание различий

**Окружение:** специальный контейнер `posix-lab-practice-01` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/01` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 01 подготовлен специальный образ `posix-lab-practice-01` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/01-shell-basics/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/01` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./01-shell-basics/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 01-shell-basics/practice/practice.sh
./01-shell-basics/practice/practice.sh
```

Windows PowerShell:

```powershell
.\01-shell-basics\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\01-shell-basics\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-01` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/01`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/01-shell-basics/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Выход из **вложенного** shell (шаг 1.1) — тоже `exit`, но он возвращает в контейнер, а не завершает его.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-01 bash -lc 'pwd; ls -l /lab/plan.md /lab/01-shell-basics/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/01
cd /tmp/posix-practice/01
```

---

## Уровень 1. Повторение и закрепление

### 1.1. Shell и терминал — это разные вещи

Выполните по очереди:

```bash
echo "shell: $0"
ps -p $$ -o pid,ppid,tty,comm,args
tty
echo "TERM=$TERM"
```

Ответьте себе:

- `$0` — это имя текущей оболочки (shell), а `tty` показывает устройство терминала (`/dev/pts/...`).
- Запустите вложенный shell и выйдите из него:

```bash
bash
echo "вложенный shell: $0, pid=$$"
exit
echo "снова внешний shell: $0"
```

Убедитесь, что после `exit` вы вернулись в прежний shell, а не закрыли контейнер.

### 1.2. «Всё есть файл»

```bash
ls -l /dev/null /dev/zero /dev/random
ls -l /proc/version /proc/$$/exe
readlink -f /proc/$$/exe
cat /proc/version
tr '\0' ' ' < /proc/$$/cmdline; echo
ls -l /proc/$$/fd
```

Наблюдения:

- `/dev/null`, `/dev/zero`, `/dev/random` — специальные файлы устройств.
- `/proc/version`, `/proc/$$/fd` — виртуальные файлы ядра (procfs).
- `ls -l /proc/$$/exe` — ссылка на исполняемый файл текущего процесса shell.
- `/proc/$$/fd` содержит файловые дескрипторы (об этом будет отдельный модуль POSIX).

Проверьте, что запись в `/dev/null` исчезает:

```bash
echo "это не увидим" > /dev/null
echo "код выхода: $?"
```

### 1.3. Корневой каталог, абсолютные и относительные пути

```bash
pwd
cd /
pwd
ls -ld / /root /home/lab /tmp /lab
ls /lab/plan.md
ls ./lab/../lab/plan.md
ls -l ../lab/plan.md 2>/dev/null || true
```

Пояснения:

- `/` — корень файловой системы.
- `/lab/plan.md` — абсолютный путь (начинается с `/`).
- `./lab` или `lab/plan.md` — относительный путь (от текущего каталога).

Вернитесь в рабочий каталог:

```bash
cd /tmp/posix-practice/01
pwd
```

### 1.4. Домашний каталог

```bash
echo "HOME=$HOME"
cd ~
pwd
ls -la ~
cd -
pwd
```

Обратите внимание: `cd ~` ведёт в `/home/lab`, а `cd -` возвращает в предыдущий каталог. В контейнере `/home/lab` и `/lab` — разные каталоги: `/home/lab` — домашний каталог пользователя `lab`, а `/lab` — отдельный каталог с материалами курса. В специальном образе практики 01 каталог `/lab` уже встроен в образ (его не нужно искать на хосте), а `/home/lab` и `/tmp` живут только внутри текущего контейнера.

### 1.5. Диски и файловые системы

```bash
df -h
df -T /
cat /proc/mounts | grep ' / '
lsblk 2>/dev/null || echo "lsblk недоступен"
du -sh /lab /tmp 2>/dev/null
```

Найдите в выводе:

- файловую систему корня (в контейнере обычно `overlay`);
- точку монтирования `/`;
- сколько места занято в `/lab`.

### 1.6. Навигация: `pwd`, `ls`, `cd`

```bash
mkdir -p /tmp/posix-practice/01/nav/a/b
cd /tmp/posix-practice/01/nav
pwd
ls
ls -la
cd a/b
pwd
cd ../..
pwd
cd /tmp/posix-practice/01
```

Попробуйте `ls -l /`, `ls -la /etc | head`, `cd` без аргументов (переход в `$HOME`).

### 1.7. Права доступа, владельцы и типы файлов

```bash
ls -l /etc/passwd /etc/shadow /bin/ls /usr/bin/passwd
ls -l /dev/null /dev/tty
file /bin/ls /dev/null /lab/plan.md /lab/docker/run.sh
stat -c '%A %a %U:%G %n' /etc/passwd /etc/shadow /lab/docker/run.sh
```

Разберите первую колонку `ls -l`:

- `-` — обычный файл, `d` — каталог, `l` — символическая ссылка, `c` — символьное устройство;
- три группы по три символа: владелец / группа / остальные;
- `r` — чтение, `w` — запись, `x` — выполнение, `s` в позиции `x` — SUID/SGID.

Проверьте, что обычный пользователь не читает `/etc/shadow`:

```bash
cat /etc/shadow
echo "код выхода: $?"
sudo head -n 2 /etc/shadow
```

### 1.8. Переменные окружения

```bash
echo "HOME=$HOME USER=$USER PATH=$PATH"
env | sort | head -n 15
MY_LOCAL=local-value
echo "$MY_LOCAL"
env | grep MY_LOCAL || echo "локальная переменная не попала в окружение"
export MY_EXPORTED=exported-value
env | grep MY_EXPORTED
bash -c 'echo "в дочернем процессе: MY_EXPORTED=$MY_EXPORTED; MY_LOCAL=${MY_LOCAL:-пусто}"'
unset MY_LOCAL MY_EXPORTED
echo "после unset: MY_EXPORTED=${MY_EXPORTED:-пусто}"
```

Запомните: без `export` переменная видна только текущему shell; с `export` — наследуется дочерними процессами.

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Карта окружения

**Ситуация.** Вы подключились к незнакомому Linux-контейнеру и должны быстро составить его паспорт.

**Задание.** Создайте файл `/tmp/posix-practice/01/report.txt`, содержащий:

1. имя текущего пользователя, UID, GID и полный путь домашнего каталога;
2. имя shell, PID shell и устройство терминала (`tty`);
3. тип файловой системы для `/` и точку монтирования;
4. что представляет собой `/dev/null` и `/proc/version` (по выводу `ls -l`/`file`);
5. список из трёх путей к `plan.md` в виде абсолютного пути, пути от `/` и пути относительно `/tmp/posix-practice/01`;
6. сведения о правах `/etc/shadow` и объяснение, почему `cat /etc/shadow` от пользователя `lab` завершается ошибкой.

**Критерии приёмки:**

```bash
cat /tmp/posix-practice/01/report.txt
```

- файл существует и содержит пункты 1–6;
- в отчёте нет вымышленных данных: значения получены командами;
- вы можете устно объяснить, чем shell отличается от терминала, и почему `cd /` меняет текущий каталог.

**Подсказка:** используйте перенаправление `{ ...; } > report.txt`, `id`, `ps -p $$`, `df -T /`, `stat`, `ls -l`.

### Задача 2.2. Лабиринт путей

**Ситуация.** Нужно попасть в файл через относительные и абсолютные пути, не используя `find`.

**Задание.**

1. Создайте дерево:

   ```bash
   mkdir -p /tmp/posix-practice/01/lab/{docs,bin,data/nested}
   touch /tmp/posix-practice/01/lab/docs/readme.txt
   touch "/tmp/posix-practice/01/lab/docs/файл с пробелом.txt"
   ```

2. Находясь в `/tmp/posix-practice/01/lab/data/nested`, доберитесь до `readme.txt`:
   - одной командой `cd` по относительному пути;
   - затем проверьте его абсолютный путь через `readlink -f`.
3. Вернитесь в `/` и снова перейдите в `nested` по абсолютному пути.
4. Создайте в `/tmp/posix-practice/01/path-log.txt` журнал из 4–5 выполненных команд `pwd`/`cd`/`ls` с вашими комментариями.

**Критерии приёмки:**

- `readlink -f` для `readme.txt` выдаёт правильный путь;
- файл с пробелом открывается при заключении имени в кавычки;
- в журнале видно чередование абсолютных и относительных переходов.

### Задача 2.3. Песочница с правами и типами файлов

**Ситуация.** Для нового сотрудника нужно подготовить учебный каталог, где смешаны файлы, ссылки и каталоги с разными правами.

**Задание.** В `/tmp/posix-practice/01/sandbox` создайте:

- каталог `docs` с правами `750`;
- каталог `bin` с правами `755`;
- файл `docs/secret.txt` с правами `600`;
- файл `data.txt` с правами `644`;
- исполняемый скрипт `bin/hello.sh` с shebang `#!/usr/bin/env bash` и правами `755`;
- символическую ссылку `link-to-data -> data.txt`.

Проверьте всё одной командой `ls -la`/`find`, зафиксируйте вывод в `/tmp/posix-practice/01/sandbox/report.txt` и объясните:

- что произойдёт с доступом к `docs/secret.txt` для пользователя из группы владельца и для остальных;
- почему `link-to-data` — это не копия файла, а ссылка;
- почему `find sandbox -type f` не считает ссылку отдельным обычным файлом.

**Критерии приёмки:**

```bash
stat -c '%a %F %n' /tmp/posix-practice/01/sandbox/docs \
  /tmp/posix-practice/01/sandbox/docs/secret.txt \
  /tmp/posix-practice/01/sandbox/bin/hello.sh \
  /tmp/posix-practice/01/sandbox/link-to-data
```

- права и типы соответствуют заданию;
- `sandbox/bin/hello.sh` запускается и выводит приветствие;
- отчёт содержит объяснения по трём вопросам.
---

Файл с решением: [solution.md](solution.md).
