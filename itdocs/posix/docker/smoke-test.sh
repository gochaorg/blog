#!/usr/bin/env bash
set -euo pipefail

echo "== Компиляторы и интерпретаторы =="
gcc --version | head -n 1
g++ --version | head -n 1
python3 --version
javac -version
java -version 2>&1 | head -n 1

echo
echo "== Инструменты диагностики =="
strace --version | head -n 1 || echo "strace: недоступен"
command -v lsof >/dev/null && echo "lsof: $(lsof -v 2>&1 | head -n 1)" || echo "lsof: недоступен"
command -v ss >/dev/null && echo "ss: $(ss -V 2>&1)" || echo "ss: недоступен"

echo
echo "== Удалённый доступ =="
ss -ltn | grep -E 'State|:(21|22)[[:space:]]' || echo "службы sshd/vsftpd не запущены"

echo
echo "== Дескрипторы текущего процесса ls =="
ls -l /proc/self/fd

echo
echo "Окружение готово."
