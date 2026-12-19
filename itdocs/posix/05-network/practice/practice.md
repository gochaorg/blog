# Практика 05. Сеть и TLS

**Окружение:** специальный контейнер `posix-lab-practice-05` (на базе `posix-lab`), пользователь `lab`; внешний интернет нужен только для необязательных проверок DNS/ping.
**Рабочий каталог:** `/tmp/posix-practice/05` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 05 подготовлен специальный образ `posix-lab-practice-05` на базе `posix-lab`. Все нужные файлы уже внутри образа: материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/05-network/practice/practice.md` и теорию), а рабочий каталог `/tmp/posix-practice/05` создаётся при запуске. Монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./05-network/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 05-network/practice/practice.sh
./05-network/practice/practice.sh
```

Windows PowerShell:

```powershell
.\05-network\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\05-network\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-05` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/05`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/05-network/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска можно выполнить команду внутри образа напрямую:

```bash
docker run --rm posix-lab-practice-05 bash -lc 'pwd; ls -l /lab/plan.md /lab/05-network/practice/practice.md'
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/05
cd /tmp/posix-practice/05
```

---

## Уровень 1. Повторение и закрепление

### 5.1. Интерфейсы, адреса, маршруты

```bash
ip -brief addr
ip addr show lo
ip route
ip -6 addr show lo
cat /etc/hosts
cat /etc/resolv.conf
hostname -I
```

Найдите:

- адрес loopback `127.0.0.1/8` и `::1/128`;
- IP-адрес контейнера в сети Docker и маску;
- шлюз по умолчанию в `ip route`;
- записи локального разрешения имён в `/etc/hosts`.

### 5.2. Порты, сокеты, `ss`, `lsof`, `nc`

```bash
sudo ss -ltnp
ss -lun
sudo lsof -iTCP -sTCP:LISTEN -P -n | head -n 20
nc -zv 127.0.0.1 22
nc -zv 127.0.0.1 21
head -n 5 /proc/net/tcp
```

Найдите, какие процессы слушают порты `22` и `21`. Обратите внимание на разницу TCP (`ss -ltn`) и UDP (`ss -lun`).

### 5.3. Локальный HTTP-сервер, `curl`, `wget`, `jq`

```bash
mkdir -p www
cat > www/index.html <<'EOF'
<!doctype html>
<html><body><h1>POSIX lab</h1></body></html>
EOF
cat > www/status.json <<'EOF'
{"service":"demo","ok":true,"ports":[22,21],"tags":["lab","http"]}
EOF

python3 -m http.server 18080 --bind 127.0.0.1 --directory "$PWD/www" &
server_pid=$!
sleep 1

sudo ss -ltnp | grep 18080
sudo lsof -iTCP:18080 -sTCP:LISTEN -P -n
curl -s http://127.0.0.1:18080/
curl -sI http://127.0.0.1:18080/
curl -s http://127.0.0.1:18080/status.json | jq .
curl -s http://127.0.0.1:18080/status.json | jq -r '.tags[]'
wget -qO- http://127.0.0.1:18080/status.json | jq -r '.service'

kill "$server_pid"
wait "$server_pid" 2>/dev/null || true
```

### 5.4. UDP и TCP: эхо-сервер на UDP

```bash
cat > udp_echo.py <<'PY'
import socket

s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(("127.0.0.1", 19001))
data, addr = s.recvfrom(1024)
s.sendto(b"echo:" + data, addr)
s.close()
PY

python3 udp_echo.py &
udp_pid=$!
sleep 1
ss -lun | grep 19001

python3 - <<'PY'
import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.settimeout(2)
s.sendto(b"hello-udp", ("127.0.0.1", 19001))
print(s.recvfrom(1024)[0].decode())
s.close()
PY

wait "$udp_pid"
nc -zv -w 1 127.0.0.1 19001 || echo "TCP-подключение к UDP-порту ожидаемо не удалось"
```

### 5.5. DNS-утилиты

```bash
getent hosts localhost
host localhost
dig localhost A +short
getent hosts deb.debian.org || echo "нет DNS/интернета"
dig +short deb.debian.org || true
```

Дополнительно (при наличии интернета): `curl -sI https://deb.debian.org | head -n 5`.

### 5.6. `ping` и `traceroute`

```bash
ping -c 3 127.0.0.1
ping -c 2 -W 2 1.1.1.1 || echo "ICMP наружу недоступен или нет интернета"
traceroute -n -m 3 127.0.0.1
traceroute -n -m 3 -q 1 1.1.1.1 || echo "traceroute наружу недоступен"
```

### 5.7. Хеш-суммы, симметричное и асимметричное шифрование

```bash
printf 'hello' | sha256sum
openssl dgst -sha256 /lab/plan.md

printf 'secret message' > plain.txt
openssl enc -aes-256-cbc -pbkdf2 -salt -in plain.txt -out plain.enc -pass pass:labpass
openssl enc -d -aes-256-cbc -pbkdf2 -in plain.enc -out plain.dec -pass pass:labpass
diff -u plain.txt plain.dec && echo "расшифровка совпала"

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out key.pem
openssl pkey -in key.pem -pubout -out pub.pem
openssl dgst -sha256 -sign key.pem -out plain.sig plain.txt
openssl dgst -sha256 -verify pub.pem -signature plain.sig plain.txt
```

Запомните: симметричный алгоритм использует один и тот же секрет для шифрования и расшифровки; асимметричный — пару ключей; хеш необратим и используется для контроля целостности; электронная подпись объединяет хеш и асимметричный ключ.

### 5.8. Локальный HTTPS с самоподписанным сертификатом

