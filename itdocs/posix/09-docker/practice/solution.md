# Решение уровня 2. Практика 09. Docker

Команды выполняются в терминале хоста в каталоге
`~/posix-docker-practice` (скрипт практики создаёт его и открывает там
оболочку).

## Задача 2.1. Свой образ: `Dockerfile`, слои, `save`/`load`

```bash
cd ~/posix-docker-practice
mkdir -p context
cat > context/Dockerfile <<'EOF'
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
EOF

docker build -t my-curl:1.0 context

{
  echo '=== Dockerfile ==='
  cat context/Dockerfile
  echo '=== docker run: CMD по умолчанию ==='
  docker run --rm my-curl:1.0
  echo '=== docker run: проверка пользователя ==='
  docker run --rm my-curl:1.0 id
  echo '=== docker history ==='
  docker history my-curl:1.0
  echo '=== docker inspect: User и Env ==='
  if command -v jq >/dev/null 2>&1; then
    docker inspect my-curl:1.0 | jq '.[0].Config.User, .[0].Config.Env'
  else
    docker inspect my-curl:1.0 | grep -E '"User"|"Env"'
  fi
  echo '=== Слои образа ==='
  docker history --no-trunc --format '{{.CreatedBy}}' my-curl:1.0

  echo '=== save / rm / load ==='
  docker save -o /tmp/my-curl.tar my-curl:1.0
  ls -lh /tmp/my-curl.tar
  docker image rm my-curl:1.0
  docker load -i /tmp/my-curl.tar
  docker run --rm my-curl:1.0
  rm -f /tmp/my-curl.tar

  echo '=== Объяснение: CMD и ENTRYPOINT ==='
  echo 'CMD задаёт команду и аргументы по умолчанию, которые можно заменить аргументами docker run.'
  echo 'Например, docker run my-curl:1.0 id заменил CMD на id и показал пользователя appuser.'
  echo 'ENTRYPOINT задаёт исполняемый файл, который получает аргументы из CMD или docker run;'
  echo 'CMD при наличии ENTRYPOINT становится аргументами по умолчанию.'
  echo 'ENTRYPOINT удобен для «обёртки» CLI, CMD — для переопределяемой команды.'
  echo '=== Образ и контейнер ==='
  echo 'Образ — неизменяемый набор слоёв и метаданных (команда, пользователь, env).'
  echo 'Контейнер — запущенный экземпляр образа с дополнительным изменяемым верхним слоем.'
  echo 'Изменения в контейнере не попадают в образ; несколько контейнеров используют один образ.'
  echo '=== Dockerfile vs commit ==='
  echo 'Dockerfile хранит сборку как код, воспроизводим в любой момент и даёт читаемую историю слоёв.'
  echo 'docker commit фиксирует ручное состояние контейнера: трудно повторить и проверить.'
} > dockerfile-report.txt

cat dockerfile-report.txt
```

## Задача 2.2. Запустить контейнер безопасно: лимиты и ограничения

```bash
cd ~/posix-docker-practice

{
  echo '=== Контейнер с ограничениями ==='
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
      find /sys/fs/cgroup -maxdepth 2 \( -name memory.max -o -name pids.max \) 2>/dev/null
    '

  echo '=== Контейнер без --cap-drop=ALL (но с no-new-privileges) ==='
  docker run --rm --entrypoint bash \
    --read-only --tmpfs /tmp:rw,size=16m \
    --memory=128m --cpus=0.5 --pids-limit=64 \
    --security-opt=no-new-privileges:true \
    posix-lab -c '
      echo "uid=$(id -u) user=$(whoami)"
      touch /rootfs-write 2>&1 || echo "rootfs read-only: OK"
      touch /tmp/tmp-write && echo "/tmp writable: OK"
      ping -c 1 127.0.0.1 2>&1 || echo "ping failed"
      capsh --print 2>/dev/null | head -n 5 || true
    '

  echo '=== Таблица ограничений ==='
  printf '%s\n' \
    '--read-only | запись в корневую ФС | контейнер не может изменить образ и системные файлы' \
    '--tmpfs /tmp:size=16m | временная запись ограниченного размера | нужные временные файлы не засоряют диск' \
    '--memory=128m | лимит памяти cgroup | защита хоста от OOM из-за одного контейнера' \
    '--cpus=0.5 | лимит CPU | контейнер не монополизирует процессор' \
    '--pids-limit=64 | лимит числа процессов/потоков | защита от fork-бомбы' \
    '--cap-drop=ALL | удаление Linux capabilities | даже при ошибке нет лишних привилегий' \
    'no-new-privileges | запрет повышения прав через setuid | нельзя стать root через SUID-бинарник'

  echo '=== Три типичные атаки/ошибки ==='
  echo '1. Запуск от root: компрометация сервиса сразу даёт root в контейнере; USER lab/appuser и'
  echo '   no-new-privileges уменьшают последствия.'
  echo '2. Лишние capabilities (например, NET_RAW, SYS_ADMIN): расширяют поверхность атаки;'
  echo '   --cap-drop=ALL оставляет минимально необходимый набор (при необходимости добавляют точечно).'
  echo '3. Отсутствие лимитов: fork-бомба исчерпывает pids, утечка памяти вызывает OOM хоста,'
  echo '   100% CPU душит соседей; cgroup-лимиты memory/cpus/pids ограничивают ущерб.'
  echo 'Почему ping без NET_RAW не работает: ping открывает raw ICMP-сокет, для которого нужно'
  echo 'capability CAP_NET_RAW; при --cap-drop=ALL она отсутствует, и сокет не создаётся.'
} > security-report.txt

cat security-report.txt
```

