# Практика 11. Скрипты bash

**Окружение:** специальный контейнер `posix-lab-practice-11` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/11` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 11 подготовлен специальный образ `posix-lab-practice-11` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/11-bash-scripts/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/11` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./11-bash-scripts/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 11-bash-scripts/practice/practice.sh
./11-bash-scripts/practice/practice.sh
```

Windows PowerShell:

```powershell
.\11-bash-scripts\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\11-bash-scripts\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-11` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/11`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/11-bash-scripts/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-11 bash -lc 'pwd; ls -l /lab/plan.md /lab/11-bash-scripts/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/11
cd /tmp/posix-practice/11
```

---

## Уровень 1. Повторение и закрепление

### 11.1. Shebang, `chmod`, `chown`, `/usr/bin/env`

```bash
cat > hello-env.sh <<'EOF'
#!/usr/bin/env bash
printf 'hello from %s, bash=%s\n' "$0" "${BASH_VERSION:-не bash}"
EOF
cat > hello-sh.sh <<'EOF'
#!/bin/sh
printf 'hello from %s\n' "$0"
EOF
cat > no-shebang.sh <<'EOF'
echo "no shebang script"
EOF
chmod +x hello-env.sh hello-sh.sh no-shebang.sh

head -n 1 hello-env.sh hello-sh.sh
file hello-env.sh
./hello-env.sh
./hello-sh.sh
bash hello-env.sh
sh hello-sh.sh
bash no-shebang.sh
env -i PATH=/usr/bin:/bin ./hello-env.sh

sudo chown root:root hello-sh.sh
ls -l hello-sh.sh
./hello-sh.sh
echo "# edit" >> hello-sh.sh || echo "lab не может изменить файл root"
sudo chown lab:lab hello-sh.sh
```

`chmod +x` добавляет право выполнения. Shebang задаёт интерпретатор; `#!/usr/bin/env bash` ищет `bash` в `PATH`, поэтому зависит от окружения. Без shebang прямой запуск может сработать как fallback в некоторых оболочках, но не является надёжным способом. Владелец файла (`chown`) и права определяют, кто может его изменять и запускать.

### 11.2. `sh`, `bash`, `zsh`: практические отличия

```bash
command -v sh bash dash zsh || true
sh -c 'echo "sh: BASH_VERSION=${BASH_VERSION:-нет}"; a=(1 2); echo "${a[@]}"' 2>&1 || echo "sh (dash) не поддерживает массивы"
bash -c 'a=(1 2 3); echo "bash: ${a[@]}, версия ${BASH_VERSION}"'
zsh --version 2>/dev/null || echo "zsh не установлен — помните, что в нём другой синтаксис массивов и опции"

ls -l /bin/sh
```

В Debian `/bin/sh` — это `dash` (POSIX sh), а не bash. В bash есть массивы, `[[ ]]`, `(( ))`, `local`, `mapfile`, `BASH_SOURCE`, `set -o pipefail`. Если скрипт должен работать в POSIX sh, не используйте bash-расширения; если нужен bash — указывайте `#!/usr/bin/env bash` и не запускайте скрипт через `sh`.

### 11.3. Строгий режим и `trap`

```bash
cat > strict-demo.sh <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail

tmp=""
cleanup() {
    local code=$?
    if [[ -n "${tmp:-}" ]]; then
        rm -rf -- "$tmp"
        printf 'EXIT trap: code=%d, временный каталог удалён\n' "$code" >&2
    fi
}
on_error() {
    local code=$?
    printf 'ERR trap: line=%s code=%d cmd=%s\n' "$LINENO" "$code" "$BASH_COMMAND" >&2
    return "$code"
}
trap cleanup EXIT
trap on_error ERR

tmp="$(mktemp -d)"
echo "tmp=$tmp" >&2
false
echo "недостижимо"
EOF
chmod +x strict-demo.sh
./strict-demo.sh
echo "код возврата: $?"
bash -x ./strict-demo.sh 2>&1 | head -n 20
```

Разберите, что произошло: `set -e` остановил выполнение на `false`, `ERR`-ловушка напечатала строку и команду, `EXIT`-ловушка удалила временный каталог. Для ожидаемых ошибок используйте `if cmd; then ... else ... fi` или `cmd || true`, а не отключайте `set -e` на весь скрипт.

