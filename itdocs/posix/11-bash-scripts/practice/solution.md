# Решение уровня 2. Практика 11. Bash-скрипты

Команды выполняются в контейнере `posix-lab-practice-11` в каталоге
`/tmp/posix-practice/11`.

## Задача 2.1. Надёжный скрипт резервного копирования с ротацией

```bash
cd /tmp/posix-practice/11
rm -rf scripts
mkdir -p scripts/lib
```

`scripts/lib/log.sh`:

```bash
#!/usr/bin/env bash
# Подключаемая библиотека логирования. Совместима с set -Eeuo pipefail,
# сама режимы оболочки не меняет и не выполняет действий при source.

if [[ -n "${_LAB_LOG_SH_LOADED:-}" ]]; then
  return 0
fi
_LAB_LOG_SH_LOADED=1

log_ts() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

log_info() {
  printf '%s [INFO] %s\n' "$(log_ts)" "$*"
}

log_warn() {
  printf '%s [WARN] %s\n' "$(log_ts)" "$*" >&2
}

log_error() {
  printf '%s [ERROR] %s\n' "$(log_ts)" "$*" >&2
}
```

`scripts/backup-lab.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/log.sh
source "${SCRIPT_DIR}/lib/log.sh"

usage() {
  cat <<'EOF'
Использование:
  backup-lab.sh -s DIR -d DIR [-k N] [-n] [-h]

  -s, --source DIR   исходный каталог (обязателен)
  -d, --dest DIR     каталог для архивов (обязателен)
  -k, --keep N       сколько последних архивов хранить (по умолчанию BACKUP_KEEP или 3)
  -n, --dry-run      показать план и ничего не изменять
  -h, --help         показать справку
EOF
}

source_dir=""
dest_dir=""
keep="${BACKUP_KEEP:-3}"
dry_run=0

while (($#)); do
  case "$1" in
    -s|--source)
      (($# >= 2)) || { log_error "для $1 нужно указать каталог"; exit 2; }
      source_dir="$2"
      shift 2
      ;;
    -d|--dest)
      (($# >= 2)) || { log_error "для $1 нужно указать каталог"; exit 2; }
      dest_dir="$2"
      shift 2
      ;;
    -k|--keep)
      (($# >= 2)) || { log_error "для $1 нужно указать число"; exit 2; }
      keep="$2"
      shift 2
      ;;
    -n|--dry-run)
      dry_run=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      if (($#)); then
        log_error "лишние аргументы: $*"
        exit 2
      fi
      break
      ;;
    -*)
      log_error "неизвестный ключ: $1"
      exit 2
      ;;
    *)
      log_error "лишний аргумент: $1"
      exit 2
      ;;
  esac
done

[[ -n "${source_dir}" ]] || { log_error "обязателен параметр --source"; exit 2; }
[[ -n "${dest_dir}" ]] || { log_error "обязателен параметр --dest"; exit 2; }
[[ -d "${source_dir}" ]] || { log_error "исходный каталог не найден: ${source_dir}"; exit 2; }
[[ "${keep}" =~ ^[1-9][0-9]*$ ]] || { log_error "--keep должен быть положительным целым"; exit 2; }

source_real="$(realpath -m -- "${source_dir}")"
dest_real="$(realpath -m -- "${dest_dir}")"

if [[ "${source_real}" == "/" || "${dest_real}" == "${source_real}" || "${dest_real}" == "${source_real}"/* ]]; then
  log_error "--dest (${dest_real}) не должен находиться внутри --source (${source_real})"
  exit 2
fi

declare -a archives=()
load_archives() {
  local dir="$1"
  archives=()
  if [[ -d "${dir}" ]]; then
    mapfile -d '' -t archives < <(
      find "${dir}" -maxdepth 1 -type f -name 'backup-*.tar.gz' -print0 | sort -z
    )
  fi
}

choose_archive_name() {
  local dir="$1"
  local ts candidate suffix=1
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  candidate="backup-${ts}.tar.gz"
  while [[ -e "${dir}/${candidate}" ]]; do
    candidate="backup-${ts}_${suffix}.tar.gz"
    suffix=$((suffix + 1))
  done
  printf '%s' "${candidate}"
}

original_dir="$(pwd)"
tmp_archive=""

cleanup() {
  local rc=$?
  if [[ -n "${tmp_archive:-}" && -e "${tmp_archive}" ]]; then
    rm -f -- "${tmp_archive}"
  fi
  if [[ "$(pwd)" != "${original_dir}" ]]; then
    cd -- "${original_dir}" >/dev/null 2>&1 || true
  fi
  return "${rc}"
}

on_err() {
  local rc=$?
  log_error "команда завершилась с ошибкой (код ${rc}) на строке ${BASH_LINENO[0]}: ${BASH_COMMAND}"
  exit "${rc}"
}

on_int() {
  log_error "выполнение прервано сигналом INT"
  exit 130
}

on_term() {
  log_error "выполнение прервано сигналом TERM"
  exit 143
}

trap cleanup EXIT
trap on_err ERR
trap on_int INT
trap on_term TERM

if [[ "${dry_run}" -eq 1 ]]; then
  load_archives "${dest_real}"
  new_name="$(choose_archive_name "${dest_real}")"
  log_info "dry-run: был бы создан архив: ${dest_real}/${new_name}"
  remove_count=$((${#archives[@]} + 1 - keep))
  if ((remove_count > 0)); then
    log_info "dry-run: были бы удалены старые архивы (${remove_count}):"
    for ((i = 0; i < remove_count && i < ${#archives[@]}; i++)); do
      printf '  %s\n' "${archives[$i]}"
    done
  fi
  log_info "dry-run: файловая система не изменена"
  exit 0
fi

mkdir -p -- "${dest_real}"
archive_name="$(choose_archive_name "${dest_real}")"
final_archive="${dest_real}/${archive_name}"
tmp_archive="${dest_real}/.${archive_name}.partial"

pushd "${source_real}" >/dev/null
tar -czf "${tmp_archive}" .
popd >/dev/null

mv -f -- "${tmp_archive}" "${final_archive}"
tmp_archive=""
log_info "создан архив: ${final_archive}"

load_archives "${dest_real}"
if ((${#archives[@]} > keep)); then
  remove_count=$((${#archives[@]} - keep))
  for ((i = 0; i < remove_count; i++)); do
    rm -f -- "${archives[$i]}"
    log_info "удалён старый архив: ${archives[$i]}"
  done
fi
```

