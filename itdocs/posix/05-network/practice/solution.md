# Решение уровня 2. Практика 05. Сеть и сетевые сервисы

Команды выполняются в контейнере `posix-lab-practice-05` в каталоге
`/tmp/posix-practice/05`.

## Задача 2.1. Почему сервис виден только с `localhost`

```bash
cd /tmp/posix-practice/05
mkdir -p web
cat > web/index.html <<'EOF'
<!doctype html>
<html><body><h1>Lab web service</h1></body></html>
EOF
cat > web/api.json <<'EOF'
{"name":"lab-web","version":"1.0","items":["one","two","three"]}
EOF

IP=$(hostname -I | awk '{print $1}')
printf 'IP контейнера: %s\n' "$IP"

# Первый запуск: только loopback
python3 -m http.server 18081 --bind 127.0.0.1 --directory "$PWD/web" \
  > server-127.log 2>&1 &
SERVER_PID=$!
sleep 0.5

{
  echo '=== curl через 127.0.0.1 (должен работать) ==='
  curl -s http://127.0.0.1:18081/api.json | jq .

  echo '=== curl по IP контейнера (должен завершиться ошибкой) ==='
  curl -sS --max-time 2 "http://${IP}:18081/" 2>&1 || echo "curl завершился с ошибкой (ожидаемо)"

  echo '=== ss -ltnp: слушающий сокет только на 127.0.0.1 ==='
  ss -ltnp | grep ':18081 '
} > bind-report.txt

kill "$SERVER_PID" 2>/dev/null || true
wait "$SERVER_PID" 2>/dev/null || true

# Второй запуск: все интерфейсы
python3 -m http.server 18081 --bind 0.0.0.0 --directory "$PWD/web" \
  > server-0000.log 2>&1 &
SERVER_PID=$!
sleep 0.5

{
  echo '=== Повторный запуск с --bind 0.0.0.0 ==='
  echo '--- curl через 127.0.0.1 ---'
  curl -s "http://127.0.0.1:18081/api.json" | jq .
  echo '--- curl по IP контейнера ---'
  curl -s "http://${IP}:18081/api.json" | jq .
  echo '=== ss -ltnp: сокет на всех интерфейсах (*:18081) ==='
  ss -ltnp | grep ':18081 '

  echo '=== Объяснение ==='
  echo '127.0.0.1 — специальный адрес loopback: соединения с ним не выходят за пределы хоста.'
  echo '0.0.0.0 при bind означает «слушать на всех IPv4-интерфейсах», включая loopback и eth0.'
  echo 'Docker публикует порт через NAT/iptables на адрес хоста и перенаправляет трафик в контейнер.'
  echo 'Если сервис слушает только 127.0.0.1 внутри контейнера, проброс порта -p не поможет:'
  echo 'NAT направляет пакет на IP контейнера (eth0), где никто не слушает.'
} >> bind-report.txt

kill "$SERVER_PID" 2>/dev/null || true
wait "$SERVER_PID" 2>/dev/null || true

cat bind-report.txt
pgrep -af 'http.server 18081' || echo 'http.server 18081 не запущен'
```

Критерии выполнены: в отчёте зафиксированы оба режима `ss`, успешный и
неуспешный `curl`, а после завершения процесс сервера остановлен.

## Задача 2.2. Диагностика: UDP-сервис «не отвечает по TCP»

Создайте `udp_echo3.py`:

```python
#!/usr/bin/env python3
import socket

ADDR = ("127.0.0.1", 19002)
sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(ADDR)
print("udp echo ready", flush=True)
for _ in range(3):
    data, peer = sock.recvfrom(4096)
    print(f"server got {data!r} from {peer}", flush=True)
    sock.sendto(b"echo:" + data, peer)
sock.close()
print("udp echo done", flush=True)
```

Создайте клиент `udp_client.py`:

```python
#!/usr/bin/env python3
import socket

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.settimeout(2.0)
for message in ("one", "two", "three"):
    sock.sendto(message.encode("utf-8"), ("127.0.0.1", 19002))
    data, peer = sock.recvfrom(4096)
    print(f"client sent {message!r}, got {data.decode('utf-8')!r} from {peer}")
sock.close()
```

Запуск и сбор доказательств:

```bash
cd /tmp/posix-practice/05
python3 udp_echo3.py > udp-server.log 2>&1 &
SERVER_PID=$!
sleep 0.5

{
  echo '=== UDP-сокет слушается ==='
  ss -lun | grep ':19002 '
  echo '=== TCP-сокет на том же порту отсутствует ==='
  ss -ltn | grep ':19002 ' || echo 'TCP 19002 не слушается'
  echo '=== UDP-клиент: три сообщения и ответы ==='
  python3 udp_client.py
  echo '=== Проверка TCP-подключения к UDP-порту ==='
  nc -zv -w 1 127.0.0.1 19002 2>&1 || echo "nc: TCP-подключение не установлено (код $?)"
  echo '=== Лог сервера (сервер завершился после 3 датаграмм) ==='
  wait "$SERVER_PID"
  cat udp-server.log

  echo '=== Объяснение ==='
  echo 'TCP — потоковый протокол с установлением соединения (handshake), гарантией доставки и порядком.'
  echo 'UDP — датаграммный протокол без соединения, без гарантий доставки и порядка; приложение само'
  echo 'обрабатывает повторы и тайм-ауты. Поэтому у UDP-сервера нет listen/accept и TCP-порт закрыт.'
  echo 'nc -z проверяет TCP-соединение; для UDP нужен UDP-клиент (nc -u или свой скрипт).'
} > udp-report.txt

cat udp-report.txt
pgrep -af 'udp_echo3.py' || echo 'udp_echo3.py завершён'
```

## Задача 2.3. Собственный мини-CA и mTLS

```bash
cd /tmp/posix-practice/05
rm -rf pki
mkdir -p pki
cd pki

# Корневой сертификат CA
openssl genrsa -out ca.key 2048
openssl req -x509 -new -nodes -key ca.key -sha256 -days 2 \
  -subj '/CN=Lab CA' -out ca.crt

# Ключ, CSR и сертификат сервера
openssl genrsa -out server.key 2048
openssl req -new -key server.key -subj '/CN=localhost' -out server.csr
cat > server.ext <<'EOF'
subjectAltName=DNS:localhost,IP:127.0.0.1
extendedKeyUsage=serverAuth
EOF
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 2 -sha256 -extfile server.ext -out server.crt

# Ключ, CSR и сертификат клиента
openssl genrsa -out client.key 2048
openssl req -new -key client.key -subj '/CN=lab-client' -out client.csr
cat > client.ext <<'EOF'
extendedKeyUsage=clientAuth
EOF
openssl x509 -req -in client.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 2 -sha256 -extfile client.ext -out client.crt

cd /tmp/posix-practice/05
openssl s_server -accept 18444 \
  -cert pki/server.crt -key pki/server.key \
  -CAfile pki/ca.crt -Verify 1 -www -quiet \
  > pki/s_server.log 2>&1 &
SERVER_PID=$!
sleep 0.5

{
  echo '=== Проверка сертификатов ==='
  openssl verify -CAfile pki/ca.crt pki/server.crt pki/client.crt

  echo '=== server.crt ==='
  openssl x509 -in pki/server.crt -noout -subject -issuer \
    -ext subjectAltName
  echo '=== client.crt ==='
  openssl x509 -in pki/client.crt -noout -subject -issuer

  echo '=== curl без клиентского сертификата (ожидаема ошибка TLS) ==='
  curl -sS --max-time 3 --cacert pki/ca.crt https://localhost:18444/ 2>&1 \
    || echo "curl без клиентского сертификата: ошибка (код $?)"

  echo '=== curl с клиентским сертификатом (должно работать) ==='
  curl -sS --max-time 3 --cacert pki/ca.crt \
    --cert pki/client.crt --key pki/client.key \
    https://localhost:18444/ | head -n 3

  echo '=== curl -k без клиентского сертификата (ожидаема ошибка TLS) ==='
  curl -sS --max-time 3 -k https://localhost:18444/ 2>&1 \
    || echo "curl -k без клиентского сертификата: ошибка (код $?)"

  echo '=== Лог s_server ==='
  cat pki/s_server.log

  echo '=== Объяснение ==='
  echo 'CA подписывает сертификаты сервера и клиента; обе стороны доверяют только своему CA.'
  echo 'SAN задаёт имена/адреса, для которых действителен сертификат сервера; curl проверяет их'
  echo 'при подключении к localhost.'
  echo 'Клиентский сертификат подтверждает личность клиента (mTLS): без него s_server разрывает'
  echo 'соединение даже при -k, так как -k отключает только проверку сертификата сервера.'
  echo 'В TLS асимметричная криптография (ключи/сертификаты, подпись) используется для'
  echo 'аутентификации и согласования сеансового ключа; далее трафик шифруется симметрично,'
  echo 'а хеши (SHA-256) обеспечивают целостность и подпись сертификатов.'
} > mtls-report.txt

kill "$SERVER_PID" 2>/dev/null || true
wait "$SERVER_PID" 2>/dev/null || true

cat mtls-report.txt
pgrep -af 'openssl s_server' || echo 's_server остановлен'
```