### 11.4. `pushd` / `popd`

```bash
mkdir -p dirs/a dirs/b/sub dirs/c
pushd dirs/a >/dev/null
pwd
pushd ../b/sub >/dev/null
pwd
dirs -v
popd >/dev/null
pwd
popd >/dev/null
pwd

cat > pushd-demo.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

start="$PWD"
pushd dirs/b >/dev/null
printf 'внутри: %s\n' "$PWD"
popd >/dev/null
printf 'вернулись: %s (совпадает: %s)\n' "$PWD" "$([[ "$PWD" == "$start" ]] && echo да || echo нет)"
EOF
chmod +x pushd-demo.sh
./pushd-demo.sh
```

`pushd`/`popd` — встроенные команды bash, а не POSIX sh. Они удобны для временного перехода в каталог и гарантированного возврата; в скриптах подавляйте вывод `pushd >/dev/null`, чтобы не засорять `stdout`.

### 11.5. Переменные: подстановки, значения по умолчанию, экранирование

```bash
name="Михаил"
printf 'name=%s len=%d\n' "$name" "${#name}"

unset empty
printf 'default: <%s>\n' "${empty:-значение-по-умолчанию}"
printf 'assign: <%s>\n' "${empty:=присвоено}"
printf 'empty после assign: <%s>\n' "$empty"
printf 'alt при непустом: <%s>\n' "${name:+есть значение}"
( unset required; echo "${required:?нужно задать required}" ) 2>&1 || echo "сработала проверка :?"

path="/home/lab/projects/report.tar.gz"
printf 'basename=%s\n' "${path##*/}"
printf 'dirname=%s\n' "${path%/*}"
printf 'без расширений=%s\n' "${path%%.*}"
printf 'без одного расширения=%s\n' "${path%.*}"
printf 'replace=%s\n' "${path/projects/work}"
printf 'slice=%s\n' "${name:0:3}"
printf 'last=%s\n' "${name: -1}"

word="Hello-Lab"
printf 'lower=%s upper=%s\n' "${word,,}" "${word^^}"

unset maybe_set
printf 'maybe_set задана? <%s>\n' "${maybe_set+да}"
maybe_set=""
printf 'maybe_set задана пустой? <%s>\n' "${maybe_set+да}"
[[ -v maybe_set ]] && echo "[[ -v ]] видит maybe_set"
```

Обратите внимание на пробел в `${name: -1}`: без него `:-1` будет интерпретировано как значение по умолчанию `-1`. `${var:?message}` завершает текущую оболочку/подоболочку с ошибкой, если переменная не задана или пуста.

### 11.6. Кавычки, пробелы, массивы, подстановка команд

```bash
bad="one two"
printf 'без кавычек: '; printf '<%s>' $bad; echo
printf 'в кавычках: '; printf '<%s>' "$bad"; echo
printf 'литерал: %s\n' '$HOME не раскрывается'
escaped=$'строка1\nстрока2\tконец'
printf '%s\n' "$escaped"
printf 'quoted: %q\n' "$bad"

files=("отчёт за март.txt" "file with spaces.txt" "third.txt")
printf 'count=%d\n' "${#files[@]}"
printf '<%s>\n' "${files[@]}"
printf 'first=<%s>\n' "${files[0]}"
files+=("четвёртый.txt")
printf 'после append: count=%d last=<%s>\n' "${#files[@]}" "${files[-1]}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
lines="$(wc -l < /etc/passwd)"
printf 'stamp=%s lines=%s\n' "$stamp" "$lines"
```

Всегда заключайте расширения переменных в двойные кавычки, если не нужна намеренная разбивка по пробелам или glob. Массив раскрывайте как `"${arr[@]}"`, а не `${arr[@]}` или `$arr`. Подстановка команд `$(...)` убирает завершающие переводы строк.

### 11.7. Ветвления, циклы, логические операторы