## Задача 2.3. Локальный Docker registry: публикация и получение образа

```bash
cd ~/posix-docker-practice

if docker image inspect registry:2 >/dev/null 2>&1 || docker pull registry:2; then
  docker rm -f posix-registry 2>/dev/null || true
  docker run -d --name posix-registry -p 127.0.0.1:5050:5000 registry:2
  sleep 1.5

  {
    echo '=== Контейнер registry ==='
    docker ps --filter name=posix-registry
    echo '=== Публикация образа ==='
    docker tag posix-lab 127.0.0.1:5050/lab/posix-lab:practice
    docker push 127.0.0.1:5050/lab/posix-lab:practice
    echo '=== Каталог репозиториев ==='
    curl -s http://127.0.0.1:5050/v2/_catalog; echo
    echo '=== Теги образа ==='
    curl -s http://127.0.0.1:5050/v2/lab/posix-lab/tags/list; echo

    echo '=== Удаление локального тега и pull из registry ==='
    docker image rm 127.0.0.1:5050/lab/posix-lab:practice
    docker pull 127.0.0.1:5050/lab/posix-lab:practice
    docker run --rm 127.0.0.1:5050/lab/posix-lab:practice \
      bash -c 'echo pulled-from-registry'

    echo '=== Объяснение ==='
    echo 'Registry — сетевой сервис хранения образов: push загружает слои и манифест, pull скачивает их.'
    echo 'docker save/load переносит образ файлом без сервера и без тегов/аутентификации; registry'
    echo 'удобен для совместной работы, версионирования тегов и CI/CD, но требует TLS и аутентификации'
    echo 'в продакшене. Для 127.0.0.1/localhost Docker по умолчанию разрешает HTTP (insecure registry),'
    echo 'потому что трафик не покидает loopback; для внешнего адреса нужен HTTPS.'
  } > registry-report.txt

  docker rm -f posix-registry
  docker image rm 127.0.0.1:5050/lab/posix-lab:practice 2>/dev/null || true
else
  {
    echo 'registry:2 недоступен (нет интернета или образа в кэше).'
    echo 'Выполнен только tar-вариант задачи 2.1: docker save/load my-curl:1.0.'
    echo 'Для локального registry нужен образ registry:2 и доступ к Docker Hub или зеркалу.'
  } > registry-report.txt
fi

cat registry-report.txt
```

## Задача 2.4. Расследование: контейнер завершился с ошибкой

```bash
cd ~/posix-docker-practice
docker rm -f broken-demo broken-cmd 2>/dev/null || true

{
  echo '=== Контейнер с exit 42 ==='
  docker run --name broken-demo --entrypoint bash posix-lab \
    -c 'echo "starting"; echo "fatal: missing config" >&2; exit 42' \
    || echo "docker run вернул ненулевой код (ожидаемо)"
  docker ps -a --filter name=broken-demo
  docker inspect -f 'status={{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' broken-demo
  echo '--- docker logs broken-demo ---'
  docker logs broken-demo 2>&1
  docker rm broken-demo

  echo '=== Контейнер с несуществующим entrypoint ==='
  docker run --name broken-cmd --entrypoint /no/such/binary posix-lab \
    || echo "docker run вернул ненулевой код (ожидаемо)"
  docker ps -a --filter name=broken-cmd
  docker inspect -f 'status={{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' broken-cmd
  docker logs broken-cmd 2>&1 || true
  docker rm broken-cmd

  echo '=== Исправленный запуск с проверкой конфига ==='
  mkdir -p fixed
  printf 'mode=ok\n' > fixed/app.conf
  docker run --rm --name fixed-demo \
    -v "$PWD/fixed:/work:ro" \
    --entrypoint bash posix-lab \
    -c 'if [[ ! -r /work/app.conf ]]; then echo "fatal: missing config" >&2; exit 42; fi; echo "starting with $(cat /work/app.conf)"'
  echo "код исправленного запуска: $?"

  echo '=== Разбор ==='
  echo 'Флаг --rm удаляет контейнер сразу после выхода, поэтому не осталось бы ни docker logs,'
  echo 'ни docker inspect: причину аварии было бы невозможно расследовать. Без --rm контейнер'
  echo 'остаётся в состоянии Exited, и доступны State.ExitCode, State.Status, State.Error и логи.'
  echo 'В broken-demo контейнер создался и запустился, но процесс завершился с кодом 42;'
  echo 'State.Error пуст, а причина видна в stderr (docker logs).'
  echo 'В broken-cmd не удалось запустить исполняемый файл entrypoint: контейнер создан, но'
  echo 'старт не состоялся, State.Status=created/Error содержит OCI runtime error про no such file.'
  echo 'Исправленный вариант проверяет наличие конфига, печатает понятное сообщение и возвращает 0.'
} > troubleshooting-report.txt

cat troubleshooting-report.txt
```
