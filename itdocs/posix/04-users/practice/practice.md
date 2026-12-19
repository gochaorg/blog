# Практика 04. Пользователи и права

**Окружение:** специальный контейнер `posix-lab-practice-04` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/04` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 04 подготовлен специальный образ `posix-lab-practice-04` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/04-users/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/04` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./04-users/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 04-users/practice/practice.sh
./04-users/practice/practice.sh
```

Windows PowerShell:

```powershell
.\04-users\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\04-users\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-04` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/04`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/04-users/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-04 bash -lc 'pwd; ls -l /lab/plan.md /lab/04-users/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/04
cd /tmp/posix-practice/04
```

---

## Уровень 1. Повторение и закрепление

### 4.1. Текущий пользователь, группы и типы пользователей

```bash
whoami
id
groups
getent passwd lab
getent group lab
ls -ld /home/lab
ls -la /home/lab | head -n 20
```

Разберите поля `/etc/passwd`:

```text
имя:x:UID:GID:комментарий:домашний_каталог:shell
```

Проверьте, какие пользователи имеют shell:

```bash
getent passwd | grep -E '/(ba|z|da|k)?sh$' || true
getent passwd | tail -n 10
```

### 4.2. Где хранятся пароли и настройки

```bash
ls -l /etc/passwd /etc/shadow /etc/group /etc/sudoers
sudo getent shadow lab
sudo passwd -S lab
sudo chage -l lab 2>/dev/null || true
sudo -l
sudo cat /etc/sudoers.d/lab
```

Важно: пароли (точнее, их хеши) хранятся в `/etc/shadow`, доступном только `root`. В `/etc/passwd` вместо пароля стоит `x`. Не выводите содержимое `/etc/shadow` целиком и не копируйте хеши в отчёты.

### 4.3. Создание, изменение и удаление пользователей и групп

```bash
sudo useradd -m -s /bin/bash student
echo 'student:student123' | sudo chpasswd
id student
getent passwd student
ls -ld /home/student
sudo groupadd devs
sudo usermod -aG devs student
id student
sudo usermod -s /bin/sh student
getent passwd student | cut -d: -f7
sudo userdel -r student
id student || echo "student удалён"
sudo groupdel devs
```

Проверьте, что после `userdel -r` домашний каталог `/home/student` исчез:

```bash
ls -ld /home/student 2>&1 || true
```

### 4.4. `chmod`, `chown`, `su`, `sudo`

```bash
echo "данные" > file.txt
stat -c '%A %a %U:%G %n' file.txt
chmod 600 file.txt
chmod u+x,g+r,o-r file.txt
stat -c '%A %a %n' file.txt
sudo chown root:root file.txt
cat file.txt || echo "root-файл не читается обычным пользователем"
sudo cat file.txt
sudo -u nobody id
sudo -u nobody ls /root || echo "nobody не видит /root"
sudo -l
```

Команда `su` переключает пользователя (для чужого пароля нужны права root), а `sudo` выполняет одну команду с повышенными правами:

```bash
sudo su -s /bin/sh nobody -c 'id; echo "shell от nobody"'
```

### 4.5. SUID-бит

Найдите файлы с SUID и посмотрите на `/usr/bin/passwd`:

```bash
ls -l /usr/bin/passwd /usr/bin/sudo 2>/dev/null
find /usr/bin /usr/sbin -perm -4000 -type f 2>/dev/null | head -n 20
```

Проверьте эффект SUID на копии `id`:

```bash
cp /usr/bin/id ./id-suid
sudo chown root:root ./id-suid
sudo chmod 4755 ./id-suid
ls -l ./id-suid
./id-suid
```

В выводе `./id-suid` должно быть `uid=1000(lab)` и `euid=0(root)` (если файловая система контейнера не смонтирована с `nosuid`; тогда зафиксируйте это как наблюдение). Уберите SUID и сравните:

```bash
sudo chmod 0755 ./id-suid
./id-suid
```

### 4.6. Linux capabilities

```bash
command -v getcap || sudo /usr/sbin/getcap --version 2>&1 || true
sudo /usr/sbin/getcap /usr/bin/ping 2>/dev/null || true
ls -l /usr/bin/ping
sudo capsh --print | head -n 25
```

Демонстрация выдачи capability копии бинарника:

```bash
cp /usr/bin/ping ./ping-cap 2>/dev/null || true
if [ -f ./ping-cap ]; then
  sudo /usr/sbin/setcap cap_net_raw+ep ./ping-cap
  sudo /usr/sbin/getcap ./ping-cap || true
  sudo /usr/sbin/setcap -r ./ping-cap || true
