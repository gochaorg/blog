# Практика 07. SSH и удалённая работа

**Окружение:** специальный контейнер `posix-lab-practice-07` (на базе `posix-lab`), пользователь `lab`. Сервер SSH слушает порт `22` внутри контейнера (на хосте — `2222`). Все задания можно выполнять изнутри контейнера, обращаясь к `127.0.0.1:22`; при желании замените порт на `2222` и запускайте команды с хоста.
**Рабочий каталог:** `/tmp/posix-practice/07` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 07 подготовлен специальный образ `posix-lab-practice-07` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/07-ssh/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/07` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./07-ssh/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 07-ssh/practice/practice.sh
./07-ssh/practice/practice.sh
```

Windows PowerShell:

```powershell
.\07-ssh\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\07-ssh\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-07` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/07`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/07-ssh/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-07 bash -lc 'pwd; ls -l /lab/plan.md /lab/07-ssh/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/07
cd /tmp/posix-practice/07
```

> Пароль пользователя `lab` — `lab`. Это учебный стенд.

---

## Уровень 1. Повторение и закрепление

### 7.1. SSH как удалённый терминал

Интерактивный вход (понадобится ввести пароль `lab`):

```bash
ssh -p 22 lab@127.0.0.1
# внутри: pwd, whoami, hostname, exit
```

Одиночная команда без интерактивного shell:

```bash
ssh -o StrictHostKeyChecking=accept-new -p 22 lab@127.0.0.1 'whoami; pwd; hostname'
```

Если подключаетесь с хоста, используйте порт `2222`:

```bash
ssh -p 2222 lab@127.0.0.1
```

### 7.2. Ключи SSH

```bash
ssh-keygen -t ed25519 -N '' -f "$PWD/id_ed25519"
cat id_ed25519.pub

mkdir -p ~/.ssh
chmod 700 ~/.ssh
cat id_ed25519.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys

ssh-keygen -lf id_ed25519.pub
ssh-keygen -y -f id_ed25519

ssh -i "$PWD/id_ed25519" -o PasswordAuthentication=no \
  -o StrictHostKeyChecking=accept-new -p 22 \
  lab@127.0.0.1 'echo key-login-ok'
```

Проверка прав:

```bash
ls -ld ~/.ssh ~/.ssh/authorized_keys
```

Почему это работает: приватный ключ остаётся у клиента, публичный лежит в `~/.ssh/authorized_keys` на сервере; сервер проверяет подпись, не передавая приватный ключ по сети.

### 7.3. Копирование файлов: `scp` и `rsync`

```bash
SSH_OPTS="-i $PWD/id_ed25519 -o StrictHostKeyChecking=accept-new -o PasswordAuthentication=no"
mkdir -p src/sub dst
printf 'hello ssh\n' > src/hello.txt
printf 'nested\n' > src/sub/nested.txt

scp $SSH_OPTS -P 22 src/hello.txt lab@127.0.0.1:"$PWD/dst/"
scp $SSH_OPTS -P 22 -r src/sub lab@127.0.0.1:"$PWD/dst/"
ls -lR dst

rsync -av -e "ssh $SSH_OPTS -p 22" src/ dst-rsync/
ls -lR dst-rsync
```

Удалённое копирование в той же файловой системе всё равно проходит через SSH-транспорт, поэтому годится для отработки команд.

### 7.4. `mc` (Midnight Commander)

```bash
mc --version
```

Запустите `mc` и потренируйтесь:

- `Tab` — переключение панелей;
- `F3` — просмотр файла, `F4` — редактор, `F10` — выход;
- перейдите в `/lab` и `/tmp/posix-practice/07`;
- `F7` — создать каталог, `F8` — удалить (подтвердите).

Если хотите попробовать подключение через SSH-ссылку: в командной строке `mc` введите `sh://lab@127.0.0.1:22/tmp/posix-practice/07` (потребуется пароль `lab`). Выйдите из `mc` через `F10`.

### 7.5. Проброс портов

В одном shell запустите локальный HTTP-сервер и SSH-туннель:

