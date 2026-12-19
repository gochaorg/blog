# Решение уровня 2. Практика 07. SSH и удалённая работа

Команды выполняются в контейнере `posix-lab-practice-07` в каталоге
`/tmp/posix-practice/07`. Задачи 2.1 и 2.2 выполняйте из локального
терминала контейнера, а не через SSH-сессию.

## Задача 2.1. Перевести SSH на вход только по ключам

```bash
cd /tmp/posix-practice/07

# Ключ и authorized_keys могли быть созданы в уровне 1; создаём при отсутствии
if [[ ! -f id_ed25519 ]]; then
  ssh-keygen -t ed25519 -N '' -f "$PWD/id_ed25519"
fi
mkdir -p ~/.ssh
chmod 700 ~/.ssh
touch ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
grep -qF "$(cat id_ed25519.pub)" ~/.ssh/authorized_keys \
  || cat id_ed25519.pub >> ~/.ssh/authorized_keys

sudo cp /etc/ssh/sshd_config.d/10-posix-lab.conf \
  /tmp/posix-practice/07/sshd.conf.bak

{
  echo '=== sshd -T до изменения ==='
  sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|allowusers|maxauthtries)'

  sudo sed -i 's/^PasswordAuthentication .*/PasswordAuthentication no/' \
    /etc/ssh/sshd_config.d/10-posix-lab.conf
  printf '%s\n' \
    'KbdInteractiveAuthentication no' \
    'AllowUsers lab' \
    'MaxAuthTries 3' | sudo tee -a /etc/ssh/sshd_config.d/10-posix-lab.conf

  echo '=== Итоговый конфиг ==='
  sudo cat /etc/ssh/sshd_config.d/10-posix-lab.conf

  echo '=== Проверка синтаксиса ==='
  sudo sshd -t && echo 'sshd -t: OK'

  echo '=== sshd -T после изменения ==='
  sudo sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|allowusers|maxauthtries)'

  echo '=== Перезапуск sshd ==='
  sudo pkill -x sshd || true
  sleep 0.3
  sudo /usr/sbin/sshd
  sleep 0.3
  sudo ss -ltnp | grep ':22 '

  echo '=== Вход по ключу ==='
  ssh -i "$PWD/id_ed25519" -o PasswordAuthentication=no \
    -o StrictHostKeyChecking=accept-new -p 22 \
    lab@127.0.0.1 'echo key-login-ok'

  echo '=== Вход без ключа и пароля: сервер предлагает только publickey ==='
  ssh -o PreferredAuthentications=none -o PubkeyAuthentication=no \
    -o StrictHostKeyChecking=accept-new -p 22 \
    lab@127.0.0.1 true 2>&1 || true

  echo '=== Возврат исходной конфигурации ==='
  sudo cp /tmp/posix-practice/07/sshd.conf.bak \
    /etc/ssh/sshd_config.d/10-posix-lab.conf
  sudo sshd -t && echo 'sshd -t после возврата: OK'
  sudo pkill -x sshd || true
  sleep 0.3
  sudo /usr/sbin/sshd
  sleep 0.3
  sudo ss -ltnp | grep ':22 '
  echo '=== После возврата сервер снова предлагает publickey и password ==='
  ssh -o PreferredAuthentications=none -o PubkeyAuthentication=no \
    -o StrictHostKeyChecking=accept-new -p 22 \
    lab@127.0.0.1 true 2>&1 || true
  echo '=== Ключевой вход после возврата по-прежнему работает ==='
  ssh -i "$PWD/id_ed25519" -o PasswordAuthentication=no \
    -o StrictHostKeyChecking=accept-new -p 22 \
    lab@127.0.0.1 'echo key-login-still-ok'

  echo '=== Объяснение ==='
  echo 'OpenSSH использует первое встретившееся значение параметра, поэтому старую строку'
  echo 'PasswordAuthentication yes нужно заменить, а не просто дописать новую в конец.'
  echo 'PermitRootLogin no запрещает прямой вход root, AllowUsers ограничивает круг пользователей,'
  echo 'MaxAuthTries уменьшает число попыток подбора, отказ от паролей исключает перебор пароля и'
  echo 'оставляет только криптографически стойкий ключ.'
} > ssh-hardening-report.txt

cat ssh-hardening-report.txt
```

