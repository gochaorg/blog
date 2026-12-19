# Практика 12. Системы хранения: диски, файловые системы, LVM, RAID, монтирование и FUSE

**Окружение:** специальный контейнер `posix-lab-practice-12` (на базе `posix-lab`), пользователь `lab`.
**Рабочий каталог:** `/tmp/posix-practice/12` (создаётся автоматически при запуске скрипта).

## Запуск и выход из контейнера

Для практики 12 подготовлен специальный образ `posix-lab-practice-12` на базе `posix-lab`. Внутри уже есть материалы курса в `/lab` (включая `/lab/plan.md`, `/lab/12-storage/practice/practice.md` и теорию), а также утилиты для работы с образами дисков и файловыми системами (`lsblk`, `findmnt`, `blkid`, `sfdisk`, `fdisk`, `parted`, `mkfs.ext4`, `mkfs.xfs`, `mkfs.btrfs`, `mkfs.vfat`, `mkfs.exfat`, `mkfs.ntfs`, `e2fsck`, `tune2fs`, `dumpe2fs`, `debugfs`, `xfs_repair`, `btrfs`, `pvs/vgs/lvs`, `mdadm`, `smartctl`, `cryptsetup`, `fuse3`, `sshfs`, `gocryptfs`, `rclone`, `sqlite3`). Рабочий каталог `/tmp/posix-practice/12` создаётся при запуске; монтировать каталог с хоста не нужно.

Запуск из каталога `itdocs/posix`:

Linux/macOS:

```bash
./12-storage/practice/practice.sh
```

Если файл потерял бит исполнения после распаковки/клонирования:

```bash
chmod +x 12-storage/practice/practice.sh
./12-storage/practice/practice.sh
```

Windows PowerShell:

```powershell
.\12-storage\practice\practice.ps1
```

Если PowerShell блокирует запуск скриптов:

```powershell
powershell -ExecutionPolicy Bypass -File .\12-storage\practice\practice.ps1
```

Скрипт сам при необходимости собирает базовый образ `posix-lab`, собирает (обновляет из кэша) специальный образ `posix-lab-practice-12` и открывает интерактивный bash в контейнере в каталоге `/tmp/posix-practice/12`. Контейнер получает те же возможности, что и общий стенд: `--cap-add=SYS_PTRACE`, `--sysctl net.ipv4.ip_unprivileged_port_start=1024` и проброс SSH/FTP-портов только на `127.0.0.1` (`2222`, `2121`, `21000-21010`).

Также скрипт можно запустить из корня репозитория:

```bash
./itdocs/posix/12-storage/practice/practice.sh
```

**Как выйти из контейнера:** выполните команду `exit` или нажмите `Ctrl+D`. После выхода контейнер автоматически удаляется; файлы в `/tmp` внутри контейнера не сохраняются. Материалы в `/lab` встроены в образ, поэтому при следующем запуске снова будут в исходном виде.

Для проверки без интерактивного запуска:

```bash
docker run --rm posix-lab-practice-12 bash -lc 'pwd; ls -l /lab/plan.md /lab/12-storage/practice/practice.md'
```

> **Ограничения Docker-контейнера.** В обычном непривилегированном контейнере недоступны реальные блочные устройства, loop-устройства, device-mapper (`/dev/mapper/control`), программный RAID (`md`) и FUSE-монтирования: для них нужны привилегии (`--privileged` или `--cap-add SYS_ADMIN`, `--device /dev/fuse`, `--security-opt apparmor=unconfined`) и узлы устройств. В практике 12 базовые упражнения уровня 1 выполняются **на образах-файлах** (`truncate` + `mkfs`/`sfdisk`/`blkid`/`e2fsck`/`debugfs`) и через **инспекцию** текущих монтирований; они не требуют привилегий и безопасны. Упражнения по LVM, RAID и FUSE в контейнере можно выполнить частично (просмотр `pvs/vgs/lvs`, `mdadm`, подготовка конфигураций `fstab`, `findmnt --verify`, настройка `sshfs`/`gocryptfs`/`rclone` без монтирования), а полноценные LVM/RAID/FUSE-опыты — на реальной Linux-машине или ВМ (или в отдельном контейнере с явно выданными привилегиями, см. раздел «Продвинутый режим»). Примеры вывода команд в теории взяты из официальной документации; в вашем окружении имена, UUID и размеры будут другими.