```bash
x=5
if (( x > 3 )); then
    echo "x > 3"
else
    echo "x <= 3"
fi

if [[ -n "${HOME:-}" && -d "$HOME" ]]; then
    echo "HOME задан и является каталогом"
fi

for item in alpha beta "gamma delta"; do
    printf '<%s>\n' "$item"
done

for ((i = 1; i <= 3; i++)); do
    echo "i=$i"
done

n=0
while (( n < 3 )); do
    echo "n=$n"
    n=$((n + 1))
done

case "start" in
    start|run) echo "запуск" ;;
    stop)      echo "остановка" ;;
    *)         echo "неизвестная команда" ;;
esac

value="release-42"
if [[ "$value" =~ ^release-([0-9]+)$ ]]; then
    echo "версия=${BASH_REMATCH[1]}"
else
    echo "не подходит"
fi

touch a.txt "b c.txt"
for f in *.txt; do
    [[ -e "$f" ]] || continue
    printf 'файл: <%s>\n' "$f"
done
```

`[[ ... ]]` — конструкция bash с безопасным разбором слов и регулярными выражениями; `(( ... ))` — арифметика; `case` — сопоставление с шаблонами. В цикле по glob проверяйте `[[ -e "$f" ]]`, чтобы при отсутствии файлов шаблон не остался буквальной строкой `*.txt`.

### 11.8. Функции и `local`

```bash
cat > functions-demo.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

greet() {
    local name="${1:-мир}"
    local punctuation="${2:-!}"
    printf 'Привет, %s%s\n' "$name" "$punctuation"
}

add() {
    local a="$1"
    local b="$2"
    printf '%d\n' "$((a + b))"
}

fail_if_missing() {
    local file="$1"
    if [[ ! -f "$file" ]]; then
        printf 'ошибка: нет файла %s\n' "$file" >&2
        return 1
    fi
}

x=global
show_scope() {
    local x=local
    echo "внутри функции x=$x"
}
show_scope
echo "снаружи функции x=$x"

greet "Анна" "!"
greet
sum="$(add 2 3)"
echo "sum=$sum"
fail_if_missing "$0" && echo "файл на месте"
fail_if_missing "/no/such/file" || echo "функция вернула ошибку: $?"
EOF
chmod +x functions-demo.sh
./functions-demo.sh
```

`local` ограничивает переменную функцией. Команда `return N` задаёт код возврата функции, а `echo`/`printf` в `stdout` — это данные, которые можно перехватить через `$(...)`. Не смешивайте диагностику и данные: диагностику пишите в `stderr`.

### 11.9. Чтение файлов, `stdin`, heredoc, here-string

```bash
cat > lines.txt <<'EOF'
first line
  leading spaces
tab	value
last line
EOF

while IFS= read -r line; do
    printf '<%s>\n' "$line"
done < lines.txt

printf 'one\ntwo\n' | while IFS= read -r line; do
    echo "из pipe: $line"
done

name="Мир"
cat <<EOF
Привет, $name — подстановка работает, дата: $(date -u +%F)
EOF

cat <<'EOF'
Без подстановки: $name и $(date) остаются текстом
EOF

read -r first second <<< "one two three"
printf 'first=<%s> second=<%s>\n' "$first" "$second"

mapfile -t rows < lines.txt
printf 'rows=%d first=<%s> last=<%s>\n' "${#rows[@]}" "${rows[0]}" "${rows[-1]}"
```

`while IFS= read -r line` сохраняет пробелы и обратные слэши; `IFS=` не даёт обрезать ведущие/замыкающие пробелы, `-r` отключает интерпретацию `\`. Цикл в конвейере (`cmd | while ...`) выполняется в подоболочке, поэтому изменения переменных внутри него не видны после конвейера; чтение через `< file` или `mapfile` этого недостатка не имеет.

### 11.10. `shift` и разбор аргументов

```bash
cat > args.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

printf 'всего аргументов: %d\n' "$#"
printf 'первый: <%s>\n' "${1:-нет}"
if (( $# > 0 )); then
    shift
fi
printf 'после shift: %d\n' "$#"
for arg in "$@"; do
    printf 'arg=<%s>\n' "$arg"
done

args=("$@")
printf 'массив args: count=%d\n' "${#args[@]}"
EOF
chmod +x args.sh
./args.sh "два слова" "" "третий"

bash -c 'set -- "a b" c; printf "at: "; printf "<%s>" "$@"; echo; printf "star: "; printf "<%s>" "$*"; echo'

cat > parse.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

verbose=0
name=""
while (($#)); do
    case "$1" in
        -v)
            verbose=1
            shift
            ;;
        --name)
            name="${2:?нужно значение --name}"
            shift 2
            ;;
        --)
            shift
            break
            ;;
        -*)
            printf 'неизвестный ключ: %s\n' "$1" >&2
            exit 2
            ;;
        *)
            break
            ;;
    esac
