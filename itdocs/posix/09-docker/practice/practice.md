# Практика 09. Docker

**Окружение:** **терминал хоста**, где установлен Docker (не внутри контейнера `posix-lab`).
**Рабочий каталог для файлов:** `~/posix-docker-practice` (создаётся скриптом на хосте).

## Запуск и выход

Для практики 09 подготовлен специальный образ `posix-lab-practice-09` на базе `posix-lab` с материалами курса в `/lab`. Однако сама практика 09 по требованиям курса выполняется в терминале хоста, где доступен Docker CLI: внутри учебного контейнера нет доступа к Docker-демону. Поэтому скрипт запуска не входит в контейнер, а проверяет Docker, при необходимости собирает `posix-lab`, собирает образ материалов `posix-lab-practice-09`, создаёт рабочий каталог `~/posix-docker-practice` (в Windows — `$HOME\posix-docker-practice`) и открывает интерактивную оболочку хоста в этом каталоге.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./09-docker/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 09-docker/practice/practice.sh
./09-docker/practice/practice.sh
```

Windows PowerShell:

```powershell
.\09-docker\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\09-docker\practice\practice.ps1
```

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/09-docker/practice/practice.sh
```

**Как выйти:** выполните `exit` (в bash также можно нажать `Ctrl+D`) в подготовленной оболочке — вы вернётесь в исходный терминал. Контейнер практикой не запускается; созданные вами образы и контейнеры Docker остаются на хосте до удаления (команды очистки есть в заданиях).

Рабочий каталог создаётся скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p ~/posix-docker-practice
cd ~/posix-docker-practice
```

> Если на хосте нет `jq`, замените конвейер `... | jq ...` на просмотр `docker inspect ... | head -n 40` или пропустите JSON через `jq` из учебного образа: `... | docker run --rm -i posix-lab jq ...`. В Windows PowerShell `curl` — псевдоним `Invoke-WebRequest`; для HTTP-запросов используйте `curl.exe`.

---

## Уровень 1. Повторение и закрепление

### 9.1. Версия, контекст, образы, контейнеры

Linux/macOS/Windows PowerShell:

```bash
docker --version
docker info | head -n 40
docker context ls
docker images
docker ps -a
docker system df
```

### 9.2. Образ и контейнер — не одно и то же

```bash
docker run --rm posix-lab bash -c 'echo inside; cat /etc/os-release | head -n 2; ls /lab'

docker run -d --name posix-practice posix-lab sleep 300
docker ps --filter name=posix-practice
docker inspect posix-practice | jq '.[0] | {Id, State, Image}'
docker top posix-practice
docker exec posix-practice bash -c 'echo via-exec; whoami; pwd'
docker logs posix-practice 2>&1 | head -n 10
```

Если `jq` нет на хосте, замените конвейер на `docker inspect posix-practice | head -n 40` или установите `jq` (в Windows — `winget install jqlang.jq` или используйте WSL).

### 9.3. Остановка, запуск, удаление

```bash
docker stop posix-practice
docker ps -a --filter name=posix-practice
docker start posix-practice
docker exec posix-practice bash -c 'echo resumed'
docker restart posix-practice
docker rm -f posix-practice
docker ps -a --filter name=posix-practice
```

### 9.4. Логирование и код выхода

```bash
docker run --name posix-log-demo posix-lab bash -c 'for i in 1 2 3; do echo "stdout $i"; echo "stderr $i" >&2; sleep 1; done'
docker logs posix-log-demo
docker logs --tail 2 posix-log-demo
docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}}' posix-log-demo
docker rm posix-log-demo
```

### 9.5. Слои и `docker commit`

```bash
docker history posix-lab | head -n 20

docker run -d --name posix-commit-demo posix-lab sleep 300
docker exec posix-commit-demo bash -c 'echo "marker from container" > /tmp/marker.txt'
docker diff posix-commit-demo

docker commit posix-commit-demo posix-commit-demo:1
docker run --rm posix-commit-demo:1 bash -c 'cat /tmp/marker.txt'
docker rm -f posix-commit-demo
docker rmi posix-commit-demo:1
```

`docker commit` сохраняет изменения контейнера в новый образ, но такой способ плохо воспроизводим: в реальных задачах используют `Dockerfile`.

### 9.6. Пространства имён, файловая система контейнера, ресурсы

```bash
docker run --rm posix-lab bash -c '
  echo "user: $(id)"
  ls -l /proc/self/ns
  mount | grep " / " | head -n 2
  cat /proc/self/cgroup
  ls -l /proc/self/fd | head