Для команд из `/usr/sbin`/`/sbin` (в образе `lab` может не иметь их в `PATH`) используйте полный путь или добавьте каталоги в `PATH`:

```bash
export PATH="/usr/sbin:/sbin:$PATH"
command -v mkfs.ext4 blkid sfdisk pvs mdadm fusermount3
```

Рабочий каталог уже создан и открыт скриптом; при необходимости его можно подготовить вручную:

```bash
mkdir -p /tmp/posix-practice/12
cd /tmp/posix-practice/12
```

---

## Уровень 1. Повторение и закрепление

### 12.1. Инвентаризация дисков и монтирований

```bash
export PATH="/usr/sbin:/sbin:$PATH"
lsblk
lsblk -o NAME,MAJ:MIN,RM,SIZE,RO,TYPE,FSTYPE,MOUNTPOINTS
lsblk -f
findmnt
findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS | head -n 15
cat /etc/fstab
df -hT / /tmp
df -i /tmp
cat /proc/mounts | head -n 10
```

Разберите вывод: какие устройства видны, какие из них разделы, какие ФС смонтированы, какая строка соответствует `/` (в контейнере это обычно `overlay`), что записано в `/etc/fstab` (в базовом образе — только комментарий `# UNCONFIGURED FSTAB FOR BASE SYSTEM`), где `tmpfs` (`/tmp` или `/dev/shm`). Запомните: `lsblk` читает `/sys` и udev; в контейнере он может показывать диски хоста, хотя управлять ими нельзя. `df -hT` показывает тип и заполнение, `df -i` — inode.

### 12.2. Образ диска, таблица разделов GPT, `fdisk`/`sfdisk`/`parted`

```bash
cd /tmp/posix-practice/12
truncate -s 128M disk.img
printf 'label: gpt\nsize=48M, name=p1\nsize=48M, type=L, name=p2\n' | sfdisk disk.img
fdisk -l disk.img
sfdisk --dump disk.img
parted -s disk.img unit MiB print
blkid disk.img
wipefs -n disk.img
```

Создайте в образе таблицу GPT с двумя разделами: первый — Linux filesystem, второй — Linux LVM (`type=L`). Посмотрите `fdisk -l disk.img`: `Disklabel type: gpt`, первый раздел начинается с сектора `2048` (выровнен на 1 MiB), размеры/имена разделов. `sfdisk --dump` показывает геометрию и GUID разделов в машинно-читаемом виде; `parted -s ... print` — сводку. `blkid disk.img` не покажет ФС, потому что файловой системы ещё нет; `wipefs -n` увидит только сигнатуру GPT. Попробуйте также `LABEL`/`PARTUUID` из `lsblk -f disk.img` (для образа-файла `lsblk` может не показывать разделы — это нормально; используйте `sfdisk`/`parted`/`fdisk`).

> **Не запускайте `fdisk /dev/sda`, `sfdisk /dev/vdb`, `mkfs /dev/...` на реальных дисках хоста/ВМ**, если это не учебный пустой диск. Все упражнения уровня 1 работают с файлами-образами в `/tmp/posix-practice/12` и ничего не меняют в системе.

### 12.3. Файловые системы на образах: ext4, XFS, Btrfs, FAT/exFAT/NTFS

```bash
cd /tmp/posix-practice/12
truncate -s 64M ext4.img
mkfs.ext4 -F -L LABDATA -m 1 ext4.img
blkid ext4.img
tune2fs -l ext4.img | head -n 15
dumpe2fs -h ext4.img 2>/dev/null | head -n 12
e2fsck -fn ext4.img

truncate -s 420M xfs.img
mkfs.xfs -q -f -L LABXFS xfs.img
xfs_repair -n xfs.img 2>&1 | tail -n 5

truncate -s 128M btrfs.img
mkfs.btrfs -q -L LABBTRFS btrfs.img
btrfs filesystem show btrfs.img

truncate -s 64M vfat.img exfat.img ntfs.img
mkfs.vfat -n LABFAT vfat.img
mkfs.exfat -n LABEX exfat.img
mkfs.ntfs -Q -F -L LABNTFS ntfs.img
blkid ext4.img xfs.img btrfs.img vfat.img exfat.img ntfs.img
file -s ext4.img xfs.img btrfs.img vfat.img exfat.img ntfs.img
```