## Задача 2.2. Туннель к сервису, привязанному к `localhost`

```bash
cd /tmp/posix-practice/07
mkdir -p web
printf '<h1>tunnel target</h1>\n' > web/index.html

IP="$(hostname -I | awk '{print $1}')"
python3 -m http.server 18090 --bind 127.0.0.1 --directory "$PWD/web" \
  > web-server.log 2>&1 &
HTTP_PID=$!
sleep 0.5

# Локальный туннель -L: слушаем 127.0.0.1:19090 и идём через SSH к 127.0.0.1:18090
ssh -N -i "$PWD/id_ed25519" \
  -o StrictHostKeyChecking=accept-new -o PasswordAuthentication=no \
  -o ExitOnForwardFailure=yes -p 22 \
  -L 127.0.0.1:19090:127.0.0.1:18090 \
  lab@127.0.0.1 > tunnel-L.log 2>&1 &
TUNNEL_L_PID=$!

# Обратный туннель -R: удалённая сторона слушает 127.0.0.1:19091
# и передаёт подключения к локальному 127.0.0.1:18090
ssh -N -i "$PWD/id_ed25519" \
  -o StrictHostKeyChecking=accept-new -o PasswordAuthentication=no \
  -o ExitOnForwardFailure=yes -p 22 \
  -R 127.0.0.1:19091:127.0.0.1:18090 \
  lab@127.0.0.1 > tunnel-R.log 2>&1 &
TUNNEL_R_PID=$!
sleep 0.7

{
  echo '=== Прямой доступ по IP контейнера к 18090 (ожидаема ошибка) ==='
  curl -sS --max-time 2 "http://${IP}:18090/" 2>&1 \
    || echo "прямой доступ по IP не работает (код $?)"

  echo '=== Прямой доступ к loopback:18090 ==='
  curl -s http://127.0.0.1:18090/

  echo '=== Через локальный туннель 127.0.0.1:19090 (-L) ==='
  curl -s http://127.0.0.1:19090/
  ss -ltn | grep ':19090 '

  echo '=== Через обратный туннель 127.0.0.1:19091 (-R) ==='
  curl -s http://127.0.0.1:19091/
  ss -ltn | grep ':19091 '

  echo '=== Схема -L ==='
  echo 'клиент -> 127.0.0.1:19090 (локальный ssh) -> SSH-соединение -> sshd -> 127.0.0.1:18090'
  echo '=== Схема -R ==='
  echo 'клиент -> 127.0.0.1:19091 (sshd) -> SSH-соединение -> локальный ssh -> 127.0.0.1:18090'
  echo '-L открывает порт на стороне клиента и перенаправляет трафик на адрес со стороны сервера.'
  echo '-R открывает порт на стороне сервера и перенаправляет трафик на адрес со стороны клиента.'
  echo 'В обоих случаях порт 18090 остаётся привязан только к loopback и не публикуется по IP контейнера.'
} > tunnel-report.txt

kill "$TUNNEL_L_PID" "$TUNNEL_R_PID" 2>/dev/null || true
kill "$HTTP_PID" 2>/dev/null || true
wait "$TUNNEL_L_PID" "$TUNNEL_R_PID" "$HTTP_PID" 2>/dev/null || true

cat tunnel-report.txt
pgrep -af 'http.server 18090|ssh -N.*1909' || echo 'туннели и HTTP-сервер остановлены'
```

## Задача 2.3. Инкрементальная синхронизация и аудит SSH-ключей

