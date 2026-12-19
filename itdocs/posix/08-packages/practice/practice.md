# Практика 08. Пакеты и сборка из исходников

**Окружение:** специальный контейнер `posix-lab-practice-08` (на базе `posix-lab`), пользователь `lab`; отдельные задания с `docker save` выполняются на хосте.
**Рабочий каталог:** `/tmp/posix-practice/08` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 08 подготовлен специальный образ `posix-lab-practice-08` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/08-packages/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/08` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./08-packages/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 08-packages/practice/practice.sh
./08-packages/practice/practice.sh
```

Windows PowerShell:

```powershell
.\08-packages\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\08-packages\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-08` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/08`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/08-packages/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Задача 2.3 с `docker save`/`docker load` выполняется в отдельном терминале хоста: внутри учебного контейнера нет доступа к Docker-демону. Образ `posix-lab` скрипт уже собирает.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-08 bash -lc 'pwd; ls -l /lab/plan.md /lab/08-packages/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/08
cd /tmp/posix-practice/08
```

---

## Уровень 1. Повторение и закрепление

### 8.1. Исходники: `gcc`, `make`, этапы сборки

```bash
cat > hello.c <<'EOF'
#include <stdio.h>

int main(void) {
    puts("hello from C source");
    return 0;
}
EOF

cat > Makefile <<'EOF'
CC ?= gcc
CFLAGS ?= -Wall -Wextra -O2

hello: hello.c
	$(CC) $(CFLAGS) -o $@ $<

clean:
	rm -f hello hello.i hello.s hello.o hello-manual

.PHONY: clean
EOF

make
./hello
make clean

# этапы: препроцессор -> компиляция -> ассемблер -> линковка
gcc -E hello.c -o hello.i
gcc -S hello.i -o hello.s
gcc -c hello.s -o hello.o
gcc hello.o -o hello-manual
./hello-manual
head -n 5 hello.i
head -n 5 hello.s
file hello-manual
ldd hello-manual | head -n 5
```

Обратите внимание: в Makefile команды под целью начинаются с символа табуляции, а не пробелов.

### 8.2. Дистрибутив, архитектура, репозитории

```bash
cat /etc/os-release
cat /etc/debian_version
dpkg --print-architecture
cat /etc/apt/sources.list 2>/dev/null || true
ls -l /etc/apt/sources.list.d/
cat /etc/apt/sources.list.d/* 2>/dev/null || true
ls -l /usr/share/keyrings /etc/apt/trusted.gpg.d 2>/dev/null | head -n 20
```

В Debian 12 bookworm файл репозиториев по умолчанию — `/etc/apt/sources.list.d/debian.sources` в формате deb822:

```text
Types: deb
URIs: http://deb.debian.org/debian
Suites: bookworm bookworm-updates
Components: main
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
```

Встречается и классический однострочный формат `sources.list`:

```text
deb <URI> <suite> <component1> <component2>
```

Общие поля:

- `deb`/`Types: deb` — бинарные пакеты (исходники — `deb-src`/`Types: deb-src`);
- URI/`URIs` — зеркало репозитория;
- suite/`Suites` — ветка (`bookworm`, `bookworm-updates`, `bookworm-security`);
- components/`Components` — `main`, `contrib`, `non-free`, `non-free-firmware`;
- `Signed-By` — ключ, которым проверяется подпись репозитория.

### 8.3. Работа с установленными пакетами (`dpkg`, `apt`)

```bash
dpkg -l | head -n 20
dpkg -l | grep -E '^ii\s+(bash|jq|python3)\b'
dpkg -s bash | head -n 20
dpkg -L bash | head -n 15
dpkg -S /usr/bin/jq
apt-cache policy bash
apt-cache show jq | head -n 25
apt-cache depends jq
apt-cache rdepends --installed jq | head -n 15
```

Запомните: `dpkg` работает с локальной базой установленных пакетов, `apt` — с репозиториями и зависимостями.

