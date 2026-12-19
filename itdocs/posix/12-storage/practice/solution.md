# Решение уровня 2. Практика 12. Системы хранения: диски, файловые системы, LVM, RAID, монтирование и FUSE

Команды уровня 1 выполняются в контейнере `posix-lab-practice-12` в каталоге
`/tmp/posix-practice/12`. Задачи уровня 2, связанные с реальными блочными
устройствами, LVM, RAID и FUSE-монтированием, требуют реальной Linux-машины/ВМ
или отдельного контейнера с дополнительными привилегиями (см. «Продвинутый
режим» в `practice.md`). В обычном контейнере содержится безопасная часть:
подготовка и проверка плана, работа с образами-файлами, конфигурациями и
диагностическими командами.

## Задача 2.1. Разметка и подготовка диска под LVM

### Часть без привилегий: план и проверка на образах

```bash
export PATH="/usr/sbin:/sbin:$PATH"
cd /tmp/posix-practice/12

# Демонстрация разметки будущего диска на файле-образе (не трогает хост)
truncate -s 256M vdb-plan.img
printf 'label: gpt\nsize=256M, type=L, name=vdb1\n' | sfdisk vdb-plan.img
fdisk -l vdb-plan.img
sfdisk --dump vdb-plan.img
wipefs -n vdb-plan.img

# Контрольная строка fstab для будущего LV по UUID (UUID ещё нет — заглушка)
cat > fstab-lvm.example <<'EOF'
# <file system>                 <mount point> <type> <options>                         <dump> <pass>
UUID=<UUID-из-blkid-lvapp>      /srv/app      ext4   defaults,noatime,nofail          0      2
EOF
cat fstab-lvm.example
command -v pvcreate vgcreate lvcreate mkfs.ext4 lvextend lvcreate
```

`report-lvm-plan.txt` (для обычного контейнера):

```bash
cd /tmp/posix-practice/12
{
  echo '=== Проверка пустого тестового диска (на ВМ) ==='
  echo 'lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS /dev/vdb'
  echo 'sudo wipefs -n /dev/vdb'
  echo
  echo '=== План разметки GPT ==='
  echo 'sudo parted -s /dev/vdb mklabel gpt'
  echo 'sudo parted -s /dev/vdb mkpart primary 1MiB 100%'
  echo 'sudo parted -s /dev/vdb set 1 lvm on'
  echo 'sudo partprobe /dev/vdb'
  echo 'lsblk /dev/vdb'
  echo
  echo '=== Создание LVM ==='
  echo 'sudo pvcreate /dev/vdb1'
  echo 'sudo vgcreate -s 4M vgdata /dev/vdb1'
  echo 'sudo lvcreate -L 20G -n lvapp vgdata'
  echo 'sudo mkfs.ext4 -L LABAPP /dev/vgdata/lvapp'
  echo 'sudo mkdir -p /srv/app'
  echo 'sudo blkid /dev/vgdata/lvapp'
  echo '# добавить строку UUID=... /srv/app ext4 defaults,noatime,nofail 0 2 в /etc/fstab'
  echo 'sudo findmnt --verify'
  echo 'sudo mount -a'
  echo 'findmnt /srv/app && df -hT /srv/app'
  echo
  echo '=== Расширение и снапшот ==='
  echo 'sudo lvextend -r -L +5G /dev/vgdata/lvapp'
  echo 'df -hT /srv/app'
  echo 'sudo lvcreate -L 2G -s -n lvapp-snap /dev/vgdata/lvapp'
  echo 'sudo lvs -o lv_name,lv_size,origin,data_percent vgdata'
  echo
  echo '=== Проверка образа-файла, выполненная в контейнере ==='
  fdisk -l vdb-plan.img
  sfdisk --dump vdb-plan.img
  cat fstab-lvm.example
  echo
  echo '=== Объяснение ==='
  echo 'PV — физический том (раздел/диск с меткой LVM2_member), VG — пул PV, LV —'
  echo 'виртуальный том из экстентов VG, PE — минимальная единица выделения (4 MiB).'
  echo 'lvcreate -L 20G -n lvapp vgdata создаёт LV, но НЕ файловую систему: mkfs.ext4'
  echo 'выполняется отдельно на /dev/vgdata/lvapp. У lvcreate ключ -r означает'
  echo '--readahead; -r/--resizefs есть у lvextend/lvreduce/lvresize.'
  echo 'lvextend -r -L +5G увеличивает LV и онлайн расширяет ext4 (resize2fs); для XFS'
  echo 'вызывается xfs_growfs, уменьшать XFS нельзя.'
  echo 'Снапшот LVM хранит изменённые блоки на том же VG: при Data% = 100% он'
  echo 'становится недействительным, а при отказе диска/ошибочном mkfs пропадает'
  echo 'вместе с оригиналом, поэтому это не резервная копия.'
  echo 'Метаданные VG дублируются в /etc/lvm/backup/vgdata и /etc/lvm/archive;'
  echo 'восстановление — vgcfgrestore, но только метаданных, а не данных.'
  echo 'mkfs на /dev/vdb1 после pvcreate уничтожит метку LVM2_member; ФС создают'
  echo 'только на LV. nofail не блокирует загрузку, если том/диск недоступен.'
} > report-lvm-plan.txt
cat report-lvm-plan.txt
```