done

printf 'verbose=%d name=<%s> остаток=<%s>\n' "$verbose" "$name" "$*"
EOF
chmod +x parse.sh
./parse.sh -v --name "Иван Петров" extra1 "extra 2"
./parse.sh -x 2>&1 || echo "код ошибки разбора: $?"
```

`"$@"` разворачивается в отдельные аргументы, `"$*"` — в одну строку через первый символ `IFS`. `shift N` сдвигает позиционные параметры; после разбора опций остаток доступен в `"$@"`.

### 11.11. `source`, `$BASH_SOURCE`, относительные пути

```bash
mkdir -p lib-src app
cat > lib-src/common.sh <<'EOF'
# Библиотека функций; подключается через source.
COMMON_VERSION="1.0"

log() {
    printf '[%s] %s\n' "$(date -u +%T)" "$*"
}

LIB_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd -- "$LIB_DIR/.." && pwd)"
EOF

cat > app/main.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/../lib-src/common.sh"

log "main: \$0=$0"
log "main: BASH_SOURCE=${BASH_SOURCE[0]}"
log "lib: версия=$COMMON_VERSION root=$PROJECT_ROOT"
EOF
chmod +x app/main.sh
./app/main.sh
cd /
/tmp/posix-practice/11/app/main.sh
cd /tmp/posix-practice/11

bash lib-src/common.sh
type log 2>&1 || echo "после запуска в подоболочке функции log в текущем shell нет"
source lib-src/common.sh
type log
printf 'PROJECT_ROOT=%s\n' "$PROJECT_ROOT"
```

`$0` — имя запущенного скрипта (при `source` это имя текущей оболочки), а `${BASH_SOURCE[0]}` указывает на файл, который сейчас выполняется/подключается. Построение путей от каталога скрипта через `dirname`/`cd ... && pwd` делает скрипт независимым от текущего каталога. `source` выполняет файл в текущем shell; обычный запуск — в отдельном процессе.

### 11.12. Типичные переменные окружения

```bash
printf 'HOME=%s\nUSER=%s\nSHELL=%s\n' "$HOME" "$USER" "${SHELL:-}"
printf 'PATH=%s\n' "$PATH"
printf 'PS1=%s\n' "${PS1:-<не задан в неинтерактивном shell>}"
printf 'JAVA_OPTS=%s\n' "${JAVA_OPTS:-<не задано>}"
printf 'JAVA_OPT=%s\n' "${JAVA_OPT:-<не задано>}"
printf 'M2_HOME=%s\n' "${M2_HOME:-<не задано>}"
printf 'M2=%s\n' "${M2:-<не задано>}"
printf 'NODE_OPTIONS=%s\n' "${NODE_OPTIONS:-<не задано>}"
printf 'PYTHONPATH=%s\n' "${PYTHONPATH:-<не задано>}"
printf 'XDG_CONFIG_HOME=%s\n' "${XDG_CONFIG_HOME:-<не задано, по умолчанию ~/.config>}"

export JAVA_OPTS="-Xmx256m"
bash -c 'echo "дочерний процесс видит JAVA_OPTS=$JAVA_OPTS"'

( PATH="$HOME/.local/bin:$PATH"; echo "в подоболочке PATH начинается с ${PATH%%:*}" )
echo "снаружи PATH начинается с ${PATH%%:*}"