Проверка сценариев и отчёт:

```bash
cd /tmp/posix-practice/11
chmod +x scripts/backup-lab.sh scripts/lib/log.sh

rm -rf src "dest с пробелом"
mkdir -p src/sub
printf 'содержимое файла\n' > "src/файл с пробелом.txt"
printf 'данные\n' > src/sub/data.txt

{
  echo '=== Листинг scripts/backup-lab.sh ==='
  cat scripts/backup-lab.sh
  echo '=== Листинг scripts/lib/log.sh ==='
  cat scripts/lib/log.sh

  echo '=== Запуск из / по абсолютному пути, dest с пробелом ==='
  (
    cd /
    "/tmp/posix-practice/11/scripts/backup-lab.sh" \
      -s "/tmp/posix-practice/11/src" \
      -d "/tmp/posix-practice/11/dest с пробелом"
  )
  echo "исходный каталог после запуска: $(pwd)"
  echo '=== Содержимое архива ==='
  first_archive="$(find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' | sort | tail -n 1)"
  tar -tzf "${first_archive}" | sort

  echo '=== Три запуска с -k 2 и паузой ==='
  sleep 1.1
  scripts/backup-lab.sh -s src -d "dest с пробелом" -k 2
  sleep 1.1
  scripts/backup-lab.sh -s src -d "dest с пробелом" -k 2
  echo '--- архивы после ротации ---'
  find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' -printf '%f\n' | sort
  echo "количество архивов: $(find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' | wc -l)"

  echo '=== Посторонний файл не удаляется ==='
  printf 'keep\n' > "dest с пробелом/not-a-backup.txt"
  scripts/backup-lab.sh -s src -d "dest с пробелом" -k 2
  test -f "dest с пробелом/not-a-backup.txt" && echo 'посторонний файл на месте'
  find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' -printf '%f\n' | sort

  echo '=== dry-run ==='
  before="$(find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' | sort)"
  scripts/backup-lab.sh -s src -d "dest с пробелом" -k 2 --dry-run
  after="$(find "dest с пробелом" -maxdepth 1 -type f -name 'backup-*.tar.gz' | sort)"
  [[ "${before}" == "${after}" ]] && echo 'dry-run: список архивов не изменился'

  echo '=== Ошибка чтения исходника ==='
  printf 'secret\n' > src/unreadable.txt
  chmod 000 src/unreadable.txt
  set +e
  scripts/backup-lab.sh -s src -d "dest с пробелом" -k 2 > tar-error.log 2>&1
  rc=$?
  set -e
  echo "код возврата: ${rc}"
  cat tar-error.log
  echo '--- .partial после ошибки ---'
  find "dest с пробелом" -maxdepth 1 -name '*.partial' -print
  echo '--- архивы не повреждены ---'
  for f in "dest с пробелом"/backup-*.tar.gz; do
    tar -tzf "${f}" >/dev/null && echo "OK: ${f}"
  done
  chmod 644 src/unreadable.txt
  rm -f src/unreadable.txt tar-error.log

  echo '=== Ошибки аргументов ==='
  set +e
  scripts/backup-lab.sh -d "dest с пробелом" 2>&1; echo "нет --source: код $?"
  scripts/backup-lab.sh -s src -d "dest с пробелом" --keep 0 2>&1; echo "--keep 0: код $?"
  scripts/backup-lab.sh -s src -d "dest с пробелом" --keep abc 2>&1; echo "--keep abc: код $?"
  scripts/backup-lab.sh -s src -d src/backups 2>&1; echo "--dest внутри --source: код $?"
  scripts/backup-lab.sh -s src -d "dest с пробелом" --unknown 2>&1; echo "неизвестный ключ: код $?"
  set -e

  echo '=== bash -n ==='
  bash -n scripts/backup-lab.sh scripts/lib/log.sh && echo 'bash -n: OK'

  echo '=== Объяснение ==='
  echo 'BASH_SOURCE[0] позволяет найти каталог скрипта независимо от текущего pwd.'
  echo 'pushd/popd и cleanup в trap EXIT возвращают исходный каталог даже при ошибке.'
  echo 'trap ERR/INT/TERM/EXIT удаляет .partial и пишет понятное сообщение, поэтому при ошибке tar'
  echo 'не остаётся финального архива и временного файла.'
  echo 'Массивы и mapfile/sort -z корректно обрабатывают пробелы в путях и оставляют N самых новых'
  echo 'архивов по имени backup-*.tar.gz, не затрагивая посторонние файлы.'
  echo 'local в функциях не даёт временным переменным протекать в глобальную область.'
} > backup-report.txt

cat backup-report.txt
```