```bash
cd /tmp/posix-practice/07
SSH_CMD="ssh -i $PWD/id_ed25519 -o StrictHostKeyChecking=accept-new -o PasswordAuthentication=no -p 22"

rm -rf sync-src sync-dst
mkdir -p sync-src/sub
printf 'version 1\n' > sync-src/a.txt
printf 'b\n' > sync-src/b.txt
printf 'c\n' > sync-src/sub/c.txt
printf 'temp\n' > sync-src/sub/skip.tmp

{
  echo '=== Первичная синхронизация с исключением *.tmp ==='
  rsync -av --exclude='*.tmp' -e "$SSH_CMD" \
    sync-src/ lab@127.0.0.1:"$PWD/sync-dst/"
  echo '=== Содержимое sync-dst ==='
  find sync-dst -type f -printf '%P\n' | sort

  # Изменяем источник
  printf 'version 2\n' > sync-src/a.txt
  rm sync-src/b.txt
  printf 'd\n' > sync-src/sub/d.txt

  echo '=== Dry-run с --delete ==='
  rsync -avn --delete --exclude='*.tmp' -e "$SSH_CMD" \
    sync-src/ lab@127.0.0.1:"$PWD/sync-dst/"

  echo '=== Реальная синхронизация с --delete ==='
  rsync -av --delete --exclude='*.tmp' -e "$SSH_CMD" \
    sync-src/ lab@127.0.0.1:"$PWD/sync-dst/"

  echo '=== Итоговое содержимое sync-dst ==='
  find sync-dst -type f -printf '%P\n' | sort
  echo '=== *.tmp в приёмнике отсутствуют ==='
  find sync-dst -name '*.tmp' -print
  echo '=== diff -r без исключённых *.tmp ==='
  diff -r --exclude='*.tmp' sync-src sync-dst && echo 'diff: совпадение'
} > ssh-audit.txt

# Аудит ключей
{
  echo '=== Права ~/.ssh и authorized_keys ==='
  stat -c '%a %U:%G %n' ~/.ssh ~/.ssh/authorized_keys

  echo '=== Отпечатки ключей ==='
  ssh-keygen -lf id_ed25519.pub
  ssh-keygen -lf ~/.ssh/authorized_keys

  echo '=== Сравнение authorized_keys с нашим публичным ключом ==='
  OUR_KEY="$(awk '{print $2}' id_ed25519.pub)"
  awk -v key="$OUR_KEY" '
    NF >= 2 { total++; if ($2 == key) matching++ }
    END { printf "всего ключей=%d, совпадает с id_ed25519=%d, лишних=%d\n", total, matching+0, total-(matching+0) }
  ' ~/.ssh/authorized_keys

  echo '=== Проверка ограниченного временного ключа ==='
  rm -f tmp_restricted_ed25519 tmp_restricted_ed25519.pub
  ssh-keygen -t ed25519 -N '' -f "$PWD/tmp_restricted_ed25519" >/dev/null
  TMP_PUB_KEY="$(awk '{print $2}' tmp_restricted_ed25519.pub)"
  printf 'command="/bin/echo restricted",no-port-forwarding %s\n' \
    "$(cat tmp_restricted_ed25519.pub)" >> ~/.ssh/authorized_keys
  chmod 600 ~/.ssh/authorized_keys

  # Вместо 'id; hostname' сервер обязан выполнить только /bin/echo restricted
  ssh -i "$PWD/tmp_restricted_ed25519" \
    -o StrictHostKeyChecking=accept-new -o PasswordAuthentication=no -p 22 \
    lab@127.0.0.1 'id; echo should-not-run' 2>&1

  echo '=== Удаление временной строки ==='
  grep -vF "$TMP_PUB_KEY" ~/.ssh/authorized_keys > ~/.ssh/authorized_keys.new
  chmod 600 ~/.ssh/authorized_keys.new
  mv ~/.ssh/authorized_keys.new ~/.ssh/authorized_keys
  if grep -qF "$TMP_PUB_KEY" ~/.ssh/authorized_keys; then
    echo 'ОШИБКА: временный ключ не удалён'
  else
    echo 'временный ключ удалён из authorized_keys'
  fi
  rm -f tmp_restricted_ed25519 tmp_restricted_ed25519.pub

  echo '=== Правила безопасного хранения ==='
  echo 'Приватный ключ id_ed25519 остаётся только у владельца, права 600, не передаётся по сети.'
  echo '~/.ssh имеет права 700, authorized_keys — 600; лишние ключи из authorized_keys удаляются.'
  echo 'Ограничения command=, no-port-forwarding, from=, restrict сужают права ключа на сервере.'
  echo 'Парольная фраза на приватном ключе и отключение парольного входа дополнительно защищают доступ.'
} >> ssh-audit.txt

cat ssh-audit.txt
```
