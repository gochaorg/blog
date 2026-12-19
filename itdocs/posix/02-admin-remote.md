# 02. Удалённый доступ и базовое администрирование

В контейнере `posix-lab` автоматически запускаются:

- `sshd` — SSH и SFTP, порт `22` внутри контейнера;
- `vsftpd` — FTP, порт `21` внутри контейнера.

На хосте `run.sh`/`run.ps1` публикуют их только на `127.0.0.1`:

| Сервис | Порт на хосте | Порт в контейнере |
| --- | --- | --- |
| SSH / SFTP | `2222` | `22` |
| FTP (управление) | `2121` | `21` |
| FTP (пассивные данные) | `21000-21010` | `21000-21010` |

Учётная запись стенда:

```text
пользователь: lab
пароль:       lab
```

> Это учебный стенд с заведомо известным паролем и доступом `sudo` без пароля. Не публикуйте его порты в интернет и не используйте такую конфигурацию в реальной эксплуатации. Для безопасности порты привязаны к `127.0.0.1`.

Запустите контейнер как описано в [01-docker.md](01-docker.md):

```bash
cd itdocs/posix
./docker/run.sh
```

Или в Windows PowerShell:

```powershell
cd itdocs\posix
.\docker\run.ps1
```

## 1. SSH из терминала

Linux, macOS и Windows PowerShell (в Windows 10/11 есть встроенный OpenSSH-клиент):

```bash
ssh -p 2222 lab@127.0.0.1
```

При первом подключении подтвердите отпечаток ключа (`yes`), затем введите пароль `lab`.

После входа вы окажетесь в контейнере. Интерактивный shell автоматически переходит в `/lab`; если этого не произошло:

```bash
cd /lab
```

Проверить, где вы находитесь:

```bash
hostname
whoami
pwd
ls
```

Выход:

```bash
exit
```

### Если порт 2222 занят

Задайте другой порт на хосте при запуске:

```bash
POSIX_SSH_PORT=2200 ./docker/run.sh
ssh -p 2200 lab@127.0.0.1
```

Windows PowerShell:

```powershell
$env:POSIX_SSH_PORT = "2200"
.\docker\run.ps1
ssh -p 2200 lab@127.0.0.1
```

### VS Code Remote - SSH

Установите расширение **Remote - SSH** и добавьте в `~/.ssh/config`:

```text
Host posix-lab
    HostName 127.0.0.1
    User lab
    Port 2222
```

Подключитесь к хосту `posix-lab` и откройте папку `/lab`. Пароль — `lab`. Так удобно редактировать файлы курса прямо из VS Code, а запускать их в терминале контейнера.

### Ключи SSH вместо пароля

На хосте сгенерируйте ключ:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/posix-lab
```

Скопируйте публичный ключ в контейнер (один раз потребуется пароль `lab`).

Linux/macOS:

```bash
cat ~/.ssh/posix-lab.pub | ssh -p 2222 lab@127.0.0.1 \
  'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
