# 00. Стартовая инструкция

Эта инструкция нужна, чтобы до начала уроков убедиться, что компьютер, Docker, сеть и учебный контейнер готовы к работе. После неё можно переходить к [плану курса](plan.md).

## Кому подходит курс

Минимальные навыки обучаемого:

- открыть терминал (в Windows — PowerShell или Windows Terminal);
- скопировать команду из инструкции и вставить её в терминал;
- нажать Enter, дождаться вывода и прочитать результат;
- при необходимости скопировать текст ошибки и сообщить о ней преподавателю.

Не требуется заранее знать Linux, bash, Docker или программирование. Все команды в курсе приводятся целиком и сопровождаются пояснениями.

## Что потребуется

- Компьютер с Windows 10/11 или Linux (macOS тоже подойдёт, команды как в Linux).
- Установленный Docker:
  - Windows: Docker Desktop с backend WSL 2;
  - Linux: Docker Engine (Docker Desktop тоже подойдёт).
- Свободное место на диске: примерно 2 ГБ под образ и контейнеры (плюс место под образы для практик Docker).
- Доступ в интернет:
  - Docker Hub — чтобы скачать базовый образ `debian:bookworm-slim` (и образы для практик Docker);
  - репозитории Debian (`deb.debian.org`) — чтобы установить пакеты при сборке учебного образа.
- Каталог с репозиторием курса (в нём есть `itdocs/posix`).

> Если интернет появляется только через корпоративный прокси, настройте прокси в Docker Desktop / Docker Engine заранее. Проверка ниже покажет, доступен ли Docker Hub.

## Сценарий для Windows