'
```

На Linux-хосте (необязательно, если у вас Linux и есть `unshare`):

```bash
unshare --user --map-root-user --pid --fork sh -c 'echo "inside new pid ns: $$"; ps -ef' 2>&1 | head -n 10
```

> На Windows эта команда не выполнится: `unshare` — особенность Linux.

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Свой образ: `Dockerfile`, слои, `save`/`load`

**Ситуация.** Нужно собрать небольшой образ с `curl`, пользователем приложения и переменной окружения, а затем перенести его в другой Docker через tar-архив.

**Задание.**

1. Создайте каталог `~/posix-docker-practice/context` и файл `context/Dockerfile`:

   ```dockerfile
   FROM debian:bookworm-slim
   ENV DEBIAN_FRONTEND=noninteractive
   RUN apt-get update \
       && apt-get install -y --no-install-recommends curl ca-certificates \
       && rm -rf /var/lib/apt/lists/*
   ENV APP_ENV=lab
   RUN useradd -m appuser
   USER appuser
   WORKDIR /app
   CMD ["bash", "-c", "echo APP_ENV=$APP_ENV; curl --version | head -n 1"]
   ```

   В PowerShell создайте файл в VS Code/Блокноте или через here-string:

   ```powershell
   New-Item -ItemType Directory -Force "$HOME\posix-docker-practice\context" | Out-Null
   @'
   FROM debian:bookworm-slim
   ENV DEBIAN_FRONTEND=noninteractive
   RUN apt-get update \
       && apt-get install -y --no-install-recommends curl ca-certificates \
       && rm -rf /var/lib/apt/lists/*
   ENV APP_ENV=lab
   RUN useradd -m appuser
   USER appuser
   WORKDIR /app
   CMD ["bash", "-c", "echo APP_ENV=$APP_ENV; curl --version | head -n 1"]
   '@ | Set-Content "$HOME\posix-docker-practice\context\Dockerfile"
   ```

2. Соберите образ:

   ```bash
   cd ~/posix-docker-practice
   docker build -t my-curl:1.0 context
   ```

   (В PowerShell `cd "$HOME\posix-docker-practice"`.)

3. Проверьте работу:
   ```bash
   docker run --rm my-curl:1.0
   docker run --rm my-curl:1.0 id
   docker history my-curl:1.0
   docker inspect my-curl:1.0 | jq '.[0].Config.User, .[0].Config.Env'
   ```
4. Сравните `docker history` со стадиями `docker commit` из 9.5: объясните, почему Dockerfile предпочтительнее для повторяемой сборки.
5. Перенесите образ через tar:
   ```bash
   docker save -o /tmp/my-curl.tar my-curl:1.0
   docker image rm my-curl:1.0
   docker load -i /tmp/my-curl.tar
   docker run --rm my-curl:1.0
   ```
6. Оформите `dockerfile-report.txt`: Dockerfile, вывод сборки, `docker run`, `docker history`, список слоёв, команды save/load и вывод, объяснение разницы `CMD` и `ENTRYPOINT`, а также чем образ отличается от контейнера.

**Критерии приёмки:**

- `docker run --rm my-curl:1.0` печатает `APP_ENV=lab` и версию curl;
- контейнер работает от непривилегированного `appuser`;
- образ успешно сохраняется в tar и загружается обратно;
- в отчёте показано соответствие инструкций Dockerfile и слоёв образа.

### Задача 2.2. Запустить контейнер безопасно: лимиты и ограничения

**Ситуация.** Сервис должен работать с минимальными правами и ограничениями по памяти, CPU и числу процессов.

**Задание.** Запустите контейнер с ограничениями (entrypoint отключаем, чтобы проверить именно ограничения):

```bash
docker run --rm --entrypoint bash \
  --read-only --tmpfs /tmp:rw,size=16m \
  --memory=128m --cpus=0.5 --pids-limit=64 \
  --cap-drop=ALL --security-opt=no-new-privileges:true \
  posix-lab -c '
    echo "uid=$(id -u) user=$(whoami)"
    touch /rootfs-write 2>&1 || echo "rootfs read-only: OK"
    touch /tmp/tmp-write && echo "/tmp writable: OK"
    ping -c 1 127.0.0.1 2>&1 || echo "ping without NET_RAW: expected failure"
    cat /sys/fs/cgroup/memory.max 2>/dev/null || true
    cat /sys/fs/cgroup/pids.max 2>/dev/null || true
  '
```

Проверьте:

1. запись в корень завершается ошибкой, запись в `/tmp` работает;
2. `ping` без capability `NET_RAW` не работает (объясните, почему capability нужна);
3. внутри контейнера видны лимиты cgroup (`memory.max` ~ `134217728`, `pids.max` `64`); если файлы лежат по другому пути, найдите их: `find /sys/fs/cgroup -maxdepth 2 -name memory.max -o -name pids.max`;
4. запустите контейнер без `--cap-drop=ALL` (но с `no-new-privileges`) и сравните, что изменилось;
5. оформите `security-report.txt`: команды, вывод, таблица «ограничение → что проверяет → зачем нужно», три типичные атаки/ошибки (запуск от root, лишние capabilities, отсутствие лимитов) и как от них защищает конфигурация.

**Критерии приёмки:**

- контейнер с `--read-only` не может писать в `/`, но может в `/tmp`;
- показано, что `ping` и запись в `/` не проходят при ограничениях;
- в отчёте приведены лимиты cgroup и вывод `id`.

### Задача 2.3. Локальный Docker registry: публикация и получение образа

**Ситуация.** Нужно передать образ между машинами через реестр, не используя Docker Hub. Если интернета для скачивания `registry:2` нет, выполните только tar-вариант из задачи 2.1 и зафиксируйте это.

**Задание.**

1. Запустите локальный registry:

   ```bash
   docker run -d --name posix-registry -p 127.0.0.1:5050:5000 registry:2
   docker ps --filter name=posix-registry
   ```

2. Опубликуйте образ:

   ```bash
   docker tag posix-lab 127.0.0.1:5050/lab/posix-lab:practice
   docker push 127.0.0.1:5050/lab/posix-lab:practice
   curl -s http://127.0.0.1:5050/v2/_catalog | jq .
   curl -s http://127.0.0.1:5050/v2/lab/posix-lab/tags/list | jq .
   ```

   В Windows PowerShell вместо `curl` используйте `curl.exe` или `Invoke-RestMethod http://127.0.0.1:5050/v2/_catalog | ConvertTo-Json` (в PowerShell `curl` — псевдоним `Invoke-WebRequest`).

3. Удалите локальный тег и скачайте образ из реестра:

   ```bash
   docker image rm 127.0.0.1:5050/lab/posix-lab:practice
   docker pull 127.0.0.1:5050/lab/posix-lab:practice
   docker run --rm 127.0.0.1:5050/lab/posix-lab:practice bash -c 'echo pulled-from-registry'
   ```

4. Остановите и удалите registry:

   ```bash
   docker rm -f posix-registry
   ```

5. Оформите `registry-report.txt`: вывод `_catalog` и `tags/list`, команды push/pull/run, объяснение, чем registry отличается от локального tar-архива (`docker save/load`), и почему для `127.0.0.1:5050` Docker разрешает HTTP без TLS (для продакшена нужен HTTPS и аутентификация).

**Критерии приёмки:**

- образ успешно публикуется и скачивается из локального registry;
- в `_catalog` виден репозиторий `lab/posix-lab`;
- registry остановлен, временные теги при необходимости удалены (`docker image rm 127.0.0.1:5050/lab/posix-lab:practice`).

### Задача 2.4. Расследование: контейнер завершился с ошибкой

**Ситуация.** Контейнер сразу после запуска перестал работать. Нужно выяснить причину по состоянию, коду выхода и логам.

**Задание.**

1. Запустите «сломанный» контейнер:

   ```bash
   docker run --name broken-demo --entrypoint bash posix-lab -c 'echo "starting"; echo "fatal: missing config" >&2; exit 42'
   docker ps -a --filter name=broken-demo
   docker inspect -f 'status={{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' broken-demo
   docker logs broken-demo
   docker rm broken-demo
   ```

2. Запустите контейнер с несуществующим исполняемым файлом:

   ```bash
   docker run --name broken-cmd --entrypoint /no/such/binary posix-lab
   docker ps -a --filter name=broken-cmd
   docker inspect -f 'status={{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' broken-cmd
   ```

   Изучите `State.Error`, удалите контейнер.

3. «Почините» первый запуск — добейтесь кода возврата `0` и понятного сообщения (например, создайте конфиг-файл и проверьте его наличие в скрипте запуска).

4. Оформите `troubleshooting-report.txt`: почему нельзя было расследовать первый запуск, если бы использовался флаг `--rm`; какие поля `docker inspect` и `docker logs` помогли; найдите разницу между «контейнер не создался» и «создался, но завершился с ненулевым кодом».

**Критерии приёмки:**

- в отчёте зафиксирован `exit=42` и текст ошибки из логов;
- объяснена разница между ошибкой запуска (не найден entrypoint) и ошибкой внутри контейнера;
- все временные контейнеры `broken-*` удалены.
---

Файл с решением: [solution.md](solution.md).