( cd /; echo "BASH_SOURCE в обычном shell: ${BASH_SOURCE[0]:-<нет>}" )
head -n 3 lib-src/common.sh
```

`PATH`, `HOME`, `USER`, `PS1`, `BASH_SOURCE` — специальные/служебные переменные оболочки и окружения. Переменные вроде `JAVA_OPTS`/`JAVA_OPT`, `M2_HOME`/`M2`, `NODE_OPTIONS`, `PYTHONPATH` — соглашения приложений и сборщиков; оболочка их не интерпретирует, но программы читают их из окружения. Изменение `PATH` в подоболочке не влияет на родителя, а `export` делает переменную видимой дочерним процессам.

### 11.13. Арифметика и логика

```bash
a=7
b=3
echo "a+b=$((a + b))"
echo "a-b=$((a - b))"
echo "a*b=$((a * b))"
echo "a/b=$((a / b)) a%b=$((a % b))"
echo "2^10=$((2 ** 10))"
echo "hex 16#ff=$((16#ff)) oct 8#17=$((8#17))"
echo "сравнение: $((a > b))"

(( a > b )) && echo "a > b: истина"
(( a < b )) || echo "a < b: ложь"
! false && echo "NOT: истина"

count=0
(( ++count ))
echo "count после ++: $count"
((count += 5))
echo "count после +=5: $count"

if [[ -n "${HOME:-}" && -d "$HOME" ]]; then
    echo "логическое AND в [[ ]]"
fi
if [[ "$a" -gt 5 || "$b" -gt 5 ]]; then
    echo "логическое OR в [[ ]]"
fi

false && echo "не выполнится" || echo "&&/|| работают по кодам возврата"
python3 -c 'print("дробное деление через Python:", 7 / 3)'
```

Bash-арифметика целочисленная. Для дробных вычислений используйте `awk`, `bc` (если установлен) или Python. Код возврата `0` — истина, ненулевой — ложь; `&&` выполняет правую часть при успехе левой, `||` — при ошибке.

### 11.14. `eval`: когда он опасен и чем заменить

```bash
cmd='printf "eval выполняет строку: %s\n" "hello"'
eval "$cmd"

user_input='безопасно; echo INJECTED'
eval "printf '<%s>\n' $user_input"

safe_print() {
    printf '<%s>\n' "$1"
}
safe_print "$user_input"

args=(printf '<%s>\n' "two words")
"${args[@]}"
```

`eval` заново разбирает строку как код оболочки, поэтому данные из файла, аргументов или сети могут выполниться как команды. В примере `user_input` содержит `; echo INJECTED` — `eval` действительно выполняет вторую команду. Избегайте `eval` для пользовательских данных: используйте массивы, функции, `printf -v`, `source` только для доверенных файлов, а для косвенного доступа — `${!name}` или `declare -n`.

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Надёжный скрипт резервного копирования с ротацией

**Ситуация.** Нужно сделать скрипт, который архивирует каталог, хранит только последние `N` архивов, безопасен при ошибках и прерывании, работает из любого текущего каталога и с путями, содержащими пробелы.

**Задание.** Создайте структуру:

```text
scripts/backup-lab.sh
scripts/lib/log.sh
```

`scripts/lib/log.sh` — подключаемая библиотека с функциями `log_info`, `log_warn`, `log_error` (время UTC в префиксе, вывод в `stdout` для info и в `stderr` для warn/error), без побочных эффектов при повторном `source`.

`scripts/backup-lab.sh` должен:

1. Начинаться с `#!/usr/bin/env bash`, использовать `set -Eeuo pipefail`, определять свой каталог через `${BASH_SOURCE[0]}` и подключать `lib/log.sh` относительно каталога скрипта, а не текущего `pwd`. Использовать `pushd`/`popd` (или эквивалент с восстановлением каталога) и гарантировать возврат в исходный каталог.
2. Поддерживать аргументы:

   ```text
   -s, --source DIR     исходный каталог (обязателен)
   -d, --dest DIR       каталог для архивов (обязателен, создаётся при необходимости)
   -k, --keep N         сколько последних архивов хранить (по умолчанию ${BACKUP_KEEP:-3})
   -n, --dry-run        только показать план, ничего не создавать и не удалять
   -h, --help           справка и код 0
   ```

   Разбор аргументов — через `while (($#))`, `case`, `shift`; неизвестный ключ или отсутствие значения — ошибка с кодом 2. Проверять, что `N` — положительное целое (арифметика/regex), `--source` существует и является каталогом, `--dest` не находится внутри `--source` (сравнение канонических путей), иначе завершаться с понятной ошибкой.

