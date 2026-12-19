# Решение уровня 2. Практика 03. Процессы

Команды выполняются в контейнере `posix-lab-practice-03` в каталоге
`/tmp/posix-practice/03`.

## Задача 2.1. Найти и обезвредить зависший процесс

```bash
cd /tmp/posix-practice/03
bash -c 'trap "" TERM; exec -a sleepy-demo sleep 600' &
DEMO_PID=$!
sleep 0.2

{
  echo "PID запущенного процесса: $DEMO_PID"
  echo '=== pgrep до ==='
  pgrep -a -f sleepy-demo
  echo '=== ps до ==='
  ps -p "$DEMO_PID" -o pid,ppid,stat,cmd
  echo '=== SIGTERM ==='
  kill -TERM "$DEMO_PID"
  sleep 1
  ps -p "$DEMO_PID" -o pid,ppid,stat,cmd || true
  echo '=== SIGKILL ==='
  kill -KILL "$DEMO_PID"
  sleep 0.5
  echo '=== pgrep после ==='
  pgrep -a -f sleepy-demo || echo 'sleepy-demo не найден'
  wait "$DEMO_PID" 2>/dev/null || true
  echo '=== Порты стенда ==='
  sudo ss -ltnp | grep -E ':(21|22) '
  echo '=== Объяснение ==='
  echo 'SIGTERM не завершил процесс: для него установлен обработчик-игнорирование trap "" TERM.'
  echo 'SIGKILL нельзя перехватить или проигнорировать, поэтому ядро завершает процесс немедленно.'
  echo 'SIGKILL следует использовать только как крайнюю меру после проверки PID.'
} > incident.txt

cat incident.txt
```

Проверка: `pgrep -a -f sleepy-demo` ничего не выводит, а `sshd` и `vsftpd`
продолжают слушать порты 22 и 21.

## Задача 2.2. Расследование окружения дочернего процесса

```bash
cd /tmp/posix-practice/03
cat > env-probe.sh <<'EOF'
#!/usr/bin/env bash
echo "PID=$$ PPID=$PPID UID=$(id -u)"
echo "PUBLIC=${PUBLIC:-пусто} PRIVATE=${PRIVATE:-пусто}"
sleep 60
EOF
chmod +x env-probe.sh

unset PUBLIC PRIVATE
PRIVATE=secret
./env-probe.sh > probe-no-export.out 2>&1 &
PID1=$!
export PUBLIC=public-value PRIVATE=secret
./env-probe.sh > probe-export.out 2>&1 &
PID2=$!
sleep 0.3

{
  echo '=== Запуск без export: PRIVATE — обычная переменная shell ==='
  echo '--- stdout probe 1 ---'
  cat probe-no-export.out
  echo "PID1=$PID1"
  echo '--- cmdline ---'
  tr '\0' ' ' < "/proc/$PID1/cmdline"; echo
  echo '--- status (PPid, Uid, Gid) ---'
  grep -E '^(PPid|Uid|Gid):' "/proc/$PID1/status"
  echo '--- environ (PUBLIC/PRIVATE) ---'
  tr '\0' '\n' < "/proc/$PID1/environ" | grep -E '^(PUBLIC|PRIVATE)=' || echo 'нет PUBLIC/PRIVATE'
  echo '--- родители ---'
  PPID1=$(awk '/^PPid:/{print $2}' "/proc/$PID1/status")
  ps -o pid,ppid,cmd -p "$PID1" -p "$PPID1"

  echo
  echo '=== Запуск с export PUBLIC=public-value и PRIVATE=secret ==='
  echo '--- stdout probe 2 ---'
  cat probe-export.out
  echo "PID2=$PID2"
  echo '--- status (PPid, Uid, Gid) ---'
  grep -E '^(PPid|Uid|Gid):' "/proc/$PID2/status"
  echo '--- environ (PUBLIC/PRIVATE) ---'
  tr '\0' '\n' < "/proc/$PID2/environ" | grep -E '^(PUBLIC|PRIVATE)=' || echo 'нет PUBLIC/PRIVATE'
  echo '--- родители ---'
  PPID2=$(awk '/^PPid:/{print $2}' "/proc/$PID2/status")
  ps -o pid,ppid,cmd -p "$PID2" -p "$PPID2"
  echo
  echo "Вывод: без export PRIVATE остаётся только в текущем shell и не попадает в environ дочернего процесса."
  echo "После export переменные наследуются дочерним процессом и видны в /proc/<PID>/environ."
  echo "bash script.sh запускает новый процесс shell; source script.sh выполняет команды в текущем shell,"
  echo "поэтому видит неэкспортированные переменные, но может изменить окружение и каталог вызывающего shell."
} > env-report.txt

kill "$PID1" "$PID2" 2>/dev/null || true
pkill -P "$PID1" 2>/dev/null || true
pkill -P "$PID2" 2>/dev/null || true
wait "$PID1" "$PID2" 2>/dev/null || true

cat env-report.txt
pgrep -af 'env-probe.sh|sleep 60' || echo 'процессы завершены'
```