### 8.4. Собрать собственный `.deb` вручную

```bash
mkdir -p pkg/DEBIAN pkg/usr/local/bin
cat > pkg/DEBIAN/control <<'EOF'
Package: hello-lab
Version: 1.0
Section: utils
Priority: optional
Architecture: all
Maintainer: Lab <lab@example.local>
Description: Educational hello package
EOF

cat > pkg/usr/local/bin/hello-lab <<'EOF'
#!/usr/bin/env bash
echo "hello from hello-lab package"
EOF
chmod 755 pkg/usr/local/bin/hello-lab

dpkg-deb --build pkg hello-lab_1.0_all.deb
dpkg-deb --info hello-lab_1.0_all.deb
dpkg-deb --contents hello-lab_1.0_all.deb

sudo dpkg -i hello-lab_1.0_all.deb
command -v hello-lab
hello-lab
dpkg -s hello-lab | head -n 15
dpkg -L hello-lab

sudo dpkg -r hello-lab
command -v hello-lab || echo "пакет удалён"
```

Посмотрите, что `.deb` — это архив:

```bash
file hello-lab_1.0_all.deb
ar t hello-lab_1.0_all.deb
ar p hello-lab_1.0_all.deb data.tar.xz | tar -tJ | head -n 10
```

### 8.5. Другие системы пакетов и формат образа

```bash
command -v rpm || echo "rpm не установлен (это Debian-контейнер)"
command -v snap || echo "snap не установлен"
command -v flatpak || echo "flatpak не установлен"
command -v appimagetool || echo "AppImage-инструменты не установлены"
cat /etc/debian_version
```

Теория: `.deb` — формат Debian/Ubuntu/Astra, `.rpm` — формат RHEL/Fedora/CentOS/openSUSE; `snap`/`flatpak` — изолированные пакеты с собственными зависимостями; AppImage — один исполняемый файл. Docker-образ — это тоже архив (слои + манифест), но не пакетный менеджер ОС.

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Собрать `.deb` из C-программы

**Ситуация.** Нужно упаковать собственную утилиту `hello-c` так, чтобы её можно было установить через `dpkg`.

**Задание.**

1. Создайте в `hello-c-src/` файл `hello.c`, который печатает `hello-c installed` и версию аргументом `-v` (например, `hello-c -v` печатает `hello-c 1.0`), а без аргументов печатает приветствие.
2. Соберите его вручную (`gcc -Wall -Wextra -O2`) — без использования отладочных символов, и проверьте запуск.
3. Создайте структуру пакета `hello-c-pkg/`:
   - `DEBIAN/control` с `Package: hello-c`, `Version: 1.0`, `Architecture: <архитектура из dpkg --print-architecture>` (обычно `amd64` или `arm64`), `Depends: libc6`, корректным `Description`;
   - бинарник в `usr/local/bin/hello-c` с правами `755`;
   - необязательно `usr/share/doc/hello-c/README`.
4. Соберите `hello-c_1.0_<архитектура>.deb` (например, `hello-c_1.0_amd64.deb`) через `dpkg-deb --build`, проверьте `--info` и `--contents`.
5. Установите пакет через `sudo dpkg -i`, проверьте `hello-c`, `hello-c -v`, `dpkg -s hello-c`, `dpkg -L hello-c`, `command -v hello-c`.
6. Удалите пакет через `sudo dpkg -r hello-c` (или `--purge`) и убедитесь, что бинарник больше не найден.
7. Оформите `deb-build-report.txt` с командами сборки, установки, проверки и удаления.

**Критерии приёмки:**

- пакет устанавливается и удаляется без ошибок;
- после установки работают оба режима `hello-c` и `hello-c -v`;
- в control указаны корректные `Package`, `Version`, `Architecture`, `Maintainer`, `Description`, `Depends: libc6`;
- отчёт позволяет повторить сборку с нуля.

### Задача 2.2. Исследование репозиториев и зависимостей