fi
```

Сравните: SUID даёт процессу права всего `root`, а capabilities — только конкретную возможность (например, `cap_net_raw` для сырых сокетов).

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Подготовить доступ для команды разработчиков

**Ситуация.** Нужно создать двух пользователей приложения, общую группу и каталог данных, чтобы оба могли читать и создавать файлы, а посторонние — нет.

**Задание.**

1. Создайте группу `appteam`.
2. Создайте пользователей `alice` и `bob` с домашними каталогами и shell `/bin/bash`, пароль для обоих — `app123` (`chpasswd`).
3. Добавьте обоих в группу `appteam` (не удаляя из основной группы).
4. Создайте каталог `/srv/appdata`, назначьте владельца `root:appteam`, права `2770`.
5. Проверьте:
   - `sudo -u alice sh -c 'echo alice > /srv/appdata/alice.txt'` — успешно;
   - `sudo -u bob sh -c 'echo bob > /srv/appdata/bob.txt'` — успешно;
   - файлы созданы с группой `appteam` (благодаря setgid на каталоге);
   - `sudo -u nobody ls /srv/appdata` — отказ в доступе;
   - `id alice` показывает группу `appteam`.
6. Сохраните проверки в `team-report.txt`, затем удалите тестовых пользователей и группу, каталог `/srv/appdata` можно оставить или удалить (удаление — `sudo rm -rf /srv/appdata`).

**Критерии приёмки:**

- оба пользователя могут писать в `/srv/appdata`, `nobody` не может;
- новые файлы имеют группу `appteam`;
- в отчёте видны `stat`, `id`, вывод успешных и неуспешных попыток.

### Задача 2.2. Расследование: почему не читается секрет и не запускается скрипт

**Ситуация.** Коллега жалуется: «Файл `secret.conf` не читается, а `deploy.sh` не запускается». Нужно воспроизвести ситуацию и починить её, не давая лишних прав.

**Задание.**

1. Создайте `/tmp/posix-practice/04/incident`:
   - `secret.conf` — владелец `root:appteam`, права `640`, содержимое `token=DEMO`;
   - `deploy.sh` — владелец `root:appteam`, права `644`, содержимое `#!/usr/bin/env bash\necho deployed\nexit 0`;
   - каталог `incident` — владелец `root:appteam`, права `750`.
2. Создайте пользователя `tester`, добавьте в группу `appteam`. Проверьте от его имени:
   - `sudo -u tester cat incident/secret.conf` — должно работать;
   - `sudo -u tester sh -c 'cd incident && ./deploy.sh'` — должно падать (`Permission denied`), потому что нет `x`;
   - `sudo -u nobody cat incident/secret.conf` — должно падать.
3. Исправьте только права `deploy.sh` так, чтобы `tester` мог запускать скрипт, но не мог его редактировать (подсказка: владелец `root:appteam`, нужна группа с правом выполнения).
4. Проверьте, что `tester` по-прежнему не может читать файл как `nobody` и не может изменить `secret.conf`.
5. Запишите в `incident/report.txt` исходные права, исправление и объяснение для каждого из трёх наблюдений.

**Критерии приёмки:**

- `sudo -u tester cat incident/secret.conf` выводит `token=DEMO`;
- `sudo -u tester sh -c 'cd incident && ./deploy.sh'` выводит `deployed`;
- `sudo -u tester sh -c 'echo hack >> incident/secret.conf'` завершается ошибкой;
- `sudo -u nobody cat incident/secret.conf` завершается ошибкой.

### Задача 2.3. SUID и capabilities: анализ риска

**Ситуация.** Нужно объяснить команде, чем опасен SUID и как capabilities снижают риск.

**Задание.**

1. Повторите опыт с копией `/usr/bin/id` и SUID `root`. Зафиксируйте `uid`/`euid`.
2. Снимите SUID, повторите и сравните.
3. Изучите `sudo capsh --print`: какие capabilities есть у `lab` и у `root`; найдите в выводе `cap_net_bind_service`, `cap_net_raw`, `cap_sys_admin`.
4. Проверьте `getcap` для `/usr/bin/ping` (или `/bin/ping`) и объясните, почему для ping обычно достаточно capability, а не полного SUID root.
5. Создайте `audit.txt` с таблицей:

   ```text
   объект | права/возможности | что может пользователь lab | риск
   ```

   Строки: `id-suid` с SUID, `id-suid` без SUID, `/usr/bin/ping`, ваш процесс `lab`.

**Критерии приёмки:**

- в `audit.txt` верно указано различие `uid` и `euid` для SUID;
- упомянуто, что SUID root фактически даёт все права root, а capability — только одну привилегию;
- все временные пользователи (`tester`, `alice`, `bob`) и группы (`appteam`, `devs`) удалены после практики, если вы завершили тему.
---

Файл с решением: [solution.md](solution.md).