Обратите внимание: XFS в новых `xfsprogs` не создаётся на файле меньше ~300 MiB, Btrfs — меньше ~109 MiB, поэтому взяты размеры 420M и 128M. `blkid` показывает `TYPE`, `LABEL`, `UUID`, `BLOCK_SIZE`; `file -s` — сигнатуру. Сравните: у ext4/XFS/Btrfs есть UUID, у vfat/exFAT — короткие серийные номера, у NTFS — 64-битный серийный. `e2fsck -fn` и `xfs_repair -n` работают на уровне образа-файла без монтирования. Запишите в таблицу: ФС, размер образа, метка, UUID, размер блока, поддерживает ли уменьшение (ext4 — да, XFS — нет, Btrfs — да при определённых условиях).

### 12.4. `debugfs`, `resize2fs`, `dumpe2fs`: работа с ext4 без монтирования

```bash
cd /tmp/posix-practice/12
printf 'hello from debugfs\n' > msg.txt
debugfs -w -R 'write msg.txt hello.txt' ext4.img
debugfs -R 'ls -l' ext4.img
debugfs -R 'cat hello.txt' ext4.img
debugfs -R 'stat hello.txt' ext4.img

truncate -s 128M ext4.img
resize2fs ext4.img
dumpe2fs -h ext4.img 2>/dev/null | grep -E 'Block count|Free blocks|Filesystem state'
e2fsck -fn ext4.img
```

**Что проверить.** `debugfs -w` записал файл прямо в образ, не монтируя его; `ls -l` показал inode `hello.txt`, `cat` вывел содержимое, `stat` — метаданные inode. После увеличения файла-образа до 128M `resize2fs` расширил ФС, `dumpe2fs` показал новый `Block count` (для образа 64M с блоками 1K было 65536, после 128M — 131072; у вас размер блока может быть 4K, тогда смотрите фактические числа). `e2fsck -fn` должен завершиться без ошибок (`clean`). На реальной системе `resize2fs` для смонтированной ФС работает online при увеличении тома/раздела; уменьшение — только на размонтированной ФС.

### 12.5. Проверка `fstab` без изменения системы

```bash
cd /tmp/posix-practice/12
cat > fstab.test <<EOF
# учебный fstab: локальные ФС и сетевые примеры
UUID=$(blkid -s UUID -o value ext4.img) /mnt/data ext4 defaults,noatime,nofail 0 2
LABEL=LABDATA /mnt/label ext4 defaults,noatime 0 2
server:/export /mnt/nfs nfs4 _netdev,nofail,vers=4.2,timeo=600 0 0
//server/share /mnt/smb cifs credentials=/etc/smbcredentials,uid=1000,gid=1000,nofail,_netdev 0 0
tmpfs /mnt/tmp tmpfs defaults,noexec,nosuid,size=64M 0 0
EOF
findmnt --verify --tab-file fstab.test || true
mount --fake --verbose -T fstab.test -a 2>&1 | head -n 10 || true
```

Разберите предупреждения и ошибки `findmnt --verify`: они ожидаемы, потому что точек монтирования `/mnt/data` и т.п. в контейнере нет (или они не существуют), `ext4.img` — обычный файл, а не блочное устройство, и т.д. Главное — понять **шесть полей** `/etc/fstab`, влияние `nofail`/`_netdev`/`noauto` и то, что `findmnt --verify` проверяет синтаксис и цели. Создайте каталоги `/tmp/mnt/{data,label,nfs,smb,tmp}` и попробуйте `findmnt --verify` с путями в `/tmp` (или запустите проверку на реальной ВМ, где есть права root и устройства). Обязательно проверьте, что `/etc/fstab` контейнера не изменился: используйте только `fstab.test`, а на реальной ВМ предварительно сделайте резервную копию `sudo cp -a /etc/fstab /etc/fstab.bak` и правьте только после неё.

### 12.6. LVM: просмотр и планирование (без изменения реальных дисков)