3. Создавать архив в `--dest` с именем `backup-<UTC:YYYYMMDDTHHMMSSZ>.tar.gz` (при совпадении секунды добавьте суффикс, чтобы не перезаписать существующий файл). Архивировать содержимое исходного каталога с сохранением путей и файлов с пробелами; запись вести во временный файл `.*.partial` и переименовывать в итоговый только после успешного завершения `tar`.
4. Настроить `trap` на `EXIT`, `INT`, `TERM`, `ERR`: удалять временный `.partial` и временный каталог, восстанавливать исходный каталог, писать понятное сообщение. При ошибке `tar` (например, недоступный для чтения файл) скрипт должен вернуть ненулевой код и не оставить финальный архив и `.partial`.
5. После успешного создания архива (если не `--dry-run`) выполнять ротацию: оставить `N` самых новых файлов, соответствующих шаблону `backup-*.tar.gz` именно в `--dest`, остальные удалить. Не удаляйте посторонние файлы. Для списка и сортировки используйте массивы/`mapfile`, корректно обрабатывайте пробелы в путях.
6. В `--dry-run` проверять аргументы и печатать, какой архив был бы создан и какие файлы были бы удалены, но не создавать каталог `--dest`, не создавать архив и ничего не удалять.

Проверьте:

- создайте `src/` с файлами `"файл с пробелом.txt"`, `sub/data.txt`, запустите скрипт из `/` по абсолютному пути, указав `dest` с пробелом в имени (`dest с пробелом`); проверьте `tar -tzf` и совпадение содержимого;
- выполните три запуска с `-k 2` и паузой не менее 1 секунды между ними — в каталоге должно остаться 2 самых новых архива;
- проверьте dry-run: вывод плана, отсутствие новых файлов и удалений;
- создайте в `src` файл `unreadable.txt`, выполните `chmod 000 src/unreadable.txt`, запустите backup — ожидается ненулевой код, нет `.partial`, ранее созданные архивы не повреждены; затем верните права `chmod 644 src/unreadable.txt`;
- проверьте ошибки аргументов: нет `--source`, `--keep 0`, `--keep abc`, `--dest` внутри `--source` — код 2/ненулевой и понятное сообщение;
- проверьте `bash -n scripts/backup-lab.sh scripts/lib/log.sh`.

Оформите `backup-report.txt`: листинги скриптов, команды проверок, вывод `tar -tzf`, список архивов до/после ротации, коды возврата ошибочных сценариев, объяснение роли `BASH_SOURCE`, `pushd`/`popd`, `trap`, массивов и `local`.

**Критерии приёмки:**

- скрипт работает из любого текущего каталога и с пробелами в путях;
- ротация оставляет ровно `N` самых новых архивов и не трогает посторонние файлы;
- dry-run не изменяет файловую систему;
- при ошибке чтения исходника нет финального архива и `.partial`, код возврата ненулевой;
- `bash -n` проходит, в отчёте есть все проверки и объяснения.

### Задача 2.2. Парсер инвентаря без `eval` и потерь пробелов

**Ситуация.** Есть TSV-файл с описанием сервисов. Нужно построить сводку, отфильтровать строки по статусу, аккуратно обработать пробелы и метасимволы оболочки и не выполнить случайно текст из файла.

**Задание.** Создайте исполняемый скрипт `inventory-report.sh` и тестовые данные `inventory.tsv`.

Формат `inventory.tsv`:

```text
# комментарий; пустые строки игнорируются
host	service	status	note
web01	nginx	ok	работает штатно
web02	nginx	warn	высокая нагрузка
db01	postgres	fail	диск заполнен
```

Поля разделены символом табуляции. Статусы допустимы только `ok`, `warn`, `fail`. В `note` могут быть пробелы и метасимволы оболочки, например `$(touch PWNED)` или обратные кавычки; они должны выводиться как обычный текст.

Требования к `inventory-report.sh`:

1. Shebang `#!/usr/bin/env bash`, `set -Eeuo pipefail`; интерфейс:

   ```text
   -i, --input FILE     входной TSV (по умолчанию inventory.tsv)
   -o, --output FILE    файл отчёта (по умолчанию stdout)
   -s, --status STATUS  фильтр по статусу (ok|warn|fail), по умолчанию все строки
   -h, --help           справка, код 0
   ```

   Разбор опций через `while (($#))`, `case`, `shift`; ошибки аргументов — в `stderr`, код 2.