**Ситуация.** Нужно объяснить команде, откуда берутся пакеты и почему установка `jq` тянет зависимости.

**Задание.** При наличии интернета (иначе используйте уже установленную базу `dpkg` и пометьте шаги как офлайн):

1. Выполните `sudo apt-get update` и изучите, что появилось в `/var/lib/apt/lists/` (список файлов, размеры).
2. Для пакетов `jq`, `curl`, `python3` соберите в `repo-report.txt`:
   - точное имя пакета-владельца файла (`dpkg -S /usr/bin/jq`, `dpkg -S /usr/bin/curl`, `dpkg -S /usr/bin/python3`);
   - версии и откуда они взяты (`apt-cache policy <pkg>`);
   - прямые зависимости (`apt-cache depends <pkg>`);
   - обратные зависимости среди установленных (`apt-cache rdepends --installed <pkg>`).
3. Опишите в отчёте:
   - какие компоненты/репозитории прописаны в `/etc/apt/sources.list.d/*`;
   - чем отличаются ветки Debian stable/oldstable, Ubuntu LTS и Astra Linux (кратко, по смыслу);
   - почему `apt-get update` не устанавливает пакеты, но нужен перед `apt-get install`.
4. Проверьте, что установка уже присутствующего пакета не ломает систему:

   ```bash
   sudo apt-get install -y --reinstall jq
   jq --version
   ```

**Критерии приёмки:**

- в отчёте есть реальные пути конфигов и вывод `apt-cache policy`;
- для каждого из трёх пакетов показаны зависимости;
- объяснена разница между обновлением списков пакетов и установкой.

### Задача 2.3. Разобрать Docker-образ как tar-архив (на хосте)

**Ситуация.** Нужно понять, что Docker-образ — это переносимый tar-архив со слоями и манифестом, а не «магический» объект.

**Задание (выполняется в терминале хоста, где доступен Docker):**

1. Сохраните образ в tar:

   ```bash
   docker save -o /tmp/posix-lab-image.tar posix-lab
   ls -lh /tmp/posix-lab-image.tar
   tar -tf /tmp/posix-lab-image.tar | head -n 30
   ```

2. Распакуйте архив во временный каталог и найдите `manifest.json` (в разных версиях Docker структура может отличаться: встречаются как отдельные каталоги слоёв, так и OCI-layout `blobs/sha256`):

   ```bash
   mkdir -p /tmp/posix-lab-image
   tar -xf /tmp/posix-lab-image.tar -C /tmp/posix-lab-image
   find /tmp/posix-lab-image -maxdepth 2 -type f | head -n 30
   ```

3. Если есть `manifest.json`, изучите его через `jq`:

   ```bash
   find /tmp/posix-lab-image -name manifest.json -print
   jq . /tmp/posix-lab-image/manifest.json | head -n 60
   ```

4. Определите, сколько слоёв у образа и как это соотносится с инструкциями `RUN` в `itdocs/posix/docker/Dockerfile`.
5. Проверьте загрузку образа обратно в Docker:

   ```bash
   docker load -i /tmp/posix-lab-image.tar
   docker images posix-lab
   ```

6. Оформите `image-tar-report.txt`: размер архива, фрагмент списка файлов, число слоёв, соответствие слоёв Dockerfile, команды save/load. Удалите временные файлы после проверки.

**Критерии приёмки:**

- отчёт содержит реальный вывод `docker save`, `tar -tf`, `manifest.json`/списка слоёв;
- объяснено, что образ состоит из слоёв и метаданных, а контейнер — из образа + изменяемого верхнего слоя;
- после `docker load` образ `posix-lab` доступен.

> В Windows PowerShell команды `tar` доступны в Windows 10/11; `jq` можно заменить на просмотр файла в редакторе или установить `jq` в WSL/контейнере. Команды с путями `/tmp/...` выполняйте в WSL/Git Bash/WSL-терминале либо замените `/tmp` на доступный каталог.
---

Файл с решением: [solution.md](solution.md).
