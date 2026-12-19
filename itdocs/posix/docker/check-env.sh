#!/usr/bin/env bash
# Проверка состава учебного окружения posix-lab.
# Запускать внутри контейнера posix-lab из любого каталога.
set -u

OK=0
FAIL=0
WARN=0

ok()   { printf '[ OK ] %s\n' "$*"; OK=$((OK + 1)); }
fail() { printf '[FAIL] %s\n' "$*"; FAIL=$((FAIL + 1)); }
warn() { printf '[WARN] %s\n' "$*"; WARN=$((WARN + 1)); }

echo "== Пользователь и рабочее окружение =="
printf 'практика=%s\n' "${POSIX_PRACTICE_ID:-общий стенд}"
printf 'user=%s uid=%s shell=%s\n' "$(whoami)" "$(id -u)" "${SHELL:-unknown}"
printf 'pwd=%s\n' "$(pwd)"
[ "$(whoami)" = "lab" ] && ok "пользователь lab" || fail "ожидался пользователь lab, сейчас $(whoami)"
[ "$(id -u)" -ne 0 ] && ok "работа не от root" || fail "не следует работать от root"
[ -d /lab ] && ok "каталог /lab доступен" || fail "нет каталога /lab"
[ -f /lab/plan.md ] && ok "материалы курса есть в /lab" || fail "в /lab нет plan.md — проверьте образ/монтирование"
if touch /lab/.check-write 2>/dev/null; then
    rm -f /lab/.check-write
    ok "/lab доступен на запись"
else
    fail "/lab недоступен на запись"
fi
sudo -n true 2>/dev/null && ok "sudo без пароля доступен" || fail "sudo без пароля недоступен"

echo
echo "== Команды и инструменты =="
for cmd in bash gcc g++ make python3 java javac strace lsof ss nc curl wget jq openssl \
           rsync mc tree file man ping host dig traceroute socat sudo lftp zip unzip tar \
           pstree capsh getcap locale; do
    cmd_path="$(command -v "$cmd" 2>/dev/null || true)"
    if [ -z "$cmd_path" ] && [ -x "/usr/sbin/$cmd" ]; then
        cmd_path="/usr/sbin/$cmd"
    elif [ -z "$cmd_path" ] && [ -x "/sbin/$cmd" ]; then
        cmd_path="/sbin/$cmd"
    fi
    if [ -n "$cmd_path" ]; then
        ok "команда $cmd: $cmd_path"
    else
        fail "команда $cmd не найдена"
    fi
done

echo
echo "== Версии и базовая работоспособность =="
gcc --version | head -n 1
g++ --version | head -n 1
python3 --version
javac -version 2>&1
java -version 2>&1 | head -n 1
curl --version | head -n 1
openssl version
jq --version

TMP_CHECK="$(mktemp -d /tmp/posix-check.XXXXXX)"
if printf '#include <stdio.h>\nint main(void){puts("c-ok");return 0;}\n' > "$TMP_CHECK/t.c" \
   && gcc -Wall -Wextra "$TMP_CHECK/t.c" -o "$TMP_CHECK/t" \
   && [ "$("$TMP_CHECK/t")" = "c-ok" ]; then
    ok "сборка и запуск C"
else
    fail "сборка или запуск C"
fi
if [ "$(python3 -c 'print("py-ok")')" = "py-ok" ]; then
    ok "запуск Python"
else
    fail "запуск Python"
fi
printf 'public class Check { public static void main(String[] a) { System.out.print("java-ok"); } }\n' > "$TMP_CHECK/Check.java"
if [ "$(java "$TMP_CHECK/Check.java" 2>/dev/null)" = "java-ok" ]; then
    ok "запуск Java"
else
    fail "запуск Java"
fi
rm -rf "$TMP_CHECK"

echo
echo "== Файловые дескрипторы и /proc =="
if ls -l /proc/self/fd >/dev/null 2>&1; then
    ok "/proc/self/fd доступен"
    ls -l /proc/self/fd | sed 's/^/    /'
else
    fail "/proc/self/fd недоступен"
fi
if strace -e trace=write -o /dev/null /bin/true 2>/dev/null; then
    ok "strace работает (запускайте контейнер с --cap-add=SYS_PTRACE)"
else
    fail "strace не работает — проверьте --cap-add=SYS_PTRACE"
fi

echo
echo "== Службы стенда =="
if ss -ltn 2>/dev/null | grep -qE ':22[[:space:]]'; then
    ok "sshd слушает порт 22 внутри контейнера"
else
    fail "sshd не слушает порт 22"
fi
if ss -ltn 2>/dev/null | grep -qE ':21[[:space:]]'; then
    ok "vsftpd слушает порт 21 внутри контейнера"
else
    fail "vsftpd не слушает порт 21"
fi
port_start="$(cat /proc/sys/net/ipv4/ip_unprivileged_port_start 2>/dev/null || echo unknown)"
if [ "$port_start" = "1024" ]; then
    ok "ip_unprivileged_port_start=1024 (порт 80 требует прав root/capability)"
else
    fail "ip_unprivileged_port_start=$port_start, ожидалось 1024 — запускайте через скрипт практики или run.sh/run.ps1"
fi

echo
echo "== Сеть и интернет (проверка необязательна при офлайн-работе) =="
if getent hosts deb.debian.org >/dev/null 2>&1; then
    ok "DNS-имя deb.debian.org разрешается"
else
    warn "DNS-имя deb.debian.org не разрешается (нужен интернет для сборки/установки пакетов)"
fi
if curl -fsSI --max-time 10 https://deb.debian.org >/dev/null 2>&1; then
    ok "HTTPS-доступ к deb.debian.org"
else
    warn "нет HTTPS-доступа к deb.debian.org (офлайн-занятия возможны)"
fi
if ping -c 1 -W 2 127.0.0.1 >/dev/null 2>&1; then
    ok "ping до 127.0.0.1"
else
    warn "ping до 127.0.0.1 не работает (проверьте сетевые ограничения контейнера)"
fi

echo
echo "== Локаль и время =="
locale 2>/dev/null | head -n 3
printf 'LANG=%s LC_ALL=%s\n' "${LANG:-}" "${LC_ALL:-}"
date -u '+UTC: %Y-%m-%d %H:%M:%S'

echo
echo "== ИТОГ: OK=$OK FAIL=$FAIL WARN=$WARN =="
if [ "$FAIL" -ne 0 ]; then
    echo "Есть проблемы. Пересоберите образ: docker build -t posix-lab itdocs/posix/docker"
    echo "и запускайте контейнер через скрипт практики или run.sh / run.ps1."
    exit 1
fi
if [ "$WARN" -ne 0 ]; then
    echo "Основное окружение готово; предупреждения WARN относятся к сети — офлайн-занятия доступны."
else
    echo "Окружение готово к практическим занятиям."
fi
