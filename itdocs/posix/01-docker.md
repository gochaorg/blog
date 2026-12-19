# 01. Лабораторное окружение в Docker

Для курса нужен воспроизводимый стенд, в котором одинаково работают примеры на C, C++, Python и Java, а также инструменты наблюдения за процессами: `/proc`, `strace`, `lsof`, `ss`.

Мы используем один контейнер `posix-lab` на базе Debian. Каталог `itdocs/posix/` с материалами монтируется внутрь контейнера как `/lab`, поэтому файлы можно редактировать в привычном редакторе на хосте, а запускать — в Linux-окружении контейнера.

## Состав стенда

```text
itdocs/posix/
├── README.md
├── 00-start.md
├── 01-docker.md
├── 02-admin-remote.md
├── plan.md
├── 01-shell-basics/
│   ├── theory/
│   │   └── theory.md
│   └── practice/
│       ├── practice.md
│       ├── practice.sh
│       └── practice.ps1
├── …
├── 11-bash-scripts/
│   ├── theory/
│   │   └── theory.md
│   └── practice/
│       ├── practice.md
│       ├── practice.sh
│       └── practice.ps1
├── 12-storage/
│   ├── theory/
│   │   └── theory.md
│   └── practice/
│       ├── practice.md
│       ├── practice.sh
│       └── practice.ps1
└── docker/
    ├── Dockerfile
    ├── Dockerfile.practice
    ├── entrypoint.sh
    ├── practice-entrypoint.sh
    ├── vsftpd.conf
    ├── run.sh
    ├── run.ps1
    ├── check-env.sh
    ├── smoke-test.sh
    └── .gitattributes
```

Что установлено в образе:

| Пакет | Зачем |
| --- | --- |
| `build-essential` | `gcc`, `g++`, `make` — примеры на C и C++ |
| `python3` | примеры на Python |
| `openjdk-17-jdk-headless` | `javac` и `java` — примеры на Java |
| `strace` | системные вызовы процесса |
| `lsof` | открытые файлы и дескрипторы |
| `procps` | `ps`, `top` и другие утилиты |
| `iproute2` | `ss` — сокеты |
| `netcat-openbsd` | простые TCP/UNIX-сокеты для опытов |
| `openssh-server` | SSH-доступ и SFTP для удалённого редактирования файлов |
| `vsftpd` | FTP-сервер для учебных опытов и работы с файлами по FTP |
| `sudo` | доустановка пакетов внутри контейнера |
| `lvm2`, `mdadm` | утилиты LVM и программного RAID (просмотр/подготовка; в непривилегированном контейнере реальные операции недоступны) |
| `e2fsprogs`, `xfsprogs`, `btrfs-progs`, `dosfstools`, `exfatprogs`, `ntfs-3g` | создание и проверка файловых систем, работа с образами-файлами |
| `fdisk`, `parted`, `util-linux` | разметка дисков/образов, `lsblk`, `blkid`, `findmnt`, `wipefs` |
| `fuse3`, `sshfs`, `gocryptfs`, `rclone` | FUSE-утилиты и клиенты для практики 12 |
| `sqlite3`, `smartmontools`, `cryptsetup`, `nfs-common`, `cifs-utils` | диагностика и сетевые/шифрованные хранилища |

При старте контейнера `entrypoint.sh` автоматически запускает `sshd` (порт 22 внутри контейнера) и `vsftpd` (порт 21). Наружу они публикуются только на `127.0.0.1`: SSH — порт `2222`, FTP — порт `2121`, пассивный диапазон FTP — `21000-21010`. Подробности подключения — в [02-admin-remote.md](02-admin-remote.md).

Пользователь внутри контейнера — `lab` (UID 1000), у него есть `sudo` без пароля. Это учебный стенд, а не образ для продакшена.

## 1. Установка Docker

### Linux