```bash
export PATH="/usr/sbin:/sbin:$PATH"
pvs 2>&1 || true
vgs 2>&1 || true
lvs 2>&1 || true
pvs -a 2>&1 | head -n 10 || true
lvs -a -o +devices 2>&1 | head -n 10 || true
dmsetup ls --tree 2>&1 | head -n 10 || true
```

В контейнере команды могут показать пустой список или тома хоста: device-mapper недоступен, поэтому **не создавайте** PV/VG/LV на хосте и не выполняйте `pvcreate` на устройствах, которые видит `lsblk`. Запишите в отчёт:

- что означают `PV`, `VG`, `LV`, `PE` (и размер PE по умолчанию 4 MiB);
- строку `vgs`: `#PV`, `#LV`, `#SN`, `Attr`, `VSize`, `VFree` — что означает каждый столбец;
- что произойдёт при `lvextend -r -L +10G /dev/vgdata/lvapp` для ext4 и XFS;
- почему `mkfs` на `/dev/vdb1` после `pvcreate` уничтожит метаданные LVM;
- команды создания: `pvcreate`, `vgcreate`, затем `lvcreate -L 50G -n lvapp vgdata` и `mkfs.ext4 /dev/vgdata/lvapp` (обратите внимание: `-r` у `lvcreate` — это `--readahead`, а не создание ФС; `-r/--resizefs` есть у `lvextend`/`lvreduce`);
- чем опасен thin-пул при заполнении `Data%` до 100%;
- почему снапшот LVM не является резервной копией.

Полный сценарий LVM с реальными дисками/ВМ приведён в уровне 2 и в разделе «Продвинутый режим» ниже.

### 12.7. RAID: концепции и просмотр

```bash
cat /proc/mdstat 2>&1 || true
mdadm --version 2>&1 || true
mdadm --detail --scan 2>&1 || true
mdadm --examine /dev/null 2>&1 || true
```

В контейнере `/proc/mdstat` обычно пуст или показывает массивы хоста; `mdadm` установлен. Сформулируйте в отчёте:

- формулы ёмкости RAID0/1/5/6/10;
- минимальное число дисков и допустимое число отказов для RAID1/5/6/10;
- расшифровку `[2/2] [UU]` и `[3/2] [UU_]` в `/proc/mdstat`;
- что означают `active sync`, `spare`, `faulty`, `degraded`, `resync`/`recovery`;
- зачем `mdadm --detail --scan >> /etc/mdadm/mdadm.conf` и `update-initramfs -u`;
- почему RAID не заменяет резервные копии и что такое write hole;
- какие команды использовать при отказе диска: `--fail`, `--remove`, `--add`, `--replace`, `smartctl`, мониторинг `mdadm --monitor`.

Пример вывода `/proc/mdstat` и `mdadm --detail` приведён в теории (раздел 4); сравните его с вашей реальной ВМ, если она есть.

### 12.8. Монтирование и размонтирование: безопасные наблюдения

```bash
findmnt / /tmp /dev/shm
ls -l /proc/self/mountinfo
stat -f /tmp
mount | grep -E 'tmpfs|overlay' | head -n 10
# Проверка занятости точки монтирования (на реальной системе):
# sudo lsof +f -- /mnt/data
# sudo fuser -vm /mnt/data
# sudo umount /mnt/data
# sudo umount -l /mnt/data   # lazy, только при необходимости
```

В контейнере нельзя монтировать новые ФС без привилегий, но можно изучить, как ядро показывает монтирования (`/proc/self/mountinfo`, `findmnt`), какие опции у `tmpfs`/`overlay`, как `stat -f` сообщает тип ФС. На реальной ВМ выполните:

```bash
# Только на отдельном тестовом диске/разделе!
sudo mkdir -p /mnt/test
sudo mkfs.ext4 -F /dev/vdb1        # УБЕДИТЕСЬ, ЧТО ЭТО ПУСТОЙ ТЕСТОВЫЙ РАЗДЕЛ!
sudo mount /dev/vdb1 /mnt/test
findmnt /mnt/test
sudo touch /mnt/test/file
sudo umount /mnt/test
```

Проверьте ошибку `target is busy` (откройте файл внутри точки или перейдите в неё `cd /mnt/test`, затем `umount`), освободите точку через `lsof`/`fuser`/`cd ..` и повторите `umount`.