2. Читать файл построчно (`while IFS= read -r`), пропускать пустые строки и строки, начинающиеся с `#`. Разбирать строки по табуляции с сохранением пробелов в поле `note` (не используйте `for word in $line` и не полагайтесь на `word splitting`). Проверять:

   - в строке ровно 4 поля (табуляция внутри `note` — ошибка);
   - `host` и `service` не пустые;
   - `status` входит в `ok|warn|fail`.

   При ошибке выводить сообщение с номером строки в `stderr`, завершаться ненулевым кодом и не создавать/не изменять итоговый файл (собирайте результат во временный файл и переименовывайте только после успешной проверки).

3. Считать агрегаты с помощью ассоциативного массива bash (`declare -A`) и массивов: количество строк после фильтра, количество по каждому статусу (`ok`, `warn`, `fail`), список уникальных сервисов (отсортированный). Вывести отчёт:

   ```text
   Всего: N
   ok: X
   warn: Y
   fail: Z
   Уникальные сервисы: svc1, svc2, ...
   Проблемные записи (warn/fail):
   host — service — status — note
   ```

   При фильтре `-s` учитывайте в отчёте только отфильтрованные строки. Если проблемных записей нет, выведите `нет`. Не используйте `eval` для доступа к переменным по имени; обходитесь массивами и `${!var}`/функциями при необходимости.

4. При `-o FILE` записывать результат атомарно через временный файл рядом с `FILE` (с `trap` на очистку); при ошибке исходный `FILE` не должен измениться. Имена файлов могут содержать пробелы.

5. Проверьте:

   - тестовый файл из 5–6 строк, включая строку с пробелами и строку, где в `note` есть текст `$(touch PWNED)` и обратные кавычки вокруг `echo hi`; после запуска убедитесь, что `PWNED` не создан, а метасимволы напечатаны буквально;
   - запуск из другого каталога с `--input` и `--output`, содержащими пробелы;
   - `-s fail` — в отчёте только fail-строки и соответствующие счётчики;
   - ошибочные данные: строка с 3 полями, пустой `service`, недопустимый статус — код ненулевой, сообщение содержит номер строки, существующий выходной файл не изменён, временных файлов не осталось;
   - `-h` — код 0 и справка; неизвестный ключ — код 2;
   - `bash -n inventory-report.sh`.

Оформите `inventory-report.txt`: тестовый TSV, листинг скрипта, команды, выводы отчётов и ошибочных сценариев, объяснение, как сохраняются пробелы и почему `eval` опасен, что было бы при `for word in $(cat ...)`.

**Критерии приёмки:**

- корректный TSV обрабатывается без потери пробелов и без выполнения метасимволов;
- счётчики и уникальные сервисы верны, фильтр работает;
- ошибки валидации содержат номер строки, дают ненулевой код и не портят выходной файл;
- в отчёте есть все проверки и объяснение опасности `eval`/word splitting.

### Задача 2.3. Библиотека функций и самопроверяемый набор тестов

**Ситуация.** Нужно собрать переиспользуемую библиотеку для bash-скриптов и убедиться, что её функции работают с пробелами, пустыми аргументами и ошибками, не полагаясь на ручную проверку.

**Задание.** Создайте:

```text
lib/common.sh
scripts/demo.sh
tests/test-common.sh
```

`lib/common.sh` — библиотека, подключаемая через `source`, без выполнения действий при подключении. Реализуйте функции:

- `die MESSAGE` — печатает `ошибка: MESSAGE` в `stderr` и завершает текущую оболочку/подпроцесс с кодом 1;
- `require_cmd NAME` — возвращает 0, если команда доступна через `command -v`, иначе печатает ошибку в `stderr` и возвращает 1;
- `trim STRING` — печатает `STRING` без ведущих и замыкающих пробельных символов (пробелы/табуляции), не используя внешние `sed`/`awk`, только параметрические раскрытия или регулярные выражения bash; пустая строка и строка из одних пробелов дают пустой вывод;
- `is_uint VALUE` — возвращает 0 только для неотрицательного целого без знака (пустая строка, `-1`, `12x`, `1.5` — ошибка);
- `join_by SEP ARG...` — печатает аргументы `ARG...` через разделитель `SEP` без лишнего разделителя в конце; корректно сохраняет пробелы, пустые аргументы и один аргумент;
- `retry COUNT DELAY CMD [ARGS...]` — выполняет команду `CMD ARGS...` до `COUNT` раз с паузой `DELAY` секунд (целое >= 0) между неудачными попытками, возвращает код последней попытки; при `COUNT <= 0` возвращает ошибку 2; аргументы команды с пробелами должны передаваться без потерь.