1. Установите [Docker Desktop](https://www.docker.com/products/docker-desktop/) и включите виртуализацию в BIOS/UEFI, если она выключена.
2. При установке выберите WSL 2 backend. Запустите Docker Desktop и дождитесь статуса Engine running.
3. Откройте **PowerShell** (лучше Windows Terminal) в каталоге репозитория, где находится `itdocs\posix`.
4. Проверьте Docker и доступ к Docker Hub:

   ```powershell
   docker --version
   docker run --rm hello-world
   ```

   Если появилось сообщение `Hello from Docker!`, Docker и доступ к реестру работают.

5. Соберите учебный образ (первая сборка занимает несколько минут и скачивает пакеты Debian):

   ```powershell
   docker build -t posix-lab itdocs\posix\docker
   ```

6. Запустите стенд:

   ```powershell
   cd itdocs\posix
   .\docker\run.ps1
   ```

   Если PowerShell запрещает запуск скриптов:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\docker\run.ps1
   ```

   Появится приглашение вида `lab@...:/lab$` — вы внутри учебного контейнера.

7. Вставка команд в терминал Windows:
   - Windows Terminal / PowerShell: `Ctrl+Shift+V` или правая кнопка мыши;
   - старый PowerShell: `Ctrl+V` или правая кнопка мыши.
   - Копирование: выделить текст и `Enter` (в Windows Terminal) или `Ctrl+Shift+C`.

## Сценарий для Linux

1. Проверьте, что Docker установлен и доступен вашему пользователю:

   ```bash
   docker --version
   docker run --rm hello-world
   ```

   Если `docker` требует `sudo`, добавьте пользователя в группу `docker` и перелогиньтесь:

   ```bash
   sudo usermod -aG docker "$USER"
   newgrp docker
   ```

2. Из корня репозитория соберите учебный образ:

   ```bash
   docker build -t posix-lab itdocs/posix/docker
   ```

3. Запустите стенд:

   ```bash
   cd itdocs/posix
   ./docker/run.sh
   ```

   Если файл потерял бит исполнения после распаковки/клонирования:

   ```bash
   chmod +x docker/run.sh docker/smoke-test.sh docker/entrypoint.sh docker/check-env.sh
   ```

   Появится приглашение `lab@...:/lab$`.

4. Копирование/вставка в терминале Linux: `Ctrl+Shift+C` / `Ctrl+Shift+V` или средняя кнопка мыши.

## Проверка копирования и вставки команд

Сначала проверьте копирование в терминале **хоста** (вне контейнера). Скопируйте и выполните:

```bash
echo "copy-paste host OK"
```

Должно вывестись `copy-paste host OK`.

Теперь проверьте копирование **внутри контейнера** (когда видно приглашение `lab@...:/lab$`):

```bash
echo "copy-paste container OK"
pwd
```

Ожидаемый результат: строка `copy-paste container OK` и путь `/lab`. Если `pwd` показывает другой каталог, выполните `cd /lab`.

Если вставка не работает, проверьте, что фокус находится в окне терминала, и используйте сочетание клавиш для вашей ОС/терминала из разделов выше.

## Запуск, остановка, продолжение и завершение работы стенда

### Простой режим (рекомендуется для большинства уроков)

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./docker/run.sh
```

Windows PowerShell:

```powershell
.\docker\run.ps1
```

- Контейнер запускается на переднем плане с `--rm`.
- Файлы в `/lab` — это каталог `itdocs/posix` на хосте. Они сохраняются после выхода.
- Изменения внутри самой системы контейнера (установленные пакеты, созданные пользователи, файлы в `/home/lab`, `/tmp`) после `exit` пропадут.
- **Остановить и завершить работу:** выполните `exit` или нажмите `Ctrl+D` в контейнере. Контейнер удалится автоматически.
- **Продолжить работу:** снова выполните `./docker/run.sh` (или `.\docker\run.ps1`). Материалы и сделанные в `/lab` файлы будут на месте.
- Для занятий, где нужно сохранять изменения внутри контейнера между сессиями (пользователи, пакеты, ключи SSH), используйте постоянный стенд ниже.

### Специальные образы и скрипты запуска практик

Материалы курса разложены по каталогам модулей: `NN-модуль/theory/` и `NN-модуль/practice/`. Для каждой практики подготовлен отдельный образ `posix-lab-practice-NN` на базе `posix-lab`. Внутри образа уже есть все материалы курса в `/lab` (`/lab/plan.md`, каталог нужного модуля с теорией, практикой и скриптами, а также файлы стенда), поэтому искать файлы на хосте и монтировать каталог не нужно. При запуске создаётся и открывается рабочий каталог `/tmp/posix-practice/NN`.

Запуск из каталога `itdocs/posix` (Windows PowerShell — вторая колонка):

| Практика | Linux/macOS | Windows PowerShell |
|----------|-------------|--------------------|
| 01. Осознание различий | `./01-shell-basics/practice/practice.sh` | `.\01-shell-basics\practice\practice.ps1` |
| 02. Основные операции | `./02-basic-operations/practice/practice.sh` | `.\02-basic-operations\practice\practice.ps1` |
| 03. Процессы | `./03-processes/practice/practice.sh` | `.\03-processes\practice\practice.ps1` |
| 04. Пользователи и права | `./04-users/practice/practice.sh` | `.\04-users\practice\practice.ps1` |
| 05. Сеть и TLS | `./05-network/practice/practice.sh` | `.\05-network\practice\practice.ps1` |
| 06. Сервисы и мониторинг | `./06-services/practice/practice.sh` | `.\06-services\practice\practice.ps1` |
| 07. SSH и удалённая работа | `./07-ssh/practice/practice.sh` | `.\07-ssh\practice\practice.ps1` |
| 08. Пакеты и сборка | `./08-packages/practice/practice.sh` | `.\08-packages\practice\practice.ps1` |
| 09. Docker (на хосте) | `./09-docker/practice/practice.sh` | `.\09-docker\practice\practice.ps1` |
| 10. POSIX | `./10-posix/practice/practice.sh` | `.\10-posix\practice\practice.ps1` |
| 11. Скрипты bash | `./11-bash-scripts/practice/practice.sh` | `.\11-bash-scripts\practice\practice.ps1` |
| 12. Системы хранения | `./12-storage/practice/practice.sh` | `.\12-storage\practice\practice.ps1` |

Если PowerShell блокирует скрипт: `powershell -ExecutionPolicy Bypass -File .\09-docker\practice\practice.ps1` (подставьте свой модуль). Если файл скрипта потерял бит исполнения после распаковки/клонирования: `chmod +x <модуль>/practice/practice.sh`.

Скрипт практики 01–08, 10–12 сам при необходимости соберёт `posix-lab` и специальный образ, затем откроет интерактивный bash в контейнере в каталоге `/tmp/posix-practice/NN`. Контейнер получает `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов на `127.0.0.1:2222`, `127.0.0.1:2121`, `21000-21010`.

**Как выйти из контейнера:** введите `exit` или нажмите `Ctrl+D`; контейнер удалится автоматически. Файлы, созданные в `/tmp` внутри контейнера, после выхода не сохраняются — при следующем запуске создаётся новый контейнер, а материалы в `/lab` снова берутся из образа.

**Практика 09 (Docker)** выполняется в терминале хоста, потому что внутри учебного контейнера нет доступа к Docker-демону. Её скрипт проверяет Docker, при необходимости собирает `posix-lab`, собирает образ материалов `posix-lab-practice-09`, создаёт `~/posix-docker-practice` (в Windows — `$HOME\posix-docker-practice`) и открывает оболочку хоста в этом каталоге. Выход из неё — `exit` (`Ctrl+D` в bash); вы вернётесь в исходный терминал.

### Постоянный стенд (по желанию)

Создаёт именованный контейнер `posix-lab-persist`, который можно останавливать и запускать снова. Порты те же: SSH `2222`, FTP `2121`, пассивный FTP `21000-21010`, только на `127.0.0.1`.

Linux/macOS, из каталога `itdocs/posix`:

```bash
docker run -d --name posix-lab-persist \
  --cap-add=SYS_PTRACE \
  --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
  -p 127.0.0.1:2222:22 \
  -p 127.0.0.1:2121:21 \
  -p 127.0.0.1:21000-21010:21000-21010 \
  -v "$(pwd):/lab" \
  -w /lab \
  posix-lab sleep infinity

docker exec -it posix-lab-persist bash
```

Windows PowerShell, из каталога `itdocs\posix`:

```powershell
docker run -d --name posix-lab-persist `
  --cap-add=SYS_PTRACE `
  --sysctl "net.ipv4.ip_unprivileged_port_start=1024" `
  -p 127.0.0.1:2222:22 `
  -p 127.0.0.1:2121:21 `
  -p 127.0.0.1:21000-21010:21000-21010 `
  -v "${PWD}:/lab" `
  -w /lab `
  posix-lab sleep infinity

docker exec -it posix-lab-persist bash
```

Управление постоянным стендом:

```bash
# выйти из контейнера, не останавливая его
exit

# остановить (процессы завершатся, изменения внутри контейнера сохранятся)
docker stop posix-lab-persist

# продолжить работу
docker start posix-lab-persist
docker exec -it posix-lab-persist bash

# завершить работу и удалить контейнер (файлы в /lab на хосте останутся)
docker rm -f posix-lab-persist
```

> Не запускайте одновременно простой и постоянный стенд: порты `2222` и `2121` на хосте будут заняты. Если порт занят, остановите лишний контейнер (`docker ps`, `docker stop <имя>`) или задайте другие порты через `POSIX_SSH_PORT` и `POSIX_FTP_PORT` для `run.sh`/`run.ps1`.

## Проверка состава окружения

Выполните проверку **внутри контейнера** (приглашение `lab@...:/lab$`). Скопируйте весь блок ниже и вставьте в терминал:

```bash
bash -s <<'CHECK'
set -u
OK=0; FAIL=0; WARN=0
ok(){ echo "[ OK ] $*"; OK=$((OK+1)); }
bad(){ echo "[FAIL] $*"; FAIL=$((FAIL+1)); }
warn(){ echo "[WARN] $*"; WARN=$((WARN+1)); }

echo "== Пользователь и каталог =="
[ "$(whoami)" = lab ] && ok "пользователь lab" || bad "ожидался lab, сейчас $(whoami)"
[ -d /lab ] && ok "каталог /lab есть" || bad "нет /lab"
[ -f /lab/plan.md ] && ok "материалы курса смонтированы" || bad "в /lab нет plan.md"
if touch /lab/.check-write 2>/dev/null; then rm -f /lab/.check-write; ok "/lab доступен на запись"; else bad "/lab не доступен на запись"; fi
sudo -n true 2>/dev/null && ok "sudo без пароля" || bad "sudo без пароля недоступен"

echo "== Инструменты =="
for c in bash gcc g++ make python3 java javac strace lsof ss nc curl wget jq openssl rsync mc tree file man ping host dig traceroute socat sudo lftp zip unzip tar pstree capsh getcap; do
  command -v "$c" >/dev/null 2>&1 && ok "есть $c" || bad "нет $c"
done

echo "== C / Python / Java =="
T=$(mktemp -d /tmp/check.XXXXXX)
printf '#include <stdio.h>\nint main(void){puts("c-ok");return 0;}\n' > "$T/t.c"
gcc -Wall -Wextra "$T/t.c" -o "$T/t" && [ "$("$T/t")" = c-ok ] && ok "C компилируется и запускается" || bad "проблема с C"
[ "$(python3 -c 'print("py-ok")')" = py-ok ] && ok "Python запускается" || bad "проблема с Python"
printf 'public class T{public static void main(String[] a){System.out.print("java-ok");}}\n' > "$T/T.java"
[ "$(java "$T/T.java" 2>/dev/null)" = java-ok ] && ok "Java запускается" || bad "проблема с Java"
rm -rf "$T"

echo "== /proc, strace, службы =="
ls -l /proc/self/fd >/dev/null 2>&1 && ok "/proc/self/fd доступен" || bad "/proc/self/fd недоступен"
strace -e trace=write -o /dev/null /bin/true 2>/dev/null && ok "strace работает" || bad "strace не работает (нужен --cap-add=SYS_PTRACE)"
ss -ltn 2>/dev/null | grep -qE ':22[[:space:]]' && ok "sshd слушает 22" || bad "sshd не слушает 22"
ss -ltn 2>/dev/null | grep -qE ':21[[:space:]]' && ok "vsftpd слушает 21" || bad "vsftpd не слушает 21"
[ "$(cat /proc/sys/net/ipv4/ip_unprivileged_port_start 2>/dev/null)" = 1024 ] && ok "порог привилегированных портов = 1024" || bad "порог портов не 1024 — запускайте через run.sh/run.ps1"

echo "== Сеть (необязательно при офлайне) =="
getent hosts deb.debian.org >/dev/null 2>&1 && ok "DNS работает" || warn "DNS не разрешает deb.debian.org (офлайн-режим)"
curl -fsSI --max-time 10 https://deb.debian.org >/dev/null 2>&1 && ok "HTTPS есть" || warn "нет HTTPS до deb.debian.org (офлайн-режим)"
ping -c 1 -W 2 127.0.0.1 >/dev/null 2>&1 && ok "ping 127.0.0.1" || warn "ping не работает (сетевые ограничения)"

echo
echo "ИТОГ: OK=$OK FAIL=$FAIL WARN=$WARN"
[ "$FAIL" -eq 0 ] || exit 1
CHECK
```

Ожидаемый результат в конце:

```text
ИТОГ: OK=... FAIL=0 WARN=...
```

`FAIL=0` обязателен. `WARN` появляется, только если недоступны DNS/HTTPS или ICMP-проверка; с такими предупреждениями можно продолжать офлайн-занятия, но для установки пакетов и практик Docker понадобится интернет.

Полная версия этого же скрипта лежит в репозитории: её можно запускать командой

```bash
bash /lab/docker/check-env.sh
```

Если есть строки `[FAIL]`:

1. Убедитесь, что образ пересобран после обновления материалов: выйдите из контейнера (`exit`) и выполните `docker build -t posix-lab itdocs/posix/docker` (Windows: `docker build -t posix-lab itdocs\posix\docker`).
2. Запускайте контейнер через `run.sh` / `run.ps1` — они добавляют `--cap-add=SYS_PTRACE`, выставляют `net.ipv4.ip_unprivileged_port_start=1024` и пробрасывают порты.
3. Если есть только предупреждения `[WARN]` по сети (`DNS`, `HTTPS`, `ping`), а `FAIL=0`, можно продолжать офлайн-занятия; для установки пакетов и практик Docker интернет понадобится.
4. Ошибки Docker при сборке/запуске разобраны в [01-docker.md](01-docker.md), удалённый доступ — в [02-admin-remote.md](02-admin-remote.md).

## Что дальше

- [План курса](plan.md) — модули, теория и ссылки на практики.
- [Практика 01](01-shell-basics/practice/practice.md) — первый модуль (запуск: `./01-shell-basics/practice/practice.sh`).
- [README курса](README.md) — краткое оглавление.