### 12.9. Сетевые ФС и облачные хранилища: конфигурация без подключения

```bash
ping -c 1 127.0.0.1 >/dev/null && echo "loopback ok"
# Примеры команд (серверы и учётные данные подставьте свои):
# sudo mount -t nfs4 192.0.2.10:/export /mnt/nfs -o vers=4.2,hard,timeo=600
# sudo mount -t cifs //192.0.2.20/share /mnt/share -o credentials=/etc/smbcredentials,uid=1000,gid=1000
# mkdir -p /etc && printf 'username=lab\npassword=secret\n' | sudo tee /etc/smbcredentials >/dev/null
# sudo chmod 600 /etc/smbcredentials
# sshfs lab@127.0.0.1:/tmp /tmp/posix-practice/12/sshfs-mnt
```

Составьте в отчёте таблицу: NFS (сервер/клиент, `exportfs`, `/etc/exports`, `nfs-common`, `_netdev`, `hard/soft`), SMB/CIFS (`cifs-utils`, `credentials`, SMB2/3, UID/GID/ACL), sshfs (SSH/SFTP, ключи, `reconnect`), объектные хранилища (S3 API, версионирование, lifecycle, eventual consistency), облачные блочные диски vs сетевые ФС vs объектные. Объясните, почему объектное хранилище не является POSIX-ФС и какие ограничения у `s3fs`/`rclone mount`.

### 12.10. Диагностика: команды и типичные сценарии

```bash
dmesg -T 2>/dev/null | tail -n 15 || true
journalctl -b -p err --no-pager 2>/dev/null | tail -n 15 || true
lsblk -f
findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS
df -hT
df -i
lsof +L1 2>/dev/null | head -n 10 || true
smartctl -H /dev/sda 2>&1 | head -n 5 || true
iostat -xz 1 2>/dev/null | head -n 5 || true
```

В контейнере часть команд недоступна/ограничена (`smartctl` на устройствах хоста, `iostat`), это нормально. Разберите таблицу из теории (раздел 7): `No space left on device` при свободном `df -h` (inode/удалённые открытые файлы/квота/thin-пул), `target is busy` (`lsof`/`fuser`), ошибки ext4 в `dmesg` и read-only remount, деградация RAID, недоступный NFS/FUSE (`Transport endpoint is not connected`), медленная запись (RAID rebuild, кеш/пул, сеть). Для каждого сценария запишите: какую команду выполнить первой, что проверить, чего **нельзя** делать (например, `fsck -y` на смонтированной ФС или `vgreduce --removemissing --force` без анализа).

### 12.11. FUSE: размонтирование, `sshfs`, `gocryptfs`, `rclone`, SQLite

```bash
command -v fusermount3 sshfs gocryptfs rclone sqlite3
ls -l /dev/fuse 2>&1 || true
# Если /dev/fuse доступен и контейнер запущен с нужными правами:
mkdir -p /tmp/posix-practice/12/cipher /tmp/posix-practice/12/plain
# printf 'pass\n' > /tmp/posix-practice/12/pass && chmod 600 /tmp/posix-practice/12/pass
# gocryptfs -init -passfile /tmp/posix-practice/12/pass /tmp/posix-practice/12/cipher
# gocryptfs -passfile /tmp/posix-practice/12/pass /tmp/posix-practice/12/cipher /tmp/posix-practice/12/plain
# echo "secret" > /tmp/posix-practice/12/plain/secret.txt
# ls -l /tmp/posix-practice/12/plain /tmp/posix-practice/12/cipher
# fusermount3 -u /tmp/posix-practice/12/plain
```

В обычном контейнере без `/dev/fuse` и прав монтирование ожидаемо завершится ошибкой (`fuse: device not found` / `Operation not permitted`) — зафиксируйте это как ограничение среды, а на реальной Linux-машине или в «Продвинутом режиме» выполните полноценные опыты. Изучите и опишите:

- как работает FUSE (`/dev/fuse`, `fusermount3`, процесс-демон), почему `ls` на зависшем FUSE даёт `Transport endpoint is not connected` и как помогает `fusermount3 -uz`;
- sshfs: команда монтирования, опции `reconnect`/`ServerAliveInterval`/`IdentityFile`, почему не подходит для БД;
- gocryptfs: `gocryptfs -init`, `gocryptfs -passfile`, что лежит в `gocryptfs.conf`/`gocryptfs.diriv`, отличие от LUKS/dm-crypt;
- rclone mount: `rclone config`, `--vfs-cache-mode off/minimal/writes/full`, `--vfs-cache-max-size`, `--dir-cache-time`, ограничения rename/блокировок;
- SQLite на локальной ФС, NFS/SMB и FUSE: почему возможна порча БД при конкурентной записи, какие альтернативы (локальный диск/LVM/RAID, клиент-серверная СУБД PostgreSQL/MySQL);
- JuiceFS: метаданные в БД (Redis/PostgreSQL/MySQL/TiKV/SQLite), данные в объектном хранилище, клиент через FUSE, зачем резервировать метаданные отдельно.

Проверьте SQLite локально (это работает в контейнере):

```bash
cd /tmp/posix-practice/12
sqlite3 local.db "PRAGMA journal_mode=WAL; CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t(v) VALUES ('ok'); SELECT * FROM t;"
ls -l local.db*
```

---

## Уровень 2. Проблемно-ориентированные задачи

### Задача 2.1. Разметка и подготовка диска под LVM на реальной ВМ (или в продвинутом контейнере)

**Ситуация.** Вам выделили новый пустой диск `/dev/vdb` (в ВМ или на тестовом стенде) для данных приложения. Нужно подготовить его по стандарту компании: GPT, раздел под LVM, VG `vgdata`, LV `lvapp` 20 GiB с ext4, смонтированный в `/srv/app` через `/etc/fstab` по UUID, и запас свободного места в VG для будущего расширения.

**Задание.**

1. Убедитесь, что диск пустой и это действительно `/dev/vdb` (`lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS`, `sudo wipefs -n /dev/vdb`). **Не выполняйте на диске с данными.**
2. Разметьте GPT: один раздел на весь диск с типом Linux LVM (`parted`/`sfdisk`/`fdisk`), примените `partprobe`.
3. Создайте PV, VG `vgdata` с PE 4 MiB, LV `lvapp` 20 GiB с ext4 (`lvcreate -L 20G -n lvapp vgdata` и затем `mkfs.ext4 /dev/vgdata/lvapp`; помните, что `-r` у `lvcreate` — это `--readahead`, а не `--resizefs`).
4. Создайте `/srv/app`, смонтируйте LV, добавьте запись в `/etc/fstab` по UUID (получите `blkid /dev/vgdata/lvapp`), проверьте `findmnt --verify` и `mount -a` (или `systemctl daemon-reload` + `mount /srv/app`).
5. Создайте тестовый файл, проверьте `df -hT /srv/app`, `findmnt /srv/app`, `lvs -o +devices`.
6. Расширьте LV на 5 GiB с одновременным расширением ФС (`lvextend -r`), проверьте новый размер `df -hT`.
7. Сделайте снапшот LV (`lvcreate -s`), измените файл, покажите `lvs` с `Origin`/`Data%`; объясните, почему снапшот не заменяет резервную копию.
8. Оформите `report-lvm.txt`: вывод `lsblk`, `pvs`, `vgs`, `lvs`, `blkid`, `findmnt`, `df -hT`, `cat /etc/fstab`, `lvextend -r`, `lvs` со снапшотом и объяснения.

**Критерии приёмки:**

- `lsblk` показывает GPT-раздел и LV `/dev/mapper/vgdata-lvapp`, смонтированный в `/srv/app`;
- `findmnt --verify` не имеет ошибок для добавленной строки; после перезагрузки (если возможно) том монтируется автоматически;
- расширение прошло без потери данных, `df -hT` показывает увеличенный размер;
- в отчёте объяснены PV/VG/LV/PE, роль `/etc/lvm/backup`, отличие снапшота от бэкапа и почему уменьшать XFS нельзя.

> **Если вы в обычном контейнере без прав:** выполните только планируемую часть — составьте точный список команд и ожидаемые результаты в `report-lvm-plan.txt`, проверьте их на реальной ВМ/в продвинутом режиме (см. ниже). Не запускайте `pvcreate`/`lvcreate` на устройствах хоста.