## Задача 2.2. Парсер инвентаря без `eval` и потерь пробелов

```bash
cd /tmp/posix-practice/11
```

`inventory-report.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Использование:
  inventory-report.sh [-i FILE] [-o FILE] [-s ok|warn|fail] [-h]

  -i, --input FILE     входной TSV (по умолчанию inventory.tsv)
  -o, --output FILE    файл отчёта (по умолчанию stdout)
  -s, --status STATUS  фильтр по статусу: ok, warn или fail
  -h, --help           показать справку
EOF
}

input="inventory.tsv"
output=""
status_filter=""

while (($#)); do
  case "$1" in
    -i|--input)
      (($# >= 2)) || { printf 'ошибка: для %s нужно указать файл\n' "$1" >&2; exit 2; }
      input="$2"
      shift 2
      ;;
    -o|--output)
      (($# >= 2)) || { printf 'ошибка: для %s нужно указать файл\n' "$1" >&2; exit 2; }
      output="$2"
      shift 2
      ;;
    -s|--status)
      (($# >= 2)) || { printf 'ошибка: для %s нужно указать статус\n' "$1" >&2; exit 2; }
      status_filter="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      if (($#)); then
        printf 'ошибка: лишние аргументы: %s\n' "$*" >&2
        exit 2
      fi
      break
      ;;
    -*)
      printf 'ошибка: неизвестный ключ: %s\n' "$1" >&2
      exit 2
      ;;
    *)
      printf 'ошибка: лишний аргумент: %s\n' "$1" >&2
      exit 2
      ;;
  esac
done

if [[ -n "${status_filter}" && ! "${status_filter}" =~ ^(ok|warn|fail)$ ]]; then
  printf 'ошибка: недопустимый статус фильтра: %s\n' "${status_filter}" >&2
  exit 2
fi

if [[ ! -f "${input}" || ! -r "${input}" ]]; then
  printf 'ошибка: входной файл недоступен: %s\n' "${input}" >&2
  exit 1
fi

tmp_file=""
cleanup() {
  local rc=$?
  if [[ -n "${tmp_file:-}" && -e "${tmp_file}" ]]; then
    rm -f -- "${tmp_file}"
  fi
  return "${rc}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ -n "${output}" ]]; then
  out_dir="$(dirname -- "${output}")"
  if [[ ! -d "${out_dir}" ]]; then
    printf 'ошибка: каталог для отчёта не существует: %s\n' "${out_dir}" >&2
    exit 1
  fi
  if ! tmp_file="$(mktemp "${out_dir}/.$(basename -- "${output}").tmp.XXXXXX")"; then
    printf 'ошибка: не удалось создать временный файл в %s\n' "${out_dir}" >&2
    exit 1
  fi
else
  if ! tmp_file="$(mktemp "${TMPDIR:-/tmp}/inventory-report.XXXXXX")"; then
    printf 'ошибка: не удалось создать временный файл\n' >&2
    exit 1
  fi
fi

declare -A counts=([ok]=0 [warn]=0 [fail]=0)
declare -A service_seen=()
declare -a problems=()
filtered_count=0
line_no=0

fail_line() {
  local line="$1" message="$2"
  printf 'ошибка: строка %d: %s\n' "${line}" "${message}" >&2
  exit 1
}

while IFS= read -r line || [[ -n "${line}" ]]; do
  line_no=$((line_no + 1))
  [[ -z "${line}" ]] && continue
  [[ "${line}" == \#* ]] && continue
  # Строка заголовка из формата TSV не является записью сервиса
  [[ "${line}" == $'host\tservice\tstatus\tnote' ]] && continue

  tab_count=0
  rest="${line}"
  while [[ "${rest}" == *$'\t'* ]]; do
    tab_count=$((tab_count + 1))
    rest="${rest#*$'\t'}"
  done
  if ((tab_count != 3)); then
    fail_line "${line_no}" "ожидается 4 поля через табуляцию, найдено табуляций: ${tab_count}"
  fi

  rest="${line}"
  host="${rest%%$'\t'*}"
  rest="${rest#*$'\t'}"
  service="${rest%%$'\t'*}"
  rest="${rest#*$'\t'}"
  status="${rest%%$'\t'*}"
  note="${rest#*$'\t'}"

  [[ -n "${host}" ]] || fail_line "${line_no}" "пустое поле host"
  [[ -n "${service}" ]] || fail_line "${line_no}" "пустое поле service"
  [[ "${status}" =~ ^(ok|warn|fail)$ ]] || fail_line "${line_no}" "недопустимый статус: ${status}"

  if [[ -n "${status_filter}" && "${status}" != "${status_filter}" ]]; then
    continue
  fi

  filtered_count=$((filtered_count + 1))
  counts["${status}"]=$(( ${counts["${status}"]:-0} + 1 ))
  service_seen["${service}"]=1
  if [[ "${status}" == "warn" || "${status}" == "fail" ]]; then
    problems+=("${host} — ${service} — ${status} — ${note}")
  fi
done < "${input}"

services_line=""
if ((${#service_seen[@]} > 0)); then
  mapfile -t unique_services < <(printf '%s\n' "${!service_seen[@]}" | LC_ALL=C sort)
  for svc in "${unique_services[@]}"; do
    if [[ -n "${services_line}" ]]; then
      services_line+=", "
    fi
    services_line+="${svc}"
  done
fi

{
  printf 'Всего: %d\n' "${filtered_count}"
  printf 'ok: %d\n' "${counts[ok]}"
  printf 'warn: %d\n' "${counts[warn]}"
  printf 'fail: %d\n' "${counts[fail]}"
  printf 'Уникальные сервисы: %s\n' "${services_line}"
  printf 'Проблемные записи (warn/fail):\n'
  if ((${#problems[@]} > 0)); then
    printf '%s\n' "${problems[@]}"
  else
    printf 'нет\n'
  fi
} > "${tmp_file}"

if [[ -n "${output}" ]]; then
  mv -f -- "${tmp_file}" "${output}"
  tmp_file=""
else
  cat -- "${tmp_file}"
fi
```

