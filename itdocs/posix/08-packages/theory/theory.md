# Теория 08. Системы пакетов и сборка из исходников

**Модуль:** [Системы пакетов](../../plan.md#модуль-8-системы-пакетов)
**Практика:** [Практика 08. Пакеты и сборка из исходников](../practice/practice.md)

Программы в Linux появляются на свет двумя основными путями: из исходного кода (компиляция) или из пакетов, которые собирают мейнтейнеры дистрибутива. В этом модуле разберём, как исходный код превращается в исполняемый файл, чем отличаются семейства Debian и Red Hat, как устроены репозитории и `.deb`, зачем нужны `snap`/`flatpak`/`AppImage` и как Docker-образ связан с tar-архивом и пакетами внутри.

---

## 1. От исходников к программе: компиляция и линковка

### Этапы сборки C/C++

Когда вы запускаете `gcc hello.c -o hello`, происходит несколько этапов:

1. **Препроцессинг** (`gcc -E`) — обработка директив `#include`, `#define`, условной компиляции. Результат — `.i` (или `.ii` для C++).
2. **Компиляция** (`gcc -S`) — перевод кода в ассемблер конкретной архитектуры (`.s`).
3. **Ассемблирование** (`gcc -c`) — превращение ассемблера в объектный файл (`.o`) с машинным кодом и таблицей символов.
4. **Линковка** (`gcc hello.o -o hello`) — объединение объектных файлов и библиотек в исполняемый файл (или библиотеку), разрешение символов, релокации.

```bash
gcc -E hello.c -o hello.i
gcc -S hello.i -o hello.s
gcc -c hello.s -o hello.o
gcc hello.o -o hello-manual
file hello-manual
ldd hello-manual
```

Пример вывода:

```text
$ gcc -Wall -Wextra hello.c -o hello
$ file hello
hello: ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2, BuildID[sha1]=450004ac0ef253ddec1e6ccf8029251638b477b4, for GNU/Linux 3.2.0, not stripped
$ ldd hello
	linux-vdso.so.1 (0x00007c751d291000)
	libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x00007c751d09f000)
	/lib64/ld-linux-x86-64.so.2 (0x00007c751d293000)
$ readelf -d hello | grep NEEDED
 0x0000000000000001 (NEEDED)             Shared library: [libc.so.6]
```

**Как читать вывод.**

- `file` описывает формат: `ELF 64-bit LSB pie executable, x86-64` — 64-битный исполняемый файл для x86-64, `pie` — позиционно-независимый (можно загружать по случайному адресу), `dynamically linked` — динамически слинкован, `interpreter /lib64/ld-linux-x86-64.so.2` — программа-загрузчик, которая подгружает библиотеки при запуске. `not stripped` означает, что отладочные символы не удалены (для релиза их часто удаляют `strip`). `BuildID` и адреса у другой сборки будут другими.
- `ldd` перечисляет зависимости: `libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6` — библиотека и найденный путь; `linux-vdso.so.1` — виртуальный объект ядра (не файл на диске); `ld-linux-x86-64.so.2` — сам загрузчик. Если библиотека не найдена, `ldd` покажет `not found`, и программа не запустится.
- `readelf -d | grep NEEDED` читает секцию `DYNAMIC` напрямую и показывает ту же потребность `[libc.so.6]` без запуска кода. Это безопаснее `ldd` для недоверенных бинарников.

Полезные флаги:

- `-Wall -Wextra` — предупреждения (всегда включайте в учебных/рабочих проектах);
- `-O0/-O2/-O3/-Os` — уровень оптимизации;
- `-g` — отладочная информация (увеличивает размер; обычно отделяют debug-символы);
- `-std=c11`/`-std=c++17` — стандарт языка;
- `-I путь` — каталог заголовков, `-L путь` — каталог библиотек, `-l имя` — линковать библиотеку (`-lm` — libm);
- `-static` — статическая линковка (реже используется; больше размер, меньше зависимостей);
- `-pthread` — поддержка потоков POSIX;
- `-fPIC` — позиционно-независимый код для разделяемых библиотек.

### Динамические и статические библиотеки

- **Статическая библиотека** (`.a`) — архив объектных файлов; код копируется в исполняемый файл при линковке. Плюс: меньше внешних зависимостей; минус: размер, обновление библиотеки требует пересборки.
- **Разделяемая (динамическая) библиотека** (`.so`, `.so.1`, `.so.1.2.3`) — загружается во время выполнения. Плюс: общий код в памяти, обновление без пересборки программ; минус: зависимость от совместимости версий (SONAME, ABI), «DLL hell» в Linux-варианте.

`ldd` показывает динамические зависимости:

```bash
ldd /usr/bin/bash
ldd ./hello-manual
readelf -d ./hello-manual | grep NEEDED
```

Пример вывода для системной утилиты:

```text
$ ldd /usr/bin/ls
	linux-vdso.so.1 (0x00007ffd6d1f1000)
	libselinux.so.1 => /lib/x86_64-linux-gnu/libselinux.so.1 (0x00007f2f0c3a9000)
	libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x00007f2f0c183000)
	libpcre2-8.so.0 => /lib/x86_64-linux-gnu/libpcre2-8.so.0 (0x00007f2f0c0e5000)
	/lib64/ld-linux-x86-64.so.2 (0x00007f2f0c432000)
```

**Как читать вывод.** Каждая строка — разделяемая библиотека, нужная `ls`: `libselinux.so.1` (SELinux-метки), `libc.so.6` (стандартная C-библиотека), `libpcre2-8.so.0` (регулярные выражения PCRE2), плюс загрузчик. Стрелка `=>` отделяет имя (SONAME) от пути на диске; адрес в скобках — куда загрузчик отобразил библиотеку в память, он меняется при каждом запуске. Список зависимостей зависит от сборки дистрибутива и установленных пакетов; если библиотека отсутствует, было бы `libfoo.so.1 => not found`. После обновления `.so` с несовместимым ABI программа с прежним SONAME может упасть при запуске.

Важно: `ldd` не стоит запускать на недоверенных бинарниках (в некоторых реализациях он может запускать загрузчик); для анализа используйте `objdump -p`/`readelf -d`.

**ABI** (Application Binary Interface) — двоичный контракт: соглашения о вызовах, размеры типов, имена символов, версии библиотек. Обновление библиотеки с нарушением ABI ломает программы; поэтому SONAME (`libfoo.so.1`) и версионирование символов.

### `make` и `Makefile`

`make` автоматизирует сборку по правилам зависимостей. `Makefile` состоит из целей, зависимостей и команд (команды начинаются с **табуляции**!):

```make
CC ?= gcc
CFLAGS ?= -Wall -Wextra -O2

hello: hello.o
	$(CC) $(CFLAGS) -o $@ $^

hello.o: hello.c
	$(CC) $(CFLAGS) -c $< -o $@

clean:
	rm -f hello hello.o

.PHONY: clean
```

- `$@` — имя цели, `$<` — первая зависимость, `$^` — все зависимости;
- `?=` — присвоить, если переменная не задана; `+=` — добавить;
- `make` пересобирает только то, что изменилось (сравнивает mtime зависимостей и цели);
- `make -j4` — параллельная сборка; `make clean` — очистка; `make -n` — dry-run.

Пример вывода сборки по `Makefile`:

```text
$ make
gcc -Wall -Wextra -O2 -c hello.c -o hello.o
gcc -Wall -Wextra -O2 -o hello hello.o
$ make
make: Nothing to be done for 'all'.
$ touch hello.c
$ make
gcc -Wall -Wextra -O2 -c hello.c -o hello.o
gcc -Wall -Wextra -O2 -o hello hello.o
$ make -n
gcc -Wall -Wextra -O2 -c hello.c -o hello.o
gcc -Wall -Wextra -O2 -o hello hello.o
```

**Как читать вывод.**

- При первом `make` выполняются обе команды: компиляция `hello.c` в объектный `hello.o` (`-c`) и линковка `hello.o` в `hello`. Это эхо команд из `Makefile` (сам `make` их печатает, если не задан `@`).
- Повторный `make` отвечает `Nothing to be done for 'all'.`: цели `hello`/`hello.o` новее исходников по mtime, пересобирать нечего. После `touch hello.c` время изменения исходника становится новее `hello.o`, и `make` пересобирает обе цели.
- `make -n` показывает команды, которые были бы выполнены, но **не запускает** их. Ошибка `Makefile:3: *** missing separator. Stop.` означает, что команда начинается с пробелов, а не с табуляции. Имена файлов и текст команд у вас будут зависеть от вашего `Makefile`.

Крупные проекты используют `autotools` (`./configure && make && make install`), `CMake`, `Meson`/`Ninja`, `Cargo`, `Go`, `npm` и т.д. Идея та же: конфигурация → сборка → установка.

### Установка из исходников

Типичный цикл:

```bash
./configure --prefix=/usr/local
make -j"$(nproc)"
sudo make install
```

Риски и правила:

- нужны **build-dependencies**: компилятор, `make`, `pkg-config`, `-dev`/`-devel` пакеты с заголовками и библиотеками (`libssl-dev`, `zlib1g-dev`);
- `make install` кладёт файлы в систему без учёта пакетного менеджера: `dpkg`/`rpm` о них не знают, удаление/обновление затруднено;
- лучше ставить в `/usr/local` или `/opt/<app>`, использовать `checkinstall`/`stow`/упаковку в `.deb`/`.rpm`, либо собирать пакет штатно (`debuild`, `rpmbuild`, `fpm`);
- не запускайте `make install` из недоверенного исходника от root без анализа; сборочные скрипты могут выполнять произвольный код;
- фиксируйте версии и контрольные суммы исходников (supply chain).

---

## 2. Дистрибутивы и две основные ветки пакетных менеджеров

### Debian-семейство

- **Дистрибутивы:** Debian, Ubuntu, Linux Mint, Astra Linux, Kali, Raspberry Pi OS и производные.
- **Формат пакетов:** `.deb`.
- **Низкоуровневый менеджер:** `dpkg` (работает с локальными `.deb` и базой `/var/lib/dpkg`).
- **Высокоуровневый:** `apt` / `apt-get` (репозитории, зависимости, обновления). В Astra также используется `apt`/`dpkg` с фирменными репозиториями и средствами защиты (например, мандатный контроль целостности в Astra Linux Special Edition — отдельная тема).
- **Ветки Debian:** `stable` (стабильная, реже обновления, акцент на предсказуемости), `testing`, `unstable` (sid). Обновления безопасности приходят в `stable` через `stable-security` (в Debian 12 bookworm — `bookworm-security`). LTS-версии получают поддержку дольше.
- **Ubuntu:** версии с LTS (каждые 2 года, поддержка 5–10 лет с ESM) и промежуточные (каждые 6 месяцев). Репозитории: `main`, `universe`, `restricted`, `multiverse`.
- **Версионирование Debian:** `1:2.3.4-5ubuntu1` — epoch (`1:`), upstream-версия (`2.3.4`), ревизия пакета (`-5ubuntu1`). Epoch позволяет «поднять» версию выше предыдущей при смене схемы.

### Red Hat-семейство

- **Дистрибутивы:** RHEL, Fedora, CentOS Stream, Rocky Linux, AlmaLinux, Oracle Linux, openSUSE/SLES (формат `.rpm`, но свои менеджеры).
- **Формат:** `.rpm`.
- **Низкоуровневый:** `rpm` (`rpm -ivh`, `rpm -qa`, `rpm -ql`, `rpm -qf`, `rpm -qp --scripts`).
- **Высокоуровневый:** `dnf` (современный), `yum` (исторический, в RHEL 7 и старше), `zypper` в openSUSE.
- **Репозитории:** `/etc/yum.repos.d/*.repo`, `dnf repolist`, `dnf provides`, `dnf history`. Модули (`dnf module`) позволяют переключать версии потоков (streams) в RHEL/Fedora.
- **Ветки:** RHEL — платная подписка с длительной поддержкой; Rocky/Alma — бинарно-совместимые бесплатные клоны; Fedora — быстрый цикл (примерно каждые 6 месяцев), часто используется как «полигон» для RHEL.
- **Версии:** `epoch:version-release.arch`, например `1:2.3.4-5.el9.x86_64`.

### Общие принципы репозиториев

Репозиторий — это сервер (HTTP/HTTPS/FTP/file) с:

- **метаданными** (списки пакетов, версии, зависимости, контрольные суммы, подписи);
- **файлами пакетов**;
- **ключами GPG** для проверки подписи.

Клиент скачивает метаданные (`apt-get update`, `dnf makecache`), выбирает пакеты и зависимости, проверяет подписи и устанавливает. **`apt-get update` обновляет только списки доступных пакетов, а не сами программы**; `apt-get upgrade`/`dist-upgrade` (или `apt full-upgrade`) устанавливает новые версии; `dnf upgrade` делает и то, и другое. Важно понимать разницу, особенно в скриптах.

### Компоненты репозиториев Debian/Ubuntu

- **`main`** — свободное ПО, поддерживаемое командой дистрибутива;
- **`contrib`** — свободное ПО, зависящее от несвободных компонентов;
- **`non-free`** — несвободные пакеты;
- **`non-free-firmware`** (Debian 12+) — несвободные прошивки;
- **`universe`/`multiverse`/`restricted`** в Ubuntu — community/несвободные/проприетарные драйверы.

### Формат источников APT

Классический `/etc/apt/sources.list`:

```text
deb http://deb.debian.org/debian bookworm main contrib non-free-firmware
deb http://deb.debian.org/debian bookworm-updates main contrib non-free-firmware
deb http://security.debian.org/debian-security bookworm-security main contrib non-free-firmware
```

Современный deb822-формат `/etc/apt/sources.list.d/debian.sources` (используется в Debian 12):

```text
Types: deb
URIs: http://deb.debian.org/debian
Suites: bookworm bookworm-updates
Components: main
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg

Types: deb
URIs: http://deb.debian.org/debian-security
Suites: bookworm-security
Components: main
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
```

Поля:

- `Types`/`deb` — бинарные пакеты (`deb-src` — исходники);
- `URIs`/URI — зеркало;
- `Suites`/`suite` — ветка (`bookworm`, `bookworm-updates`, `bookworm-security`);
- `Components` — компоненты (`main`, `contrib`, `non-free`, `non-free-firmware`);
- `Signed-By` — ключ, которым должна быть подписана база репозитория.

Ключи лежат в `/usr/share/keyrings/` (подписанные пакетные) и `/etc/apt/keyrings/` (добавленные администратором); старый `/etc/apt/trusted.gpg.d/` тоже встречается. Не отключайте проверку подписей (`[trusted=yes]` — только осознанно и временно).

В контейнере `posix-lab` при сборке используется snapshot-репозиторий Debian (см. комментарий в `debian.sources`); это обеспечивает воспроизводимость сборки. Для установки новых пакетов в работающем контейнере нужен интернет (или локальное зеркало).

---

## 3. `dpkg` и `apt` на практике

### `dpkg`: локальная база и `.deb`

```bash
dpkg -l                          # список установленных пакетов (ii = установлен)
dpkg -l | grep -E '^ii\s+(bash|jq|python3)\b'
dpkg -s bash                     # статус и метаданные пакета
dpkg -L bash                     # файлы, принадлежащие пакету
dpkg -S /usr/bin/jq              # какой пакет владеет файлом
dpkg -S /usr/bin/ls
dpkg --get-selections | head     # сохранённый список
sudo dpkg -i ./hello-lab_1.0_all.deb   # установить локальный .deb (зависимости не подтянет!)
sudo dpkg -r hello-lab           # удалить (оставить конфиги)
sudo dpkg -P hello-lab           # удалить вместе с конфигами (purge)
sudo dpkg --configure -a         # донастроить пакеты после сбоя
```

Пример вывода:

```text
$ dpkg -l | grep -E '^ii\s+(bash|jq|python3)\b'
ii  bash                          5.2.15-2+b13                   amd64        GNU Bourne Again SHell
ii  jq                            1.6-2.1+deb12u3                amd64        lightweight and flexible command-line JSON processor
ii  python3                       3.11.2-1+b1                    amd64        interactive high-level object-oriented language (default python3 version)
$ dpkg -s bash
Package: bash
Essential: yes
Status: install ok installed
Priority: required
Section: shells
Installed-Size: 7164
Maintainer: Matthias Klose <doko@debian.org>
Architecture: amd64
Version: 5.2.15-2+b13
$ dpkg -S /bin/ls
coreutils: /bin/ls
$ dpkg -L bash | head -n 5
/.
/bin
/bin/bash
/etc
/etc/bash.bashrc
```

**Как читать вывод.**

- В `dpkg -l` первый столбец — двухбуквенный статус: `ii` — пакет установлен и настроен (`rc` — удалён, остались конфиги, `un` — не установлен). Далее идут имя, версия, архитектура (`amd64`) и краткое описание. Строка `bash-completion` тоже начинается с `bash`, поэтому в фильтре важен якорь и точный шаблон.
- `dpkg -s bash` печатает метаданные из `/var/lib/dpkg/status`: `Status: install ok installed`, `Essential`, `Priority`, `Section`, `Installed-Size`, `Maintainer`, `Architecture`, `Version`. Если пакет удалён, `dpkg -s` вернёт ошибку `package ... is not installed`.
- `dpkg -S /bin/ls` отвечает `coreutils: /bin/ls`: файл принадлежит пакету `coreutils`. Важная тонкость Debian: `/bin` — симлинк на `/usr/bin`, но зарегистрированный путь в базе — `/bin/ls`, поэтому `dpkg -S /usr/bin/ls` может не найти совпадения, хотя файл там доступен; используйте `readlink -f` или проверяйте оба пути.
- `dpkg -L bash` перечисляет все файлы пакета, включая каталоги (`/.`, `/bin`, `/etc`) и симлинк `/bin/bash`; `head` оставляет первые строки. Список зависит от версии пакета.

Статусы в `dpkg -l`: `ii` — установлен и настроен, `rc` — удалён, но остались конфиги, `un` — неизвестен/не установлен, `iU`/`iF` — установлен, но не настроен/сбой. Если `dpkg -i` сообщает о неудовлетворённых зависимостях, используйте `sudo apt-get -f install` или `sudo apt install ./package.deb` (современный apt умеет доустановить зависимости из репозиториев).

### `apt`/`apt-get`

```bash
sudo apt-get update               # обновить списки пакетов из репозиториев
apt-cache policy bash             # доступные версии и откуда
apt-cache show jq | head -n 30    # описание пакета
apt-cache depends jq              # прямые зависимости
apt-cache rdepends --installed jq # кто зависит от jq среди установленных
apt-cache search nginx            # поиск по описанию/имени
apt list --installed | head       # список установленных (новый apt)
sudo apt-get install -y jq        # установить
sudo apt-get install -y --reinstall jq   # переустановить
sudo apt-get upgrade              # обновить установленные пакеты (без удаления)
sudo apt-get full-upgrade         # обновить с возможным удалением/заменой (осторожно)
sudo apt-get remove jq            # удалить пакет, оставить конфиги
sudo apt-get purge jq             # удалить с конфигами
sudo apt-get autoremove --purge   # удалить ненужные зависимости и конфиги
sudo apt-get clean                # очистить кэш .deb
```

Пример вывода:

```text
$ apt-cache policy bash
bash:
  Installed: 5.2.15-2+b13
  Candidate: 5.2.15-2+b13
  Version table:
 *** 5.2.15-2+b13 100
        100 /var/lib/dpkg/status
$ apt-cache depends jq
jq
  Depends: libjq1
  Depends: libc6
$ apt list --installed | head -n 4
Listing...
adduser/now 3.134 all [installed,local]
apt/now 2.6.2 amd64 [installed,local]
base-files/now 12.4+deb12u15 amd64 [installed,local]
```

**Как читать вывод.**

- В `apt-cache policy bash` `Installed` — установленная версия, `Candidate` — версия, которую поставит `apt-get install` (может быть новее установленной). `***` отмечает выбранную/установленную версию, `100` и `/var/lib/dpkg/status` означают приоритет 100 из локальной базы; если бы было доступно обновление из репозитория, появились бы строки с `http://deb.debian.org/...` и приоритетом `500`/`990`. В этом контейнере список репозиториев отключён/не обновлён, поэтому кандидат совпадает с установленным.
- `apt-cache depends jq` показывает прямые зависимости (`libjq1`, `libc6`) с отступом; полный граф с версиями и `Recommends` можно увидеть `apt-cache showpkg`/`apt depends`. `apt-cache rdepends --installed jq` показал бы, какие установленные пакеты зависят от `jq` (обычно пусто).
- `apt list --installed` печатает `имя/ветка версия архитектура [статус]`; `[installed,local]` означает, что пакет установлен и не привязан к доступному в списках репозиторию. `Listing...` — служебная строка, её удобно отфильтровать `head`/`grep`.

`apt` (новая команда) удобнее для интерактивного использования и выводит прогресс/предупреждения; `apt-get` стабильнее для скриптов (не меняет поведение между версиями). В скриптах используйте `apt-get -y` и не полагайтесь на интерактивные вопросы.

Полезно помнить:

- `apt-get update` не устанавливает обновления, только обновляет индексы;
- `apt-get install` не обновляет уже установленные пакеты без `--only-upgrade`/`upgrade`;
- кэш пакетов лежит в `/var/cache/apt/archives/`, списки — в `/var/lib/apt/lists/`;
- `/etc/apt/preferences.d/` и `apt-cache policy` управляют приоритетами (pinning) между репозиториями;
- добавление стороннего репозитория — это доверие его ключу и мейнтейнерам; не добавляйте случайные PPA/репозитории в продакшене без проверки;
- держите систему в актуальном состоянии (особенно security-обновления); в Debian/Ubuntu есть `unattended-upgrades` (можно настроить автоматические security-обновления).

---

## 4. Устройство `.deb` и создание собственного пакета

`.deb` — это **ar-архив** из трёх частей:

1. `debian-binary` — строки с версией формата (обычно `2.0\n`);
2. `control.tar.*` — метаданные и скрипты управления (`control`, `md5sums`, `conffiles`, `preinst`, `postinst`, `prerm`, `postrm`, `triggers`);
3. `data.tar.*` — файловая система пакета (пути относительно корня, например `./usr/local/bin/hello-lab`).

Сжатие `control.tar`/`data.tar` может быть `gz`, `xz`, `zst` (в новых версиях); смотрите `ar t package.deb`.

```bash
file hello-lab_1.0_all.deb
ar t hello-lab_1.0_all.deb
ar p hello-lab_1.0_all.deb data.tar.xz | tar -tJ | head
```

Пример вывода:

```text
$ file hello-lab_1.0_all.deb
hello-lab_1.0_all.deb: Debian binary package (format 2.0)
$ ar t hello-lab_1.0_all.deb
debian-binary
control.tar.xz
data.tar.xz
$ ar p hello-lab_1.0_all.deb data.tar.xz | tar -tJ | head
./
./usr/
./usr/local/
./usr/local/bin/
./usr/local/bin/hello-lab
```

**Как читать вывод.** `file` определяет формат как `Debian binary package (format 2.0)` — это `ar`-архив. `ar t` перечисляет три члена: `debian-binary` (строка `2.0`), `control.tar.xz` (метаданные `DEBIAN/control`, скрипты) и `data.tar.xz` (файлы пакета); расширение `.xz` показывает сжатие, в других пакетах может быть `.gz`/`.zst`. `ar p ... | tar -tJ` извлекает `data.tar.xz` в stdout и перечисляет его содержимое без распаковки на диск: `./` — корень, далее каталоги и `./usr/local/bin/hello-lab`. Так можно безопасно посмотреть, что установит `.deb`, до запуска `dpkg -i`.

### Поля `DEBIAN/control`

Минимальный пример:

```text
Package: hello-lab
Version: 1.0
Section: utils
Priority: optional
Architecture: all
Maintainer: Lab <lab@example.local>
Description: Educational hello package
 A longer description can span multiple lines,
 with continuation lines starting with a space.
```

Поля:

- **Package** — имя пакета (строчные буквы, цифры, `+-.`);
- **Version** — версия (см. правила версионирования);
- **Architecture** — `amd64`, `arm64`, `all` (архитектурно-независимый), `source`;
- **Maintainer** — контакт мейнтейнера (обязателен в Debian-политике);
- **Description** — краткое описание (первая строка) и расширенное (с отступом);
- **Depends**, **Pre-Depends**, **Recommends**, **Suggests**, **Enhances** — зависимости;
- **Conflicts**, **Breaks**, **Replaces**, **Provides** — конфликты/замещение/виртуальные пакеты;
- **Section**, **Priority**, **Homepage**, **Installed-Size** — метаданные.

Зависимости:

- `Depends: libc6 (>= 2.36)` — обязательная зависимость; пакет не будет настроен без неё;
- `Pre-Depends` — зависимость, необходимая до распаковки (редко, осторожно);
- `Recommends` — устанавливается по умолчанию, но не критична;
- `Suggests` — необязательная;
- `Provides: mail-transport-agent` — виртуальный пакет (несколько реализаций);
- `Conflicts`, `Breaks`, `Replaces` — управление сосуществованием.

### Сборка вручную через `dpkg-deb`

Структура:

```text
hello-lab-pkg/
├── DEBIAN/
│   └── control
└── usr/
    └── local/
        └── bin/
            └── hello-lab
```

```bash
mkdir -p pkg/DEBIAN pkg/usr/local/bin
# создать pkg/DEBIAN/control
# создать pkg/usr/local/bin/hello-lab
chmod 755 pkg/usr/local/bin/hello-lab

dpkg-deb --build pkg hello-lab_1.0_all.deb
dpkg-deb --info hello-lab_1.0_all.deb
dpkg-deb --contents hello-lab_1.0_all.deb
sudo dpkg -i hello-lab_1.0_all.deb
hello-lab
dpkg -s hello-lab | head
dpkg -L hello-lab
sudo dpkg -r hello-lab
```

Пример сборки и установки собственного пакета:

```text
$ dpkg-deb --build pkg hello-lab_1.0_all.deb
dpkg-deb: building package 'hello-lab' in 'hello-lab_1.0_all.deb'.
$ dpkg-deb --contents hello-lab_1.0_all.deb
drwxr-xr-x lab/lab         0 Dec 19 12:00 ./
drwxr-xr-x lab/lab         0 Dec 19 12:00 ./usr/
drwxr-xr-x lab/lab         0 Dec 19 12:00 ./usr/local/
drwxr-xr-x lab/lab         0 Dec 19 12:00 ./usr/local/bin/
-rwxr-xr-x lab/lab        35 Dec 19 12:00 ./usr/local/bin/hello-lab
$ sudo dpkg -i hello-lab_1.0_all.deb
Selecting previously unselected package hello-lab.
(Reading database ... 18234 files and directories currently installed.)
Preparing to unpack hello-lab_1.0_all.deb ...
Unpacking hello-lab (1.0) ...
Setting up hello-lab (1.0) ...
$ hello-lab
Привет из hello-lab!
$ dpkg -s hello-lab | head -n 4
Package: hello-lab
Status: install ok installed
Priority: optional
Section: utils
```

**Как читать вывод.**

- `dpkg-deb --build` печатает итоговое имя `.deb`. `--contents` показывает содержимое `data.tar`: пути (`./usr/local/bin/hello-lab`), права (`-rwxr-xr-x`), владельца/группу (`lab/lab` без `--root-owner-group`), размер и дату. Для системного пакета владелец должен быть `root/root` — соберите с `dpkg-deb --root-owner-group` или через `fakeroot`.
- `dpkg -i` выводит этапы `Unpacking` (распаковка `data.tar`) и `Setting up` (настройка, вызов `postinst`), затем `hello-lab` запускается и печатает строку из установленного файла.
- `dpkg -s hello-lab` подтверждает `Status: install ok installed`. Если бы не хватало зависимости, `dpkg -i` вывел бы `dependency problems - leaving unconfigured` и `Status: install ok unpacked`, а `dpkg -s`/`dpkg -l` показали бы `iU`; лечится `sudo apt-get -f install` или установкой через `apt install ./hello-lab_1.0_all.deb`. Строки прогресса и число файлов в вашей системе будут другими.

Права и владелец в `data.tar` берутся из файлов в каталоге сборки (для системных файлов владелец обычно root; при сборке от непривилегированного пользователя используйте `fakeroot` или `dpkg-deb --root-owner-group`, чтобы файлы в архиве принадлежали `root:root`). Не забудьте `chmod 755` для бинарников и `644` для документации.

Для полноценного Debian-пакета используют `debian/`-каталог (`control`, `changelog`, `rules`, `copyright`, `install`, `postinst` и т.д.) и инструменты `dpkg-buildpackage`, `debuild`, `dh` (debhelper). Для учебной задачи достаточно `dpkg-deb`.

### Maintainer scripts

Скрипты в `DEBIAN/` выполняются при установке/удалении:

- `preinst` — до распаковки;
- `postinst` — после распаковки/настройки;
- `prerm` — перед удалением;
- `postrm` — после удаления.

Они должны быть идемпотентными, обрабатывать аргументы (`configure`, `remove`, `purge`, `upgrade`), не падать при повторном запуске и не требовать интерактивного ввода. Ошибки в maintainer-скриптах — частая причина «сломанных» установок.

---

## 5. RPM и другие форматы (кратко)

`.rpm` содержит метаданные (заголовок), подпись и cpio-архив (payload) с файлами. Команды:

```bash
rpm -qa | head
rpm -qi bash
rpm -ql bash | head
rpm -qf /usr/bin/ls
rpm -qp --requires package.rpm
sudo rpm -ivh package.rpm       # установить (без автоматических зависимостей)
sudo dnf install ./package.rpm  # установить с зависимостями
sudo dnf remove package
sudo dnf upgrade
```

Сборка RPM — `rpmbuild` с `.spec`-файлом (секции `%prep`, `%build`, `%install`, `%files`, `%changelog`), а также `mock`/`copr`/`OBS`. В Debian-контейнере `rpm` обычно не установлен, поэтому практика 8 только фиксирует различия.

---

## 6. `snap`, `flatpak`, `AppImage`: альтернативные способы доставки

### Snap

- пакеты `.snap` (squashfs), обычно устанавливаются из Snap Store;
- **строгий sandbox** (AppArmor/seccomp) и собственные runtime-зависимости (base snap);
- автоматические обновления (можно откладывать/закреплять ревизии);
- демон `snapd` и loop-устройства; на серверах/в контейнерах часто нежелательны;
- команды: `snap find`, `snap install`, `snap list`, `snap refresh`, `snap remove`.

### Flatpak

- приложения в sandbox (bubblewrap), runtime и SDK отдельно;
- репозитории (Flathub), права через portals (доступ к файлам, сети, устройствам);
- хорошо подходит для GUI-приложений на разных дистрибутивах;
- команды: `flatpak remote-add`, `flatpak install`, `flatpak run`, `flatpak list`, `flatpak update`.

### AppImage

- один исполняемый файл, содержащий приложение и зависимости (FUSE/`--appimage-extract-and-run` для монтирования);
- не требует установки/root, но нет единого механизма обновлений/интеграции (AppImageUpdate и т.п. — отдельно);
- удобно для распространения небольших утилит, но проверять источник и целостность нужно самостоятельно.

### Сравнение с системными пакетами и контейнерами

| Подход | Плюсы | Минусы |
| --- | --- | --- |
| `.deb`/`.rpm` из репозитория | интеграция с ОС, обновления безопасности, зависимости, политика | зависит от дистрибутива/версии; конфликты библиотек |
| Исходники | последняя версия, контроль опций сборки | долго, нужны build-deps, обслуживание вручную |
| Snap/Flatpak | изоляция, самодостаточность, кросодистрибутивность | размер, auto-updates, sandbox-ограничения, дополнительный демон |
| AppImage | один файл, без установки | обновления/интеграция/безопасность на пользователе |
| Docker-образ | изоляция всего окружения, воспроизводимость, деплой | это не пакет ОС; нужно обновлять базовые образы и сканировать уязвимости |

---

## 7. Docker-образ как tar-архив и связь с пакетами

Docker-образ — не «магический» объект, а набор файлов и метаданных. `docker save` создаёт **tar-архив**, внутри которого:

- `manifest.json` (в классическом формате Docker) — описание образов, тегов, конфигов и слоёв;
- `repositories` (иногда) — теги;
- конфигурационные JSON-файлы (`<id>.json`) — метаданные образа: `Env`, `Cmd`, `Entrypoint`, `User`, `WorkingDir`, история;
- каталоги/файлы слоёв (`<layer-id>/layer.tar`, `VERSION`, `json`) — файловые системы слоёв.

В новых версиях Docker/OCI встречается **OCI Image Layout**: `oci-layout`, `index.json`, `blobs/sha256/<digest>` (манифесты, конфиги, слои). `docker save` может выдавать разные форматы в зависимости от версии; смотрите `tar -tf` и ищите `manifest.json` или `oci-layout`/`index.json`.

```bash
docker save -o /tmp/posix-lab-image.tar posix-lab
tar -tf /tmp/posix-lab-image.tar | head -n 30
mkdir -p /tmp/posix-lab-image
tar -xf /tmp/posix-lab-image.tar -C /tmp/posix-lab-image
find /tmp/posix-lab-image -maxdepth 2 -type f | head
jq . /tmp/posix-lab-image/manifest.json 2>/dev/null | head -n 60
docker load -i /tmp/posix-lab-image.tar
```

Пример структуры архива (имена слоёв зависят от версии Docker и образа):

```text
$ docker save -o /tmp/posix-lab-image.tar posix-lab
$ tar -tf /tmp/posix-lab-image.tar | head -n 10
manifest.json
repositories
3a2f4c9d8e1b.json
7b6a5f4e3d2c/layer.tar
7b6a5f4e3d2c/VERSION
7b6a5f4e3d2c/json
$ tar -xOf /tmp/posix-lab-image.tar manifest.json | jq '.[0].Config'
"3a2f4c9d8e1b.json"
$ tar -xOf /tmp/posix-lab-image.tar repositories | jq .
{
  "posix-lab": {
    "latest": "sha256:95448db644e71d0fc4583777f9492918fb5190c40638e786f207af2d4dcb3ad"
  }
}
```

**Как читать вывод.**

- `docker save` создаёт обычный tar. В классическом формате в корне лежат `manifest.json`, `repositories`, конфиг `<id>.json` и каталоги слоёв `<layer-id>/` с `layer.tar`, `VERSION`, `json`. В новых версиях возможен OCI-layout (`oci-layout`, `index.json`, `blobs/sha256/...`) — тогда ищите эти имена вместо `manifest.json`.
- `manifest.json` — массив записей об образах: `Config` указывает на JSON-файл с метаданными (`Env`, `Cmd`, `Entrypoint`, `User`, `WorkingDir`, история), а `Layers` — список tar-слоёв по порядку. `repositories` связывает тег (`posix-lab:latest`) с digest образа; digest — SHA-256 всего манифеста, по нему образ можно закрепить (`image@sha256:...`).
- `docker load -i` читает этот tar и регистрирует образ/теги в локальном Docker; повторная загрузка того же образа не создаёт дублей. Размер архива и digest у вас будут другими; каждый слой соответствует `RUN`/`COPY`/`ADD` в Dockerfile.

Слои соответствуют инструкциям `RUN`, `COPY`, `ADD` в Dockerfile (и базовым слоям `FROM`): каждый слой — изменения файловой системы относительно предыдущего. При запуске контейнера поверх образа создаётся **изменяемый верхний слой** (copy-on-write); контейнер = образ (read-only слои) + верхний слой + метаданные/процесс. `docker commit` сохраняет верхний слой как новый слой образа (но это плохо воспроизводимо; правильнее Dockerfile).

Связь с пакетами:

- внутри образа Debian/Ubuntu лежит база `dpkg` и пакеты, установленные через `apt-get` при сборке;
- `apt-get install` в `RUN` создаёт слой с установленными файлами; чтобы уменьшить размер, в том же `RUN` очищают `/var/lib/apt/lists/*` и кэш;
- **нельзя** просто скопировать `.deb` и ожидать, что зависимости волшебным образом появятся — их нужно установить в образе;
- для воспроизводимости фиксируют базовый образ по digest (`FROM debian:bookworm-slim@sha256:...`) и версии пакетов, используют snapshot-репозитории (как в учебном Dockerfile);
- уязвимости в базовом образе/пакетах требуют пересборки и обновления образа, а не только обновления хоста.

Практика 8 (задача 2.3) предлагает распаковать `docker save` и посмотреть слои/manifest — это лучший способ понять, что образ — это архив.

---

## 8. Безопасность цепочки поставок и обновлений

- **Проверяйте подписи репозиториев** (GPG); не используйте `[trusted=yes]` и `--allow-unauthenticated` без крайней необходимости.
- **Скачивайте исходники с официальных сайтов/зеркал**, проверяйте контрольные суммы и подписи (GPG), фиксируйте версии.
- **Осторожно с `curl | bash`** — вы выполняете произвольный код от root/пользователя без проверки; скачайте, прочитайте, проверьте сумму/подпись.
- **Обновления безопасности** важнее новых версий: подписывайтесь на advisories, настройте `unattended-upgrades`/`dnf-automatic` с уведомлениями, тестируйте на стенде.
- **Минимизируйте пакеты** в образах/системах: меньше софта — меньше уязвимостей; используйте `--no-install-recommends` в Dockerfile, удаляйте сборочные зависимости (multi-stage build).
- **Не запускайте `make install`/`dpkg -i`/`rpm -ivh` от root без понимания**, что устанавливается и какие maintainer-скрипты выполняются (их можно посмотреть `dpkg-deb -e`/`rpm -qp --scripts`).
- **Проверяйте `PATH` и имена пакетов**: подмена пакета/репозитория или установка из недоверенного PPA — риск.
- Для Docker: используйте доверенные базовые образы, пиньте digest, сканируйте уязвимости (`trivy`, `grype`, `docker scout`), не кладите секреты в слои.

---

## 9. Типичные ошибки

1. **Путать `apt-get update` и `apt-get upgrade`.** Первое обновляет списки, второе — пакеты.
2. **`dpkg -i` без зависимостей.** Установка падает с `dependency problems`; используйте `apt install ./file.deb` или `apt-get -f install`.
3. **Собирать `.deb` от обычного пользователя без `--root-owner-group`/`fakeroot`.** Файлы в пакете получают владельца `lab` вместо root.
4. **Нет табуляции в Makefile.** `Makefile:3: *** missing separator` — классическая ошибка.
5. **Забыть build-dependencies/`-dev` пакеты.** Заголовки не найдены при компиляции.
6. **`sudo make install` в `/usr/local` без учёта в пакетном менеджере.** Потом невозможно понять, откуда файл и как его обновить.
7. **Отключать проверку GPG ради установки.** Открывает дверь подмене пакетов.
8. **Использовать `--allow-unauthenticated`, случайные PPA и `curl | bash`.** Риск компрометации.
9. **Считать `.deb` и Docker-образ одним и тем же.** `.deb` ставится в ОС и следует её зависимостям; образ содержит свою ФС/пакеты и изолирован.
10. **Не чистить кэш apt в Dockerfile.** Образ раздувается; объединяйте `apt-get update && apt-get install && rm -rf /var/lib/apt/lists/*` в одном `RUN`.
11. **Не проверять, какие maintainer-скрипты выполняет пакет.** Пакет может делать что угодно от root.

---

## 10. Что запомнить

- Исходник проходит препроцессинг → компиляцию → ассемблирование → линковку; `make` управляет зависимостями, но требует табуляции в командах.
- Debian/Ubuntu/Astra: `.deb`, `dpkg` (локально) + `apt`/`apt-get` (репозитории и зависимости). RHEL/Fedora/Rocky/Alma/openSUSE: `.rpm`, `rpm` + `dnf`/`yum`/`zypper`.
- Репозиторий = метаданные + пакеты + GPG-подписи; `apt-get update` обновляет только индексы, `upgrade` — пакеты.
- `.deb` — ar-архив из `debian-binary`, `control.tar.*`, `data.tar.*`; `DEBIAN/control` задаёт имя, версию, архитектуру, зависимости; `dpkg-deb --build` собирает пакет.
- `snap`/`flatpak`/`AppImage` — альтернативные форматы с изоляцией/самодостаточностью, но со своими компромиссами.
- Docker-образ — tar-архив слоёв и метаданных (manifest/config/OCI layout); слои соответствуют инструкциям Dockerfile, контейнер добавляет изменяемый верхний слой.
- Безопасность: проверяйте подписи/суммы, обновляйте security-пакеты, минимизируйте состав, не выполняйте непроверенный код от root, пиньте версии/digest.

## 11. Проверьте себя

1. Перечислите этапы превращения `hello.c` в исполняемый файл и команды `gcc` для каждого этапа.
2. Чем статическая библиотека отличается от разделяемой? Что показывает `ldd`?
3. Почему в Makefile команды должны начинаться с табуляции? Что делают `$@`, `$<`, `$^`?
4. Чем `apt-get update` отличается от `apt-get upgrade`? Почему `dpkg -i` может не доустановить зависимости?
5. Какие поля обязательны в `DEBIAN/control`? Что означают `Depends`, `Recommends`, `Provides`?
6. Из каких частей состоит `.deb`? Как посмотреть его содержимое без установки?
7. Чем `snap`/`flatpak`/`AppImage` отличаются от `.deb`? В каких случаях они уместны, а в каких — нет?
8. Что находится внутри tar-архива, созданного `docker save`? Чем слой образа отличается от контейнера?
9. Почему в Dockerfile `apt-get update` и `apt-get install` объединяют в одном `RUN` и очищают `/var/lib/apt/lists/*`?
10. Как проверить подлинность скачанного исходника/пакета и почему `curl | bash` опасен?
