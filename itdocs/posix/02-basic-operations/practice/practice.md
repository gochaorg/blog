# Практика 02. Основные операции

**Окружение:** специальный контейнер `posix-lab-practice-02` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/02` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 02 подготовлен специальный образ `posix-lab-practice-02` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/02-basic-operations/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/02` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./02-basic-operations/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 02-basic-operations/practice/practice.sh
./02-basic-operations/practice/practice.sh
```

Windows PowerShell:

```powershell
.\02-basic-operations\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\02-basic-operations\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-02` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/02`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/02-basic-operations/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-02 bash -lc 'pwd; ls -l /lab/plan.md /lab/02-basic-operations/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/02
cd /tmp/posix-practice/02
```

---

## Уровень 1. Повторение и закрепление

### 2.1. Tab-завершение и `man`

Проверьте автодополнение в интерактивном shell: наберите `ls /et` и нажмите `Tab` (должно дополниться до `/etc/`), затем `ls /usr/bi` + `Tab`.

Справка:

```bash
man ls
# внутри man: /--color (поиск), n — следующее совпадение, q — выход
man 5 passwd
man 1 passwd
man -w ls
MANPAGER=cat man ls | head -n 30
man -k copy | head -n 10
```

Кратко найдите в `man ls` опции для сортировки по времени и для показа скрытых файлов (понадобятся ниже).

### 2.2. История команд

В интерактивном shell выполните несколько разных команд (`pwd`, `date`, `whoami`, `echo hi`), затем:

```bash
history | tail -n 10
!!          # повторить последнюю команду
!echo       # повторить последнюю команду, начинающуюся с echo
```

Поиск по истории: `Ctrl+R`, введите часть команды, `Enter` — выполнить, `Ctrl+C` — отменить поиск.

### 2.3. `echo`, `unset`, `declare`, `export`, `source`

```bash
A=hello
echo "$A"
declare -p A
unset A
echo "A=${A:-пусто}"
declare -i N=2+3
echo "N=$N"
declare -r RO=42
echo "RO=$RO"
RO=43 || echo "readonly защищает переменную"
export EXPORTED=visible
env | grep '^EXPORTED='
bash -c 'echo "дочерний видит: $EXPORTED"'

cat > vars.sh <<'EOF'
SOURCE_VAR=from-source
export SOURCED_EXPORT=from-source-export
EOF
source vars.sh
echo "после source: $SOURCE_VAR, $SOURCED_EXPORT"
bash ./vars.sh
bash -c 'echo "после bash vars.sh в новом процессе: ${SOURCE_VAR:-пусто}"'
```

Заметьте: `bash vars.sh` выполняет файл в отдельном процессе, поэтому его переменные не попадают в текущий shell; `source vars.sh` выполняет в текущем.

### 2.4. Перенаправления и pipe

```bash
echo "первая строка" > file.txt
echo "вторая строка" >> file.txt
cat file.txt

bash -c 'echo out; echo err >&2' > out.txt 2> err.txt
echo "out:"; cat out.txt
echo "err:"; cat err.txt

bash -c 'echo out; echo err >&2' > both.txt 2>&1
cat both.txt

bash -c 'echo out; echo err >&2' | grep err || echo "stderr не попал в pipe"
cat file.txt | sort -r | wc -l
printf 'banana\napple\nbanana\n' | sort | uniq -c
echo "секрет" > /dev/null
```

### 2.5. Файлы и каталоги

```bash
mkdir -p demo/sub
touch demo/empty.txt
printf 'alpha\nbeta\ngamma\ndelta\n' > demo/list.txt
cp demo/list.txt demo/list-copy.txt
cp -r demo demo-backup
mv demo/list-copy.txt demo/renamed.txt
head -n 2 demo/list.txt
tail -n 2 demo/list.txt
wc -l demo/list.txt
cat demo/list.txt
less demo/list.txt          # q — выход
cat demo/list.txt | more    # q / пробел — далее
rm demo/renamed.txt
rm -r demo-backup
ls -la demo
```

### 2.6. Поиск: `find` и `grep`

```bash
mkdir -p search/a/b
printf 'error line\ninfo line\nERROR again\n' > search/a/one.log
printf 'warning\nerror two\n' > search/a/b/two.log
touch search/a/b/old.tmp

find search -type f
find search -name '*.log'
find search -type f -name '*.tmp' -print
find search -type f -exec wc -l {} \;
grep -n error search/a/one.log
grep -ni error search/a/b/two.log
grep -rni error search
grep -c error search/a/one.log
grep -v info search/a/one.log
grep -E 'error|warning' -r search
```

### 2.7. `chmod`, `chown`, `su`, `sudo`

```bash
mkdir -p perms
echo "secret" > perms/secret.txt
ls -l perms/secret.txt
chmod 600 perms/secret.txt
stat -c '%A %a %n' perms/secret.txt
chmod 644 perms/secret.txt
chmod u+x perms/secret.txt
chmod g-w perms/secret.txt
stat -c '%A %a %n' perms/secret.txt