Пояснение к критериям: на реальной ВМ после `lvextend -r` проверяют, что
`df -hT /srv/app` показывает увеличенный размер, `findmnt --verify` не выдаёт
ошибок по строке `/srv/app`, а после перезагрузки том монтируется сам. В
обычном контейнере критерием является корректный план и объяснения в
`report-lvm-plan.txt` — `pvcreate`/`lvcreate` на устройствах хоста не запускаются.

### Если доступны реальные диски/ВМ

```bash
# ТОЛЬКО на пустом учебном /dev/vdb!
sudo wipefs -n /dev/vdb
sudo parted -s /dev/vdb mklabel gpt
sudo parted -s /dev/vdb mkpart primary 1MiB 100%
sudo parted -s /dev/vdb set 1 lvm on
sudo partprobe /dev/vdb
lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS /dev/vdb

sudo pvcreate /dev/vdb1
sudo vgcreate -s 4M vgdata /dev/vdb1
sudo lvcreate -L 20G -n lvapp vgdata
sudo mkfs.ext4 -L LABAPP /dev/vgdata/lvapp
sudo mkdir -p /srv/app
sudo blkid /dev/vgdata/lvapp

FSTAB_BACKUP="/root/fstab.bak.$(date +%s)"
sudo cp -a /etc/fstab "$FSTAB_BACKUP"
LV_UUID="$(sudo blkid -s UUID -o value /dev/vgdata/lvapp)"
echo "UUID=${LV_UUID} /srv/app ext4 defaults,noatime,nofail 0 2" | sudo tee -a /etc/fstab
sudo findmnt --verify
sudo mount /srv/app
findmnt /srv/app
df -hT /srv/app
sudo lvs -o lv_name,vg_name,lv_size,devices,data_percent vgdata

echo 'data' | sudo tee /srv/app/test.txt
sudo lvextend -r -L +5G /dev/vgdata/lvapp
df -hT /srv/app

sudo lvcreate -L 2G -s -n lvapp-snap /dev/vgdata/lvapp
sudo lvs -o lv_name,lv_size,origin,data_percent vgdata
# Откат снапшота (учебный пример):
# sudo umount /srv/app
# echo 'changed' | sudo tee /srv/app/test.txt
# sudo lvconvert --merge /dev/vgdata/lvapp-snap
# sudo mount /srv/app
# cat /srv/app/test.txt   # снова 'data'
```

## Задача 2.2. Программный RAID1 и его обслуживание

### Часть без привилегий: план и разбор