Тестовые данные и проверки:

```bash
cd /tmp/posix-practice/11
cat > inventory.tsv <<'EOF'
# комментарий
host	service	status	note
web01	nginx	ok	работает штатно
web02	nginx	warn	высокая нагрузка $(touch PWNED)
db01	postgres	fail	диск заполнен `echo hi`
db02	postgres	ok	пусто
EOF

{
  echo '=== Листинг inventory-report.sh ==='
  cat inventory-report.sh

  echo '=== Обычный отчёт ==='
  bash inventory-report.sh -i inventory.tsv
  echo '=== Проверка PWNED ==='
  test ! -e PWNED && echo 'PWNED не создан; метасимволы напечатаны буквально'

  echo '=== Запуск из другого каталога с пробелами в путях ==='
  mkdir -p "/tmp/posix-report dir"
  (
    cd /tmp
    /tmp/posix-practice/11/inventory-report.sh \
      --input "/tmp/posix-practice/11/inventory.tsv" \
      --output "/tmp/posix-report dir/отчёт с пробелом.txt"
  )
  cat "/tmp/posix-report dir/отчёт с пробелом.txt"

  echo '=== Фильтр -s fail ==='
  bash inventory-report.sh -i inventory.tsv -s fail

  echo '=== Ошибочные данные не портят существующий отчёт ==='
  printf 'SENTINEL\n' > "/tmp/posix-report dir/отчёт с пробелом.txt"
  printf 'host\tservice\tstatus\n' > bad-3-fields.tsv
  printf 'host\t\tok\tnote\n' > bad-empty-service.tsv
  printf 'host\tservice\tbroken\tnote\n' > bad-status.tsv
  set +e
  bash inventory-report.sh -i bad-3-fields.tsv -o "/tmp/posix-report dir/отчёт с пробелом.txt" 2>err1.txt
  echo "3 поля: код $?"
  bash inventory-report.sh -i bad-empty-service.tsv -o "/tmp/posix-report dir/отчёт с пробелом.txt" 2>err2.txt
  echo "пустой service: код $?"
  bash inventory-report.sh -i bad-status.tsv -o "/tmp/posix-report dir/отчёт с пробелом.txt" 2>err3.txt
  echo "недопустимый статус: код $?"
  bash inventory-report.sh -i inventory.tsv --unknown 2>err4.txt
  echo "неизвестный ключ: код $?"
  bash inventory-report.sh -h >/dev/null
  echo "-h: код $?"
  set -e
  cat err1.txt err2.txt err3.txt err4.txt
  echo "содержимое существующего отчёта: $(cat "/tmp/posix-report dir/отчёт с пробелом.txt")"
  echo '=== Временные файлы ==='
  find "/tmp/posix-report dir" /tmp/posix-practice/11 -maxdepth 1 -name '*.tmp.*' -print
  bash -n inventory-report.sh && echo 'bash -n: OK'

  echo '=== Объяснение ==='
  echo 'Строка читается через while IFS= read -r, поэтому обратные слэши и текст не интерпретируются.'
  echo 'Разбор по табуляции через параметрические раскрытия сохраняет пробелы в note и пустые поля;'
  echo 'массив problems и printf выводят note как данные, без eval и без повторного разбора shell.'
  echo 'eval опасен тем, что выполняет содержимое файла как код; for word in $(cat ...) теряет пробелы,'
  echo 'делает word splitting и раскрытие glob/подстановок, а также может выполнить $(...) из данных.'
  echo 'Атомарная запись: результат пишется во временный файл рядом с целевым и переименовывается'
  echo 'только после успешного разбора; trap EXIT удаляет временный файл при ошибке.'
} > inventory-report.txt

cat inventory-report.txt
```

