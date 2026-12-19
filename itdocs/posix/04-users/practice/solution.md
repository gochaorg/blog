# Решение уровня 2. Практика 04. Пользователи и права

Команды выполняются в контейнере `posix-lab-practice-04` в каталоге
`/tmp/posix-practice/04`. Для изменения пользователей и системных каталогов
используется `sudo`.

## Задача 2.1. Подготовить доступ для команды разработчиков

```bash
cd /tmp/posix-practice/04
sudo groupadd -f appteam
sudo useradd -m -s /bin/bash alice
sudo useradd -m -s /bin/bash bob
printf '%s\n' 'alice:app123' 'bob:app123' | sudo chpasswd
sudo usermod -aG appteam alice
sudo usermod -aG appteam bob

sudo mkdir -p /srv/appdata
sudo chown root:appteam /srv/appdata
sudo chmod 2770 /srv/appdata

{
  echo '=== id ==='
  id alice
  id bob
  echo '=== Каталог ==='
  stat -c '%A %a %U:%G %n' /srv/appdata

  echo '=== Запись alice и bob ==='
  sudo -u alice sh -c 'echo alice > /srv/appdata/alice.txt' && echo 'alice: OK'
  sudo -u bob sh -c 'echo bob > /srv/appdata/bob.txt' && echo 'bob: OK'

  echo '=== Файлы созданы с группой appteam ==='
  ls -l /srv/appdata
  stat -c '%U:%G %a %n' /srv/appdata/alice.txt /srv/appdata/bob.txt

  echo '=== nobody не имеет доступа ==='
  sudo -u nobody ls /srv/appdata 2>&1 || echo 'nobody: доступ запрещён (ожидаемо)'
} > team-report.txt

cat team-report.txt

# Уборка после проверки
sudo rm -rf /srv/appdata
sudo userdel -r alice 2>/dev/null || true
sudo userdel -r bob 2>/dev/null || true
sudo groupdel appteam 2>/dev/null || true
```

Каталог `/srv/appdata` имеет режим `2770`: `2` — setgid, новые файлы
наследуют группу `appteam`; `770` — владелец и группа читают, пишут и входят,
остальные не имеют прав. `nobody` не входит в `appteam`.

## Задача 2.2. Расследование: почему не читается секрет и не запускается скрипт

```bash
cd /tmp/posix-practice/04
rm -rf incident
mkdir -p incident
printf 'token=DEMO\n' > incident/secret.conf
cat > incident/deploy.sh <<'EOF'
#!/usr/bin/env bash
echo deployed
exit 0
EOF

sudo groupadd -f appteam
sudo chown -R root:appteam incident
sudo chmod 750 incident
sudo chmod 640 incident/secret.conf
sudo chmod 644 incident/deploy.sh

sudo useradd -m -s /bin/bash tester 2>/dev/null || true
sudo usermod -aG appteam tester

{
  echo '=== Исходные права ==='
  stat -c '%A %a %U:%G %n' incident incident/secret.conf incident/deploy.sh
  echo '=== tester читает secret.conf ==='
  sudo -u tester cat incident/secret.conf
  echo '=== tester пытается запустить deploy.sh ==='
  sudo -u tester sh -c 'cd incident && ./deploy.sh' 2>&1 || echo "Permission denied (ожидаемо)"
  echo '=== nobody пытается читать secret.conf ==='
  sudo -u nobody cat incident/secret.conf 2>&1 || echo 'nobody: Permission denied (ожидаемо)'

  echo '=== Исправление только прав deploy.sh ==='
  sudo chmod 750 incident/deploy.sh
  stat -c '%A %a %U:%G %n' incident/deploy.sh

  echo '=== Повторные проверки ==='
  sudo -u tester sh -c 'cd incident && ./deploy.sh'
  sudo -u tester sh -c 'cd incident && echo hack >> secret.conf' 2>&1 || echo 'tester не может изменить secret.conf (ожидаемо)'
  sudo -u nobody cat incident/secret.conf 2>&1 || echo 'nobody по-прежнему не читает secret.conf (ожидаемо)'

  echo '=== Объяснение ==='
  echo 'tester входит в группу appteam: каталог 750 даёт группе r-x, secret.conf 640 — r--.'
  echo 'deploy.sh с 644 не имел бита x, поэтому запуск падал; 750 даёт владельцу rwx, группе r-x,'
  echo 'но запись остаётся только у root, поэтому tester не может менять скрипт.'
  echo 'nobody не входит в appteam и не является владельцем, поэтому доступа нет.'
} > incident/report.txt

cat incident/report.txt

sudo userdel -r tester 2>/dev/null || true
```

Проверка критериев:

```bash
sudo -u tester cat incident/secret.conf
sudo -u tester sh -c 'cd incident && ./deploy.sh'
sudo -u tester sh -c 'echo hack >> incident/secret.conf' 2>&1 || true
sudo -u nobody cat incident/secret.conf 2>&1 || true
```

## Задача 2.3. SUID и capabilities: анализ риска

```bash
cd /tmp/posix-practice/04
cp /usr/bin/id ./id-suid
chmod 4755 ./id-suid

{
  echo '=== id-suid с SUID root ==='
  ls -l ./id-suid
  ./id-suid
  echo '=== id-suid без SUID ==='
  chmod 755 ./id-suid
  ls -l ./id-suid
  ./id-suid
  echo '=== capsh --print ==='
  sudo capsh --print
  echo '=== getcap для ping ==='
  getcap /usr/bin/ping /bin/ping 2>&1 || true
  echo '=== Аудит ==='
  echo 'объект | права/возможности | что может пользователь lab | риск'
  echo 'id-suid с SUID | 4755, euid=0 | выполнить id с правами root (euid 0) | высокий: фактически полные права root'
  echo 'id-suid без SUID | 755, euid=1000 | выполнить id как обычный lab | обычный, без повышения прав'
  echo '/usr/bin/ping | файл: cap_net_raw=ep | отправлять/принимать ICMP-пакеты | средний: только одна сетевая capability, не полный root'
  echo 'процесс lab | обычные права uid=1000 | работать со своими файлами и sudo по правилам | ограничен правами пользователя'
  echo
  echo 'SUID root даёт процессу euid=0, то есть все права и capabilities root.'
  echo 'Capability на файле выдаёт только указанную привилегию (ping — cap_net_raw),'
  echo 'снижая последствия ошибки или взлома утилиты.'
} > audit.txt

cat audit.txt
```

Дополнительно можно проверить различие UID/EUID одной строкой:

```bash
./id-suid
chmod 4755 ./id-suid
./id-suid
```

Перед завершением темы удалите временные учётные записи и группы, если они
остались:

```bash
sudo userdel -r alice 2>/dev/null || true
sudo userdel -r bob 2>/dev/null || true
sudo userdel -r tester 2>/dev/null || true
sudo groupdel appteam 2>/dev/null || true
sudo groupdel devs 2>/dev/null || true
```