```bash
export PATH="/usr/sbin:/sbin:$PATH"
cd /tmp/posix-practice/12

{
  echo '=== Доступность mdadm в контейнере ==='
  mdadm --version
  echo '--- /proc/mdstat ---'
  cat /proc/mdstat 2>&1 || true
  echo '--- mdadm --detail --scan ---'
  mdadm --detail --scan 2>&1 || true
  echo
  echo '=== План создания RAID1 на реальной ВМ/продвинутом режиме ==='
  echo 'sudo wipefs -n /dev/vdb /dev/vdc'
  echo 'sudo mdadm --create /dev/md0 --level=1 --raid-devices=2 --metadata=1.2 /dev/vdb /dev/vdc'
  echo 'watch cat /proc/mdstat   # дождаться [UU] без resync/recovery'
  echo 'sudo mdadm --detail /dev/md0'
  echo 'sudo mkfs.ext4 -L LABRAID /dev/md0'
  echo 'sudo mkdir -p /srv/mirror'
  echo 'sudo mount /dev/md0 /srv/mirror'
  echo 'echo raid-ok | sudo tee /srv/mirror/data.txt'
  echo 'sha256sum /srv/mirror/data.txt'
  echo 'sudo mdadm --manage /dev/md0 --fail /dev/vdc'
  echo 'cat /proc/mdstat              # [2/1] [_U], State: degraded'
  echo 'sudo cp /srv/mirror/data.txt /tmp/copy.txt && sha256sum /tmp/copy.txt'
  echo 'sudo mdadm --manage /dev/md0 --remove /dev/vdc'
  echo 'sudo wipefs -a /dev/vdc && sudo mdadm --manage /dev/md0 --add /dev/vdc'
  echo 'watch cat /proc/mdstat        # recovery -> [2/2] [UU]'
  echo 'sudo mdadm --detail /dev/md0  # State: clean, Failed Devices: 0'
  echo 'sudo mdadm --detail --scan | sudo tee -a /etc/mdadm/mdadm.conf'
  echo 'sudo update-initramfs -u -k all'
  echo
  echo '=== Объяснение ==='
  echo 'RAID1 — зеркало: ёмкость N/2, отказоустойчивость к 1 диску; RAID5 требует'
  echo 'минимум 3 диска, ёмкость N-1 и переживает 1 отказ; RAID6 — минимум 4 диска,'
  echo 'ёмкость N-2, переживает 2 отказа; RAID10 — минимум 4 диска, ёмкость N/2,'
  echo 'отказоустойчивость зависит от пары (обычно до 1 диска в каждой зеркальной паре).'
  echo '[2/2] [UU] — два диска активны; [2/1] [_U] — один диск отсутствует, массив'
  echo 'деградировал (State: degraded), но данные доступны.'
  echo 'resync/recovery — восстановление массива после создания или замены диска;'
  echo 'оно нагружает диски, поэтому скорость записи снижается.'
  echo 'active sync — диск синхронизирован и в работе; spare — горячий резерв;'
  echo 'faulty — помечен неисправным; removed — удалён.'
  echo 'Write hole — ситуация, когда при обрыве питания/сбое запись данных и'
  echo 'контрольных сумм (parity) на диски проходит не целиком; для RAID5/6 полоса'
  echo 'и данные могут оказаться несогласованными, поэтому нужны journal/bitmap,'
  echo 'scrub (repair) и ИБП.'
  echo 'RAID не заменяет резервную копию: он не защищает от rm -rf, шифровальщика,'
  echo 'ошибки администратора, порчи ФС, пожара/кражи сервера и логических ошибок.'
  echo 'После изменения массива конфигурацию сохраняют в /etc/mdadm/mdadm.conf и'
  echo 'обновляют initramfs, иначе массив может не собраться при загрузке.'
  echo 'Мониторинг: mdadm --monitor (mdmonitor), smartctl -H на каждый диск,'
  echo 'scrub: echo check > /sys/block/md0/md/sync_action, затем mismatch_cnt.'
} > report-raid-plan.txt
cat report-raid-plan.txt
```