```bash
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout server.key -out server.crt -days 2 \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

openssl x509 -in server.crt -noout -subject -issuer -dates -fingerprint -sha256

openssl s_server -accept 18443 -cert server.crt -key server.key -www -quiet \
  > s_server.log 2>&1 &
tls_pid=$!
sleep 1

curl -sk https://localhost:18443/ | head -n 5
openssl s_client -connect localhost:18443 -servername localhost -showcerts </dev/null 2>/dev/null | head -n 15

kill "$tls_pid"
wait "$tls_pid" 2>/dev/null || true
```

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Почему сервис виден только с `localhost`

**Ситуация.** Вы запустили локальный веб-сервис на порту `18081` и он открывается по `http://127.0.0.1:18081`, но не открывается по IP-адресу контейнера. Нужно разобраться и настроить доступ.

**Задание.**

1. Создайте `web/index.html` и `web/api.json` (JSON с ключами `name`, `version`, `items`).
2. Запустите `python3 -m http.server 18081 --bind 127.0.0.1 --directory "$PWD/web"` в фоне.
3. Получите IP контейнера (`hostname -I`, `ip -4 -o addr show scope global`).
4. Проверьте:
   - `curl -s http://127.0.0.1:18081/api.json | jq .` — успешно;
   - `curl -s --max-time 2 http://<IP_КОНТЕЙНЕРА>:18081/` — должно завершиться ошибкой соединения.
5. Остановите сервер, запустите его с `--bind 0.0.0.0` и повторите оба запроса.
6. С помощью `ss -ltnp` зафиксируйте, чем отличается локальный адрес сокета в первом и втором случае.
7. Оформите `bind-report.txt`: выводы команд, объяснение роли `127.0.0.1` и `0.0.0.0`, описание, как это связано с NAT/публикацией портов Docker. Остановите сервер.

**Критерии приёмки:**

- в отчёте есть успешный и неуспешный `curl` для первого запуска и оба успешных — для второго;
- показано, что `127.0.0.1` — специальный локальный адрес, а `0.0.0.0` — «все интерфейсы»;
- после завершения ни один процесс `http.server 18081` не работает.

### Задача 2.2. Диагностика: UDP-сервис «не отвечает по TCP»

**Ситуация.** Коллега запустил сервис на порту `19002` и говорит, что `nc -zv` по TCP не подключается. Нужно выяснить, что сервис UDP, и научиться его проверять.

**Задание.**

1. Напишите `udp_echo3.py`: UDP-сервер на `127.0.0.1:19002`, который принимает 3 датаграммы и на каждую отвечает `echo:<текст>`, после чего завершается.
2. Запустите его в фоне, проверьте `ss -lun | grep 19002` и `ss -ltn | grep 19002` (второе ничего не покажет).
3. Напишите/используйте клиент на Python, отправьте три сообщения (`one`, `two`, `three`) и выведите ответы.
4. Выполните `nc -zv -w 1 127.0.0.1 19002` и зафиксируйте, что TCP-подключение к UDP-порту не устанавливается.
5. Соберите `udp-report.txt`: листинги `ss`, ответы сервера, результат `nc`, объяснение разницы TCP/UDP (установление соединения, гарантия доставки, порядок).

**Критерии приёмки:**

- сервер корректно ответил на 3 сообщения и завершился;
- в отчёте показано, что порт слушается только в UDP;
- объяснено, почему для проверки UDP нужен UDP-клиент, а `nc -z` проверяет TCP.

### Задача 2.3. Собственный мини-CA и mTLS

**Ситуация.** Нужно настроить двустороннюю TLS-проверку (mTLS) между локальным HTTPS-сервером и клиентом `curl` с собственным центром сертификации.

**Задание.**

1. В каталоге `pki` создайте:
   - корневой сертификат CA (`ca.key`, `ca.crt`) со сроком 2 дня и CN `Lab CA`;
   - ключ и CSR сервера с CN `localhost`, подпишите его CA с расширением `subjectAltName=DNS:localhost,IP:127.0.0.1`;
   - ключ и CSR клиента с CN `lab-client`, подпишите его тем же CA;
   - проверьте оба сертификата: `openssl verify -CAfile pki/ca.crt pki/server.crt pki/client.crt`.
2. Запустите сервер:

   ```bash
   openssl s_server -accept 18444 \
     -cert pki/server.crt -key pki/server.key \
     -CAfile pki/ca.crt -Verify 1 -www -quiet \
     > pki/s_server.log 2>&1 &
   ```

3. Проверьте три сценария:
   - `curl -s --cacert pki/ca.crt https://localhost:18444/` — без клиентского сертификата должно завершиться ошибкой TLS;
   - `curl -s --cacert pki/ca.crt --cert pki/client.crt --key pki/client.key https://localhost:18444/ | head -n 3` — должно успешно вернуть HTML;
   - `curl -sk https://localhost:18444/` — небезопасный флаг `-k` не отменяет требование клиентского сертификата, тоже ошибка.
4. Остановите сервер. Оформите `mtls-report.txt`: команды выпуска, вывод `openssl verify`, `openssl x509 -noout -subject -issuer -ext subjectAltName` для серверного и клиентского сертификатов, результаты трёх `curl` и краткое объяснение, зачем нужны CA, SAN и клиентский сертификат.

**Критерии приёмки:**

- `openssl verify` подтверждает оба сертификата;
- сервер пускает только клиента с сертификатом, подписанным вашим CA;
- в отчёте есть все три сценария `curl` и объяснение ролей симметричного/асимметричного шифрования и хешей в TLS.
---

Файл с решением: [solution.md](solution.md).