## Задача 2.3. Библиотека функций и самопроверяемый набор тестов

```bash
cd /tmp/posix-practice/11
rm -rf lib scripts tests
mkdir -p lib scripts tests
```

`lib/common.sh`:

```bash
#!/usr/bin/env bash
# Библиотека функций. Совместима с set -Eeuo pipefail; сама режимы не меняет.
# Повторное подключение безопасно благодаря guard-переменной.

if [[ -n "${_LAB_COMMON_SH_LOADED:-}" ]]; then
  return 0
fi
_LAB_COMMON_SH_LOADED=1

die() {
  local message="${1:-неизвестная ошибка}"
  printf 'ошибка: %s\n' "${message}" >&2
  exit 1
}

require_cmd() {
  local name="${1:-}"
  if [[ -z "${name}" ]]; then
    printf 'ошибка: не указано имя команды\n' >&2
    return 1
  fi
  if command -v "${name}" >/dev/null 2>&1; then
    return 0
  fi
  printf 'ошибка: команда не найдена: %s\n' "${name}" >&2
  return 1
}

trim() {
  local s="${1:-}"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "${s}"
}

is_uint() {
  local value="${1:-}"
  [[ "${value}" =~ ^[0-9]+$ ]]
}

join_by() {
  if (($# < 1)); then
    printf 'ошибка: join_by: нужен разделитель\n' >&2
    return 2
  fi
  local sep="$1"
  shift
  if (($# == 0)); then
    return 0
  fi
  local result="$1"
  shift
  local arg
  for arg in "$@"; do
    result+="${sep}${arg}"
  done
  printf '%s' "${result}"
}

retry() {
  if (($# < 3)); then
    printf 'ошибка: retry: нужны COUNT DELAY CMD [ARGS...]\n' >&2
    return 2
  fi
  local count="$1"
  local delay="$2"
  shift 2
  if [[ ! "${count}" =~ ^[1-9][0-9]*$ ]]; then
    printf 'ошибка: retry: COUNT должен быть положительным целым\n' >&2
    return 2
  fi
  if [[ ! "${delay}" =~ ^(0|[1-9][0-9]*)$ ]]; then
    printf 'ошибка: retry: DELAY должен быть неотрицательным целым\n' >&2
    return 2
  fi

  local attempt=1 rc=0
  while ((attempt <= count)); do
    if "$@"; then
      return 0
    else
      rc=$?
    fi
    if ((attempt < count)); then
      sleep "${delay}"
    fi
    attempt=$((attempt + 1))
  done
  return "${rc}"
}
```