### Реальные команды на ВМ (или в продвинутом контейнере)

```bash
# ТОЛЬКО на пустых учебных дисках /dev/vdb и /dev/vdc!
sudo wipefs -n /dev/vdb /dev/vdc
sudo mdadm --create /dev/md0 --level=1 --raid-devices=2 --metadata=1.2 /dev/vdb /dev/vdc
# дождаться завершения синхронизации (отдельный терминал: watch -n1 cat /proc/mdstat)
sudo mdadm --detail /dev/md0

sudo mkfs.ext4 -L LABRAID /dev/md0
sudo mkdir -p /srv/mirror
sudo mount /dev/md0 /srv/mirror
echo 'raid-ok' | sudo tee /srv/mirror/data.txt
sha256sum /srv/mirror/data.txt

sudo mdadm --manage /dev/md0 --fail /dev/vdc
cat /proc/mdstat
sudo mdadm --detail /dev/md0
cat /srv/mirror/data.txt

sudo mdadm --manage /dev/md0 --remove /dev/vdc
sudo wipefs -a /dev/vdc
sudo mdadm --manage /dev/md0 --add /dev/vdc
# снова дождаться recovery/resync
cat /proc/mdstat
sudo mdadm --detail /dev/md0
sha256sum /srv/mirror/data.txt

sudo mdadm --detail --scan | sudo tee -a /etc/mdadm/mdadm.conf
sudo update-initramfs -u -k all
sudo smartctl -H /dev/vdb || true
sudo smartctl -H /dev/vdc || true
```

В отчёт `report-raid.txt` сохраняются выводы `/proc/mdstat` до синхронизации,
после неё, в состоянии `degraded` и после восстановления; `mdadm --detail` до и
после замены; `df -hT /srv/mirror`; оба `sha256sum`; `smartctl -H` (если
доступен); объяснение уровней RAID, отказа диска, `mdadm.conf`/initramfs,
мониторинга и write hole. При необходимости в продвинутом контейнере вместо
дисков используют loop-устройства на образах `/tmp/raid1.img` и `/tmp/raid2.img`
(см. ниже), не затрагивая реальные накопители.

## Задача 2.3. Диагностика и FUSE-стенд

### Проверка среды и локальные данные в обычном контейнере

```bash
export PATH="/usr/sbin:/sbin:$PATH"
cd /tmp/posix-practice/12

{
  echo '=== FUSE: окружение контейнера ==='
  ls -l /dev/fuse 2>&1 || true
  fusermount3 -V 2>&1 || true
  command -v sshfs gocryptfs rclone sqlite3
  echo
  echo '=== Попытка gocryptfs без /dev/fuse (ожидаемая ошибка) ==='
  rm -rf cipher plain pass
  mkdir -p cipher plain
  printf 'lab-passphrase\n' > pass
  chmod 600 pass
  set +e
  gocryptfs -init -passfile pass cipher 2>&1 | head -n 10
  gocryptfs -passfile pass cipher plain 2>&1 | head -n 10
  set -e
  echo
  echo '=== SQLite на локальной ФС (работает) ==='
  rm -f local.db local.db-wal local.db-shm
  sqlite3 local.db "PRAGMA journal_mode=WAL; CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t(v) VALUES ('ok'); SELECT * FROM t;"
  ls -l local.db*
  echo
  echo '=== Объяснение ==='
  echo 'FUSE-монтирование требует /dev/fuse и права монтирования (CAP_SYS_ADMIN/'
  echo 'AppArmor-разрешение); в обычном контейнере его нет, поэтому gocryptfs'
  echo 'завершается ошибкой — это ограничение среды, а не ошибка установки.'
  echo 'SQLite с WAL на локальной ФС работает: рядом с local.db появляются'
  echo 'local.db-wal и local.db-shm (журнал WAL и разделяемая память).'
} > report-fuse-local.txt
cat report-fuse-local.txt
```

