# POSIX: учебные материалы

Курс для практического изучения bash/Linux: переход с Windows, файлы и права, процессы, пользователи, сеть и TLS, сервисы и логи, SSH, пакеты, Docker, POSIX (потоки, дескрипторы, IPC), bash-скрипты и системы хранения (диски, файловые системы, LVM, RAID, монтирование, FUSE).

## С чего начать

1. [00. Стартовая инструкция](00-start.md) — минимальные навыки, требования, сценарии Windows и Linux, запуск/остановка/продолжение работы стенда, проверка копирования команд и состава окружения.
2. [План курса](plan.md) — теоретические модули и ссылки на теорию и практики.
3. [01. Лабораторное окружение в Docker](01-docker.md) — установка Docker, запуск контейнера, доустановка пакетов, проверка C/C++/Python/Java.
4. [02. Удалённый доступ и базовое администрирование](02-admin-remote.md) — SSH/SFTP/FTP, пользователи, права, процессы, службы, пакеты, сеть.

## Самопроверка

- [Самопроверка «Да, я знаю»](self-check/index.html) — утверждения «могу объяснить и воспроизвести» по всем модулям 01–12, оценка по каждому модулю и общий уровень.
- [Самопроверка: верные и ложные утверждения](self-check/verify.html) — смешанные утверждения с разбором, оценка по каждому модулю и общий уровень.
- [Как устроена самопроверка и как добавить новый модуль](self-check/README.md).

## Практические занятия

Материалы организованы по модулям: у каждого модуля свой каталог `NN-имя/`, внутри — подкаталоги `theory/` (теория) и `practice/` (практика и скрипты запуска). В каждой практике два уровня: **повторение и закрепление** и **проблемно-ориентированные задачи**. Для каждой практики есть специальный образ `posix-lab-practice-NN` на базе `posix-lab`: все нужные файлы и материалы курса уже встроены в `/lab`, а рабочий каталог `/tmp/posix-practice/NN` создаётся при запуске. Практика 09 (Docker) по-прежнему выполняется в терминале хоста, где доступен Docker CLI.

| № | Модуль | Теория | Практика |
|---|--------|--------|----------|
| 01 | Осознание различий | [Теория 01](01-shell-basics/theory/theory.md) | [Практика 01. Осознание различий](01-shell-basics/practice/practice.md) |
| 02 | Основные операции | [Теория 02](02-basic-operations/theory/theory.md) | [Практика 02. Основные операции](02-basic-operations/practice/practice.md) |
| 03 | Процессы | [Теория 03](03-processes/theory/theory.md) | [Практика 03. Процессы](03-processes/practice/practice.md) |
| 04 | Пользователи | [Теория 04](04-users/theory/theory.md) | [Практика 04. Пользователи и права](04-users/practice/practice.md) |
| 05 | Сеть | [Теория 05](05-network/theory/theory.md) | [Практика 05. Сеть и TLS](05-network/practice/practice.md) |
| 06 | Сервисы | [Теория 06](06-services/theory/theory.md) | [Практика 06. Сервисы, логи и мониторинг](06-services/practice/practice.md) |
| 07 | SSH | [Теория 07](07-ssh/theory/theory.md) | [Практика 07. SSH и удалённая работа](07-ssh/practice/practice.md) |
| 08 | Системы пакетов | [Теория 08](08-packages/theory/theory.md) | [Практика 08. Пакеты и сборка из исходников](08-packages/practice/practice.md) |
| 09 | Docker | [Теория 09](09-docker/theory/theory.md) | [Практика 09. Docker](09-docker/practice/practice.md) |
| 10 | Введение в POSIX | [Теория 10](10-posix/theory/theory.md) | [Практика 10. POSIX: дескрипторы, потоки, процессы](10-posix/practice/practice.md) |
| 11 | Введение в скрипты bash | [Теория 11](11-bash-scripts/theory/theory.md) | [Практика 11. Скрипты bash](11-bash-scripts/practice/practice.md) |
| 12 | Системы хранения | [Теория 12](12-storage/theory/theory.md) | [Практика 12. Системы хранения](12-storage/practice/practice.md) |

## Запуск практик