Подойдёт Docker Engine из репозиториев дистрибутива или с официального сайта. Например, для Debian/Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y docker.io
sudo systemctl enable --now docker
```

Проверка:

```bash
docker --version
docker run --rm hello-world
```

Если `docker` без `sudo` выдаёт ошибку доступа к сокету, добавьте пользователя в группу `docker` и перелогиньтесь (или выполните `newgrp docker`):

```bash
sudo usermod -aG docker "$USER"
newgrp docker
```

### Windows

1. Установите [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows 10/11 64-bit).
2. Включите виртуализацию в BIOS/UEFI, если она выключена.
3. При установке выберите backend WSL 2 (рекомендуется).
4. Перезагрузитесь/перелогиньтесь и запустите Docker Desktop.
5. Дождитесь статуса Engine running.

Проверка в PowerShell:

```powershell
docker --version
docker run --rm hello-world
```

Каталог с материалами лучше держать на локальном диске, например `C:\work\blog`, а не в сетевой папке. Команды из инструкции выполняются в PowerShell.

### macOS

Docker Desktop для macOS ставится аналогично Windows, а команды запуска — как в Linux.

## 2. Сборка образа

Из корня репозитория:

```bash
cd itdocs/posix/docker
docker build -t posix-lab .
```

Скрипты запуска (`run.sh` и `run.ps1`) умеют собирать образ автоматически, если его ещё нет. Пересобрать вручную нужно после изменения `Dockerfile`:

```bash
docker build -t posix-lab itdocs/posix/docker
```

### Образы для практик

Для каждой практики есть отдельный образ `posix-lab-practice-01` … `posix-lab-practice-12`, который собирается на базе `posix-lab` по общему файлу `docker/Dockerfile.practice` с параметрами `PRACTICE_ID` и `PRACTICE_MODULE`. Внутри образа уже лежат все материалы курса в `/lab` по каталогам модулей: `/lab/NN-модуль/theory/` и `/lab/NN-модуль/practice/` (включая скрипты запуска и `/lab/plan.md`), а рабочий каталог `/tmp/posix-practice/NN` создаётся при запуске. Монтировать `itdocs/posix` в такие контейнеры не нужно.

Обычно собирать и запускать образы вручную не требуется: используйте скрипт нужной практики из каталога `itdocs/posix` (каждый модуль лежит в своём каталоге, а скрипт — в его подкаталоге `practice/`), например:

```bash
./01-shell-basics/practice/practice.sh
```

Windows PowerShell:

```powershell
.\01-shell-basics\practice\practice.ps1
```

Скрипт сам соберёт базовый и специальный образы, создаст рабочий каталог и откроет интерактивный bash в контейнере. Контейнеры практик получают те же параметры стенда, что и `run.sh`/`run.ps1`: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов на `127.0.0.1`. Выход — `exit` или `Ctrl+D`; контейнер после выхода удаляется.

Практика 09 (Docker) выполняется на хосте: её скрипт `./09-docker/practice/practice.sh` (`.\09-docker\practice\practice.ps1`) проверяет Docker, собирает `posix-lab` и образ материалов `posix-lab-practice-09`, создаёт `~/posix-docker-practice` и открывает оболочку хоста в этом каталоге.

При необходимости специальный образ можно собрать вручную (пример для практики 02):

```bash
docker build --build-arg BASE_IMAGE=posix-lab \
  --build-arg PRACTICE_ID=02 \
  --build-arg PRACTICE_MODULE=02-basic-operations \
  -f itdocs/posix/docker/Dockerfile.practice \
  -t posix-lab-practice-02 itdocs/posix
```

## 3. Запуск контейнера

### Linux и macOS

```bash
cd itdocs/posix
./docker/run.sh
```

### Windows (PowerShell)

```powershell
cd itdocs\posix
.\docker\run.ps1
```

Если PowerShell блокирует запуск локальных скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\docker\run.ps1
```

### Ручной запуск

То же самое можно сделать одной командой.

Linux:

```bash
docker run --rm -it \
  --cap-add=SYS_PTRACE \
  --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
  -p 127.0.0.1:2222:22 \
  -p 127.0.0.1:2121:21 \
  -p 127.0.0.1:21000-21010:21000-21010 \
  -v "$(pwd):/lab" \
  -w /lab \
  posix-lab bash
```

Windows PowerShell:

```powershell
docker run --rm -it `
  --cap-add=SYS_PTRACE `
  --sysctl "net.ipv4.ip_unprivileged_port_start=1024" `
  -p 127.0.0.1:2222:22 `
  -p 127.0.0.1:2121:21 `
  -p 127.0.0.1:21000-21010:21000-21010 `
  -v "${PWD}:/lab" `
  -w /lab `
  posix-lab bash
```

Разбор параметров:

| Параметр | Смысл |
| --- | --- |
| `--rm` | удалить контейнер после выхода |
| `-it` | интерактивный терминал |
| `--cap-add=SYS_PTRACE` | разрешить `strace` |
| `--sysctl net.ipv4.ip_unprivileged_port_start=1024` | сделать порты `< 1024` привилегированными, как в обычном Linux (для практики «Сервисы») |
| `-p 127.0.0.1:2222:22` | SSH контейнера доступен на `localhost:2222` |
| `-p 127.0.0.1:2121:21` | FTP-управление на `localhost:2121` |
| `-p 127.0.0.1:21000-21010:21000-21010` | пассивный режим FTP |
| `-v ...:/lab` | смонтировать `itdocs/posix` в `/lab` |
| `-w /lab` | стартовать в каталоге `/lab` |
| `posix-lab bash` | запустить bash в образе `posix-lab` |

Порты привязаны к `127.0.0.1`, чтобы SSH и FTP были доступны только с вашей машины, а не из сети. Если порт `2222` или `2121` занят, его можно изменить через переменные `POSIX_SSH_PORT` и `POSIX_FTP_PORT` при запуске через `run.sh`/`run.ps1`.

После запуска приглашение будет выглядеть примерно так:

```text
lab@a1b2c3d4e5f6:/lab$
```

Выход — `exit` или `Ctrl+D`. Контейнер будет удалён, а файлы в `itdocs/posix/` останутся на хосте. В специальных образах практик каталог `/lab` встроен в образ, а не смонтирован с хоста.

## 4. Проверка окружения

Внутри контейнера:

```bash
bash /lab/docker/smoke-test.sh
```

Полная проверка состава окружения (все инструменты, C/Python/Java, `/proc`, `strace`, службы, порты, сеть, локаль):

```bash
bash /lab/docker/check-env.sh
```

Подробнее о проверке и разборе ошибок — в [стартовой инструкции](00-start.md).

Ожидаемый вывод (номера версий могут отличаться):

```text
== Компиляторы и интерпретаторы ==
gcc (Debian 12.2.0-14) 12.2.0
g++ (Debian 12.2.0-14) 12.2.0
Python 3.11.x
javac 17.x.x
openjdk version "17.x.x" ...

== Инструменты диагностики ==
strace -- version ...
lsof: ...
ss: ...

== Удалённый доступ ==
State Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0 128 0.0.0.0:22 0.0.0.0:*
LISTEN 0 32 0.0.0.0:21 0.0.0.0:*

== Дескрипторы текущего процесса ls ==
...
```

Быстрая проверка C, Python и Java:

```bash
cat >/tmp/hello.c <<'EOF'
#include <stdio.h>

int main(void) {
    puts("C works");
    return 0;
}
EOF
gcc -Wall -Wextra /tmp/hello.c -o /tmp/hello
/tmp/hello

python3 - <<'PY'
print("Python works")
PY

cat >/tmp/Hello.java <<'EOF'
public class Hello {
    public static void main(String[] args) {
        System.out.println("Java works");
    }
}
EOF
java /tmp/Hello.java
```

Java-17 поддерживает запуск одиночного файла без явной компиляции (`java Hello.java`). Привычный вариант тоже работает:

```bash
javac -d /tmp /tmp/Hello.java
java -cp /tmp Hello
```

## 5. Доустановка пакетов

Внутри контейнера можно доустановить пакет для эксперимента. Например, `gdb`:

```bash
sudo apt-get update
sudo apt-get install -y gdb
```

Важно: контейнер запущен с `--rm`, поэтому установленные таким образом пакеты исчезнут после выхода. Если пакет нужен постоянно, добавьте его в `Dockerfile` и пересоберите образ:

```bash
exit
docker build -t posix-lab itdocs/posix/docker
```

## 6. Как работать с примерами

1. Создавайте и редактируйте файлы на хосте в `itdocs/posix/` — например, `./examples/fd.c`.
2. В контейнере они доступны как `/lab/examples/fd.c`.
3. Компилируйте и запускайте там же:

   ```bash
   gcc -Wall -Wextra /lab/examples/fd.c -o /lab/examples/fd
   /lab/examples/fd
   ```

4. Временные файлы, которые не нужны на хосте, кладите в `/tmp` внутри контейнера.
5. Проверить, какие файлы открыты процессом:

   ```bash
   ls -l /proc/self/fd
   ```
6. Для редактирования и администрирования по SSH/SFTP/FTP используйте [02-admin-remote.md](02-admin-remote.md).

## 7. Типичные проблемы

| Симптом | Причина и решение |
| --- | --- |
| `Cannot connect to the Docker daemon` | Docker не запущен. Linux: `sudo systemctl start docker`. Windows: запустите Docker Desktop. |
| `permission denied ... /var/run/docker.sock` | Пользователь не в группе `docker`. Выполните `sudo usermod -aG docker "$USER"`, перелогиньтесь или временно используйте `sudo docker ...`. |
| PowerShell не запускает `run.ps1` | Политика выполнения скриптов. Запустите `powershell -ExecutionPolicy Bypass -File .\docker\run.ps1` или используйте ручную команду `docker run`. |
| В `/lab` пусто | Контейнер запущен не из `itdocs/posix` или указан неверный путь в `-v`. Проверьте `pwd` на хосте и используйте абсолютный путь. |
| `/bin/bash^M: bad interpreter` | Файл скрипта сохранён с CRLF. Исправьте: `sed -i 's/\r$//' docker/run.sh docker/smoke-test.sh`. В репозитории это предотвращает `docker/.gitattributes`. |
| `strace: ptrace(...): Operation not permitted` | Контейнеру не выдана возможность трассировки. Запускайте через `run.sh`/`run.ps1` или добавьте `--cap-add=SYS_PTRACE`. |
| `Permission denied` при монтировании (Fedora/RHEL) | Вмешательство SELinux. Добавьте суффикс `:z` к монтированию: `-v "$(pwd):/lab:z"`. |
| Не собирается образ / `apt-get` падает | Проверьте сеть и доступ к Docker Hub: `docker run --rm hello-world`. Корпоративный прокси настраивается в Docker Desktop или через systemd drop-in для Docker Engine. |
| Изменения в `Dockerfile` не применяются | Образ нужно пересобрать: `docker build -t posix-lab itdocs/posix/docker`. При подозрении на кэш: `docker build --no-cache -t posix-lab itdocs/posix/docker`. |

## 8. Остановка и очистка

Выйти из контейнера:

```bash
exit
```

Посмотреть запущенные контейнеры и удалить зависший:

```bash
docker ps
docker rm -f <имя_или_id>
```

Удалить образ стенда:

```bash
docker image rm posix-lab
docker image rm posix-lab-practice-01 posix-lab-practice-02 posix-lab-practice-03 \
  posix-lab-practice-04 posix-lab-practice-05 posix-lab-practice-06 \
  posix-lab-practice-07 posix-lab-practice-08 posix-lab-practice-09 \
  posix-lab-practice-10 posix-lab-practice-11 posix-lab-practice-12
```

## Чек-лист перед следующим разделом

- [ ] `docker run --rm hello-world` работает.
- [ ] Образ `posix-lab` собран.
- [ ] Контейнер запускается через `run.sh` или `run.ps1`.
- [ ] `bash /lab/docker/smoke-test.sh` завершается без ошибок.
- [ ] Мини-примеры на C, Python и Java выполняются.
- [ ] `ls -l /proc/self/fd` внутри контейнера показывает файловые дескрипторы.
- [ ] `ss -ltn` внутри контейнера показывает порты `21` и `22`.
- [ ] Удалённое подключение по SSH/SFTP/FTP проверено по [02-admin-remote.md](02-admin-remote.md).