### FUSE-стенд на реальной Linux-машине / продвинутом контейнере

```bash
export PATH="/usr/sbin:/sbin:$PATH"
cd /tmp/posix-practice/12
mkdir -p remote remote-ssh cipher plain cloud-mnt rclone-cache

# --- gocryptfs ---
printf 'lab-passphrase\n' > pass
chmod 600 pass
gocryptfs -init -passfile pass cipher
gocryptfs -passfile pass cipher plain
echo 'secret' > plain/secret.txt
findmnt plain
ls -l plain cipher
head -c 64 cipher/* 2>/dev/null | od -An -tx1 | head -n 2
fusermount3 -u plain

# --- sshfs ---
# Для неинтерактивного входа заранее настройте ключ lab@127.0.0.1.
ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519 2>/dev/null || true
[ -f ~/.ssh/id_ed25519.pub ] && \
  mkdir -p ~/.ssh && cat ~/.ssh/id_ed25519.pub >> ~/.ssh/authorized_keys && \
  chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys
sshfs lab@127.0.0.1:/tmp/posix-practice/12/remote remote-ssh \
  -o reconnect,ServerAliveInterval=15,ServerAliveCountMax=3,IdentityFile=$HOME/.ssh/id_ed25519
findmnt remote-ssh
echo hello > remote-ssh/from-client.txt
ls -l remote/from-client.txt
sshfs_pid="$(pgrep -f 'sshfs lab@127.0.0.1:.*remote-ssh' | head -n 1 || true)"
[ -n "${sshfs_pid}" ] && kill -STOP "${sshfs_pid}"
timeout 3 ls remote-ssh 2>&1 || true   # ожидается Transport endpoint is not connected
fusermount3 -uz remote-ssh

# --- rclone ---
rclone config create localtest local 2>&1 || true
# Для объектного/SFTP remote замените localtest на свой remote и путь bucket
rclone mount localtest:/tmp/posix-practice/12/remote cloud-mnt \
  --vfs-cache-mode full --vfs-cache-max-size 100M --dir-cache-time 1m \
  --cache-dir /tmp/posix-practice/12/rclone-cache \
  --log-file /tmp/posix-practice/12/rclone-mount.log --daemon
sleep 1
findmnt cloud-mnt
echo from-rclone > cloud-mnt/rclone.txt
ls -l remote/rclone.txt
fusermount3 -u cloud-mnt
tail -n 20 rclone-mount.log || true

# --- Диагностика ---
{
  echo '=== Сценарии диагностики ==='
  echo '1) No space left on device при свободном df -h:'
  echo '   df -i (inode), lsof +L1 (удалённые открытые файлы), quota, lvs -o +data_percent.'
  echo '   Нельзя удалять/форматировать без выяснения причины; для открытых файлов — перезапуск процесса.'
  echo '2) target is busy:'
  echo '   lsof +f -- /mnt/data; fuser -vm /mnt/data; cd / ; закрыть процессы; затем umount.'
  echo '   umount -l только как временная мера; для FUSE — fusermount3 -uz.'
  echo '3) Ошибка ext4 в dmesg и read-only remount:'
  echo '   dmesg -T | tail; journalctl -k; smartctl -H; проверить кабели/RAID;'
  echo '   НЕЛЬЗЯ запускать fsck -y на смонтированной ФС — сначала размонтировать/перейти в rescue.'
  echo '4) Деградация RAID:'
  echo '   cat /proc/mdstat; mdadm --detail /dev/md0; smartctl; заменить диск; --add;'
  echo '   Нельзя выдёргивать второй диск и запускать --create поверх существующего массива.'
  echo '5) Недоступный NFS/FUSE:'
  echo '   findmnt; ping/ss/ssh; mount | grep nfs; для FUSE — проверить процесс и fusermount3 -uz;'
  echo '   Нельзя сразу перезагружать сервер: umount -f/-l по показаниям, сначала выяснить причину.'
  echo '6) Медленная запись:'
  echo '   iostat -xz 1; atop; cat /proc/mdstat (resync); df -hT; dmesg; проверить сеть и кеш LVM/rclone.'
  echo
  echo '=== FUSE и SQLite ==='
  echo 'gocryptfs шифрует содержимое и имена внутри cipher, plain показывает расшифрованное'
  echo 'дерево; в cipher остаются метаданные (размеры, число файлов). sshfs использует SFTP'
  echo 'через FUSE (тип fuse.sshfs), rclone mount — fuse.rclone с VFS-кешем; у объектного'
  echo 'хранилища нет настоящих POSIX-блокировок и дешёвого rename.'
  echo 'SQLite использует файловые блокировки и fsync/rename; на NFS/SMB/FUSE с несколькими'
  echo 'клиентами это может привести к повреждению БД. Для сетевого доступа нужна'
  echo 'клиент-серверная СУБД (PostgreSQL/MySQL) или локальный диск/LVM/RAID для файла БД.'
  echo 'Зависший FUSE-демон даёт Transport endpoint is not connected; fusermount3 -uz'
  echo 'отсоединяет точку, после чего нужно проверить/перезапустить демон.'
} > report-fuse-troubleshooting.txt
cat report-fuse-troubleshooting.txt
```