Для каждой практики есть отдельный скрипт запуска. Он сам при необходимости собирает базовый образ `posix-lab` и специальный образ `posix-lab-practice-NN`, а затем открывает подготовленное окружение. Запускать нужно из каталога `itdocs/posix`:

| № | Практика | Образ | Linux/macOS | Windows PowerShell |
|---|----------|-------|-------------|--------------------|
| 01 | [Осознание различий](01-shell-basics/practice/practice.md) | `posix-lab-practice-01` | `./01-shell-basics/practice/practice.sh` | `.\01-shell-basics\practice\practice.ps1` |
| 02 | [Основные операции](02-basic-operations/practice/practice.md) | `posix-lab-practice-02` | `./02-basic-operations/practice/practice.sh` | `.\02-basic-operations\practice\practice.ps1` |
| 03 | [Процессы](03-processes/practice/practice.md) | `posix-lab-practice-03` | `./03-processes/practice/practice.sh` | `.\03-processes\practice\practice.ps1` |
| 04 | [Пользователи и права](04-users/practice/practice.md) | `posix-lab-practice-04` | `./04-users/practice/practice.sh` | `.\04-users\practice\practice.ps1` |
| 05 | [Сеть и TLS](05-network/practice/practice.md) | `posix-lab-practice-05` | `./05-network/practice/practice.sh` | `.\05-network\practice\practice.ps1` |
| 06 | [Сервисы, логи и мониторинг](06-services/practice/practice.md) | `posix-lab-practice-06` | `./06-services/practice/practice.sh` | `.\06-services\practice\practice.ps1` |
| 07 | [SSH и удалённая работа](07-ssh/practice/practice.md) | `posix-lab-practice-07` | `./07-ssh/practice/practice.sh` | `.\07-ssh\practice\practice.ps1` |
| 08 | [Пакеты и сборка из исходников](08-packages/practice/practice.md) | `posix-lab-practice-08` | `./08-packages/practice/practice.sh` | `.\08-packages\practice\practice.ps1` |
| 09 | [Docker](09-docker/practice/practice.md) (на хосте) | `posix-lab-practice-09` (материалы) | `./09-docker/practice/practice.sh` | `.\09-docker\practice\practice.ps1` |
| 10 | [POSIX: дескрипторы, потоки, процессы](10-posix/practice/practice.md) | `posix-lab-practice-10` | `./10-posix/practice/practice.sh` | `.\10-posix\practice\practice.ps1` |
| 11 | [Скрипты bash](11-bash-scripts/practice/practice.md) | `posix-lab-practice-11` | `./11-bash-scripts/practice/practice.sh` | `.\11-bash-scripts\practice\practice.ps1` |
| 12 | [Системы хранения](12-storage/practice/practice.md) | `posix-lab-practice-12` | `./12-storage/practice/practice.sh` | `.\12-storage\practice\practice.ps1` |

Контейнеры практик 01–08, 10–12 запускаются с `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и пробросом SSH/FTP-портов только на `127.0.0.1`. **Выход из контейнера:** команда `exit` или `Ctrl+D`; контейнер после выхода удаляется, а файлы в `/tmp` не сохраняются. Практика 09 выполняется на хосте: её скрипт проверяет Docker, собирает `posix-lab` и образ материалов `posix-lab-practice-09`, создаёт `~/posix-docker-practice` и открывает оболочку хоста в этом каталоге; выход — `exit` (`Ctrl+D` в bash).

Если файл скрипта потерял бит исполнения: `chmod +x <модуль>/practice/practice.sh`. Если PowerShell блокирует запуск: `powershell -ExecutionPolicy Bypass -File .\<модуль>\practice\practice.ps1`. Подробности запуска и выхода — в начале каждой практики и в [стартовой инструкции](00-start.md).

## Общий стенд

Для занятий без привязки к конкретной практике или для ручных экспериментов из каталога `itdocs/posix`:

Linux/macOS:

```bash
./docker/run.sh
```

Windows PowerShell:

```powershell
.\docker\run.ps1
```

Если образ ещё не собран:

```bash
docker build -t posix-lab itdocs/posix/docker
```

Проверка окружения внутри контейнера:

```bash
bash /lab/docker/check-env.sh
```

Подробности запуска, остановки и постоянного стенда — в [стартовой инструкции](00-start.md).