### Задача 2.2. Программный RAID1 и его обслуживание (реальная ВМ / продвинутый режим)

**Ситуация.** На тестовом стенде два диска `/dev/vdb` и `/dev/vdc` (или loop-устройства) должны стать зеркалом RAID1 для каталога `/srv/mirror`. Нужно создать массив, проверить его состояние, сымитировать отказ диска, заменить его и убедиться, что данные восстановились.

**Задание.**

1. Подготовьте два пустых диска/раздела (или loop-устройства в продвинутом режиме) и создайте RAID1:
   `sudo mdadm --create /dev/md0 --level=1 --raid-devices=2 --metadata=1.2 /dev/vdb /dev/vdc`.
2. Дождитесь окончания начальной синхронизации (`cat /proc/mdstat`), сохраните `mdadm --detail /dev/md0` до и после.
3. Создайте ext4 на `/dev/md0`, смонтируйте в `/srv/mirror`, запишите тестовый файл с контрольной суммой (`sha256sum`).
4. Пометьте один диск отказавшим (`mdadm --manage /dev/md0 --fail /dev/vdc`), покажите `State: degraded` и `[2/1] [_U]` (или `[U_]`), проверьте, что файл читается.
5. Удалите отказавший диск из массива (`--remove`), добавьте новый (`--add`), дождитесь `recovery`/`resync`, убедитесь, что `State: clean`, `[2/2] [UU]`, `Failed Devices : 0`, а файл на месте.
6. Сохраните конфигурацию (`mdadm --detail --scan | sudo tee -a /etc/mdadm/mdadm.conf`, `sudo update-initramfs -u -k all`), оформите `report-raid.txt`: вывод `/proc/mdstat`, `mdadm --detail`, `df -hT`, `sha256sum`, `smartctl -H` (если доступен), объяснение уровней RAID1/5/6/10, почему RAID не заменяет резервную копию, что такое write hole и как мониторить массив.

**Критерии приёмки:**

- массив создан, синхронизирован, смонтирован;
- после имитации отказа и замены диска массив восстановлен, данные и контрольная сумма совпадают;
- в отчёте есть состояния `degraded` и `clean`, объяснение rebuild/resync, `mdadm.conf`/initramfs и мониторинга (`mdmonitor`, SMART, scrub).

> **Если в контейнере нет доступа к md/loop:** выполните всё, что доступно (создайте план команд, проверьте `mdadm --version`, `/proc/mdstat`, разберите пример вывода), а создание/восстановление массива проведите на реальной ВМ или в продвинутом режиме. Не используйте диски хоста.

### Задача 2.3. Диагностика и FUSE-стенд на реальной Linux-машине / продвинутом контейнере

**Ситуация.** Нужно продемонстрировать защищённый удалённый доступ к каталогу и диагностику типичных проблем хранилища: шифрованный каталог через `gocryptfs`, монтирование через `sshfs` к локальному SSH-серверу и стенд с `rclone mount` (или `s3fs`), а также разобрать «зависшую» FUSE-точку и SQLite на сетевой ФС.

**Задание.**