`scripts/demo.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib/common.sh
source "${SCRIPT_DIR}/../lib/common.sh"

tmp_dir="$(mktemp -d)"
cleanup() {
  rm -rf -- "${tmp_dir}"
}
trap cleanup EXIT

printf 'trim: [%s]\n' "$(trim '  hello  ')"
printf 'trim tab: [%s]\n' "$(trim $'\t tabbed \t')"
for value in 0 42 -1 12x 1.5 ""; do
  if is_uint "${value}"; then
    printf 'is_uint "%s": да\n' "${value}"
  else
    printf 'is_uint "%s": нет\n' "${value}"
  fi
done

printf 'join_by: [%s]\n' "$(join_by ',' 'a' 'b c' '' 'd')"
printf 'join_by один аргумент: [%s]\n' "$(join_by ',' 'solo')"
printf 'join_by без аргументов: [%s]\n' "$(join_by ',')"

if require_cmd bash; then
  printf 'require_cmd bash: OK\n'
fi
req_rc=0
require_cmd definitely-no-such-command-xyz 2>"${tmp_dir}/req.err" || req_rc=$?
printf 'require_cmd missing: код %s, сообщение: %s\n' "${req_rc}" "$(cat "${tmp_dir}/req.err")"

counter="${tmp_dir}/flaky-counter"
flaky() {
  local n=0
  if [[ -f "${counter}" ]]; then
    n="$(cat "${counter}")"
  fi
  n=$((n + 1))
  printf '%s\n' "${n}" > "${counter}"
  if ((n >= 3)); then
    return 0
  fi
  return 1
}
retry 3 0 flaky
printf 'retry: успех с 3-й попытки, вызовов: %s\n' "$(cat "${counter}")"

die_rc=0
if ( die "демонстрационная ошибка" ) 2>"${tmp_dir}/die.err"; then
  die_rc=0
else
  die_rc=$?
fi
printf 'die в подоболочке: код %s, сообщение: %s\n' "${die_rc}" "$(cat "${tmp_dir}/die.err")"

printf 'demo: готово\n'
```