```

Windows PowerShell:

```powershell
Get-Content "$HOME\.ssh\posix-lab.pub" | ssh -p 2222 lab@127.0.0.1 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
```

Подключение без пароля:

```bash
ssh -i ~/.ssh/posix-lab -p 2222 lab@127.0.0.1
```

Домашний каталог `/home/lab` находится внутри контейнера и пропадает после выхода (контейнер запущен с `--rm`). Если нужен постоянный `authorized_keys`, добавьте в `docker run` именованный volume для `/home/lab`, например `-v posix-lab-home:/home/lab`.

## 2. Передача файлов по SFTP и SCP

SFTP работает через тот же SSH-порт `2222`:

```bash
sftp -P 2222 lab@127.0.0.1
```

Внутри SFTP:

```text
pwd
cd /lab
ls
put local-file.txt
get README.md
bye
```

Копирование одного файла из терминала:

```bash
scp -P 2222 ./local-file.txt lab@127.0.0.1:/lab/
scp -P 2222 lab@127.0.0.1:/lab/README.md ./
```

Обратите внимание: у `ssh` порт задаётся `-p` (строчная), у `sftp` и `scp` — `-P` (заглавная).

## 3. FTP

FTP-сервер использует пассивный режим. Диапазон `21000-21010` уже проброшен скриптами запуска.

Linux/macOS, через `lftp` (если его нет на хосте — `sudo apt-get install lftp` или `brew install lftp`):

```bash
lftp -u lab,lab -p 2121 127.0.0.1
```

Команды в `lftp`:

```text
ls
cd /lab
put local-file.txt
get README.md
bye
```

Проверка через `curl`:

```bash
curl --user lab:lab ftp://127.0.0.1:2121/
```

Windows: используйте FileZilla или WinSCP:

- протокол: FTP;
- хост: `127.0.0.1`;
- порт: `2121`;
- пользователь: `lab`;
- пароль: `lab`;
- режим: пассивный (Passive / PASV).

Через FTP пользователь попадает в `/lab` (корень chroot).

> FTP передаёт пароль и данные открытым текстом. В рамках стенда это допустимо только на `127.0.0.1`. Для реальной работы и редактирования используйте SSH/SFTP.

## 4. Базовые навыки администрирования

### Пользователи и группы

```bash
whoami
id
getent passwd lab
sudo useradd -m -s /bin/bash student
sudo passwd student
sudo groupadd devs
sudo usermod -aG devs student
id student
```

Удалить учебного пользователя:

```bash
sudo userdel -r student
```

### Файлы и права доступа

```bash
mkdir -p /tmp/admin-lab
cd /tmp/admin-lab
echo hello > file.txt
ls -l file.txt
chmod 600 file.txt
ls -l file.txt
umask
```

Пример общей папки для группы `devs`:

```bash
sudo mkdir -p /srv/shared
sudo chown root:devs /srv/shared
sudo chmod 2770 /srv/shared
ls -ld /srv/shared
```

`2770` означает: запись и чтение для владельца и группы, для остальных доступа нет, плюс бит `setgid` — новые файлы наследуют группу `devs`.

### Процессы

```bash
ps -ef
ps aux
top          # выход: q
pgrep -a sshd
pgrep -a vsftpd
```

Запуск и остановка собственного процесса:

```bash
sleep 300 &
ps -p $!
kill $!
```

Посмотреть доступные сигналы:

```bash
kill -l
```

### Службы внутри контейнера

В контейнере нет systemd: службы запускает `/usr/local/bin/posix-lab-entrypoint` при старте контейнера.

Проверить, что слушают порты `21` и `22`:

```bash
sudo ss -ltnp
```

Проверить процессы:

```bash
ps -ef | grep -E 'sshd|vsftpd' | grep -v grep
```

Отключить автозапуск службы при старте контейнера можно переменными окружения:

```bash
POSIX_LAB_START_FTP=0 ./docker/run.sh
POSIX_LAB_START_SSH=0 ./docker/run.sh
```

Перезапуск вручную (из локального терминала контейнера, не из SSH-сессии):

```bash
sudo pkill -x sshd || true
sudo /usr/sbin/sshd

sudo pkill -x vsftpd || true
sudo /usr/sbin/vsftpd /etc/vsftpd.conf
```

Конфиги внутри контейнера:

- `/etc/ssh/sshd_config.d/10-posix-lab.conf` — настройки SSH;
- `/etc/vsftpd.conf` — настройки FTP.

Изменения внутри работающего контейнера исчезнут после выхода. Чтобы сделать их постоянными, меняйте файлы `docker/Dockerfile` и `docker/vsftpd.conf` в репозитории и пересобирайте образ.

### Пакеты

```bash
sudo apt-get update
apt-cache search <строка>
sudo apt-get install -y <пакет>
dpkg -l | grep <строка>
```

Напоминание: установленные вручную пакеты пропадут после выхода из контейнера. Постоянные пакеты добавляйте в `Dockerfile`.

### Сеть и диагностика

```bash
ip -brief addr
ip route
ss -ltn
ss -ltnp
ss -lun
uname -a
df -h
free -h
uptime
```

## 5. Типичные проблемы удалённого доступа

| Симптом | Решение |
| --- | --- |
| `ssh: connect ... port 2222: Connection refused` | Контейнер не запущен, порт не проброшен или `sshd` не стартовал. Проверьте `docker ps`, внутри контейнера — `sudo ss -ltnp`. |
| `Permission denied, please try again` | Неверный пароль или пользователь. Используйте `lab` / `lab`; вход `root` запрещён. |
| SSH зависает или не подключается после смены порта | Убедитесь, что `POSIX_SSH_PORT` и фактический порт в `ssh -p` совпадают. |
| FTP подключается, но `ls`/`get` зависают | Не проброшен пассивный диапазон `21000-21010` или мешает firewall. Запускайте через `run.sh`/`run.ps1`. |
| `500 OOPS: vsftpd: refusing to run with writable root inside chroot()` | В конфиге должен быть `allow_writeable_chroot=YES`; пересоберите образ после правки `docker/vsftpd.conf`. |
| После выхода пропал пользователь/пакет/ключ SSH | Так и должно быть: контейнер запущен с `--rm`. Меняйте `Dockerfile` или используйте volume. |

## Чек-лист

- [ ] `ssh -p 2222 lab@127.0.0.1` пускает в контейнер под пользователем `lab`.
- [ ] После входа `pwd` показывает `/lab`.
- [ ] `sftp -P 2222 lab@127.0.0.1` и `scp` работают.
- [ ] FTP-клиент подключается к `127.0.0.1:2121` и видит файлы `/lab`.
- [ ] `sudo ss -ltnp` показывает `sshd` на `22` и `vsftpd` на `21`.
- [ ] Получается создать пользователя, изменить права файла, завершить процесс.