1. **FUSE-возможности.** Проверьте `/dev/fuse`, `fusermount3 -V`, права (`ls -l /dev/fuse`). Если `/dev/fuse` отсутствует/нет прав — зафиксируйте ошибку и перейдите к выполнению на реальной ВМ; не пытайтесь обходить ограничения контейнера.
2. **gocryptfs.** Создайте `cipher`/`plain`, выполните `gocryptfs -init` (или `-passfile` с файлом `600`), смонтируйте, создайте `plain/secret.txt`, покажите `ls -l plain cipher`, `findmnt plain`, `fusermount3 -u plain`. Докажите, что в `cipher` файл зашифрован (например, `head -c 64 cipher/...` vs `cat plain/secret.txt`), и объясните, что видно (имена/размеры) стороннему наблюдателю.
3. **sshfs.** Поднимите/используйте локальный SSH (`127.0.0.1`, пользователь `lab`), создайте `sshfs lab@127.0.0.1:/tmp/posix-practice/12/remote remote-ssh -o reconnect,ServerAliveInterval=15,uid=$(id -u),gid=$(id -g)` (для неинтерактивного входа настройте ключ). Проверьте `findmnt remote-ssh`, создайте файл, размонтируйте `fusermount3 -u remote-ssh`. Имитируйте «зависший» демон (например, `kill -STOP` процесса sshfs) и покажите `Transport endpoint is not connected`; восстановьте точку через `fusermount3 -uz`.
4. **rclone.** Настройте локальный remote (например, `local` тип или SFTP к 127.0.0.1) через `rclone config` (можно неинтерактивно с `rclone config create`), смонтируйте `rclone mount` с `--vfs-cache-mode full --vfs-cache-max-size 100M --dir-cache-time 1m`, проверьте `findmnt`, скопируйте файл, размонтируйте `fusermount3 -u`, покажите лог/кеш. Объясните, какие операции над объектным хранилищем эмулируются и почему БД на таком монтировании опасны.
5. **SQLite.** Создайте БД на локальной ФС и выполните запись/чтение (`PRAGMA journal_mode=WAL`). Объясните, почему размещение SQLite на NFS/SMB/FUSE с несколькими клиентами может повредить БД (блокировки, `fsync`, `rename`), и какую альтернативу выбрать (локальный диск/LVM/RAID или PostgreSQL/MySQL).
6. **Диагностика.** Составьте мини-руководство `report-fuse-troubleshooting.txt` по сценариям: `No space left on device` при свободном `df -h`; `target is busy`; ошибка ext4 в `dmesg` и read-only; degraded RAID; недоступный NFS/FUSE; медленная запись. Для каждого укажите команды первого шага, возможные причины, безопасные действия и чего делать нельзя.
7. Оформите `report-fuse.txt` с выводами команд по пунктам 1–6 и краткими объяснениями.

**Критерии приёмки:**

- при наличии `/dev/fuse` и прав gocryptfs/sshfs смонтированы и размонтированы, показаны доказательства шифрования и `findmnt`;
- показано поведение при «зависшем» FUSE и восстановление через `fusermount3 -uz`;
- описаны ограничения rclone mount (VFS-кеш, rename, блокировки) и проблема SQLite на сетевых ФС;
- в отчёте по диагностике есть команды, безопасные действия и перечислены разрушительные операции, которые нельзя выполнять без анализа/бэкапа.

---

## Продвинутый режим: реальные LVM/RAID/FUSE в контейнере

Обычный контейнер практики 12 намеренно запускается без привилегий: так безопаснее и ближе к условиям курса. Если вы хотите выполнить LVM/RAID/FUSE-опыты прямо в Docker (Linux-хост, не Windows Docker Desktop с ограничениями WSL), можно запустить отдельный контейнер с дополнительными правами **только для учебного стенда**:

```bash
# FUSE-опыты (sshfs, gocryptfs, rclone):
docker run --rm -it \
  --cap-add=SYS_ADMIN --cap-add=SYS_PTRACE \
  --security-opt apparmor=unconfined \
  --device /dev/fuse \
  --sysctl net.ipv4.ip_unprivileged_port_start=1024 \
  -p 127.0.0.1:2222:22 \
  -p 127.0.0.1:2121:21 \
  -p 127.0.0.1:21000-21010:21000-21010 \
  posix-lab-practice-12 bash

# LVM/RAID на loop-устройствах: требуются /dev/loop*, device-mapper и обычно --privileged
# (опасно: даёт контейнеру доступ к устройствам хоста; используйте только на изолированной ВМ!)
docker run --rm -it --privileged -v /dev:/dev posix-lab-practice-12 bash
```

Во втором варианте будьте предельно осторожны: `--privileged` и `-v /dev:/dev` дают доступ к устройствам хоста, включая реальные диски. Создавайте образы-файлы в `/tmp`, подключайте их через `losetup` на **свободных** loop-устройствах (например, `/dev/loop40`–`/dev/loop49`), используйте отдельные имена VG/массивов (`vgtest`, `/dev/md120`), а после эксперимента обязательно очищайте (`lvremove`, `vgremove`, `pvremove`, `mdadm --stop`, `losetup -d`). Проверяйте `losetup -a`, чтобы не занять loop-устройства хоста. На Windows Docker Desktop эти операции могут быть недоступны — используйте ВМ.

---

Файл с решением: [solution.md](solution.md).