Требования к библиотеке: `#!/usr/bin/env bash`, `set -Eeuo pipefail` (или документированная совместимость с ним), все внутренние переменные в функциях объявляйте `local`, используйте массивы и `"$@"`, не применяйте `eval`; библиотека должна безопасно подключаться повторно.

`scripts/demo.sh`:

- имеет shebang, `chmod +x`, строгий режим;
- находит свой каталог через `${BASH_SOURCE[0]}` и подключает `../lib/common.sh` относительно него;
- демонстрирует все функции: `trim`, `is_uint` на нескольких значениях, `join_by` с пробелами и пустым аргументом, `require_cmd bash` и отсутствующую команду (с перехватом кода), `retry` на команде, которая succeeds с третьей попытки (например, через временный файл-счётчик), `die` в подоболочке;
- работает при запуске из любого каталога, возвращает 0 при успешной демонстрации.

`tests/test-common.sh`:

- подключает библиотеку относительно своего каталога через `${BASH_SOURCE[0]}`;
- содержит мини-фреймворк с функциями `assert_eq`, `assert_status` (и при необходимости `assert_contains`), счётчиками `PASS`/`FAIL`, выводом результатов и итоговой строкой `PASS=n FAIL=m`; при `FAIL>0` завершается с ненулевым кодом;
- тесты должны быть изолированы: временные файлы создаются в `mktemp -d`, очищаются через `trap ... EXIT`, тесты не зависят от текущего каталога и не оставляют процессов;
- проверьте как минимум:

  1. `trim` для `"  hello  "`, табов, пустой строки, строки из пробелов;
  2. `is_uint` для `0`, `42`, `-1`, `12x`, `1.5`, пустой строки;
  3. `join_by` для `"," "a" "b c" "" "d"` (ожидается `a,b c,,d`), одного аргумента и отсутствия аргументов после разделителя;
  4. `require_cmd bash` (0) и `require_cmd definitely-no-such-command-xyz` (ненулевой, сообщение в `stderr`);
  5. `retry 3 0` с командой, которая падает первые два раза и успешна на третьем (счётчик в temp-каталоге), и `retry` с постоянно падающей командой (возвращает код последней попытки, число вызовов равно `COUNT`);
  6. `die` в подоболочке: код 1 и сообщение в `stderr`;
- запуск `bash tests/test-common.sh` из каталога практики и из `/` по абсолютному пути должен проходить с `FAIL=0`.

Дополнительно проверьте, что тесты действительно ловят регрессию: временно сломайте `join_by` (например, начните использовать `$*`/`$1` без кавычек или добавьте лишний разделитель), запустите тесты и зафиксируйте падение, затем верните корректную реализацию. Проверьте `bash -n` для всех трёх файлов.

Оформите `lib-report.txt`: листинги библиотеки, демо и тестов; вывод успешного прогона; вывод прогона со сломанной `join_by`; объяснение, как `local`, массивы, `"$@"`, `BASH_SOURCE`, `source`, арифметика и `trap` использованы в решении, и почему в библиотеке нет `eval`.

**Критерии приёмки:**

- `bash tests/test-common.sh` из любого каталога возвращает 0 и печатает `FAIL=0` с осмысленным числом `PASS`;
- демо запускается из любого каталога и не оставляет временных файлов/фоновых процессов;
- тесты ловят намеренно внесённую ошибку в `join_by` (в отчёте есть вывод падения), после чего код восстановлен;
- `bash -n` проходит для всех скриптов, в отчёте есть объяснения по всем перечисленным механизмам.
---

Файл с решением: [solution.md](solution.md).