`tests/test-common.sh`:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib/common.sh
source "${SCRIPT_DIR}/../lib/common.sh"

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf -- "${TMP_DIR}"
}
trap cleanup EXIT

PASS=0
FAIL=0

assert_eq() {
  local expected="$1"
  local actual="$2"
  local label="$3"
  if [[ "${expected}" == "${actual}" ]]; then
    PASS=$((PASS + 1))
    printf 'PASS: %s\n' "${label}"
  else
    FAIL=$((FAIL + 1))
    printf 'FAIL: %s: ожидалось [%s], получено [%s]\n' "${label}" "${expected}" "${actual}" >&2
  fi
}

assert_status() {
  local expected="$1"
  local label="$2"
  shift 2
  local rc=0
  "$@" >/dev/null 2>&1 || rc=$?
  if [[ "${rc}" -eq "${expected}" ]]; then
    PASS=$((PASS + 1))
    printf 'PASS: %s\n' "${label}"
  else
    FAIL=$((FAIL + 1))
    printf 'FAIL: %s: ожидался код %s, получен %s\n' "${label}" "${expected}" "${rc}" >&2
  fi
}

assert_contains() {
  local needle="$1"
  local file="$2"
  local label="$3"
  if grep -qF -- "${needle}" "${file}"; then
    PASS=$((PASS + 1))
    printf 'PASS: %s\n' "${label}"
  else
    FAIL=$((FAIL + 1))
    printf 'FAIL: %s: не найдено [%s] в %s\n' "${label}" "${needle}" "${file}" >&2
  fi
}

# trim
assert_eq "hello" "$(trim '  hello  ')" "trim: пробелы"
assert_eq "hello" "$(trim $'\t hello \t')" "trim: табы и пробелы"
assert_eq "" "$(trim '')" "trim: пустая строка"
assert_eq "" "$(trim '    ')" "trim: только пробелы"

# is_uint
assert_status 0 "is_uint: 0" is_uint 0
assert_status 0 "is_uint: 42" is_uint 42
assert_status 1 "is_uint: -1" is_uint -1
assert_status 1 "is_uint: 12x" is_uint 12x
assert_status 1 "is_uint: 1.5" is_uint 1.5
assert_status 1 "is_uint: пустая строка" is_uint ""

# join_by
assert_eq "a,b c,,d" "$(join_by ',' 'a' 'b c' '' 'd')" "join_by: пробелы и пустой аргумент"
assert_eq "solo" "$(join_by ',' 'solo')" "join_by: один аргумент"
assert_eq "" "$(join_by ',')" "join_by: нет аргументов"
assert_status 0 "join_by: статус без аргументов" join_by ','

# require_cmd
assert_status 0 "require_cmd: bash" require_cmd bash
req_rc=0
require_cmd definitely-no-such-command-xyz >"${TMP_DIR}/req.out" 2>"${TMP_DIR}/req.err" || req_rc=$?
if [[ "${req_rc}" -ne 0 ]]; then
  PASS=$((PASS + 1))
  printf 'PASS: require_cmd: отсутствующая команда возвращает ненулевой код\n'
else
  FAIL=$((FAIL + 1))
  printf 'FAIL: require_cmd: отсутствующая команда вернула 0\n' >&2
fi
assert_contains "definitely-no-such-command-xyz" "${TMP_DIR}/req.err" "require_cmd: сообщение в stderr"

# retry: успех с третьей попытки
flaky_counter="${TMP_DIR}/flaky-counter"
flaky() {
  local n=0
  if [[ -f "${flaky_counter}" ]]; then
    n="$(cat "${flaky_counter}")"
  fi
  n=$((n + 1))
  printf '%s\n' "${n}" > "${flaky_counter}"
  if ((n >= 3)); then
    return 0
  fi
  return 1
}
assert_status 0 "retry: успех с третьей попытки" retry 3 0 flaky
assert_eq "3" "$(cat "${flaky_counter}")" "retry: число вызовов до успеха"