```bash
mkdir -p web
echo "tunnel works" > web/index.html
python3 -m http.server 18080 --bind 127.0.0.1 --directory "$PWD/web" &
web_pid=$!
sleep 1

ssh -N -L 19080:127.0.0.1:18080 \
  -i "$PWD/id_ed25519" -o StrictHostKeyChecking=accept-new \
  -o PasswordAuthentication=no -o ExitOnForwardFailure=yes \
  -p 22 lab@127.0.0.1 &
tunnel_pid=$!
sleep 1

ss -ltnp | grep 19080 || sudo ss -ltnp | grep 19080
curl -s http://127.0.0.1:19080/

kill "$tunnel_pid" "$web_pid" 2>/dev/null || true
wait "$tunnel_pid" 2>/dev/null || true
wait "$web_pid" 2>/dev/null || true
```

Схема `-L 19080:127.0.0.1:18080` означает: слушать порт `19080` на машине клиента и пересылать соединения через SSH к `127.0.0.1:18080` на стороне сервера.

### 7.6. Настройки SSH-сервера

```bash
sudo cat /etc/ssh/sshd_config.d/10-posix-lab.conf
sudo sshd -T | grep -E '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|maxauthtries|allowusers|clientaliveinterval)'
sudo sshd -t && echo "конфигурация sshd корректна"
```

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Перевести SSH на вход только по ключам

**Ситуация.** После проверки ключевого входа нужно ужесточить настройки SSH-сервера: запретить парольный вход и ограничить пользователей.

**Задание.** Выполняйте из **локального терминала контейнера** (не через SSH-сессию!), чтобы не потерять доступ при перезапуске `sshd`.

1. Убедитесь, что вход по ключу `id_ed25519` работает (см. 7.2). Сделайте резервную копию конфигурации:
   `sudo cp /etc/ssh/sshd_config.d/10-posix-lab.conf /tmp/posix-practice/07/sshd.conf.bak`.
2. В OpenSSH для одного и того же параметра действует **первое** встретившееся значение, поэтому недостаточно просто дописать `PasswordAuthentication no` в конец файла, где уже есть `PasswordAuthentication yes`. Замените существующую строку и добавьте остальные параметры:

   ```bash
   sudo sed -i 's/^PasswordAuthentication .*/PasswordAuthentication no/' \
     /etc/ssh/sshd_config.d/10-posix-lab.conf
   printf '%s\n' \
     'KbdInteractiveAuthentication no' \
     'AllowUsers lab' \
     'MaxAuthTries 3' | sudo tee -a /etc/ssh/sshd_config.d/10-posix-lab.conf
   sudo cat /etc/ssh/sshd_config.d/10-posix-lab.conf
   ```

3. Проверьте конфигурацию и итоговые значения: `sudo sshd -t` (должно быть без вывода и с кодом 0), затем:

   ```bash
   sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|allowusers|maxauthtries)'
   ```

4. Перезапустите `sshd` из локального терминала:

   ```bash
   sudo pkill -x sshd || true
   sudo /usr/sbin/sshd
   sudo ss -ltnp | grep ':22 '
   ```

5. Проверьте из другого окна/команды:
   - вход по ключу работает;
   - вход без ключа/пароля должен показать, что сервер предлагает только `publickey` (без `password`):

     ```bash
     ssh -o PreferredAuthentications=none -o PubkeyAuthentication=no \
       -o StrictHostKeyChecking=accept-new -p 22 lab@127.0.0.1 true 2>&1 || true
     ```

     Ожидаемая строка: `Permission denied (publickey).` Если в скобках остался `password`, значит старый параметр `PasswordAuthentication yes` всё ещё применяется — проверьте файл и вывод `sshd -T`.

6. Верните исходную конфигурацию из резервной копии, проверьте `sudo sshd -t`, перезапустите `sshd` и убедитесь, что парольный вход снова работает (или оставьте key-only, если преподаватель разрешил, но тогда зафиксируйте это).

**Критерии приёмки:**