---

## Продвинутый режим: loop-устройства для LVM/RAID

Запуск контейнера с привилегиями (только для изолированной учебной ВМ):

```bash
docker run --rm -it --privileged -v /dev:/dev posix-lab-practice-12 bash
```

Внутри (осторожно: используйте свободные loop-устройства и отдельные имена):

```bash
export PATH="/usr/sbin:/sbin:$PATH"
cd /tmp/posix-practice/12

# --- LVM на loop-устройствах ---
truncate -s 256M pv1.img pv2.img
LOOP1="$(losetup --find --show --print pv1.img)"
LOOP2="$(losetup --find --show --print pv2.img)"
sudo pvcreate "$LOOP1" "$LOOP2"
sudo vgcreate -s 4M vgtest "$LOOP1" "$LOOP2"
sudo lvcreate -L 100M -n lvtest vgtest
sudo mkfs.ext4 -L LABTEST /dev/vgtest/lvtest
sudo mkdir -p /mnt/lvtest
sudo mount /dev/vgtest/lvtest /mnt/lvtest
df -hT /mnt/lvtest
sudo lvextend -r -L +32M /dev/vgtest/lvtest
df -hT /mnt/lvtest
sudo umount /mnt/lvtest
sudo lvremove -y vgtest/lvtest
sudo vgremove -y vgtest
sudo pvremove -y "$LOOP1" "$LOOP2"
sudo losetup -d "$LOOP1" "$LOOP2"

# --- RAID1 на loop-устройствах ---
truncate -s 128M raid1.img raid2.img
RLOOP1="$(losetup --find --show --print raid1.img)"
RLOOP2="$(losetup --find --show --print raid2.img)"
sudo mdadm --create /dev/md120 --level=1 --raid-devices=2 --metadata=1.2 "$RLOOP1" "$RLOOP2"
cat /proc/mdstat
sudo mdadm --detail /dev/md120
sudo mdadm --stop /dev/md120
sudo losetup -d "$RLOOP1" "$RLOOP2"
losetup -a
```

В реальном решении судья проверяет отчёты `report-lvm.txt`,
`report-raid.txt`, `report-fuse.txt` (на ВМ/продвинутом режиме) или
`report-lvm-plan.txt`, `report-raid-plan.txt`, `report-fuse-local.txt`
(в обычном контейнере). В каждом отчёте должны быть фактические выводы команд
этого окружения, объяснение наблюдаемых полей и перечисление операций, которые
нельзя выполнять без анализа и резервной копии.