Важно: запись `PRIVATE=secret ./env-probe.sh` на самом деле передаёт переменную
в окружение одной команды. Чтобы показать разницу между экспортированной и
обычной переменной, в первом опыте `PRIVATE=secret` задаётся как переменная
shell, а во втором экспортируется через `export`.

## Задача 2.3. Дерево процессов и настройка прав для другого пользователя

```bash
cd /tmp/posix-practice/03
rm -rf shared
mkdir -p shared
chmod 755 shared

{
  echo '=== До изменения прав ==='
  stat -c '%A %a %U:%G %n' shared
  sudo -u nobody sh -c 'touch shared/test' 2>&1 || echo "код возврата: $?"

  echo '=== Подготовка каталогов ==='
  mkdir -p shared/nobody-drop shared/secret
  chmod 1777 shared/nobody-drop
  chmod 700 shared/secret
  stat -c '%A %a %U:%G %n' shared shared/nobody-drop shared/secret

  echo '=== nobody пишет в nobody-drop ==='
  sudo -u nobody sh -c 'touch shared/nobody-drop/ok' && echo 'nobody-drop: запись разрешена'
  echo '=== nobody пытается писать в secret ==='
  sudo -u nobody sh -c 'touch shared/secret/no' 2>&1 || echo 'secret: запись запрещена'

  echo '=== Процесс nobody в дереве ==='
  sudo -u nobody sleep 30 &
  SUDO_PID=$!
  sleep 0.3
  NOBODY_PID=$(pgrep -u nobody -x sleep | head -n 1)
  echo "PID sleep от nobody: $NOBODY_PID"
  ps -eo pid,ppid,user,stat,cmd | grep -E "PID|$NOBODY_PID|sleep 30" | grep -v grep
  pstree -ap $$ || true
  echo '--- /proc/<PID>/status: Uid/Gid ---'
  grep -E '^(Uid|Gid):' "/proc/$NOBODY_PID/status"

  echo '=== Объяснение ==='
  echo 'Проверка доступа к файлам выполняется по effective UID/GID (и fsuid) процесса.'
  echo 'У процесса из sudo -u nobody real, effective и saved UID равны nobody, поэтому он'
  echo 'не получает прав lab и не может писать в shared с правами 755 (нужен x у others).'
  echo 'В nobody-drop режим 1777 разрешает запись всем, а sticky bit не даёт удалять чужие файлы.'
  echo 'В secret режим 700 закрывает доступ nobody.'

  kill "$NOBODY_PID" 2>/dev/null || true
  wait "$SUDO_PID" 2>/dev/null || true
} > nobody-report.txt

cat nobody-report.txt
pgrep -u nobody -a sleep || echo 'процесс nobody завершён'
```

Проверка: после завершения от `nobody` не остаётся `sleep 30`, а отчёт
содержит вывод `ps`, `pstree`, `/proc/<PID>/status` и объяснение проверки прав.
