# Теория 09. Docker и контейнеризация

**Модуль:** [Docker](../../plan.md#модуль-9-docker)
**Практика:** [Практика 09. Docker](../practice/practice.md)

Docker — не «лёгкая виртуальная машина» и не «магическая песочница». Это набор технологий ядра Linux (namespaces, cgroups, capabilities, файловые системы с overlay) и удобный инструмент для сборки, доставки и запуска изолированных окружений. В этом модуле разберём, что именно виртуализирует Docker, чем образ отличается от контейнера, как работать с CLI, писать Dockerfile, переносить образы через tar и registry, настраивать клиент/демон и защищать контейнеры от типичных атак.

---

## 1. Что такое контейнеризация

### Виртуализация vs контейнеризация

**Виртуальная машина (VM)** запускает полноценную гостевую ОС под управлением гипервизора (KVM, VMware, VirtualBox, Hyper-V). У VM свой ядро, драйверы, загрузчик, виртуальные диски и сетевая карта. Плюсы: сильная изоляция (граница — гипервизор и железо), можно запускать другую ОС. Минусы: накладные расходы на второе ядро, долгий запуск, больше памяти/диска.

**Контейнер** — это обычный процесс (или группа процессов) на хосте, но помещённый в изолированные пространства имён и ограниченный cgroups. Ядро у контейнера общее с хостом. Плюсы: быстрый запуск (секунды/миллисекунды), меньшие накладные расходы, плотная упаковка, воспроизводимость. Минусы: изоляция слабее (общее ядро — уязвимость ядра может затронуть все контейнеры), нельзя запустить другое ядро/ОС, Windows-контейнеры требуют Windows-хоста (или специальной ВМ).

Docker — не единственная реализация контейнеров: есть Podman (daemonless, rootless по умолчанию), containerd/CRI-O (рантаймы), LXC/LXD (системные контейнеры), systemd-nspawn, rkt (исторически). Docker состоит из клиента (`docker`), демона (`dockerd`), containerd и runc (низкоуровневый рантайм, создающий namespaces/cgroups).

### Namespaces: что изолируется

**Namespaces** (пространства имён) — механизм ядра, который даёт процессам собственное представление глобальных ресурсов. Основные:

| Namespace | Что изолирует | Что видит контейнер |
| --- | --- | --- |
| PID | номера процессов | свои PID начиная с 1; не видит процессы хоста |
| NET | сетевые интерфейсы, порты, маршруты, iptables | свой loopback, eth0, таблицу маршрутов, порты |
| MNT | точки монтирования, корень ФС | свою файловую систему (образ + слой) |
| UTS | hostname/domainname | своё имя хоста |
| IPC | SysV IPC, POSIX message queues | свои очереди/сегменты (в tmpfs) |
| USER | UID/GID и capabilities | может быть root внутри, но непривилегированный снаружи (user namespace) |
| TIME | системные часы (новое) | опционально смещённое время |
| CGROUP | видимость cgroup-иерархии | своё представление |

Посмотреть namespaces процесса:

```bash
ls -l /proc/self/ns
# pid -> pid:[4026531836], net -> net:[...], mnt -> ..., uts -> ..., ipc -> ..., user -> ...
```

Пример вывода в контейнере:

```text
$ ls -l /proc/self/ns
total 0
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 cgroup -> cgroup:[4026533668]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 ipc -> ipc:[4026533666]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 mnt -> mnt:[4026533664]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 net -> net:[4026534406]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 pid -> pid:[4026533667]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 user -> user:[4026531837]
lrwxrwxrwx 1 lab lab 0 Dec 19 18:05 uts -> uts:[4026533668]
```

**Как читать вывод.** Каждый симлинк в `/proc/<pid>/ns` — пространство имён, в котором находится процесс; число в квадратных скобках — inode этого namespace. Если у двух процессов одинаковый inode для `pid`/`net`/`mnt`, они видят одно и то же пространство имён; у процессов в разных контейнерах inode различаются. В контейнере видны собственные `pid`, `net`, `mnt`, `uts`, `ipc`, `cgroup`, а `user` может совпадать с хостом, если не включён userns-remap. Значения inode у вас будут другими. Сравнить пространства имён двух процессов можно `ls -l /proc/<pid1>/ns /proc/<pid2>/ns` или `readlink`.

На Linux-хосте можно поиграться с `unshare` (утилита из `util-linux`):

```bash
unshare --user --map-root-user --pid --fork sh -c 'echo "inside: pid=$$"; ps -ef'
unshare --uts --fork hostname
```

`unshare --user --map-root-user` создаёт новое user namespace, где вы root, но с ограниченными правами снаружи. `--pid --fork` создаёт новое PID-пространство (первый процесс получает PID 1). `--mount`/`--net` изолируют ФС/сеть. Это «кирпичики», из которых Docker собирает контейнер.

### Cgroups: что ограничивается

**Control groups (cgroups)** управляют потреблением ресурсов и учитывают их. В cgroup v2 (современный Linux) интерфейс — файловая система `/sys/fs/cgroup`. Docker создаёт для контейнера cgroup (обычно `/sys/fs/cgroup/system.slice/docker-<id>.scope` на хосте или отдельную внутри контейнера).

Основные контроллеры:

- `memory.max`, `memory.current`, `memory.events` (OOM), `memory.swap.max`;
- `cpu.max` (квота/период), `cpu.weight`, `cpu.stat` (throttling);
- `pids.max`, `pids.current` (число процессов/потоков);
- `io.max`, `io.stat` (диск);
- `cpuset.cpus`, `cpuset.mems`.

```bash
# на хосте или внутри контейнера (путь может отличаться)
cat /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/cpu.max
cat /sys/fs/cgroup/pids.max
cat /sys/fs/cgroup/pids.current
cat /proc/self/cgroup
```

Пример вывода с ограничениями памяти, CPU и числа процессов:

```text
$ cat /sys/fs/cgroup/memory.max
134217728
$ cat /sys/fs/cgroup/memory.current
5332992
$ cat /sys/fs/cgroup/cpu.max
50000 100000
$ cat /sys/fs/cgroup/pids.max
64
$ cat /sys/fs/cgroup/pids.current
4
$ cat /sys/fs/cgroup/memory.events
low 0
high 0
max 0
oom 0
oom_kill 0
oom_group_kill 0
sock_throttled 0
$ cat /proc/self/cgroup
0::/
```

**Как читать вывод.**

- `memory.max = 134217728` — лимит 128 МиБ (128 × 1024 × 1024 байт), заданный `--memory=128m`; `memory.current` — текущее потребление в байтах (здесь ~5 МиБ). Если бы лимит не задавали, в `memory.max` было бы `max`.
- `cpu.max = 50000 100000` — квота 50 000 мкс на период 100 000 мкс, то есть 0.5 CPU (флаг `--cpus=0.5`). `max 100000` означало бы отсутствие ограничения.
- `pids.max = 64` — максимум 64 процесса/потока (`--pids-limit=64`), `pids.current = 4` — сколько сейчас. `memory.events` содержит счётчики событий: `oom 0`, `oom_kill 0` означают, что OOM-убийств не было; рост `max`/`oom_kill` сигнализирует о нехватке памяти.
- `/proc/self/cgroup` в контейнере с cgroup namespace показывает `0::/` — корень своей cgroup; на хосте путь был бы вида `/system.slice/docker-<id>.scope`. Значения у вас будут зависеть от флагов запуска и нагрузки.

В Docker лимиты задаются флагами:

```bash
docker run --memory=128m --cpus=0.5 --pids-limit=64 --memory-swap=256m ...
```

Без ограничений контейнер может занять всю память/CPU хоста и повлиять на другие процессы (особенно опасно на общем хосте). Внутри контейнера `free -h` без лимита может показывать память хоста; ориентируйтесь на `/sys/fs/cgroup/memory.max`.

### Capabilities, seccomp, AppArmor/SELinux

Кроме namespaces/cgroups, Docker ограничивает привилегии:

- **capabilities** — по умолчанию контейнер получает подмножество capabilities (не все root-возможности); `--cap-drop=ALL` убирает всё, `--cap-add=...` добавляет точечно. `--privileged` даёт почти всё — опасно;
- **seccomp** — фильтр системных вызовов (по умолчанию Docker применяет профиль, блокирующий часть опасных вызовов); можно задать свой;
- **AppArmor** (Ubuntu/Debian) или **SELinux** (RHEL/Fedora) — мандатный контроль доступа; Docker интегрируется с ними;
- **user namespace / rootless** — root внутри контейнера может быть непривилегированным пользователем на хосте; уменьшает последствия побега;
- **no-new-privileges** — запрещает SUID/файловым capabilities повышать права при `exec`; полезно почти всегда.

Важно: root в контейнере — это не «root хоста» автоматически, но:
- при `--privileged`, `--pid=host`, `--net=host`, пробросе `/var/run/docker.sock` или опасных capabilities контейнер может получить контроль над хостом;
- уязвимость ядра может позволить побег из контейнера;
- монтирование каталогов хоста на запись (например, `-v /:/host`) даёт доступ к файлам хоста.

---

## 2. Образ и контейнер

### Образ (image)

**Образ** — неизменяемый шаблон: файловая система (набор слоёв) + метаданные (переменные окружения, команда запуска, пользователь, порты, working dir, healthcheck). Образ состоит из **слоёв** (layers), каждый из которых — набор изменений файлов.

- Слои адресуются по digest (SHA-256) содержимого; одинаковые слои переиспользуются между образами и не скачиваются повторно.
- Тег (`posix-lab`, `myapp:1.0`) — удобное имя, указывающее на конкретный digest; тег можно переприсвоить. Для воспроизводимости пиньте digest (`image@sha256:...`).
- Образы хранятся в **registry** (Docker Hub, GitHub Container Registry, GitLab Registry, локальный `registry:2`, Harbor и т.д.) или в локальном хранилище Docker (`/var/lib/docker`).
- Слои образа только для чтения (read-only).

### Контейнер (container)

**Контейнер** — запущенный экземпляр образа:

```text
контейнер = образ (read-only слои) + записываемый верхний слой (copy-on-write) + метаданные/состояние + процесс(ы)
```

При изменении файла в контейнере overlay-ФС копирует файл из нижнего слоя в верхний и меняет копию (copy-on-write). Исходный образ не меняется. Удаление файла создаёт whiteout-запись в верхнем слое. Верхний слой живёт, пока существует контейнер; после `docker rm` он удаляется (если не был сохранён через `commit` или данные не в volume).

```bash
docker images                      # локальные образы
docker ps                          # запущенные контейнеры
docker ps -a                       # все контейнеры, включая остановленные
docker inspect posix-lab | jq '.[0] | {Id, RepoTags, Config}'
docker history posix-lab           # слои/инструкции образа
docker diff <container>            # изменения верхнего слоя относительно образа
docker system df                   # использование диска (образы, контейнеры, volumes, кэш)
```

Пример вывода на хосте:

```text
$ docker images
REPOSITORY               TAG        IMAGE ID       CREATED        SIZE
posix-lab-practice-09    latest     95448db644e7   3 hours ago    1.16GB
posix-lab-practice-08    latest     3f0b5edaac59   3 hours ago    1.16GB
$ docker ps -a
CONTAINER ID   IMAGE                 COMMAND                  CREATED       STATUS                     NAMES
7714c615862d   b12577689f41         "/bin/sh -c ..."         4 hours ago   Exited (100) 4 hours ago   sad_bhabha
$ docker system df
TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          49        1         5.135GB   -1.224e+10B (-238%)
Containers      1         0         28.67kB   28.67kB (100%)
Local Volumes   0         0         0B        0B
Build Cache     0         0         0B        0B
```

**Как читать вывод.**

- `docker images` перечисляет локальные образы: `REPOSITORY:TAG` — имя и тег, `IMAGE ID` — первые 12 hex-символов SHA-256, `CREATED` — когда собран/загружен, `SIZE` — размер с учётом общих слоёв (для нескольких образов сумма может превышать реальное место). `latest` — просто тег по умолчанию, а не «самая новая версия».
- `docker ps -a` показывает все контейнеры, включая остановленные: `CONTAINER ID`, `IMAGE`, `COMMAND` (обрезанная команда), `CREATED`, `STATUS` (`Exited (100)` — код выхода 100) и `NAMES`. Без `-a` видны только запущенные (`Up ...`). Имена и ID у вас будут другими.
- `docker system df` показывает занятое место по категориям: `Images` — образы (общий размер с учётом разделяемых слоёв, поэтому `RECLAIMABLE` может выглядеть странно/отрицательно), `Containers` — верхние слои и логи, `Local Volumes`, `Build Cache`. `ACTIVE` — сколько объектов используется. `docker system prune` удалит неиспользуемые, но осторожно: это затронет остановленные контейнеры и образы.

### `docker commit` vs Dockerfile

`docker commit <container> <image:tag>` сохраняет верхний слой контейнера как новый слой образа. Это может пригодиться для отладки/эксперимента, но плохо для продакшена:

- нет воспроизводимости: что именно было сделано в контейнере, не видно (история команд, ручные правки);
- образ «загрязняется» временными файлами/секретами;
- сложно обновлять и ревьюить изменения;
- нет декларативного описания (зависимости, пользователи, entrypoint).

**Dockerfile** описывает сборку декларативно: каждую инструкцию можно проверить, воспроизвести, закешировать и отревьюить. Поэтому в реальных проектах используют Dockerfile (или аналоги: Buildpacks, Nix, Kaniko и т.п.).

---

## 3. CLI Docker: запуск и управление

### Основные команды

```bash
docker --version
docker info                         # состояние демона, storage driver, cgroup, registry и т.д.
docker context ls                   # контексты (локальный/удалённый демон)
docker images
docker ps -a
docker pull debian:bookworm-slim
docker run --rm -it debian:bookworm-slim bash   # интерактивно, удалить после выхода
docker run -d --name myctr nginx:alpine         # в фоне
docker exec -it myctr sh                        # выполнить команду в работающем контейнере
docker logs -f myctr                            # смотреть логи (stdout/stderr)
docker top myctr                                # процессы контейнера
docker inspect myctr                            # JSON-метаданные/состояние
docker stats                                    # live-статистика CPU/память/сеть
docker stop myctr                               # SIGTERM, затем SIGKILL по тайм-ауту
docker start myctr
docker restart myctr
docker rm myctr                                 # удалить остановленный
docker rm -f myctr                              # остановить и удалить
docker rmi image:tag                            # удалить образ (если не занят контейнерами)
docker system prune                             # очистить неиспользуемое (осторожно!)
```

### `docker run`: важные флаги

```bash
docker run --rm -it \
  --name demo \
  --cap-add=SYS_PTRACE \
  --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
  -p 127.0.0.1:2222:22 \
  -p 127.0.0.1:2121:21 \
  -p 127.0.0.1:21000-21010:21000-21010 \
  -v "$(pwd):/lab" \
  -w /lab \
  -e APP_ENV=prod \
  posix-lab bash
```

- `--rm` — удалить контейнер после выхода (удобно для разовых запусков; для расследования падений не используйте, иначе исчезнут логи/состояние);
- `-i` — оставить stdin открытым; `-t` — выделить псевдотерминал; вместе `-it` для интерактивной работы;
- `-d` — detached (в фоне);
- `--name` — имя контейнера (иначе случайное);
- `-p host_ip:host_port:container_port[/proto]` — публикация порта; `-p 8080:80` слушает на всех интерфейсах хоста (0.0.0.0), `-p 127.0.0.1:8080:80` — только loopback (безопаснее для локальных сервисов); диапазон портов `-p 127.0.0.1:21000-21010:21000-21010`;
- `-v host_path:container_path[:opts]` — bind mount; `-v volume_name:/path` — именованный volume; `--mount` — более явная форма; `:ro` — только чтение; `:z`/`:Z` для SELinux;
- `-w` — рабочий каталог;
- `-e`/`--env`, `--env-file` — переменные окружения;
- `--network` — сеть (bridge по умолчанию, host, none, пользовательская);
- `--entrypoint` — переопределить ENTRYPOINT образа;
- `--user` — UID/GID/имя пользователя;
- `--restart=no|on-failure|always|unless-stopped`;
- `--memory`, `--cpus`, `--pids-limit` — лимиты;
- `--read-only`, `--tmpfs /tmp:rw,size=16m` — корень только для чтения + tmpfs для временных файлов;
- `--cap-drop=ALL`, `--cap-add=...`, `--security-opt=no-new-privileges:true` — безопасность;
- `--sysctl` — параметры ядра в пределах namespaces (например, `net.ipv4.ip_unprivileged_port_start=1024` для учебного стенда);
- `--log-opt max-size=10m --log-opt max-file=3` — ротация логов Docker (для json-file).

### Образ, команда и entrypoint

В образе есть `ENTRYPOINT` (исполняемый файл/скрипт) и `CMD` (аргументы по умолчанию). При запуске:

- `docker run image` → запускается `ENTRYPOINT` + `CMD`;
- `docker run image arg1 arg2` → аргументы заменяют `CMD`, но не `ENTRYPOINT`;
- `docker run --entrypoint /bin/bash image` → заменить entrypoint (CMD при этом может сброситься/стать аргументами).

Понимание этого важно для отладки: если контейнер сразу завершается или не принимает ваши аргументы, проверьте `docker inspect -f '{{.Config.Entrypoint}} {{.Config.Cmd}}' image`. В учебном образе `posix-lab` entrypoint — `/usr/local/bin/posix-lab-entrypoint`, который запускает sshd/vsftpd; для запуска своей команды в практике 9 используется `--entrypoint bash`.

### Логи и код выхода

Процессы контейнера пишут в stdout/stderr. Docker сохраняет этот поток через **log driver** (по умолчанию `json-file`, файлы в `/var/lib/docker/containers/<id>/<id>-json.log`). `docker logs` читает драйвер.

```bash
docker logs myctr
docker logs --tail 50 -f myctr
docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' myctr
```

Пример вывода:

```text
$ docker run --name demo --entrypoint sh posix-lab -c 'echo hello-from-container; echo error-line >&2; exit 3'
hello-from-container
error-line
$ echo $?
3
$ docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}} error={{.State.Error}}' demo
exited exit=3 error=
$ docker logs demo
error-line
hello-from-container
$ docker rm demo
demo
```

**Как читать вывод.**

- `docker run` возвращает код выхода процесса контейнера (`3` здесь), а не только код самой команды `docker`. Строки `hello-from-container` и `error-line` попали в stdout/stderr и были сохранены log driver'ом.
- `docker inspect` показывает состояние: `exited` — контейнер остановлен, `exit=3` — код выхода, `error=` — пусто, потому что ошибки запуска не было. При `Exited (127)` смотрите `Config.Entrypoint`/`Cmd`; при `OOMKilled` — `State.OOMKilled` и `memory.events`. Без `--rm` контейнер `demo` остаётся доступен для `docker logs`/`inspect`, пока его не удалить `docker rm`.
- `docker logs` печатает stdout и stderr контейнера (здесь порядок строк может перемешаться, так как потоки буферизуются отдельно). Флаги `--tail 50` и `-f` ограничивают число строк/следят в реальном времени; `--timestamps` добавит время. Если контейнер запускался с `--rm`, после выхода его логи и состояние исчезнут.

Состояния контейнера: `created`, `running`, `paused`, `restarting`, `exited`, `dead`. Код выхода:

- `0` — успешное завершение;
- `1..125` — ошибка приложения/команды;
- `126` — команда найдена, но не исполняется (права/формат);
- `127` — команда не найдена (часто неверный `ENTRYPOINT`/`CMD` или отсутствует shell);
- `128+N` — убит сигналом N (`137` = SIGKILL, `143` = SIGTERM);
- `125` — ошибка самого Docker (не удалось запустить контейнер);
- `OOMKilled`/код `137` при превышении `--memory` — процесс убит OOM-killer'ом.

Если контейнер сразу завершился, `--rm` удаляет его вместе с логами/состоянием — для расследования запускайте без `--rm`, затем смотрите `docker ps -a`, `docker inspect`, `docker logs`.

### Тома и данные

- **Bind mount** (`-v /host/path:/container/path`) — каталог хоста монтируется в контейнер; удобно для разработки/учебного `/lab`, но зависит от хоста и прав, а запись может менять файлы хоста.
- **Volume** (`-v myvol:/data` или `docker volume create`) — управляется Docker, хранится в `/var/lib/docker/volumes`, переживает удаление контейнера; предпочтительно для данных БД/состояния.
- **tmpfs** (`--tmpfs /tmp:rw,size=16m`) — в памяти, исчезает при остановке; хорошо для временных файлов и `--read-only`.

При удалении контейнера без `--rm` его верхний слой и анонимные volumes могут остаться (мусор); `docker system df` и `docker volume ls` помогают чистить.

---

## 4. Сборка образов: Dockerfile

### Основные инструкции

```dockerfile
# syntax=docker/dockerfile:1
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    APP_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --system --create-home --shell /usr/sbin/nologin appuser
WORKDIR /app
COPY --chown=appuser:appuser app/ /app/
USER appuser

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["/app/server"]
CMD ["--config", "/app/config.yml"]
```

Разбор:

- **`FROM`** — базовый образ; может быть несколько стадий (multi-stage). Лучше фиксировать версию/тег или digest, использовать slim/alpine (но учитывать отличия libc/пакетов);
- **`ENV`** — переменные окружения, сохраняются в образе; не храните в них секреты (они видны в `docker inspect`/`history`);
- **`ARG`** — переменные времени сборки (`--build-arg`); тоже видны в истории/метаданных, не для секретов;
- **`RUN`** — выполнить команду в новом временном слое (при сборке). Объединяйте команды через `&&` и очищайте кэши в том же `RUN`, иначе мусор останется в слое;
- **`COPY`** — копировать файлы из контекста сборки (лучше, чем `ADD`); `--chown` задаёт владельца;
- **`ADD`** — как `COPY`, но также умеет распаковывать локальные tar и скачивать URL (скачивание по URL не рекомендуется: нет проверки целостности/кэша; лучше `COPY` + `RUN curl` с проверкой);
- **`WORKDIR`** — рабочий каталог (создаётся при необходимости);
- **`USER`** — от какого пользователя запускать контейнер (важно для безопасности);
- **`EXPOSE`** — документация порта (не публикует его; нужен `-p`);
- **`CMD`** — команда/аргументы по умолчанию; **`ENTRYPOINT`** — основной исполняемый файл; вместе образуют запуск. Exec-форма (`["..."]`) предпочтительнее shell-формы (`CMD cmd`) — сигналы доходят до процесса без shell;
- **`HEALTHCHECK`** — как проверить, что контейнер жив/готов; Docker хранит статус `healthy/unhealthy`;
- **`SHELL`**, **`STOPSIGNAL`**, **`ONBUILD`** — реже используемые;
- **`.dockerignore`** — исключает файлы из контекста сборки (`.git`, `node_modules`, секреты, большие файлы), ускоряет сборку и не даёт случайно скопировать лишнее.

### Кэш слоёв и порядок инструкций

Docker кэширует слои: если инструкция и входные данные (файлы для `COPY`/`ADD`, команда `RUN`) не изменились, используется кэш. Поэтому:

- сначала копируйте файлы зависимостей (`package.json`/`requirements.txt`/`go.mod`) и устанавливайте зависимости;
- затем копируйте исходный код — так изменения кода не инвалидируют слой с зависимостями;
- объединяйте `apt-get update` и `apt-get install` в один `RUN`;
- используйте `.dockerignore`, чтобы изменения ненужных файлов не ломали кэш.

### Multi-stage build

Позволяет собрать приложение с компилятором/зависимостями в одной стадии и скопировать только артефакт в финальный маленький образ:

```dockerfile
FROM golang:1.22 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /out/app ./cmd/app

FROM gcr.io/distroless/static-debian12
COPY --from=build /out/app /app
USER 65532:65532
ENTRYPOINT ["/app"]
```

Плюсы: меньше размер, меньше уязвимостей (нет компилятора/менеджера пакетов), чище образ. Аналогично для Java/Node/Python.

### Сборка и теги

```bash
docker build -t myapp:1.0 -f Dockerfile .
docker build --build-arg APP_ENV=prod -t myapp:1.0 .
docker tag myapp:1.0 registry.example.com/team/myapp:1.0
docker push registry.example.com/team/myapp:1.0
docker pull registry.example.com/team/myapp:1.0
```

`docker buildx build --platform linux/amd64,linux/arm64 ...` собирает мультиархитектурные образы. Для CI полезны `--no-cache`, `--pull`, вывод в registry/tar (`--output type=local`/`type=registry`), BuildKit (`docker buildx`).

---

## 5. Обмен образами: tar и registry

### `docker save` / `docker load`

```bash
docker save -o /tmp/myapp.tar myapp:1.0
docker load -i /tmp/myapp.tar
```

Пример вывода:

```text
$ docker save -o /tmp/myapp.tar myapp:1.0
$ ls -lh /tmp/myapp.tar
-rw------- 1 user user 48M Dec 19 12:00 /tmp/myapp.tar
$ tar -tf /tmp/myapp.tar | head -n 5
manifest.json
repositories
3a2f4c9d8e1b.json
7b6a5f4e3d2c/layer.tar
7b6a5f4e3d2c/VERSION
$ docker load -i /tmp/myapp.tar
Loaded image: myapp:1.0
```

**Как читать вывод.** `docker save -o` создаёт tar-архив указанного образа; `ls -lh` показывает его размер (48M — пример, зависит от образа). Внутри — `manifest.json`, `repositories`, конфиг и каталоги слоёв (`layer.tar`), как разбиралось в модуле 8. `docker load -i` регистрирует образ и печатает `Loaded image: <тег>`; после этого образ появляется в `docker images`. При загрузке архива с тем же тегом старый образ может стать `<none>` (dangling) — его удаляют `docker image prune`. В новых версиях Docker возможен OCI-layout вместо `manifest.json`; проверяйте `tar -tf`.

`save` создаёт tar с образами (слои, конфиги, manifest), `load` загружает их в локальный Docker. Удобно для офлайн-переноса, резервных копий, но:

- tar может быть большим;
- нет версионирования/тегов в registry, нужно передавать файл вручную;
- нет аутентификации/контроля доступа, кроме прав на файл;
- удобно для одного образа/небольшого набора.

Структуру архива разбирали в модуле 8 (задача 2.3): `manifest.json`/OCI layout, blobs/слои.

### Registry

**Registry** — сервер для хранения и раздачи образов по HTTP API. Docker Hub, GitHub/GitLab Container Registry, AWS ECR, Google Artifact Registry, Harbor, локальный `registry:2`.

```bash
docker run -d --name registry -p 127.0.0.1:5050:5000 registry:2
docker tag posix-lab 127.0.0.1:5050/lab/posix-lab:practice
docker push 127.0.0.1:5050/lab/posix-lab:practice
curl -s http://127.0.0.1:5050/v2/_catalog
curl -s http://127.0.0.1:5050/v2/lab/posix-lab/tags/list
docker pull 127.0.0.1:5050/lab/posix-lab:practice
```

Пример вывода:

```text
$ curl -s http://127.0.0.1:5050/v2/_catalog
{"repositories":["lab/posix-lab"]}
$ curl -s http://127.0.0.1:5050/v2/lab/posix-lab/tags/list
{"name":"lab/posix-lab","tags":["practice"]}
$ docker pull 127.0.0.1:5050/lab/posix-lab:practice
Using default tag: latest
practice: Pulling from lab/posix-lab
Digest: sha256:...
Status: Downloaded newer image for 127.0.0.1:5050/lab/posix-lab:practice
```

**Как читать вывод.**

- Registry API v2 отвечает JSON: `_catalog` перечисляет репозитории (`lab/posix-lab`), `tags/list` — теги (`practice`). Если репозиториев нет, будет `{"repositories":[]}`; для приватного registry без авторизации — `401 Unauthorized`.
- `docker pull` печатает прогресс слоёв и итог `Status: Downloaded newer image...` (или `Image is up to date`); digest — SHA-256 манифеста, его полезно фиксировать для воспроизводимости. В сообщении `Using default tag: latest` не путайтесь: тег `practice` указан явно, а строка про default — общее уведомление Docker при отсутствии тега (в разных версиях вывод отличается).
- Имя `127.0.0.1:5050/...` содержит адрес registry; Docker считает loopback небезопасным и разрешает HTTP. Для удалённого registry без TLS будет ошибка `http: server gave HTTP response to HTTPS client`, пока он не добавлен в `insecure-registries` (в тестовой среде) или не настроен TLS.

Особенности:

- имя образа включает registry host, если это не Docker Hub (`127.0.0.1:5050/lab/posix-lab:practice`);
- `127.0.0.1`/`localhost` Docker по умолчанию считает небезопасным (insecure) registry и разрешает HTTP без TLS — удобно для локальных тестов; в продакшене нужен HTTPS и аутентификация (Basic/token, RBAC), иначе любой сможет читать/подменять образы;
- registry хранит блобы по digest и манифесты; `push` загружает только отсутствующие слои;
- очистка/сборка мусора в registry (`registry garbage-collect`) и политики хранения — отдельная эксплуатационная задача;
- для приватных registry настраивают `docker login`, credentials store, TLS-сертификаты.

### Клиент и демон Docker

- **`docker` CLI** общается с демоном по Unix-сокету `/var/run/docker.sock` (или TCP/TLS, SSH-контекст). Доступ к сокету = фактически root на хосте (через сокет можно запустить привилегированный контейнер с монтированием `/`). Не давайте обычным пользователям доступ к `docker.sock` без понимания рисков (лучше rootless Docker/Podman или ограниченный API-прокси).
- **Конфигурация демона:** `/etc/docker/daemon.json` (data-root, storage-driver, log-driver/opts, registry-mirrors, insecure-registries, live-restore, userns-remap, default-ulimits, bip и т.д.). После изменения — перезапуск `dockerd` (systemd: `systemctl restart docker`).
- **Контексты:** `docker context create remote --docker host=ssh://user@server`, `docker context use remote` — переключение между локальным/удалённым демоном; `DOCKER_HOST`/`DOCKER_CONTEXT`.
- **Переменные окружения CLI:** `DOCKER_HOST`, `DOCKER_CONFIG` (каталог с `config.json`/credentials), `DOCKER_BUILDKIT`.
- **Rootless Docker** — демон и контейнеры запускаются от обычного пользователя с user namespaces; безопаснее для разработчиков, но есть ограничения (cgroup v2, порты <1024, некоторые функции).
- **Драйверы логирования:** `json-file` (по умолчанию), `journald`, `syslog`, `local`, `none`, плагины. Настраивайте ротацию (`max-size`, `max-file`) для `json-file`, иначе логи могут занять весь диск.
- **Хранилище:** `overlay2` (современный Linux), `btrfs`, `zfs`; `docker info` показывает storage driver и cgroup version.

---

## 6. Безопасность контейнеров и типичные атаки

### Основные угрозы

1. **Запуск от root и лишние capabilities.** Если приложение скомпрометировано, атакующий получает root в контейнере и может попытаться выйти на хост. Решение: `USER appuser` в Dockerfile/`--user`, `--cap-drop=ALL`, добавлять только нужные capabilities, `--security-opt=no-new-privileges:true`.
2. **`--privileged`.** Даёт почти все capabilities, доступ к устройствам, отключает часть защиты. Нужен крайне редко; для отладки/спецзадач лучше точечные `--cap-add`/`--device`.
3. **Монтирование хостовых путей и docker.sock.** `-v /:/host` или `-v /var/run/docker.sock:/var/run/docker.sock` дают контроль над хостом/другими контейнерами. Монтируйте только необходимые каталоги, по возможности `:ro`.
4. **Секреты в образе/Dockerfile/ARG/ENV.** Видны в `docker history`, `docker inspect`, слоях. Используйте secrets (BuildKit secrets, Docker Swarm secrets, внешние secret-хранилища) или монтирование секрета во время запуска; не коммитьте `.env`/ключи.
5. **Уязвимый базовый образ/зависимости.** Обновляйте базовые образы, пиньте digest, сканируйте (`trivy`, `grype`, `docker scout`), минимизируйте пакеты.
6. **Нет лимитов ресурсов.** Контейнер может съесть память/CPU/диск/процессы и уронить хост или соседей. Задавайте `--memory`, `--cpus`, `--pids-limit`, ротацию логов, размер tmpfs, `--storage-opt size` (если поддерживается).
7. **Изменяемая ФС и запись в корень.** `--read-only` + tmpfs для `/tmp`/кэшей + volumes для данных уменьшает поверхность атаки и повышает предсказуемость.
8. **Открытые порты на 0.0.0.0 и небезопасные сети.** Публикуйте на `127.0.0.1` только там, где это нужно; используйте пользовательские сети/сегментацию, не смешивайте доверенные и недоверенные сервисы; включайте firewall.
9. **Побег из контейнера через уязвимости ядра/небезопасные настройки.** Обновляйте ядро/рантайм, не давайте лишних capabilities/устройств, используйте user namespaces/rootless, seccomp/AppArmor/SELinux.
10. **Логи/артефакты с секретами.** Не логируйте токены/пароли; чистите временные файлы; не сохраняйте `.git`/`.env` в контексте (`.dockerignore`).

### Практический чек-лист безопасного запуска

```bash
docker run --rm --entrypoint bash \
  --read-only --tmpfs /tmp:rw,size=16m \
  --memory=128m --cpus=0.5 --pids-limit=64 \
  --cap-drop=ALL --security-opt=no-new-privileges:true \
  --user 1000:1000 \
  posix-lab -c 'id; touch /rootfs 2>&1 || true; touch /tmp/ok'
```

Пример вывода:

```text
$ docker run --rm --entrypoint bash --read-only --tmpfs /tmp:rw,size=16m \
    --memory=128m --cpus=0.5 --pids-limit=64 --cap-drop=ALL \
    --security-opt=no-new-privileges:true --user 1000:1000 \
    posix-lab -c 'id; touch /rootfs 2>&1 || true; touch /tmp/ok && echo tmp-ok; cat /sys/fs/cgroup/memory.max'
uid=1000(lab) gid=1000(lab) groups=1000(lab)
touch: cannot touch '/rootfs': Read-only file system
tmp-ok
134217728
```

**Как читать вывод.**

- `id` показывает `uid=1000(lab)`, а не root: сработал `--user 1000:1000`. Даже если внутри образа есть root, процесс запущен от `lab`.
- `touch /rootfs` вернул `Read-only file system`: корневая ФС смонтирована только для чтения (`--read-only`), запись в `/` запрещена. `touch /tmp/ok` прошёл (`tmp-ok`), потому что `/tmp` — tmpfs (`--tmpfs /tmp:rw,size=16m`), доступный на запись и ограниченный 16 МиБ.
- `memory.max = 134217728` подтверждает лимит 128 МиБ; аналогично проверяются `pids.max=64`, `cpu.max=50000 100000`. `--cap-drop=ALL` убирает capabilities (например, `ping` без `CAP_NET_RAW` не сможет создавать ICMP-сокеты), `no-new-privileges` не даст SUID-бинарнику повысить права. Если приложение не стартует, добавляйте только необходимые capabilities (`--cap-add=...`) и проверяйте `docker logs`/`inspect`.

Проверьте:

- процесс не root (или root только внутри user namespace);
- запись в `/` запрещена, `/tmp` разрешён и ограничен;
- `ping` без `CAP_NET_RAW` не работает (если не добавлен явно);
- `memory.max`/`pids.max` соответствуют лимитам;
- порты опубликованы минимально (`127.0.0.1` где возможно);
- секреты не видны в `docker inspect`/`history`;
- логи имеют ротацию.

Важно: `--cap-drop=ALL` может сломать приложение, которому нужны, например, `CHOWN` при старте или `NET_BIND_SERVICE` для порта 80. Добавляйте только необходимое (`--cap-add=NET_BIND_SERVICE`) и фиксируйте это в документации/конфигурации.

---

## 7. Docker и Kubernetes: в чём разница

**Docker** — инструмент для сборки образов и запуска отдельных контейнеров на одном хосте (Docker Engine, Docker Compose для нескольких контейнеров на одном хосте). Он решает задачи упаковки, локальной разработки, простого деплоя.

**Kubernetes (K8s)** — оркестратор контейнеров для кластера машин. Он управляет:

- развёртыванием и масштабированием (Deployments, ReplicaSets);
- сетью и сервисами (Pods, Services, Ingress);
- конфигурацией и секретами (ConfigMap, Secret);
- stateful-нагрузками (StatefulSet, PersistentVolume);
- самовосстановлением, rolling update, планированием на узлы;
- желаемым состоянием (controllers сверяют фактическое состояние с декларативным).

Kubernetes не обязательно использует Docker как рантайм: современный K8s работает через CRI (containerd, CRI-O); Docker-образы совместимы со спецификацией OCI и запускаются в K8s. Docker Compose — не K8s, но есть Kompose/миграции. Для одного хоста/небольшого проекта K8s часто избыточен; для больших распределённых систем — стандарт де-факто.

---

## 8. Диагностика проблем Docker

| Симптом | Что проверить |
| --- | --- |
| `Cannot connect to the Docker daemon` | запущен ли `dockerd` (`systemctl status docker`), права на `/var/run/docker.sock`, `DOCKER_HOST`/контекст |
| Контейнер сразу `Exited (1)` | `docker ps -a`, `docker inspect` (ExitCode/Error), `docker logs`; запускайте без `--rm` для расследования |
| `Exited (127)` | неверный ENTRYPOINT/CMD, нет команды/интерпретатора; проверьте `Config.Entrypoint/Cmd` |
| `Exited (137)`/OOMKilled | превышен `--memory` или процесс убит SIGKILL; смотрите `docker inspect .State.OOMKilled`, `memory.events` |
| `port is already allocated` | порт занят другим процессом/контейнером: `ss -ltnp | grep :PORT`, смените порт |
| Не открывается сервис в контейнере | слушает ли на `0.0.0.0` (не `127.0.0.1`), опубликован ли порт (`-p`), firewall, `docker port` |
| Не хватает прав/файлов | `docker inspect` пользователь/entrypoint, `--user`, права на bind mount, SELinux (`:z`) |
| Сборка падает на `apt-get` | нет сети/DNS, устаревший индекс, mirror; проверьте `docker build --progress=plain`, сеть |
| Образ слишком большой | `docker history`, `docker system df`, multi-stage, очистка кэшей, `.dockerignore` |
| Изменения в коде не видны в образе | кэш Docker/порядок COPY, неверный контекст/`.dockerignore`, тег |
| `docker load`/`save` | место на диске, формат архива, `docker images` после загрузки |
| `permission denied` на `docker.sock` | пользователь не в группе docker (но помните о рисках доступа к сокету) |

---

## 9. Типичные ошибки

1. **Считать контейнер полноценной VM/песочницей.** Общее ядро, слабее изоляция; `--privileged`/сокет/хостовые volume могут дать контроль над хостом.
2. **Запускать всё от root и с `--privileged` «чтобы работало».** Используйте `USER`, `--cap-drop=ALL`, `no-new-privileges`, минимальные capabilities.
3. **Путать образ и контейнер.** Образ неизменяем; изменения контейнера — в верхнем слое; удаление контейнера удаляет слой.
4. **Использовать `docker commit` вместо Dockerfile.** Невоспроизводимо и непрозрачно.
5. **Хранить секреты в `ENV`/`ARG`/Dockerfile.** Они видны в `inspect`/`history`/слоях.
6. **Не задавать лимиты.** Контейнер может уронить хост по памяти/CPU/процессам/логам.
7. **Не чистить кэши apt/npm в том же `RUN`.** Образ растёт.
8. **Запускать `docker run --rm` при отладке падений.** Теряются логи и состояние контейнера.
9. **Публиковать порты на `0.0.0.0` без необходимости.** Особенно опасно для отладочных сервисов/БД.
10. **Давать доступ к `docker.sock` обычным пользователям.** Это эквивалент root на хосте.
11. **Забыть про `--sysctl`/особенности контейнера.** Например, порты <1024 могут быть доступны непривилегированному пользователю, если `ip_unprivileged_port_start=0`; в учебном стенде это исправлено флагом запуска.
12. **Игнорировать обновления базовых образов.** Уязвимости в базе/пакетах остаются в контейнере.

---

## 10. Что запомнить

- Контейнер — процесс(ы) хоста в namespaces (PID, NET, MNT, UTS, IPC, USER) с ограничениями cgroups и привилегий (capabilities, seccomp, LSM); ядро общее с хостом.
- VM запускает отдельную ОС под гипервизором; контейнер легче и быстрее, но изоляция слабее.
- Образ — неизменяемые слои + метаданные; контейнер = образ + записываемый верхний слой (copy-on-write) + процесс. `commit` сохраняет верхний слой, но Dockerfile предпочтительнее.
- `docker run`: `-it`, `-d`, `--rm`, `-p` (публикация портов), `-v` (bind/volume), `-e`, `--name`, `--entrypoint`, лимиты и ограничения безопасности. Понимайте ENTRYPOINT vs CMD.
- Dockerfile: `FROM`, `RUN`, `COPY`, `ENV`, `WORKDIR`, `USER`, `EXPOSE`, `HEALTHCHECK`, `ENTRYPOINT`/`CMD`; кэш слоёв, `.dockerignore`, multi-stage.
- Логи — stdout/stderr через log driver; `docker logs`, `inspect` (State/ExitCode/Error), `docker ps -a`; не используйте `--rm` при отладке.
- `docker save/load` — tar-архив образа; registry — HTTP-хранилище с push/pull, для локального `127.0.0.1` допустим HTTP, в продакшене — TLS/аутентификация.
- Безопасность: непривилегированный пользователь, `--cap-drop=ALL`, `no-new-privileges`, `--read-only`+tmpfs, лимиты, минимум портов/volume, секреты не в образе, обновление/сканирование образов.
- Kubernetes — оркестратор для кластера; Docker — сборка/запуск контейнеров; образы OCI совместимы.

## 11. Проверьте себя

1. Чем контейнер отличается от виртуальной машины? Что общего у контейнеров с хостом и в чём риск?
2. Какие namespaces изолируют PID, сеть, файловую систему и hostname? Что ограничивают cgroups?
3. Чем образ отличается от контейнера? Что происходит с верхним слоем при `docker rm`?
4. Почему `docker run --rm` мешает расследовать падение контейнера? Как узнать код выхода и ошибку?
5. Что делают `-p 127.0.0.1:8080:80` и `-v /host:/container:ro`? Чем volume отличается от bind mount?
6. Чем `ENTRYPOINT` отличается от `CMD`? Что произойдёт при `docker run image arg`?
7. Зачем в Dockerfile объединять `apt-get update && apt-get install && rm -rf /var/lib/apt/lists/*` в одном `RUN`? Как работает кэш слоёв?
8. Какие меры безопасности вы примените для контейнера с веб-сервисом? Почему `--privileged` опасен?
9. Зачем нужны `docker save/load`, а зачем registry? Почему `127.0.0.1:5050` может работать по HTTP?
10. Чем Docker отличается от Kubernetes? Когда достаточно Docker Compose, а когда нужен оркестратор?
11. Как посмотреть изменения файловой системы контейнера относительно образа и сколько слоёв у образа?