- в `ssh-hardening-report.txt` есть вывод `sshd -T` до/после, команды перезапуска, результат входа по ключу и строка отказа `Permission denied (publickey).` без `password`;
- после завершения задачи SSH-доступ по ключу работает;
- вы можете объяснить, почему `PermitRootLogin no`, `AllowUsers`, ограничение попыток и отказ от паролей уменьшают риск.

### Задача 2.2. Туннель к сервису, привязанному к `localhost`

**Ситуация.** На сервере запущен отладочный HTTP-сервис только на `127.0.0.1:18090`. Нужно получить к нему доступ через SSH-туннель, не открывая порт на всех интерфейсах.

**Задание.**

1. Запустите `python3 -m http.server 18090 --bind 127.0.0.1 --directory "$PWD/web"` в фоне.
2. Получите IP контейнера и убедитесь, что `curl --max-time 2 http://<IP_контейнера>:18090/` не работает, а `curl http://127.0.0.1:18090/` работает.
3. Поднимите SSH-туннель на локальном порту `19090` к `127.0.0.1:18090` через `ssh -N -L ... -p 22` с ключом `id_ed25519`.
4. Проверьте `curl -s http://127.0.0.1:19090/` и `ss -ltn | grep 19090`.
5. Дополнительно попробуйте обратный туннель `-R 19091:127.0.0.1:18090` и проверьте доступ к `127.0.0.1:19091`. Объясните, чем `-L` отличается от `-R`.
6. Остановите туннели и HTTP-сервер, соберите `tunnel-report.txt` с командами, выводами и схемой потоков.

**Критерии приёмки:**

- прямой доступ по IP контейнера к `18090` не работает;
- через туннель `127.0.0.1:19090` сервис доступен;
- в отчёте есть объяснение `-L` и `-R`, все фоновые процессы остановлены.

### Задача 2.3. Инкрементальная синхронизация и аудит SSH-ключей

**Ситуация.** Нужно настроить регулярную синхронизацию каталога с сервером через `rsync` поверх SSH и проверить безопасность ключей.

**Задание.**

1. Создайте `sync-src` с файлами `a.txt`, `b.txt`, `sub/c.txt`, `sub/skip.tmp`. Синхронизируйте в `sync-dst` с исключением `*.tmp`:

   ```bash
   rsync -av --exclude='*.tmp' -e "ssh -i $PWD/id_ed25519 -p 22" \
     sync-src/ lab@127.0.0.1:"$PWD/sync-dst/"
   ```

2. Измените `a.txt`, удалите `b.txt`, добавьте `sub/d.txt` в источнике. Выполните сначала `rsync -avn --delete ...` (dry-run), зафиксируйте, что будет удалено, затем выполните реальную синхронизацию с `--delete`.
3. Сравните `diff -r` (с учётом исключённого `*.tmp`) и убедитесь, что `sync-dst` совпадает с `sync-src` без `.tmp`-файлов.
4. Проведите аудит ключей:
   - права `~/.ssh` (700) и `~/.ssh/authorized_keys` (600);
   - отпечатки ключа (`ssh-keygen -lf`);
   - проверьте, что в `authorized_keys` нет лишних ключей (сравните с вашим `id_ed25519.pub`);
   - временно добавьте в `authorized_keys` строку с ограничением `command="/bin/echo restricted",no-port-forwarding <ваш публичный ключ>` и убедитесь, что при подключении с новым временным ключом выполняется только `restricted`; затем удалите эту строку.
5. Оформите `ssh-audit.txt`: вывод рисинка, dry-run и итогового `diff`, список проверок прав, отпечатки, результат ограничения ключа и выводы.

**Критерии приёмки:**

- `sync-dst` не содержит `*.tmp`;
- после `--delete` удалённые в источнике файлы исчезли и в приёмнике;
- ограниченный ключ выполняет только заданную команду, после проверки ограничение удалено;
- в отчёте перечислены правила безопасного хранения ключей и `authorized_keys`.
---

Файл с решением: [solution.md](solution.md).