sudo chown root:root perms/secret.txt
stat -c '%U:%G %n' perms/secret.txt
cat perms/secret.txt || echo "не читается: файл принадлежит root с правами $(stat -c %a perms/secret.txt)"
sudo cat perms/secret.txt
sudo -u nobody id
sudo -u nobody sh -c 'touch /root/nope' || echo "nobody не может писать в /root"
sudo -l
```

### 2.8. Время и информация об ОС

```bash
date
date -u
date +%s
stat -c '%y %n' perms/secret.txt
sleep 1; date +%T
uname -a
cat /etc/os-release
hostname
arch
cat /proc/cpuinfo | grep -m 1 'model name' || true
free -h
uptime
```

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Разбор журнала ошибок

**Ситуация.** Вам передали журнал сервера, нужно быстро оценить ситуацию.

**Задание.**

1. Создайте файл `logs/app.log`:

   ```bash
   mkdir -p logs
   cat > logs/app.log <<'EOF'
   2026-01-01 10:00:01 INFO  start
   2026-01-01 10:00:02 INFO  connected 10.0.0.5
   2026-01-01 10:00:05 ERROR timeout 10.0.0.7
   2026-01-01 10:00:06 INFO  connected 10.0.0.5
   2026-01-01 10:00:10 ERROR refused 10.0.0.9
   2026-01-01 10:00:11 WARN  slow response 10.0.0.5
   2026-01-01 10:00:15 ERROR timeout 10.0.0.7
   EOF
   ```

2. Не используя `awk`, соберите отчёт `logs/report.txt`:
   - общее количество строк;
   - количество строк с `ERROR`;
   - список уникальных IP-адресов из строк `ERROR`;
   - количество повторяющихся `ERROR`-сообщений по IP (можно использовать конвейер `grep | sed | sort | uniq -c`);
   - последнюю строку журнала (`tail`).
3. Сохраните в отчёт команды, которыми получены числа (комментарии `# ...`).

**Критерии приёмки:**

- в отчёте есть все пять пунктов и понятно, какими командами они получены;
- для поиска используются `grep`, `sort`, `uniq`, `wc`, `tail`, перенаправления;
- ни один шаг не изменяет исходный `logs/app.log`.

### Задача 2.2. Безопасная уборка и поиск «иголки»

**Ситуация.** В каталоге накопились временные файлы и конфигурации, часть из них трогать нельзя.

**Задание.** Создайте структуру:

```bash
mkdir -p cleanup/{keep,tmp,old,sub/deep}
touch cleanup/keep/important.conf
touch cleanup/keep/notes.txt
touch cleanup/tmp/cache1.tmp cleanup/tmp/cache2.tmp
touch cleanup/old/backup-1.bak cleanup/old/backup-2.bak
printf 'needle: token=ABC123\n' > cleanup/sub/deep/found.txt
```

Выполните:

1. Найдите все файлы `*.tmp` и `*.bak` и сохраните их список в `cleanup/to-delete.txt`.
2. Удалите только файлы из этого списка, не трогая каталоги `keep` и `sub`.
3. Найдите файл, содержащий `ABC123`, с помощью `grep -R`.
4. Найдите все обычные файлы в `cleanup`, которые изменялись за последние 5 минут (`find ... -mmin -5`).
5. Установите `cleanup/keep/important.conf` права `600`, а `cleanup/keep/notes.txt` — `644`; владельцем оставьте `lab`.

**Критерии приёмки:**

- `find cleanup -name '*.tmp' -o -name '*.bak'` не находит файлов;
- `cleanup/keep/important.conf` и `cleanup/keep/notes.txt` на месте с нужными правами;
- файл с `ABC123` найден и путь записан в `cleanup/found-path.txt`.

### Задача 2.3. Паспорт стенда за одну минуту

**Ситуация.** Нужен воспроизводимый отчёт о состоянии контейнера для наставника.

**Задание.** Создайте `report-stand.txt`, сформированный одной или несколькими командами с перенаправлением вывода, с разделами:

```text
=== USER ===
...
=== OS ===
...
=== TIME ===
...
=== DISK ===
...
=== ENV ===
...
=== LOCALE ===
...
```

Требования:

- разделы отделены заголовками (можно использовать `echo` и `>>` или группировку `{ ...; } > report-stand.txt`);
- в `USER` — `id` и `whoami`;
- в `OS` — `uname -a` и содержимое `/etc/os-release` (первые строки);
- в `TIME` — `date -u`, `uptime`;
- в `DISK` — `df -h / /tmp`;
- в `ENV` — `HOME`, `USER`, `PATH`, `LANG` (не выводите все секреты окружения);
- в `LOCALE` — вывод `locale`.

**Критерии приёмки:**

- файл создан без ручного редактирования текста, команды можно повторить;
- разделы легко читаются, в них нет постороннего мусора;
- вы можете объяснить, откуда взялась каждая строка.
---

Файл с решением: [solution.md](solution.md).