# retry: постоянная ошибка возвращает код последней попытки и делает COUNT вызовов
fail_calls=0
always_fail() {
  fail_calls=$((fail_calls + 1))
  return 7
}
retry_rc=0
retry 4 0 always_fail >/dev/null 2>&1 || retry_rc=$?
assert_eq "7" "${retry_rc}" "retry: код последней попытки"
assert_eq "4" "${fail_calls}" "retry: COUNT вызовов при постоянной ошибке"
assert_status 2 "retry: COUNT=0 даёт код 2" retry 0 0 true

# die в подоболочке
die_rc=0
( die "тестовая ошибка" ) >"${TMP_DIR}/die.out" 2>"${TMP_DIR}/die.err" || die_rc=$?
assert_eq "1" "${die_rc}" "die: код 1 в подоболочке"
assert_eq "ошибка: тестовая ошибка" "$(cat "${TMP_DIR}/die.err")" "die: сообщение в stderr"

printf 'PASS=%d FAIL=%d\n' "${PASS}" "${FAIL}"
if ((FAIL > 0)); then
  exit 1
fi
exit 0
```

Проверка, демонстрация, регрессия и отчёт:

```bash
cd /tmp/posix-practice/11
chmod +x scripts/demo.sh tests/test-common.sh lib/common.sh

{
  echo '=== Листинг lib/common.sh ==='
  cat lib/common.sh
  echo '=== Листинг scripts/demo.sh ==='
  cat scripts/demo.sh
  echo '=== Листинг tests/test-common.sh ==='
  cat tests/test-common.sh

  echo '=== bash -n ==='
  bash -n lib/common.sh scripts/demo.sh tests/test-common.sh && echo 'bash -n: OK'

  echo '=== Демо из каталога практики ==='
  scripts/demo.sh
  echo '=== Демо из / по абсолютному пути ==='
  ( cd / && /tmp/posix-practice/11/scripts/demo.sh )

  echo '=== Успешный прогон тестов из каталога практики ==='
  bash tests/test-common.sh | tee tests-ok-from-practice.log
  echo '=== Успешный прогон тестов из / по абсолютному пути ==='
  ( cd / && bash /tmp/posix-practice/11/tests/test-common.sh )

  echo '=== Проверка, что тест ловит регрессию join_by ==='
  cp lib/common.sh lib/common.sh.bak
  sed -i 's/result+="${sep}${arg}"/result+="${sep}${arg}${sep}"/' lib/common.sh
  set +e
  bash tests/test-common.sh > broken-join.log 2>&1
  broken_rc=$?
  set -e
  echo "код тестов со сломанной join_by: ${broken_rc}"
  tail -n 8 broken-join.log
  mv lib/common.sh.bak lib/common.sh
  bash -n lib/common.sh && echo 'join_by восстановлена, bash -n: OK'

  echo '=== Проверка отсутствия временных файлов и процессов ==='
  [[ -d "${TMP_DIR:-/nonexistent}" ]] || true
  pgrep -af 'demo.sh|test-common.sh' || echo 'фоновых процессов нет'

  echo '=== Объяснение ==='
  echo 'local ограничивает область видимости внутренних переменных функций, чтобы не менять'
  echo 'переменные вызывающего скрипта. Массивы и "$@" сохраняют пробелы и пустые аргументы'
  echo 'при вызове join_by/retry. BASH_SOURCE позволяет подключать библиотеку и тесты из любого cwd.'
  echo 'source выполняет библиотеку в текущей оболочке, поэтому её функции доступны вызывающему коду;'
  echo 'guard-переменная делает повторный source безопасным. Арифметика ((...)) используется для'
  echo 'счётчиков и условий retry, а trap EXIT в тестах и демо удаляет временный каталог mktemp -d.'
  echo 'eval в библиотеке не используется: он выполняет строку как код и опасен инъекциями;'
  echo 'вместо него применяются прямые вызовы "$@" и параметрические раскрытия.'
} > lib-report.txt

cat lib-report.txt
```
