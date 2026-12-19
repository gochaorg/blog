# Теория 12. Системы хранения: диски, LVM, монтирование, RAID и FUSE

**Модуль:** [Системы хранения](../../plan.md#модуль-12-системы-хранения)
**Практика:** [Практика 12. Системы хранения](../practice/practice.md)

В этом модуле разберём путь от физического диска до файла, который видит процесс: как устроены блочные устройства и таблицы разделов, чем раздел отличается от файловой системы и тома LVM, зачем нужны RAID и LVM, как монтируются локальные и сетевые хранилища, где искать причины сбоев и как работают файловые системы в пространстве пользователя (FUSE), включая `sshfs`, `gocryptfs`, `rclone`, специализированные хранилища и базы данных.

> **Важно про учебный контейнер.** В обычном Docker-контейнере `posix-lab` есть доступ к файлам и системным вызовам, но нет полноценных блочных устройств, loop-устройств, device-mapper и `/dev/fuse`. Поэтому в практике 12 операции с разделами и файловыми системами выполняются на образах-файлах (это безопасно и воспроизводимо), а реальные LVM, RAID и FUSE-монтирования разобраны как задания для реальной Linux-машины или виртуальной машины. Примеры вывода команд приведены по официальной документации (`man7.org`, документации Red Hat, `gocryptfs`, `rclone`, JuiceFS) и по выводу утилит Debian bookworm; конкретные имена, UUID, размеры и время у вас будут другими.

---

## 1. Как устроен диск: сектора, блочные устройства, таблицы разделов

### Блочное устройство и его имена

Ядро Linux представляет диски как **блочные устройства** — файлы в `/dev/`, чтение и запись которых выполняется блоками (обычно по 512 или 4096 байт). Типичные имена:

| Устройство | Что это |
| --- | --- |
| `/dev/sda`, `/dev/sdb` | SCSI/SATA/USB-диски (или виртуальные диски в legacy-режиме) |
| `/dev/vda`, `/dev/vdb` | Virtio-диски в виртуальных машинах |
| `/dev/nvme0n1` | NVMe-накопитель; разделы: `nvme0n1p1`, `nvme0n1p2` |
| `/dev/loop0` | Loop-устройство: файл, притворяющийся блочным устройством |
| `/dev/mapper/vg0-root` | Логический том LVM (device-mapper) |
| `/dev/md0` | Программный RAID-массив `mdadm` |

Виртуальный диск в облаке или ВМ обычно выглядит как `/dev/vda` или `/dev/nvme0n1`, а дополнительный том может подключаться как `/dev/vdb`, `/dev/sdb` или `/dev/disk/by-id/...`. Имена `/dev/sdX` не гарантируют порядок: при перезагрузке диск может стать `sdb` вместо `sda`. Поэтому в `/etc/fstab` и конфигурациях используют **UUID**, **LABEL**, **PARTUUID** или `/dev/disk/by-*` — стабильные идентификаторы.

```bash
lsblk
lsblk -o NAME,MAJ:MIN,RM,SIZE,RO,TYPE,FSTYPE,MOUNTPOINTS
ls -l /dev/disk/by-uuid /dev/disk/by-label /dev/disk/by-id 2>/dev/null | head -n 20
```

Пример вывода `lsblk` на типичной ВМ Debian (имена и размеры условны):

```text
NAME   MAJ:MIN RM  SIZE RO TYPE MOUNTPOINTS
sda      8:0    0   32G  0 disk
├─sda1   8:1    0  512M  0 part /boot/efi
└─sda2   8:2    0 31.5G  0 part /
vdb      8:16   0  100G  0 disk
└─vdb1   8:17   0  100G  0 part /srv/data
sr0     11:0    1 1024M  0 rom
```

**Как читать вывод.** `NAME` — имя устройства в `/sys`/`/dev`; `MAJ:MIN` — старший и младший номера device node (по ним ядро отличает диски от разделов и определяет тип); `RM=1` — съёмное устройство; `SIZE` — размер; `RO=1` — только чтение; `TYPE` — `disk` (весь диск), `part` (раздел), `lvm` (LV), `raid1`/`raid5` (md-массив), `crypt` (dm-crypt), `rom` (CD/DVD); `FSTYPE` — обнаруженная файловая система или подпись (`ext4`, `xfs`, `LVM2_member`, `linux_raid_member`, `crypto_LUKS`, `swap`, `vfat`); `MOUNTPOINTS` — где смонтировано. Дерево показывает вложенность: разделы `sda1`/`sda2` находятся внутри диска `sda`. В контейнере `lsblk` может показывать устройства хоста через общий `/sys`, хотя узлов `/dev/sd*` внутри контейнера нет — это нормально и не означает, что ими можно управлять.

### Сектор, блок, страница, выравнивание

- **Сектор** — минимальная адресуемая единица устройства; исторически 512 байт, у современных дисков физический сектор часто 4096 байт (4Kn или 512e — эмуляция 512).
- **Блок файловой системы** — единица выделения (`ext4` обычно 4096 байт, `xfs` — 4096, `btrfs` — 16 KiB и т.д.).
- **Страница памяти** — обычно 4096 байт на x86_64.

Файловые системы и разделы выравнивают по границам 1 MiB или по размеру физического сектора/страйпа RAID. Неверное выравнивание увеличивает число операций чтения-записи (read-modify-write для RAID и 4Kn). `parted`/`sfdisk` по умолчанию начинают первый раздел с 1 MiB (сектор 2048) — это и есть выравнивание.

### Таблицы разделов: MBR и GPT

**Таблица разделов** описывает, какие диапазоны секторов принадлежат разделам. Два основных формата:

| Свойство | MBR (DOS) | GPT |
| --- | --- | --- |
| Максимум диска | 2 TiB при секторе 512 байт | практически не ограничен |
| Число основных разделов | 4 (или 3 + расширенный с логическими) | 128 по умолчанию |
| Защита целостности | нет (кроме сигнатуры) | CRC32 заголовка и таблицы, резервная копия в конце диска |
| Типы разделов | байтовый код (83 Linux, 8e LVM, fd RAID, ef EFI) | GUID (Linux filesystem, LVM, RAID, EFI System, Microsoft basic data) |
| Загрузка | BIOS/MBR | UEFI (нужен раздел EFI System с FAT32) |
| Идентификатор | 4-байтовый disk signature | GUID диска и разделов (PARTUUID) |

MBR до сих пор встречается на старых ВМ и загрузочных флешках, но новые системы обычно используют GPT. GPT хранит основной заголовок в LBA 1 и резервную копию в последнем LBA, а также таблицу разделов; при повреждении основной копии утилиты могут восстановить её из резервной (`gdisk`, `sgdisk`, `parted`).

### Инструменты просмотра и разметки

```bash
sudo fdisk -l /dev/vdb
sudo sfdisk --dump /dev/vdb
sudo parted /dev/vdb unit MiB print
sudo blkid /dev/vdb1
sudo wipefs -n /dev/vdb
```

Пример вывода `fdisk -l` (по образу диска):

```text
Disk /tmp/posix-practice/12/disk.img: 64 MiB, 67108864 bytes, 131072 sectors
Units: sectors of 1 * 512 = 512 bytes
Sector size (logical/physical): 512 bytes / 512 bytes
I/O size (minimum/optimal): 512 bytes / 512 bytes
Disklabel type: gpt
Disk identifier: AFAC7354-DB4B-A04E-A7AB-869A5FDB8D7F

Device                          Start    End Sectors Size Type
/tmp/posix-practice/12/disk.img1  2048  67583   65536  32M Linux filesystem
/tmp/posix-practice/12/disk.img2 67584 126975   59392  29M Linux filesystem
```

**Как читать вывод.** `Disk ...: 64 MiB, ... 131072 sectors` — полный размер образа и число секторов по 512 байт. `Sector size (logical/physical)` — логический и физический размер сектора; `I/O size` — минимальный и оптимальный размер ввода-вывода. `Disklabel type: gpt` — формат таблицы разделов, `Disk identifier` — GUID диска. В таблице разделов `Start`/`End`/`Sectors` заданы в секторах: первый раздел начинается с сектора `2048` (1 MiB), поэтому выровнен; `Type` — тип раздела GPT (`Linux filesystem`). Для файла-образа `fdisk` показывает его как диск, потому что работает с образом так же, как с блочным устройством. `wipefs -n` только показывает сигнатуры (`-n` — dry-run), не удаляя их; без `-n` команда стирает подписи и может уничтожить данные.

Разметка диска:

```bash
# GPT на образе: два раздела по 32 MiB, второй — Linux LVM
printf 'label: gpt\nsize=32M, name=p1\nsize=32M, type=L, name=p2\n' | sudo sfdisk disk.img

# На реальном диске (ОСТОРОЖНО: уничтожает данные!)
# sudo parted -s /dev/vdb mklabel gpt
# sudo parted -s /dev/vdb mkpart primary ext4 1MiB 50%
# sudo parted -s /dev/vdb mkpart primary xfs 50% 100%
```

`sfdisk` читает скрипт из stdin; `type=L` — сокращение для Linux LVM (`E6D6D379-F507-44C2-A23C-238F2A3DF928`), `type=fd`/`RAID` — для md-RAID, `type=U`/`EFI` — для EFI System. После изменения таблицы ядро может не сразу увидеть новые разделы: помогает `partprobe /dev/vdb` или `blockdev --rereadpt /dev/vdb` (если устройство не занято). **Никогда не запускайте разметку и `mkfs` на диске с нужными данными** — проверяйте имя устройства через `lsblk` и `ls -l /dev/disk/by-id`.

> **Замечание про LVM.** Если весь диск или раздел отдаётся под LVM, файловую систему создают не на разделе, а на логическом томе `/dev/mapper/vg-lv`; на разделе будет подпись `LVM2_member`. Для md-RAID раздел получает тип `linux_raid_member`, а файловая система создаётся на `/dev/mdX`.

---

## 2. Файловые системы: ext4, XFS, Btrfs, FAT/exFAT/NTFS, ZFS

### Что такое файловая система

Файловая система отвечает за хранение имён, метаданных (права, владелец, время, размер), блоков данных, каталогов и свободного места. При форматировании (`mkfs`) на устройстве создаются суперблок/заголовок, таблицы inode/экстентов, журнал или COW-дерево. `blkid` показывает **сигнатуру** файловой системы (UUID, LABEL, TYPE), а не гарантирует её исправность — для проверки нужны `fsck.*`, `xfs_repair`, `btrfs check` и т.п.

Основные семейства:

| ФС | Особенности | Типичное применение |
| --- | --- | --- |
| **ext4** | Журналируемая, проверенная, поддерживает resize online (увеличение) и offline (уменьшение), extents, delayed allocation, шифрование fscrypt | Корень и разделы Linux по умолчанию в Debian/Ubuntu |
| **XFS** | Высокопроизводительная журналируемая ФС, агрессивный writeback, большие тома, online grow; **уменьшать нельзя** | Большие данные, RHEL/CentOS/Rocky по умолчанию |
| **Btrfs** | Copy-on-Write, снапшоты, subvolumes, встроенные RAID0/1/10/5/6, компрессия, дедупликация (в новых версиях), send/receive | Снапшоты, гибкое управление томами, SUSE, домашние NAS |
| **FAT32 / exFAT** | Простые, без прав POSIX и журнала; FAT32 не хранит файлы > 4 GiB | Флешки, EFI System Partition, обмен с Windows |
| **NTFS** | Журналируемая ФС Windows; в Linux через `ntfs-3g` (FUSE) или драйвер `ntfs3` | Внешние диски Windows, dual-boot |
| **ZFS** | Объединение томов и ФС, COW, снапшоты, checksum, RAIDZ, кеши L2ARC/ZIL | Серверы и NAS, где важны целостность и снапшоты |
| **tmpfs** | В оперативной памяти/swap; исчезает при перезагрузке | `/run`, `/dev/shm`, временные файлы |

Выбор ФС зависит от задачи: для корня небольшой ВМ — ext4 или XFS; для больших данных и снапшотов — XFS/Btrfs/ZFS; для обмена с Windows — exFAT/NTFS; для EFI — FAT32 (требование UEFI).

### Создание и проверка ФС на образе-файле

```bash
cd /tmp/posix-practice/12
truncate -s 128M ext4.img
/usr/sbin/mkfs.ext4 -F -L LABDATA -m 1 ext4.img
/usr/sbin/blkid ext4.img
/usr/sbin/tune2fs -l ext4.img | head -n 12
/usr/sbin/e2fsck -fn ext4.img
```

Пример вывода:

```text
$ /usr/sbin/mkfs.ext4 -F -L LABDATA -m 1 ext4.img
mke2fs 1.47.0 (5-Feb-2023)
Discarding device blocks: done
Creating filesystem with 131072 1k blocks and 32768 inodes
Filesystem UUID: c9804db9-c538-48de-a75e-aeda10933628
Superblock backups stored on blocks:
	8193, 24577, 40961, 57345, 73729, 90113, 106497

Allocating group tables: done
Writing inode tables: done
Creating journal (4096 blocks): done
Writing superblocks and filesystem accounting information: done

$ /usr/sbin/blkid ext4.img
ext4.img: LABEL="LABDATA" UUID="c9804db9-c538-48de-a75e-aeda10933628" BLOCK_SIZE="1024" TYPE="ext4"
$ /usr/sbin/e2fsck -fn ext4.img
e2fsck 1.47.0 (5-Feb-2023)
Pass 1: Checking inodes, blocks, and sizes
Pass 2: Checking directory structure
Pass 3: Checking directory connectivity
Pass 4: Checking reference counts
Pass 5: Checking group summary information
LABDATA: 11/32768 files (0.0% non-contiguous), 11905/131072 blocks
```

**Как читать вывод.** `mke2fs` создал ext4 в файле-образе: `131072 1k blocks` — размер 128 MiB блоками по 1 KiB (для маленького образа `mke2fs` выбирает блок 1 KiB; на реальных дисках обычно 4 KiB), `32768 inodes` — доступные индексы, `Superblock backups` — резервные копии суперблока для восстановления, `Journal` — журнал для быстрого восстановления после сбоя. `-L LABDATA` задал метку, `-m 1` оставил 1% блоков зарезервированными для root (по умолчанию 5%; на больших дисках для данных часто ставят 0–1%). `blkid` показывает метку, UUID, размер блока и тип. `e2fsck -fn` — проверка без исправлений (`-n` — no, отвечать «нет» на вопросы); она безопасна для смонтированной ФС только в режиме `-n`, но полноценная проверка обычно делается на размонтированном устройстве. `11/32768 files` — занято 11 inode, `11905/131072 blocks` — занято блоков.

`resize2fs` умеет увеличивать ext4 на смонтированной ФС (если устройство/том увеличено) и уменьшать — только на размонтированной:

```bash
truncate -s 192M ext4.img
sudo resize2fs ext4.img
sudo dumpe2fs -h ext4.img 2>/dev/null | grep -E 'Block count|Free blocks|Filesystem state'
```

Пример:

```text
resize2fs 1.47.0 (5-Feb-2023)
Resizing the filesystem on ext4.img to 196608 (1k) blocks.
The filesystem on ext4.img is now 196608 (1k) blocks long.
Filesystem state:         clean
Block count:              196608
Free blocks:              184601
```

**Как читать вывод.** Образ увеличен с 128 до 192 MiB (`196608` блоков по 1 KiB), `resize2fs` расширил ФС на всё устройство. `Filesystem state: clean` — журнал чист, ФС размонтирована корректно. `Free blocks` — сколько блоков свободно. На реальном диске после увеличения раздела (`parted resizepart`, `sfdisk --move-data`/`--force`) или LVM-тома (`lvextend -r` сразу вызывает `resize2fs`) ФС расширяется без потери данных. Уменьшение XFS невозможно; для Btrfs нужно сначала смонтировать и выполнить `btrfs filesystem resize`.

### XFS, Btrfs и другие

```bash
truncate -s 420M xfs.img
truncate -s 128M btrfs.img
/usr/sbin/mkfs.xfs -q -f -L LABXFS xfs.img
/usr/sbin/mkfs.btrfs -q -L LABBTRFS btrfs.img
/usr/sbin/blkid xfs.img btrfs.img
/usr/sbin/xfs_repair -n xfs.img 2>&1 | tail -n 5
```

Пример вывода:

```text
$ /usr/sbin/mkfs.xfs -q -f -L LABXFS xfs.img
$ /usr/sbin/blkid xfs.img
xfs.img: LABEL="LABXFS" UUID="8f0f0d55-5f5e-4b0f-9e5e-8e4b8f6c7a11" BLOCK_SIZE="4096" TYPE="xfs"
$ /usr/sbin/xfs_repair -n xfs.img
Phase 1 - find and verify superblock...
Phase 2 - using internal log
...
No modify flag set, skipping phase 6
```

**Как читать вывод.** Для XFS в образе-файле нужен размер не меньше ~300 MiB (в новых xfsprogs), поэтому используется образ 420 MiB; Btrfs требует не меньше ~109 MiB. XFS использует блок 4096 байт и собственный UUID; `xfs_repair -n` только проверяет (`No modify flag set`), не изменяя образ. Для XFS уменьшение размера не поддерживается; увеличение — `xfs_growfs` на смонтированной ФС. Btrfs — COW-ФС: `btrfs filesystem usage`, `btrfs subvolume list`, `btrfs filesystem df`, `btrfs balance`, `btrfs scrub`; проверка `btrfs check` выполняется на размонтированной ФС (режим `--readonly` безопаснее).

### Inode, журнал и монтирование

Файл в ext4 — это inode (метаданные) + блоки данных. В inode хранятся права, владелец, размер, времена, ссылки на блоки; имя файла хранится в записи каталога и ссылается на номер inode. Поэтому жёсткая ссылка (`ln`) — ещё одно имя того же inode, а символическая (`ln -s`) — отдельный файл с путём. Свободное место и inode можно посмотреть через `df -h`, `df -i`; если закончились inode, `df -h` показывает свободное место, а создание файлов падает с `No space left on device`.

```bash
df -hT / /tmp
df -i /tmp
stat -f /tmp
```

Пример:

```text
$ df -hT /tmp
Filesystem     Type   Size  Used Avail Use% Mounted on
tmpfs          tmpfs  7.8G  2.1M  7.8G   1% /tmp
$ df -i /tmp
Filesystem      Inodes IUsed IFree IUse% Mounted on
tmpfs          2000000  1234 1998766   1% /tmp
```

**Как читать вывод.** `df -hT` показывает ФС, тип, размер, занятое/свободное место и точку монтирования; `df -i` — inode. В контейнере `/tmp` часто `tmpfs` (в памяти), поэтому данные в `/tmp` исчезают после остановки контейнера и занимают RAM. `stat -f` показывает параметры ФС (тип, размер блока, число inode). Журнал (`ext4` journal, XFS log) ускоряет восстановление после сбоя, но **не заменяет резервные копии**: журнал защищает целостность метаданных, а не от потери/порчи данных или ошибочного `rm`.

---

## 3. LVM (Logical Volume Manager) — обязательный стандарт

### Зачем нужен LVM

LVM — стандартный слой **виртуализации блочных устройств** в Linux. Он позволяет объединять физические диски и разделы в пул (volume group), выделять из пула логические тома произвольного размера, расширять и уменьшать их, делать снимки (snapshots), зеркала и RAID-тома, переносить данные между дисками без остановки сервиса. В корпоративной среде LVM считается обязательным стандартом для локальных дисков серверов и ВМ, потому что он отделяет **физическую разметку** от **логической раскладки** и даёт запас гибкости: если корень, `/var` или `/srv` внезапно заполнились, можно добавить диск в VG и расширить том без переустановки системы.

Основные понятия:

| Термин | Расшифровка | Что это |
| --- | --- | --- |
| **PV** (Physical Volume) | физический том | Раздел/диск/loop-устройство, инициализированное `pvcreate`; в начале лежит метка LVM2 (`LVM2_member`) |
| **VG** (Volume Group) | группа томов | Пул из одного или нескольких PV; общий размер = сумма PV (за вычетом метаданных) |
| **LV** (Logical Volume) | логический том | Виртуальный блочный том из VG; именно на нём создают ФС или swap |
| **PE** (Physical Extent) | физический экстент | Минимальный блок выделения в VG, по умолчанию **4 MiB** (настраивается `vgcreate -s`) |
| **LE** (Logical Extent) | логический экстент | Блок внутри LV; отображается на PE через таблицу device-mapper |

Схема:

```text
/dev/vdb1  /dev/vdc1            VG  vgdata            LV  lvapp
   PV         PV        --->   [ PE 4 MiB ... ]  --->  [ LE ... ] ---> ext4/xfs
                                     |
                              /dev/mapper/vgdata-lvapp
```

Внутри ядра LVM использует **device-mapper** (`/dev/mapper/control`, `dmsetup`), поэтому тома выглядят как `/dev/dm-0` с симлинками `/dev/mapper/vg-lv` и `/dev/vg/lv`. Метаданные LVM хранятся в начале каждого PV (и дублируются в других PV) и в текстовом виде в `/etc/lvm/backup/<vg>` и `/etc/lvm/archive/<vg>_*.vg`. Эти файлы — важная часть резервных копий: они позволяют восстановить раскладку, если диск с метаданными повреждён.

### Команды LVM: просмотр

```bash
sudo pvs
sudo vgs
sudo lvs
sudo pvs -a
sudo lvs -a -o +devices
sudo vgdisplay vgdata
sudo lvdisplay /dev/vgdata/lvapp
sudo dmsetup ls --tree
```

Пример вывода `pvs`, `vgs`, `lvs` по документации Red Hat (RHEL 9, «Configuring and managing logical volumes»; имена и размеры условны):

```text
# pvs
  PV         VG     Fmt  Attr PSize   PFree
  /dev/vdb1  vgdata lvm2 a--  100.00g 60.00g

# vgs
  VG     #PV #LV #SN Attr   VSize   VFree
  vgdata   1   2   0 wz--n- 100.00g 60.00g

# lvs
  LV    VG     Attr       LSize   Pool Origin Data%  Meta%  Move Log Cpy%Sync Convert
  lvapp vgdata -wi-ao----  30.00g
  lvlog vgdata -wi-ao----  10.00g
```

**Как читать вывод.** В `pvs`: `PV` — путь физического тома, `VG` — группа, `Fmt` — формат метаданных (`lvm2`), `Attr` — атрибуты (`a--` — аллоцируемый PV, `--` — не используется), `PSize` — полный размер PV, `PFree` — свободно в PV. В `vgs`: `#PV` — число физических томов, `#LV` — число логических томов, `#SN` — число снапшотов, `Attr` — атрибуты VG (`wz--n-`: `w` — доступна для записи, `z` — размещаемая, `n` — нормальное состояние, `-` — нет флагов), `VSize` — размер VG, `VFree` — свободно. В `lvs`: `Attr` вида `-wi-ao----` расшифровывается по позициям: тип (`-` — обычный LV, `s` — снапшот, `t` — thin, `V` — thin pool, `r` — RAID), права (`w` — запись), аллокация (`i` — inherited), состояние (`a` — active, `o` — open, `m` — mirror и т.д.); `LSize` — размер LV; `Cpy%Sync` — прогресс синхронизации/зеркалирования. Том `lvapp` активен (`a`) и открыт (`o`) — на нём смонтирована ФС. `vgs`/`lvs` в вашей системе покажут ваши имена; если `PFree`/`VFree` равны 0, расширять LV некуда — сначала добавляют PV (`vgextend`) или освобождают место.

### Создание LVM: пошагово

```bash
# 1. Инициализировать PV (разделы заранее размечены типом Linux LVM)
sudo pvcreate /dev/vdb1 /dev/vdc1

# 2. Создать VG с размером экстента 4 MiB (по умолчанию)
sudo vgcreate -s 4M vgdata /dev/vdb1 /dev/vdc1

# 3. Создать LV размером 50 GiB
sudo lvcreate -L 50G -n lvapp vgdata

# 3a. Создать файловую систему на логическом томе
# (lvcreate не создаёт ФС: ключ -r у lvcreate означает --readahead,
#  а --resizefs/-r есть у lvextend, lvreduce и lvresize)
sudo mkfs.ext4 -L LABAPP /dev/vgdata/lvapp

# 4. Посмотреть, что получилось
sudo lvs -o lv_name,vg_name,lv_path,lv_size,segtype
sudo blkid /dev/vgdata/lvapp
```

Пример вывода:

```text
$ sudo pvcreate /dev/vdb1 /dev/vdc1
  Physical volume "/dev/vdb1" successfully created.
  Physical volume "/dev/vdc1" successfully created.
$ sudo vgcreate -s 4M vgdata /dev/vdb1 /dev/vdc1
  Volume group "vgdata" successfully created
$ sudo lvcreate -L 50G -n lvapp vgdata
  Logical volume "lvapp" created.
$ sudo mkfs.ext4 -L LABAPP /dev/vgdata/lvapp
mke2fs 1.47.0 (5-Feb-2023)
Creating filesystem with 13107200 4k blocks and 3276800 inodes
Filesystem UUID: 4f0c4d4e-5a33-4b11-9f3e-0c2d9a7b1234
...
$ sudo lvs -o lv_name,vg_name,lv_path,lv_size,segtype
  LV    VG     Path                 LSize  Type
  lvapp vgdata /dev/vgdata/lvapp    50.00g linear
```

**Как читать вывод.** `pvcreate` записал метку LVM2 в начало разделов; с этого момента `blkid /dev/vdb1` покажет `TYPE="LVM2_member"`, а файловую систему на самом разделе создавать нельзя. `vgcreate` объединил PV в `vgdata` с экстентами 4 MiB. `lvcreate -L 50G` выделил 50 GiB из пула; `-n lvapp` задал имя; `--readahead`/`-r` у `lvcreate` управляет упреждающим чтением, а **не** создаёт ФС. Файловую систему создают отдельной командой `mkfs.ext4` (или `mkfs.xfs` и т.п.) на `/dev/vgdata/lvapp`; ключ `-r`/`--resizefs` есть у `lvextend`, `lvreduce` и `lvresize` и велит им изменить размер уже существующей ФС. `segtype linear` — линейный (не зеркальный) сегмент. Без `-L` можно задать `-l 100%FREE` или `-l 50%VG` — размер в экстентах/процентах.

> **Важно:** `mkfs` на разделе `/dev/vdb1` после `pvcreate` уничтожит метаданные LVM. Файловую систему создают **только на LV** (`/dev/vgdata/lvapp` или `/dev/mapper/vgdata-lvapp`).

### Расширение и уменьшение

```bash
# Расширить LV на 10G и одновременно расширить ФС
sudo lvextend -r -L +10G /dev/vgdata/lvapp
# или явно указать новый размер
sudo lvextend -r -L 60G /dev/vgdata/lvapp
# расширить на всё свободное место VG
sudo lvextend -r -l +100%FREE /dev/vgdata/lvapp

# Уменьшить LV на 5G (ФС ext4 должна быть размонтирована!)
# sudo umount /srv/app
# sudo e2fsck -f /dev/vgdata/lvapp
# sudo lvreduce -r -L -5G /dev/vgdata/lvapp
```

Пример вывода `lvextend -r`:

```text
$ sudo lvextend -r -L +10G /dev/vgdata/lvapp
  Size of logical volume vgdata/lvapp changed from 50.00 GiB (12800 extents) to 60.00 GiB (15360 extents).
  Logical volume vgdata/lvapp successfully resized.
resize2fs 1.47.0 (5-Feb-2023)
Filesystem at /dev/mapper/vgdata-lvapp is mounted on /srv/app; on-line resizing required
old_desc_blocks = 7, new_desc_blocks = 8
The filesystem on /dev/mapper/vgdata-lvapp is now 15728640 (4k) blocks long.
```

**Как читать вывод.** LVM увеличил размер LV с 50 до 60 GiB: `12800 extents` × 4 MiB = 50 GiB, `15360 extents` × 4 MiB = 60 GiB. Ключ `-r` после изменения LV вызвал `resize2fs` для ext4; `on-line resizing required` означает, что ФС смонтирована и расширяется без размонтирования. Итоговый размер `15728640` блоков по 4 KiB = 60 GiB. Для XFS вместо `resize2fs` вызывается `xfs_growfs`; `lvextend -r` определяет тип ФС сам. Уменьшение ext4 возможно только на размонтированной ФС (`e2fsck -f` перед этим), XFS уменьшать нельзя. Ошибка «Volume group has insufficient free extents» означает, что в VG не хватает места — нужно `vgextend` или освободить место.

Добавление диска в существующую VG и перенос данных:

```bash
sudo pvcreate /dev/vdd1
sudo vgextend vgdata /dev/vdd1
sudo pvmove /dev/vdb1            # перенести экстенты с vdb1 на другие PV
sudo vgreduce vgdata /dev/vdb1   # убрать пустой PV из VG
sudo pvremove /dev/vdb1
```

`pvmove` переносит занятые экстенты с одного PV на свободные экстенты других PV в той же VG; после завершения PV можно исключить из VG. Для онлайн-переноса нужен запас свободного места. `vgreduce --removemissing --force vgdata` используется при потере диска, но может привести к потере данных на томах, которые были на этом PV — сначала анализируют `pvs -a`, `lvs -a -o +devices`, `dmesg`.

### Снапшоты LVM

Снапшот LVM — **моментальная точка восстановления** содержимого LV на момент создания, реализованная через copy-on-write: при изменении блоков оригинала старые блоки копируются в область снапшота. Классический (thick) снапшот требует заранее выделенного места:

```bash
sudo lvcreate -L 5G -s -n lvapp-snap /dev/vgdata/lvapp
sudo lvs -o lv_name,lv_size,origin,data_percent,snap_percent vgdata
# откат: размонтировать оригинал (или использовать --activate), затем
# sudo lvconvert --merge /dev/vgdata/lvapp-snap
```

Пример вывода `lvs` (по документации Red Hat):

```text
  LV         VG     Attr       LSize  Origin Data%  Meta%  Move Log Cpy%Sync Convert
  lvapp      vgdata owi-aos--- 50.00g
  lvapp-snap vgdata swi-a-s---  5.00g lvapp  12.34
```

**Как читать вывод.** `Attr` снапшота начинается с `s` (`swi-a-s---`), `Origin` указывает исходный LV (`lvapp`), `Data%` — сколько места снапшота уже занято изменениями (`12.34%`). Когда `Data%` достигает 100%, снапшот становится недействительным (invalid) и его нельзя использовать для отката. `--merge` запускает слияние: изменения, записанные в оригинал после снапшота, заменяются старым состоянием; операция может выполняться при следующей активации LV. **Снапшот — не резервная копия**: он живёт на том же VG/дисках и не защищает от отказа диска, ошибочного `mkfs` всего VG или потери сервера. Для резервных копий используют `dump`/`restic`/`borg`/`rsync`/снапшоты SAN и т.п.

Thin provisioning (тонкие тома) выделяет место по мере записи:

```bash
sudo lvcreate -L 100G --thinpool tp-data vgdata
sudo lvcreate -V 50G --thin -n lvthin1 vgdata/tp-data
sudo lvs -a -o lv_name,lv_size,data_percent,metadata_percent vgdata
```

Тонкий пул позволяет «перепродать» место нескольким томам, но при переполнении пула (`data_percent` → 100%) тома переходят в read-only/ошибку и возможна потеря данных. Thin-снапшоты дешевле и не требуют фиксированного размера; за пулом нужно следить (`lvs`, `dmeventd`, мониторинг).

### LVM RAID и кеширование

LVM умеет создавать RAID-тома средствами device-mapper (md-подобные уровни, но без отдельного `/dev/mdX`):

```bash
# RAID1 (зеркало) из двух PV в VG
sudo lvcreate --type raid1 -m 1 -L 50G -n lv-mirror vgdata
# RAID5 с тремя PV
sudo lvcreate --type raid5 -i 3 -L 100G -n lv-raid5 vgdata
# Посмотреть сегменты и устройства
sudo lvs -a -o lv_name,lv_attr,lv_size,segtype,devices vgdata
# Заменить/починить деградировавший массив
sudo lvconvert --repair vgdata/lv-mirror
```

Для LVM RAID нужны свободные PV в VG (минимум 2 для raid1, 3 для raid5). `lvs -a` показывает скрытые служебные тома `*_rimage_*` и `*_rmeta_*`. Синхронизация отображается в `Cpy%Sync`; после сбоя диска массив может работать в degraded-режиме, пока не будет заменён PV (`vgreplace`/`pvmove`/`lvconvert --repair`). LVM RAID не заменяет резервные копии и требует мониторинга `dmeventd`.

Кеширование SSD перед HDD:

```bash
sudo lvcreate --type cache-pool -L 10G -n cachepool vgdata /dev/nvme0n1p1
sudo lvconvert --type cache --cachepool vgdata/cachepool vgdata/lvapp
sudo lvs -a -o lv_name,lv_attr,lv_size,segtype,cache_total_blocks,cache_dirty_blocks vgdata
```

Кеш ускоряет часто читаемые блоки, но при потере/повреждении кеширующего устройства без `--cachemode writethrough` есть риск потери незаписанных данных; для критичных данных выбирают осторожные режимы и следят за `dirty`-блоками.

### LVM и загрузка, обслуживание, восстановление

- **initramfs/GRUB.** Если корень или `/usr` на LVM, в initramfs должны быть модули `dm-mod`, `lvm2` и утилиты; в Debian/Ubuntu помогает `update-initramfs -u -k all`, в RHEL — `dracut -f`. В `/etc/default/grub` для LVM часто добавляют `rd.lvm.lv=vg/root` (RHEL) или `root=/dev/mapper/vg-root` (Debian). После изменения VG/имени LV проверьте `update-grub`/`grub2-mkconfig` и initramfs.
- **Конфигурация.** `/etc/lvm/lvm.conf` задаёт фильтры устройств, `use_devicesfile`, `activation`, `auto_activation_volume_list` и др. В новых LVM2 (RHEL 9+, Debian 12) есть **devices file** `/etc/lvm/devices/system.devices`: LVM видит только перечисленные устройства. Если новый диск не виден `pvs`, проверьте `lvmdevices`, `lvmdevices --adddev /dev/vdb1` или `use_devicesfile=0` (осторожно).
- **Резервные копии метаданных.** `/etc/lvm/backup/<vg>` и `/etc/lvm/archive/`; восстановление — `vgcfgrestore -f /etc/lvm/backup/vgdata vgdata` (при остановленных томах/активации).
- **Мониторинг.** `vgs`, `lvs`, `pvs`, `lvs -o +data_percent,metadata_percent`, `dmsetup info`, `dmesg`, `journalctl -u lvm2-monitor`; для thin-пулов и RAID важен `dmeventd` (`lvm2-monitor`/`dm-event`).
- **Отказ диска.** `pvs -a` покажет `unknown device`/`[unknown]`, `vgs` — атрибуты `p`/`r` (partial/read-only), `lvs -a -o +devices` — какие LV затронуты. Сначала **не активируйте** тома на запись и не запускайте `vgreduce --removemissing --force`, пока не оценены потери; снимите копию метаданных (`vgcfgbackup`) и при необходимости восстанавливайте с резервных копий.
- **Облака и ВМ.** В облаке диск часто приходит как `/dev/vdb` или `/dev/nvme1n1`; `cloud-init`/`growpart` увеличивают раздел и ФС, а для LVM — `pvresize /dev/vdb1`, `lvextend -r -l +100%FREE /dev/vg/lv`. Всегда проверяйте, что расширяемый том — именно нужный (`lvs -o +devices`).

LVM — обязательный навык: без него невозможно уверенно администрировать серверы с локальными дисками, ВМ и облачные тома. Но помните: LVM даёт гибкость и снапшоты, а **надёжность хранения** обеспечивается RAID/репликацией, резервными копиями и мониторингом.

---

## 4. RAID: концепции и программный RAID в Linux

### Что такое RAID и зачем он нужен

**RAID** (Redundant Array of Independent Disks) объединяет несколько дисков в один логический массив для повышения **производительности**, **отказоустойчивости** или обоих свойств. RAID не является резервной копией: он защищает от отказа диска, но не от `rm -rf`, шифровальщика, ошибки администратора, повреждения ФС или пожара. Резервные копии должны быть отдельно (другая машина/облако/лента, проверяемые восстановления).

Ключевые понятия:

- **Stripe (страйп)** — блок данных, записываемый на один диск; `chunk size` — размер страйпа (обычно 64–512 KiB).
- **Mirror (зеркало)** — каждая копия данных на отдельном диске.
- **Parity (чётность)** — избыточные блоки, позволяющие восстановить один (RAID5/RAIDZ1) или два (RAID6/RAIDZ2) отказавших диска; вычисление чётности стоит CPU и I/O.
- **Hot spare** — резервный диск в массиве, на который автоматически идёт перестройка (rebuild) при отказе.
- **Rebuild/resilver** — восстановление данных на новый диск; может занимать часы и сильно нагружать массив; в это время массив уязвим (особенно RAID5 с большими дисками).
- **Scrub/check** — периодическая проверка целостности/чётности (`mdcheck`, `btrfs scrub`, `zpool scrub`), выявляет «тихие» ошибки и несинхронизированные блоки.
- **Write hole** — риск несогласованности данных и чётности при отключении питания во время записи в RAID5/6 (особенно при отсутствии battery-backed cache/COW); лечится UPS, журналом, COW-ФС или RAID10.
- **Degraded** — массив работает без одного или нескольких дисков; `[U_]` в `/proc/mdstat` означает, что один диск отсутствует.
- **RAID не заменяет бэкап, а бэкап не заменяет RAID:** они решают разные задачи.

### Уровни RAID

| Уровень | Минимум дисков | Ёмкость | Отказоустойчивость | Особенности |
| --- | --- | --- | --- | --- |
| **RAID0** (stripe) | 2 | 100% (сумма) | 0 дисков | Максимальная скорость; отказ любого диска = потеря всего массива |
| **RAID1** (mirror) | 2 | 50% (размер меньшего) | 1 диск (обычно) | Простое зеркало, быстрый rebuild, хорошая случайная запись |
| **RAID5** | 3 | (N−1)/N | 1 диск | Чётность распределена; запись медленнее из-за read-modify-write; риск при rebuild больших дисков |
| **RAID6** | 4 | (N−2)/N | 2 диска | Двойная чётность; выше надёжность, но дороже по CPU/записи |
| **RAID10** | 4 (2 зеркала × 2) | 50% | 1 диск в каждом зеркале (до 2 при удачном раскладе) | Stripe по зеркалам; лучший баланс производительности и защиты для БД |
| **RAID50/60** | 6/8+ | зависит | 1/2 на группу | Stripe из RAID5/6 групп; реже в небольших системах |
| **Linear/JBOD** | 2+ | сумма | 0 | Простое объединение; нет чётности/зеркал |
| **RAIDZ1/Z2/Z3** (ZFS) | 3/4/5+ | N−1/N−2/N−3 | 1/2/3 | COW, checksum, scrub; не путать с RAID5/6 из-за другого устройства записи |
| **Btrfs RAID1/RAID1C3/RAID1C4/RAID10/RAID5/6** | 2/3/4/4/3+ | зависит | зависит | RAID5/6 в Btrfs исторически менее зрелые, чем RAID1/10; для критичных данных проверяйте версию и документацию |

Формулы ёмкости: RAID0/linear — `N × size`; RAID1 — `min(size)` (или `N/2 × size` для N зеркал); RAID5 — `(N−1) × min(size)`; RAID6 — `(N−2) × min(size)`; RAID10 — `N/2 × min(size)`. Для массива из дисков разного размера обычно берётся размер меньшего диска (остаток может простаивать или использоваться отдельно). Производительность зависит от числа дисков, chunk size, типа нагрузки (последовательная/случайная, чтение/запись), кеша и RAID-контроллера.

### Программный RAID: `mdadm`

В Linux программный RAID реализует драйвер `md` и утилита `mdadm`. Массив выглядит как `/dev/md0`, `/dev/md127` и т.д.; состояние видно в `/proc/mdstat` и `mdadm --detail`. Метаданные (superblock) хранятся на каждом диске: формат `1.2` (современный, в 4 KiB от начала диска) или `0.90` (старый, в конце диска); при создании на разделах им назначают тип `linux_raid_member` (`fd` в MBR / `RAID` в GPT).

```bash
# Создать RAID1 из двух разделов
sudo mdadm --create --verbose /dev/md0 --level=1 --raid-devices=2 \
  --metadata=1.2 /dev/vdb1 /dev/vdc1

# Создать RAID5 из трёх разделов с одним hot spare
sudo mdadm --create /dev/md1 --level=5 --raid-devices=3 \
  --spare-devices=1 /dev/vdd1 /dev/vde1 /dev/vdf1 /dev/vdg1

# Посмотреть состояние
cat /proc/mdstat
sudo mdadm --detail /dev/md0
sudo mdadm --examine /dev/vdb1
```

Пример вывода `mdadm --detail` (по документации Red Hat, «Managing RAID»):

```text
/dev/md0:
           Version : 1.2
     Creation Time : Thu Oct 13 15:17:39 2022
        Raid Level : raid1
        Array Size : 1047552 (1023.00 MiB 1072.69 MB)
     Used Dev Size : 1047552 (1023.00 MiB 1072.69 MB)
      Raid Devices : 2
     Total Devices : 2
       Persistence : Superblock is persistent

       Update Time : Thu Oct 13 15:19:02 2022
             State : clean
    Active Devices : 2
   Working Devices : 2
    Failed Devices : 0
     Spare Devices : 0

Consistency Policy : resync

              Name : host:0  (local to host)
              UUID : 6f5c2e2a:8f0a1c3d:5d5e7f90:1a2b3c4d
            Events : 17

    Number   Major   Minor   RaidDevice State
       0       8       17        0      active sync   /dev/sdb1
       1       8       33        1      active sync   /dev/sdc1
```

**Как читать вывод.** `Version : 1.2` — формат superblock; `Raid Level : raid1` — зеркало; `Array Size` — полезный размер массива, `Used Dev Size` — размер данных на каждом диске (для RAID1 равен размеру массива, для RAID5 — меньше); `Raid Devices : 2` — число рабочих дисков в массиве, `Total Devices` — включая spare; `State : clean` — массив согласован; `Active Devices`/`Working Devices` — сколько дисков активно/исправно, `Failed Devices` — отказавшие, `Spare Devices` — резервные; `Consistency Policy : resync` — при проверке выполняется пересинхронизация; `UUID` — идентификатор массива, по которому он собирается; в таблице внизу `RaidDevice` — индекс диска в массиве, `State` — `active sync` (в работе), `spare` (резерв), `faulty` (неисправен), `removed` (изъят). Если массив деградировал, `State` содержит `clean, degraded`, а в `/proc/mdstat` строка выглядит как `[2/1] [U_]`.

Пример `/proc/mdstat`:

```text
Personalities : [raid1] [raid6] [raid5] [raid4]
md0 : active raid1 sdb1[0] sdc1[1]
      1047552 blocks super 1.2 [2/2] [UU]
      bitmap: 0/1 pages [0KB], 65536KB chunk

md1 : active raid5 sdd1[0] sde1[1] sdf1[2]
      2095104 blocks super 1.2 level 5, 512k chunk, algorithm 2 [3/3] [UUU]

unused devices: <none>
```

**Как читать вывод.** `Personalities` — поддерживаемые уровни RAID в ядре; `md0 : active raid1` — массив `md0` активен, уровень raid1; `sdb1[0] sdc1[1]` — диски и их номера в массиве; `1047552 blocks` — размер; `super 1.2` — версия метаданных; `[2/2] [UU]` — 2 диска из 2 активны, `U` — up/исправен, `_` — отсутствует; `bitmap` — write-intent bitmap для быстрого восстановления; `[3/3] [UUU]` — RAID5 из трёх дисков; `512k chunk` — размер chunk; `unused devices` — устройства, не входящие в массивы. Во время синхронизации появится строка `[==>...] resync = ...%` и `finish=...min speed=...K/sec`.

### Обслуживание и восстановление RAID

```bash
# Добавить новый диск в RAID1 вместо отказавшего
sudo mdadm --manage /dev/md0 --add /dev/vdd1
sudo mdadm --manage /dev/md0 --remove /dev/sdc1
sudo mdadm --manage /dev/md0 --fail /dev/sdc1

# Заменить диск и пометить массив как рабочий
sudo mdadm --assemble --scan
sudo mdadm --stop /dev/md0
sudo mdadm --zero-superblock /dev/sdc1

# Сохранить конфигурацию и обновить initramfs
sudo mdadm --detail --scan | sudo tee -a /etc/mdadm/mdadm.conf
sudo update-initramfs -u -k all

# Запустить проверку/scrub и посмотреть mismatch
echo check | sudo tee /sys/block/md0/md/sync_action
cat /sys/block/md0/md/mismatch_cnt
```

**Как читать команды.** `--fail` помечает диск как отказавший (для симуляции/вывода из массива), `--remove` изымает его; `--add` добавляет новый и запускает rebuild (виден в `/proc/mdstat` как `recovery`/`resync`). `--assemble --scan` собирает массивы по метаданным и `/etc/mdadm/mdadm.conf` (Debian: `/etc/mdadm/mdadm.conf`). `--zero-superblock` стирает метаданные RAID с диска, чтобы его можно было использовать заново (убедитесь, что диск действительно не нужен!). `mdadm --detail --scan >> /etc/mdadm/mdadm.conf` фиксирует массив, чтобы initramfs собрал его при загрузке; без этого корневой RAID может не подняться. `sync_action=check` проверяет чётность (для RAID1 — сравнивает зеркала), `mismatch_cnt` показывает число несовпадающих блоков; `repair` исправляет. Мониторинг: `mdadm --monitor --mail=root@example.com --delay=300 /dev/md0` или `mdadm --monitor --scan --daemonise`; в systemd — `mdmonitor.service`, но доставка почты должна быть настроена отдельно. `smartctl -a /dev/sdb` (`smartmontools`) показывает SMART-атрибуты и прогноз отказа диска; RAID не замечает «тихие» ошибки без scrub и SMART-мониторинга.

### RAID в облаках, аппаратный RAID и альтернативы

- **Hardware RAID** (PERC, MegaRAID, LSI) — контроллер с собственным кешем и Battery/Flash Backup Unit; ОС видит один виртуальный диск (`/dev/sda`), а не отдельные члены. Плюсы: аппаратная чётность, кеш, управление; минусы: зависимость от прошивки/драйвера, сложнее восстановление без контроллера, кеш без защиты питания опасен.
- **Firmware/fake RAID** (Intel RST, onboard RAID) — контроллер с минимальной логикой, требующий драйвера ОС; обычно не рекомендуется для Linux-серверов, если нет веской причины.
- **Software RAID (`mdadm`)** — переносим между машинами, прозрачен, не зависит от контроллера, но использует CPU и требует настройки загрузки/мониторинга.
- **LVM RAID** — RAID средствами LVM (см. раздел LVM); удобно сочетать с LV и снапшотами, но требует осторожности с загрузкой и мониторингом.
- **ZFS RAIDZ / Btrfs RAID** — файловая система сама управляет избыточностью, checksum, scrub, self-healing (ZFS); нельзя смешивать с аппаратным RAID поверх той же избыточности без понимания последствий. Btrfs RAID1/10 зрелые, RAID5/6 требуют осторожности.
- **Облака.** Облачные диски (EBS, Persistent Disk, Managed Disk) уже реплицируются провайдером; RAID0 из нескольких дисков используют для повышения IOPS/пропускной способности (например, 4×gp3), RAID1 — для защиты от отказа отдельного облачного диска, но нужно учитывать зоны доступности и стоимость. Снапшоты облака — не замена бэкапам в другом аккаунте/регионе.

Типичные ошибки RAID: считать RAID5 с большими HDD надёжной заменой бэкапу; не мониторить деградацию (`[U_]` можно не заметить месяцами); использовать `mdadm` без записи конфигурации в initramfs; покупать диски одной партии и ставить их одновременно (риск серийного отказа); забывать про UPS и write hole; путать ёмкость массива с ёмкостью одного диска; делать `mkfs` на члене массива вместо `/dev/mdX`.

---

## 5. Монтирование и `/etc/fstab`

### Как устроено монтирование

В Linux нет дисков `C:` и `D:`: файловые системы подключаются к дереву каталогов в точку монтирования (`mount point`). Точка монтирования — это обычный существующий каталог, содержимое которого на время монтирования скрывается содержимым подключённой ФС. Обратите внимание: каталог должен быть пустым (иначе файлы там станут недоступны до размонтирования), а ФС не должна монтироваться в два места без необходимости.

Процесс монтирования: `mount` разбирает аргументы, определяет источник, тип ФС (`-t`) и опции (`-o`), передаёт их `mount(2)`; для сетевых/FUSE-типов вызывается помощник (`/sbin/mount.nfs`, `/sbin/mount.cifs`, `fusermount3`/`sshfs`). Ядро загружает модуль ФС и регистрирует точку в VFS. После этого пути внутри каталога ведут на файловую систему.

```bash
mkdir -p /mnt/data
sudo mount /dev/vdb1 /mnt/data
findmnt /mnt/data
findmnt -T /mnt/data
lsblk /dev/vdb1
df -hT /mnt/data
sudo umount /mnt/data
```

Пример вывода `findmnt` и `umount`:

```text
$ findmnt /mnt/data
TARGET    SOURCE    FSTYPE OPTIONS
/mnt/data /dev/vdb1 ext4   rw,relatime
$ lsblk /dev/vdb1
NAME MAJ:MIN RM SIZE RO TYPE MOUNTPOINTS
vdb1   8:17   0 100G  0 part /mnt/data
$ sudo umount /mnt/data
$ findmnt /mnt/data || echo "не смонтировано"
не смонтировано
```

**Как читать вывод.** `findmnt` показывает **дерево** смонтированных ФС: `TARGET` — точка монтирования, `SOURCE` — устройство/источник, `FSTYPE` — тип, `OPTIONS` — эффективные опции (после применения `defaults`/`nofail` и т.п.). `findmnt -T /mnt/data` ищет ФС, содержащую указанный путь (полезно, когда путь глубже точки монтирования). `lsblk` теперь показывает `/mnt/data` в `MOUNTPOINTS` для `vdb1`. `umount` отмонтировал ФС; `findmnt` вернул ненулевой код и ничего не вывел. Если `umount` пишет `target is busy`, значит внутри точки монтирования есть открытые файлы или текущий каталог процесса: проверьте `lsof +f -- /mnt/data` или `fuser -vm /mnt/data`, закройте процессы (или временно используйте `umount -l`, но помните о рисках/FUSE-особенностях).

### Опции монтирования

Основные опции, которые встречаются в `/etc/fstab` и `mount -o`:

| Опция | Значение |
| --- | --- |
| `defaults` | `rw,suid,dev,exec,auto,nouser,async` (набор по умолчанию) |
| `ro` / `rw` | Только чтение / чтение-запись |
| `noatime` / `relatime` | Не обновлять atime при каждом чтении (меньше записей); `relatime` — обновлять редко (по умолчанию во многих системах) |
| `nosuid`, `nodev`, `noexec` | Запретить SUID-бит, устройства и исполнение файлов — полезно для съёмных носителей, `/tmp`, `/home` на серверах |
| `noauto` | Не монтировать автоматически при `mount -a`/загрузке (монтировать вручную) |
| `user` / `users` | Разрешить монтировать обычному пользователю (с ограничениями: `nosuid,nodev,noexec`; `users` разрешает `umount` другим пользователям) |
| `nofail` | Не считать ошибку монтирования (отсутствие устройства) фатальной при загрузке — важно для внешних дисков |
| `x-systemd.automount` | systemd монтирует ФС при первом обращении (для сетевых/редко используемых хранилищ) |
| `x-systemd.device-timeout=10s` | Тайм-аут ожидания устройства при загрузке |
| `noatime,compress=zstd` | Пример для Btrfs: не писать atime и сжимать блоки |
| `_netdev` | Сетевой ресурс: монтировать после поднятия сети, при shutdown размонтировать до остановки сети |
| `soft` / `hard` (NFS) | Поведение при недоступности сервера: `soft` возвращает ошибку через тайм-аут, `hard` повторяет бесконечно (по умолчанию; риск зависания процессов) |
| `timeo=300,retrans=3` (NFS) | Тайм-аут в десятых долях секунды, число повторов |
| `vers=4.2`, `nfsvers=4.2` (NFS) | Версия протокола NFS |
| `_netdev,uid=1000,gid=1000,file_mode=...,dir_mode=...` (CIFS) | Опции SMB/CIFS; UID/GID/права для файлов |
| `credentials=/etc/smbcredentials` (CIFS) | Файл с логином/паролем/доменом (права `600`, владелец root), чтобы не светить пароль в `fstab`/командной строке |
| `nofail,_netdev` | Почти обязательная комбинация для сетевых/FUSE-монтирований, чтобы загрузка не зависла при недоступном сервере |

### `/etc/fstab`: поля и примеры

`/etc/fstab` — статическая таблица файловых систем, которые система может монтировать (`man 5 fstab`). Каждая строка состоит из **шести полей**:

```text
<device>  <mountpoint>  <fstype>  <options>  <dump>  <pass>
```

- **device** — устройство/источник: `UUID=...`, `LABEL=...`, `PARTUUID=...`, `/dev/vdb1`, `/dev/mapper/vg-lv`, `server:/export`, `//server/share`, `tmpfs`, `proc` и т.д.
- **mountpoint** — существующий каталог (или `none`/`swap` для swap).
- **fstype** — `ext4`, `xfs`, `btrfs`, `vfat`, `ntfs3`, `nfs`, `nfs4`, `cifs`, `tmpfs`, `swap`, `auto` и т.д.
- **options** — список через запятую; `defaults` — базовый набор.
- **dump** — использовался утилитой `dump` для резервного копирования; сейчас почти всегда `0`.
- **pass** — порядок проверки `fsck` при загрузке: `1` для корня, `2` для остальных локальных ФС, `0` для swap/сетевых/временных.

Типичный `/etc/fstab` сервера Debian/Ubuntu с LVM и отдельным разделом данных:

```text
# <file system>                        <mount point>  <type>  <options>                       <dump> <pass>
UUID=6a7b8c9d-1234-4e5f-9a0b-112233445566 /             ext4    errors=remount-ro               0      1
UUID=ABCD-1234                         /boot/efi      vfat    umask=0077                      0      1
UUID=11223344-5566-7788-99aa-bbccddeeff /srv/data     ext4    defaults,noatime                0      2
/dev/mapper/vgdata-lvlog               /var/log       ext4    defaults,noatime                0      2
/swapfile                              none           swap    sw                              0      0
tmpfs                                  /tmp           tmpfs   defaults,noexec,nosuid,size=2G   0      0
```

**Как читать вывод.** Первая строка монтирует корень ext4 по UUID; `errors=remount-ro` переводит корень в read-only при критической ошибке ФС, `pass=1` — проверять первой. `vfat` на `/boot/efi` с `umask=0077` делает файлы доступны только root — EFI-раздел не должен быть доступен всем. `/srv/data` — локальный диск по UUID с `noatime`. `/dev/mapper/vgdata-lvlog` — логический том LVM на `/var/log`; здесь имя LV стабильно, потому что VG/LV заданы администратором (UUID тоже можно использовать). `/swapfile` — файл подкачки (создаётся `fallocate`/`dd` + `mkswap` + `swapon`, и `chmod 600`), `pass=0` — fsck не проверяет swap. `tmpfs` на `/tmp` — в памяти с ограничением 2 GiB, `noexec,nosuid` уменьшают риск запуска вредоносных файлов из `/tmp`. Для корня и `/boot/efi` обычно используют UUID из `blkid`/`lsblk -f`; проверяйте, что UUID не изменился при клонировании ВМ.

Сетевые монтирования в `fstab`:

```text
# NFSv4
192.0.2.10:/export/project  /mnt/project  nfs4  _netdev,vers=4.2,hard,timeo=600,retrans=2,noatime  0  0
# SMB/CIFS (учётные данные в отдельном файле)
//192.0.2.20/share          /mnt/share    cifs  credentials=/etc/smbcredentials,uid=1000,gid=1000,iocharset=utf8,nofail,_netdev  0  0
# sshfs через FUSE (официальный пример сводится к вызову sshfs; в fstab требуется fuse + опции)
user@192.0.2.30:/srv/data   /mnt/sshfs    fuse.sshfs  _netdev,noauto,user,IdentityFile=/home/lab/.ssh/id_ed25519,StrictHostKeyChecking=yes,reconnect,ServerAliveInterval=15,uid=1000,gid=1000  0  0
```

**Как читать вывод.** Для NFS `_netdev` означает «монтировать после сети», `hard` — повторять запросы при недоступности сервера (данные не теряются, но процесс может «зависнуть»; для неважных данных иногда используют `soft` с `timeo`), `timeo=600` — 60 секунд, `retrans=2` — 2 повтора; `vers=4.2` фиксирует версию. Для CIFS `credentials=/etc/smbcredentials` — файл вида `username=...,password=...,domain=...` с правами `600`; `uid/gid` задают владельца файлов (SMB не хранит POSIX-владельцев). Для `fuse.sshfs` в `/etc/fstab` нужен пакет `fuse3` и разрешение `user_allow_other` в `/etc/fuse.conf`, если используется `allow_other`; `IdentityFile` и `StrictHostKeyChecking=yes` безопаснее пароля и отключения проверки ключа; `reconnect`/`ServerAliveInterval` помогают пережить разрывы, но не гарантируют отсутствие ошибок ввода-вывода.

### Проверка и безопасное изменение `fstab`

```bash
sudo cp -a /etc/fstab /etc/fstab.bak
sudo findmnt --verify --verbose --tab-file /etc/fstab
sudo mount -a --fake --verbose
sudo systemctl daemon-reload
```

Пример `findmnt --verify` (фрагмент; коды и предупреждения зависят от системы):

```text
$ sudo findmnt --verify --tab-file /etc/fstab
0 parse errors, 0 errors, 1 warning
/tmp
   [W] tmpfs does not contain a source
```

**Как читать вывод.** `findmnt --verify` разбирает `fstab`, проверяет синтаксис, существование точек монтирования и предупреждает о странностях (например, отсутствии источника у `tmpfs` — это предупреждение, не всегда ошибка). `parse errors` — синтаксические ошибки (неверное число полей, кавычки, недопустимые опции) — их быть не должно; `errors` — серьёзные проблемы (несуществующая точка монтирования, дубликат). `mount -a --fake` показывает, что было бы смонтировано, без реального монтирования. После правки `fstab` **всегда** проверяйте `findmnt --verify` и тестируйте `mount <точка>`/`mount -a`; ошибка в `fstab` для корня или `/usr` может сделать систему незагружаемой. Восстановление: загрузка в rescue/initramfs или live-CD, монтирование корня, правка `/etc/fstab` (или загрузка с `systemd.unit=emergency.target`/`rescue.target` и `mount -o remount,rw /`). Имейте резервную копию `fstab` вне системы (в конфигурационном менеджере/репозитории).

### Автоматизация и systemd

Современные дистрибутивы генерируют из `fstab` unit-файлы `*.mount` и `*.automount` (systemd-fstab-generator). `nofail` превращается в `nofail`-поведение (ошибка не блокирует boot), `x-systemd.automount` — в automount unit. Для сетевых ФС и FUSE используйте `_netdev` и `x-systemd.automount`, чтобы загрузка не ждала недоступный сервер. Для автоматического монтирования по требованию (autofs) есть `autofs` и systemd automount; для временных каталогов — `tmpfs`; для пользовательских сессий — `systemd-homed`/`udisks2`.

Команды мониторинга и обслуживания:

- `lsblk -f` — ФС, UUID, LABEL, точки монтирования;
- `findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS` — все ФС;
- `df -hT`, `df -i` — место и inode;
- `du -xh --max-depth=1 /srv/data | sort -h` — где занято место;
- `lsof +f -- /mnt/data` / `fuser -vm /mnt/data` — кто держит точку монтирования;
- `mount -o remount,ro /` — перемонтировать корень в read-only (аварийно);
- `sync` — сбросить грязные страницы на диск перед отключением/снимком.

---

## 6. Сетевые хранилища и облака

### NFS

**NFS** (Network File System) — сетевой протокол ФС для Unix/Linux (чаще NFSv4.x), где сервер экспортирует каталог, а клиент монтирует его как локальный. Достоинства: прозрачный доступ, POSIX-права (зависит от idmapping/root_squash), хорошая производительность в LAN; недостатки: зависимость от сети/сервера, сложности с блокировками (NLM/NFSv4 locking), idmap между разными UID/GID, безопасность (Kerberos/NFSv4.1+). Сервер: `nfs-kernel-server`, `/etc/exports` (`/srv/data 192.0.2.0/24(rw,sync,no_subtree_check,root_squash)`), `exportfs -ra`. Клиент: `nfs-common`, `mount -t nfs4 server:/export /mnt`. Для автономности и производительности клиент кеширует атрибуты/данные (`actimeo`, `rsize`/`wsize`); для строгой согласованности кеш уменьшают. `soft` может приводить к повреждению данных/ошибкам приложений, `hard` — к зависанию при недоступности сервера; выбор зависит от сценария.

### SMB/CIFS

**SMB/CIFS** — протокол файлового доступа Windows/Samba (SMB1 устарел и опасен; используйте SMB2/3). Клиент Linux: `cifs-utils`, `mount.cifs` (`mount -t cifs //server/share /mnt -o username=...,credentials=...`). Сервер: Samba (`smbd`), Windows File Server, NAS. Особенности: права NTFS ACL/SID, а не POSIX UID/GID, поэтому на клиенте задают `uid/gid/forceuid/forcegid/file_mode/dir_mode`, `nounix`, `mapposix`; блокировки и кеширование (`cache=strict`, `actimeo`), `mfsymlinks` для символических ссылок. Для безопасности используйте `credentials`-файл `600`, `vers=3.0`/`3.1.1`, `seal` (шифрование SMB3) где возможно, и не включайте SMB1.

### SSHFS, FUSE-клиенты и прочие сетевые ФС

- **sshfs** — FUSE-ФС поверх SFTP/SSH: не требует сервера NFS/SMB, работает через обычный SSH-доступ и шифрование; удобна для администрирования и переноса файлов, но медленнее NFS/SMB, чувствительна к разрывам (`reconnect`, `ServerAliveInterval`), плохо подходит для БД и интенсивной случайной записи.
- **rclone mount** — FUSE-клиент для облаков (S3, Google Drive, OneDrive, WebDAV, SFTP и 70+ провайдеров) с VFS-кешем (`--vfs-cache-mode off|minimal|writes|full`); удобен для бэкапов/доступа к объектным хранилищам как к файлам, но не является POSIX-ФС без оговорок (нет жёстких блокировок, rename может быть дорогим, кеш нужно мониторить).
- **s3fs/aws mountpoint** — монтирование S3-бакета как каталога (через FUSE); объектное хранилище не POSIX, поэтому операции rename/append/блокировки эмулируются и могут быть медленными/неатомарными.
- **Ceph/GlusterFS** — распределённые ФС/хранилища для кластеров (Ceph RBD/CephFS, GlusterFS); дают репликацию, self-healing, масштабирование; сложнее в эксплуатации и требуют выделенных сетей/мониторинга.
- **iSCSI** — блочное сетевое хранилище (LUN как блочное устройство), а не файловая система; поверх LUN создают LVM/ФС/кластерную ФС, нужна изоляция сети и multipath.
- **NBD/9p/virtiofs** — блочные/ФС-решения для виртуализации (9p/virtiofs — общий каталог между хостом и ВМ; не для критичных данных без понимания производительности).
- **Samba/NFS в контейнерах** — проброс портов/volume; учитывайте `nosuid,nodev,noexec` и права.

### Объектные хранилища и облака

**Объектное хранилище** (S3, Google Cloud Storage, Azure Blob, Ceph RADOS, MinIO) хранит объекты (ключ → байты + метаданные) через HTTP API, а не иерархическую ФС. Свойства: высокая масштабируемость, durability через репликацию/erasure coding, версионирование, lifecycle-политики, но нет нативного `rename`, блокировок и POSIX-семантики; стоимость операций и трафика, eventual consistency у некоторых режимов. Для работы с ним используют SDK/CLI (`aws s3`, `mc`, `rclone`), а для POSIX-доступа — FUSE-обёртки (`s3fs`, `rclone mount`) с ограничениями.

Облачные диски (EBS, Persistent Disk, Managed Disk, NVMe) — блочные устройства, подключённые к ВМ по сети; провайдер обеспечивает репликацию, снапшоты, шифрование, но за файловую систему, LVM/RAID, резервные копии и мониторинг отвечает пользователь. Сетевые ФС облаков (EFS, Filestore, Azure Files) — NFS/SMB по managed-сервису; стоит учитывать стоимость/задержки и лимиты IOPS. Правила: шифрование при передаче и хранении, принцип минимальных прав (IAM/security groups), отдельные сети/подсети для хранилищ, бэкапы в другом регионе/аккаунте (правило 3-2-1), тестирование восстановления, мониторинг места/производительности/ошибок.

---

## 7. Диагностика и поиск проблем (Troubleshooting)

### Систематический подход

При проблеме с хранилищем важно идти от симптома к причине и **не делать разрушительных действий** (`mkfs`, `wipefs`, `fsck` без понимания, `vgreduce --removemissing --force`) до снятия диагностики. Алгоритм:

1. **Что именно сломалось?** Нет места? Ошибка ввода-вывода? Не монтируется? Медленно? Данные пропали?
2. **Собрать факты:** `dmesg -T`, `journalctl -b -p err`, `lsblk -f`, `findmnt`, `df -hT`, `df -i`, `mount`, `cat /proc/mounts`, `cat /proc/mdstat`, `pvs/vgs/lvs`, `smartctl`, `iostat`.
3. **Проверить слой:** физика/кабель/контроллер → разделы → LVM/RAID → ФС → монтирование/fstab → сеть (NFS/SMB/FUSE) → приложение.
4. **Сделать резервную копию метаданных/образа** (если данные важны и есть риск), затем исправлять.
5. **Проверить после исправления:** `fsck`/`xfs_repair`/`btrfs check`, `mount`, `df`, тест записи/чтения, перезагрузка (если менялась загрузка).

### Ключевые команды диагностики

```bash
lsblk -f
lsblk -o NAME,SIZE,FSTYPE,UUID,MOUNTPOINTS
findmnt
df -hT
df -i
sudo blkid
sudo smartctl -H /dev/sdb
sudo smartctl -a /dev/sdb | head -n 30
dmesg -T | tail -n 50
journalctl -b -p err --no-pager | tail -n 50
sudo fuser -vm /mnt/data
sudo lsof +f -- /mnt/data
cat /proc/mdstat
sudo mdadm --detail /dev/md0
sudo pvs; sudo vgs; sudo lvs -a -o +devices
sudo dmsetup ls --tree
```

Пример `dmesg` при ошибке ext4 и `df -h` при заполнении:

```text
$ df -hT / /srv/data
Filesystem                 Type  Size  Used Avail Use% Mounted on
/dev/mapper/vg-root        ext4   20G   20G     0 100% /
/dev/mapper/vgdata-lvdata  ext4  500G  480G   20G  96% /srv/data
$ dmesg -T | tail -n 3
[Mon Dec 19 12:00:00 2026] EXT4-fs warning (device dm-0): ext4_dx_add_entry: Directory index full!
[Mon Dec 19 12:00:05 2026] EXT4-fs (dm-0): Remounting filesystem read-only
```

**Как читать вывод.** `df -hT` показывает `Use% 100%` на корне — свободного места нет; на `/srv/data` 96% — близко к порогу, нужно расширение/очистка. `Avail` может быть меньше ожидаемого из-за зарезервированных блоков (`-m`/`tune2fs -m`) и прав root. Сообщения `dmesg` с `EXT4-fs warning`/`Remounting filesystem read-only` означают, что ядро обнаружило ошибку ФС и перевело её в read-only, чтобы предотвратить дальнейшую порчу; но `dmesg` мог потерять ранние сообщения (кольцевой буфер) — смотрите `journalctl -k -b`. `Directory index full!` указывает на исчерпание места в индексных блоках каталога (много файлов в одном каталоге) или нехватку места — проверьте `df -i`, число файлов в каталоге, размер inode/блоков. `Remounting filesystem read-only` часто сопровождается `I/O error`, `buffer I/O error`, `SMART`-ошибками — проверьте `smartctl`, кабели, RAID, `dmesg` целиком.

### Типичные проблемы и что проверять

| Симптом | Возможные причины | Что делать/проверить |
| --- | --- | --- |
| `No space left on device`, но `df -h` показывает свободное место | Закончились **inode**; зарезервированные блоки; удалённые, но открытые файлы; квота; переполнен thin-пул/снапшот | `df -i`, `lsof +L1`, `du -x`, `vgs`/`lvs` (Data%), `quota` |
| `df` показывает 100%, хотя файлы удалены | Процесс держит удалённый файл открытым | `lsof +L1`, перезапустить процесс/обрезать файл через `/proc/<pid>/fd/<N>` |
| `mount: wrong fs type, bad option, bad superblock` | Неверный `-t`, повреждён суперблок, ФС не той архитектуры/размера, отсутствует модуль/помощник | `blkid`, `file -s /dev/...`, `dmesg`, `fsck -n`, `modprobe`, проверить опции |
| `target is busy` при `umount` | Открытые файлы/каталог внутри ФС у процесса | `lsof +f -- /mnt`, `fuser -vm /mnt`, `cd` выйти из каталога, остановить сервис |
| `Permission denied` при монтировании | Нет root/`CAP_SYS_ADMIN`, нужны `user`/`users` или FUSE-опции, `nosuid`/`nodev` | `sudo mount ...`, проверить `/etc/fstab`, права на точку монтирования, `fusermount3` |
| `read-only filesystem` после сбоя | Ошибка ФС/I/O, ядро перевело в ro | `dmesg`, `smartctl`, `fsck` после umount/бэкапа, проверить кабель/RAID |
| Загрузка зависает на монтировании | Сетевой/FUSE ресурс недоступен, нет `nofail`/`_netdev`/тайм-аута | `nofail,_netdev,x-systemd.device-timeout=...`, rescue-режим, проверить сервер/сеть |
| `LVM` не видит PV | Обрезанный диск/раздел, повреждён superblock, devices file, фильтр, метаданные на другом диске | `pvs -a`, `pvck`, `pvscan`, `dmsetup`, `vgcfgrestore`, не запускать `vgreduce --removemissing` без анализа |
| RAID degraded (`[U_]`) | Отказ диска/кабеля/контроллера | `mdadm --detail`, `smartctl`, заменить диск, `--add`, следить за rebuild, бэкап |
| NFS/SMB/FUSE «завис» | Сервер/сеть недоступны, `hard`-монтирование, разрыв SSH | `mount | grep nfs`, `nfsstat`, `showmount`, `ping`, `ss`, `ssh -v`, `dmesg`, опции `soft`/`reconnect`, `x-systemd.automount` |
| Медленная запись/чтение | Переполнен кеш/пул, RAID rebuild/scrub, тонкий пул, сеть, FUSE с кешем/без кеша | `iostat -xz 1`, `iostat -d -m`, `nfsstat -c`, `vmstat`, `lvs`, `btrfs filesystem df`, логи |
| Повреждение после выключения | Нет flush/кеш контроллера без BBU, RAID write hole, резкое отключение | UPS, журнал, `fsck`, COW/RAID10, резервные копии |

**Как читать таблицу.** Это карта «симптом → инструменты → безопасное действие». В реальной диагностике сначала смотрят логи ядра и состояние слоёв (`lsblk`, `findmnt`, `df`, `dmesg`), затем проверяют сеть/сервер для сетевых ФС, затем — SMART/RAID/LVM. При ошибках ФС не запускайте `fsck` на смонтированной ФС без необходимости: для ext4 безопаснее `e2fsck -n` (read-only), а исправление — после `umount` и **резервной копии**; для XFS — `xfs_repair` на размонтированной ФС (журнал можно попытаться восстановить), для Btrfs — `btrfs check --readonly` и `btrfs scrub`. `e2fsck -y`/`xfs_repair -L` могут усугубить проблему при повреждённом оборудовании — сначала SMART и образ диска (`ddrescue`).

---

## 8. FUSE: файловые системы в пространстве пользователя

### Как работает FUSE

**FUSE** (Filesystem in Userspace) позволяет реализовать файловую систему как обычный процесс пользователя, а не модуль ядра. Ядро предоставляет модуль `fuse` и устройство `/dev/fuse`; пользовательская программа (демон FUSE) монтирует ФС через `fusermount3`/`libfuse`, получает запросы VFS (open, read, write, getattr, readdir, create, rename, ...) через `/dev/fuse` и отвечает на них. Преимущества: не нужно писать код ядра, можно обернуть любой источник данных (SSH, S3, шифрованный каталог, базу данных, синтезированные файлы), легче отлаживать и обновлять; недостатки: накладные расходы на переключение контекста и копирование данных, сложнее обеспечить полноценную POSIX-семантику (блокировки, mmap, атомарность rename, fsync), производительность зависит от реализации и кешей.

Схема:

```text
приложение → VFS → ядро (fuse.ko) → /dev/fuse → процесс FUSE (sshfs, gocryptfs, rclone, ...)
                                               ↑ ответы
                                        источник данных: SSH, облако, каталог, БД
```

Основные команды и проверки:

```bash
ls -l /dev/fuse
command -v fusermount3 fusermount
mount | grep fuse
findmnt -t fuse,fuse.sshfs,fuse.gocryptfs
fusermount3 -V
```

Пример вывода:

```text
$ ls -l /dev/fuse
crw-rw-rw- 1 root root 10, 229 Dec 19 12:00 /dev/fuse
$ command -v fusermount3
/usr/bin/fusermount3
$ findmnt -t fuse
TARGET       SOURCE                 FSTYPE         OPTIONS
/home/lab/vault
             /home/lab/vault.crypt  fuse.gocryptfs rw,nosuid,nodev,relatime,user_id=1000,group_id=1000
```

**Как читать вывод.** `/dev/fuse` — символьное устройство (тип `c`, major 10, minor 229), через которое ядро общается с FUSE-демоном; пользователь, монтирующий ФС, должен иметь к нему доступ (в контейнерах устройство нужно пробрасывать `--device /dev/fuse` и давать `CAP_SYS_ADMIN`/AppArmor-разрешение). `fusermount3` — утилита, которая выполняет привилегированную часть монтирования/размонтирования (`fusermount3 -u /mnt`), проверяет права и опции; `fusermount` — старая версия для FUSE2. `findmnt -t fuse` показывает ФС типов `fuse.*`: в примере `fuse.gocryptfs` смонтирована на `/home/lab/vault` из зашифрованного каталога `/home/lab/vault.crypt`; опции `user_id=1000,group_id=1000` — владельцы, `nosuid,nodev` — стандартные ограничения для пользовательских монтирований. В `mount | grep fuse` вы увидите аналогичную строку. В Docker без `--device /dev/fuse` и прав монтирование завершится ошибкой (`fuse: device not found` или `Operation not permitted`), даже если бинарник установлен.

Размонтирование FUSE-ФС:

```bash
fusermount3 -u /mnt/sshfs        # или жирный umount /mnt/sshfs
# если точка занята:
fusermount3 -uz /mnt/sshfs       # lazy unmount
```

**Как читать вывод.** `fusermount3 -u` — штатное размонтирование FUSE (аналог `umount`); `-z` — lazy unmount (отсоединяет дерево, когда процессы закроют файлы). Если демон FUSE завис или умер, `ls /mnt` может вернуть `Transport endpoint is not connected`: это не ошибка ядра, а отсутствие ответа FUSE-процесса; помогает `fusermount3 -uz /mnt` (или перезапуск демона/восстановление после `kill -9`). Для проверки, какой процесс обслуживает ФС, используйте `ps`/`pgrep` и `lsof | grep fuse`/`findmnt`; в `/proc/<pid>` видно открытые `/dev/fuse`.

### `sshfs`

`sshfs` монтирует удалённый каталог через SSH/SFTP, используя обычную аутентификацию SSH. Пример:

```bash
mkdir -p ~/mnt/remote
sshfs lab@127.0.0.1:/tmp/remote ~/mnt/remote \
  -o reconnect,ServerAliveInterval=15,ServerAliveCountMax=3,uid=$(id -u),gid=$(id -g)
ls -l ~/mnt/remote
fusermount3 -u ~/mnt/remote
```

Пример вывода:

```text
$ sshfs lab@127.0.0.1:/tmp/remote ~/mnt/remote -o reconnect
$ findmnt ~/mnt/remote
TARGET            SOURCE                              FSTYPE      OPTIONS
/home/lab/mnt/remote
                  lab@127.0.0.1:/tmp/remote           fuse.sshfs  rw,nosuid,nodev,relatime,user_id=1000,group_id=1000
$ ls -l ~/mnt/remote
total 4
-rw-rw-r-- 1 lab lab 29 Dec 19 12:00 report.txt
$ fusermount3 -u ~/mnt/remote
```

**Как читать вывод.** `findmnt` показывает тип `fuse.sshfs` и источник `lab@127.0.0.1:/tmp/remote`. `uid/gid` задают владельца файлов на стороне клиента; без них владелец может определяться по удалённым UID/GID (и не совпадать с локальными). `reconnect` повторяет подключение при разрыве SSH, `ServerAliveInterval`/`ServerAliveCountMax` обнаруживают мёртвое соединение. `ls -l` показывает содержимое удалённого каталога как локального. После `fusermount3 -u` ФС отмонтирована. sshfs требует SSH-доступа (ключ или пароль; для неинтерактивного запуска — ключ с `BatchMode=yes`, `IdentityFile`, `StrictHostKeyChecking=yes` и запись в `known_hosts`). В `fstab` sshfs описывается как `fuse.sshfs` с опциями; для `allow_other` нужен `user_allow_other` в `/etc/fuse.conf` и права root при монтировании из fstab. sshfs не стоит использовать для баз данных и активной конкурентной записи: SFTP-семантика и задержки сети делают операции медленными, а блокировки/fsync ограничены.

### `gocryptfs` и шифрование в FUSE

`gocryptfs` — шифрованная ФС на FUSE: в зашифрованном каталоге (`CIPHERDIR`) хранятся зашифрованные файлы и метаданные, а при монтировании в точке (`MOUNTPOINT`) виден расшифрованный каталог. Это удобно для шифрования данных в облаке/на съёмных дисках без шифрования всей ФС (в отличие от LUKS/dm-crypt, который шифрует блочное устройство).

```bash
mkdir -p cipher plain
gocryptfs -init cipher            # спросит пароль и создаст gocryptfs.conf
gocryptfs cipher plain            # смонтирует расшифрованную ФС (спросит пароль)
echo "секрет" > plain/secret.txt
ls -l plain cipher                # в cipher — зашифрованные имена/файлы
fusermount3 -u plain
gocryptfs cipher plain -passfile /path/to/passfile  # неинтерактивно (права 600!)
```

Пример вывода (по официальной документации gocryptfs):

```text
$ mkdir cipher plain
$ gocryptfs -init cipher
Choose a password for protecting your files.
Password:
Repeat:
...
Your master key is: ...
...
$ gocryptfs cipher plain
Password:
$ echo "секрет" > plain/secret.txt
$ ls -l plain cipher
plain:
total 4
-rw-r--r-- 1 lab lab 14 Dec 19 12:00 secret.txt
cipher:
total 8
drwx------ 2 lab lab 4096 Dec 19 12:00 .
-rw-r--r-- 1 lab lab 512 Dec 19 12:00 gocryptfs.conf
drwx------ 2 lab lab 4096 Dec 19 12:00 gocryptfs.diriv
-rw-r--r-- 1 lab lab 512 Dec 19 12:00 1a2b3c...  # зашифрованное имя
$ fusermount3 -u plain
```

**Как читать вывод.** `gocryptfs -init cipher` создал в `cipher` файл конфигурации `gocryptfs.conf` (соль, параметры шифрования, зашифрованный мастер-ключ), `gocryptfs.diriv` и метаданные. Пароль вводится интерактивно; мастер-ключ нужно сохранить в надёжном месте (его печатает `-init`; без пароля и без мастер-ключа данные не восстановить). При монтировании `gocryptfs cipher plain` запускает FUSE-демон и в `plain` виден расшифрованный `secret.txt`; в `cipher` лежат зашифрованные файлы с именами из случайных символов и зашифрованным содержимым. Размонтирование `fusermount3 -u plain` останавливает процесс и закрывает доступ. Для неинтерактивного монтирования используют `-passfile` с файлом пароля, доступным только владельцу (`chmod 600`), или `-stdinpass`/`-extpass`; в `/etc/fstab` gocryptfs можно указать как `fuse.gocryptfs` с `noauto,user` (но хранить пароль в fstab небезопасно; лучше systemd-сервис с `LoadCredential=`/secret store). `gocryptfs` не скрывает размеры файлов и структуру каталогов полностью (имена файлов зашифрованы, но размеры/число файлов видны), не защищает от вредоносного ПО с доступом к смонтированной ФС; для полного шифрования диска с аутентификацией при загрузке используют LUKS/dm-crypt (`cryptsetup luksFormat`, `cryptsetup open`, `cryptsetup close`), который работает с блочным устройством и также может сочетаться с LVM.

### `rclone mount` и облачные FUSE-ФС

`rclone` умеет подключать облачные хранилища как FUSE-ФС:

```bash
rclone config                       # настроить remote, например mycloud (S3/Drive/WebDAV/SFTP)
mkdir -p ~/mnt/cloud
rclone mount mycloud:bucket ~/mnt/cloud \
  --vfs-cache-mode full \
  --vfs-cache-max-size 5G \
  --vfs-cache-max-age 24h \
  --dir-cache-time 10m \
  --log-file ~/rclone-mount.log --log-level INFO
findmnt ~/mnt/cloud
fusermount3 -u ~/mnt/cloud
```

Пример вывода (типичная строка `findmnt`; имена/опции зависят от remote и версии):

```text
$ findmnt ~/mnt/cloud
TARGET            SOURCE      FSTYPE     OPTIONS
/home/lab/mnt/cloud
                  mycloud:bucket
                              fuse.rclone rw,nosuid,nodev,relatime,user_id=1000,group_id=1000
$ ls ~/mnt/cloud
file1.bin  reports/  backup.tar.zst
```

**Как читать вывод.** Источник `mycloud:bucket` — remote `mycloud` и бакет/путь `bucket`; тип `fuse.rclone`. Опции VFS: `--vfs-cache-mode off` (по умолчанию) почти не кеширует и подходит только для последовательного чтения; `minimal` кеширует часть операций; `writes` кеширует файлы, открытые на запись (нужно для приложений, которые перезаписывают/переименовывают файлы); `full` кеширует чтение и запись целиком (лучшая совместимость, но нужен локальный диск под кеш и контроль `--vfs-cache-max-size`). `--dir-cache-time` управляет свежестью списка каталогов, `--vfs-cache-max-age` — временем жизни кеша. Для больших файлов и последовательного чтения полезны `--vfs-read-chunk-size`, `--buffer-size`, `--transfers`/`--checkers` (для копирования). Важно: объектное хранилище не даёт настоящих POSIX-блокировок и дешёвого rename; базы данных и активная запись на rclone mount обычно не рекомендуются (или требуют `--vfs-cache-mode full` и тестирования). `fusermount3 -u` размонтирует ФС; при зависании — `fusermount3 -uz`, затем проверить `pgrep -af rclone` и лог `~/rclone-mount.log`. Для серверных сценариев rclone предлагает `rclone serve nfs`/`rclone serve sftp`/`rclone serve webdav` — это не FUSE, а сетевые сервисы, которые могут быть надёжнее для некоторых приложений.

### Специализированные FUSE-системы, комбинации и базы данных

FUSE — не только «удалённый диск». Вот типовые классы и комбинации (пакеты Debian bookworm доступны в репозиториях):

| Инструмент/технология | Что делает | Когда применять / ограничения |
| --- | --- | --- |
| **sshfs** | Удалённый каталог по SFTP/SSH | Администрирование, перенос файлов; не для БД и высокой нагрузки |
| **gocryptfs / EncFS** | Шифрованная ФС поверх каталога | Шифрование данных в облаке/на флешке; EncFS устарел и не рекомендуется для новых систем |
| **cryfs** | Шифрованная ФС с сокрытием структуры каталогов | Аналогично gocryptfs; проверяйте зрелость и восстановление |
| **rclone mount** | Облака (S3, Drive, WebDAV, SFTP, ...) как каталог | Бэкапы, доступ к объектам; кеш и ограничения POSIX |
| **s3fs / goofys** | S3-бакет как ФС | Простое монтирование S3; rename/append/блокировки эмулируются |
| **squashfuse / fuseiso** | Монтирование SquashFS/ISO-образов без root | Просмотр образов, контейнеров; read-only |
| **bindfs** | Bind-mount с изменением прав/владельца | Переназначение UID/GID в контейнерах/для пользователей; не для шифрования |
| **mergerfs** | Объединение нескольких каталогов/дисков в одну точку (union) | Домашние NAS, JBOD-пулы; учитывайте стратегии размещения и отказ диска |
| **davfs2** | WebDAV как ФС | Облачные WebDAV-хранилища; кеш и блокировки ограничены |
| **fuse-overlayfs** | OverlayFS в userspace | Rootless-контейнеры (Podman), где ядро не даёт overlay; медленнее нативного |
| **vfs** | Виртуальные/синтетические ФС (например, `gitfs`, `fuse-sshfs`, `s3ql`) | Специализированные задачи; проверяйте поддержку и безопасность |
| **JuiceFS** | Распределённая POSIX-ФС: метаданные в БД (Redis/PostgreSQL/MySQL/TiKV/SQLite), данные в объектном хранилище/S3, клиент через FUSE | Большие данные, Kubernetes, несколько клиентов; нужны БД-метаданных, объектное хранилище, кеш и мониторинг |
| **CephFS / GlusterFS** | Распределённые кластерные ФС (не обязательно FUSE; CephFS может использовать ядро/FUSE) | Кластеры, высокая доступность; сложная эксплуатация |
| **LizardFS/SeaweedFS/MooseFS** | Распределённые ФС с FUSE-клиентами | Специализированные кластеры; проверяйте поддержку/сообщество |
| **SQLite на FUSE/NFS/SMB** | База данных как файл на сетевой/пользовательской ФС | **Опасно для конкурентной записи:** блокировки `fcntl`/`flock` на NFS/SMB/FUSE могут не работать или работать иначе; возможна порча БД при нескольких процессах/хостах. Для SQLite — локальный диск (или LVM/RAID), для сетевых сценариев — клиент-серверные СУБД (PostgreSQL, MySQL/MariaDB) |
| **Специализированные БД (LMDB, RocksDB, LevelDB, Berkeley DB)** | Встраиваемые БД с файлами и блокировками | Требуют локальной ФС с корректной семантикой `fsync`/блокировок; не размещайте на sshfs/rclone/SMB/NFS без крайней необходимости и тестов |
| **FUSE + LUKS/LVM/RAID** | Комбинации: LUKS на разделе/LV, LVM на LUKS или LUKS на LVM, RAID под LVM | Шифрование всего диска и гибкое управление томами; порядок слоёв зависит от требований (обычно RAID → LUKS → LVM → ФС, либо LVM → LUKS); gocryptfs/rclone — поверх ФС для отдельных каталогов/облаков |
| **FUSE + контейнеры** | Проброс `/dev/fuse` в контейнер, `--cap-add SYS_ADMIN`/`--security-opt apparmor=unconfined` в Docker, rootless Podman с `fuse-overlayfs` | Нужно осознанно давать привилегии; для продакшена — минимально необходимые права и изоляция |
| **FUSE + бэкапы** | restic/borg/rclone копируют с локальной ФС; снапшоты LUKS/LVM/облака | Бэкап с FUSE-монтирования может быть медленным/непоследовательным; лучше копировать с локальной ФС или согласованного снапшота |

**Как читать таблицу.** Колонка «ограничения» важнее названия: FUSE-ФС удобны, но их POSIX-поведение зависит от реализации. Для баз данных и приложений с интенсивной записью/блокировками выбирайте локальную ФС (ext4/XFS) поверх LVM/RAID/LUKS; для обмена файлами и бэкапов — sshfs/rclone/s3fs с кешем и мониторингом; для шифрования отдельных каталогов — gocryptfs; для распределённого файлового хранилища — JuiceFS/CephFS/GlusterFS с выделенными метаданными и объектным хранилищем, но с пониманием эксплуатационных требований. SQLite по сети (NFS/SMB/FUSE) — классический источник повреждений: блокировки могут не соблюдаться разными хостами, а `rename`/`fsync` не гарантируют атомарность; если очень нужно, используйте один клиент, `immutable`/read-only или клиент-серверную СУБД. JuiceFS, в отличие от «просто FUSE-обёртки», разделяет метаданные (БД) и данные (объектное хранилище), поддерживает несколько клиентов и кеши, но требует PostgreSQL/Redis/TiKV/SQLite (в зависимости от масштаба), S3-совместимого хранилища, локального кеша и мониторинга; при потере метаданных данные в объектном хранилище без них не собрать в файлы, поэтому метаданные резервируют отдельно (`juicefs dump`/бэкап БД).

---

## 9. Что запомнить и проверьте себя

Ключевые тезисы модуля:

1. Диск — блочное устройство; таблица разделов (MBR/GPT) описывает разделы, а файловая система создаётся на разделе, LVM-томе, RAID-массиве или шифрованном устройстве.
2. Файловая система — не то же самое, что раздел; `mkfs` создаёт ФС, `fsck`/`xfs_repair`/`btrfs check` проверяют её, inode и свободное место смотрят через `df -h`/`df -i`.
3. LVM (PV → VG → LV) — обязательный стандарт: даёт пулы, расширение/уменьшение, снапшоты, RAID и кеш; метаданные LVM нужно резервировать (`/etc/lvm/backup`, `/etc/lvm/archive`); thin-пулы и снапшоты требуют мониторинга.
4. RAID повышает производительность/отказоустойчивость (RAID0/1/5/6/10 и др.), но не заменяет резервные копии; программный RAID (`mdadm`) нужно мониторить (`/proc/mdstat`, `mdadm --detail`, SMART), а конфигурацию — фиксировать в initramfs/`mdadm.conf`.
5. Монтирование подключает ФС к дереву каталогов; `/etc/fstab` описывает постоянные монтирования (6 полей), проверяется `findmnt --verify`, для сетевых/FUSE важны `_netdev`, `nofail`, тайм-ауты; `umount` требует освободить точку (`lsof`/`fuser`).
6. Сетевые хранилища (NFS, SMB/CIFS, sshfs) и объектные/облачные хранилища имеют разные гарантии; объектные API не POSIX, а FUSE-обёртки (rclone/s3fs) кешируют и эмулируют операции.
7. Диагностика идёт по слоям: `lsblk -f`, `findmnt`, `df -hT`/`df -i`, `dmesg`, `journalctl`, `smartctl`, `lsof`/`fuser`, `mdadm`, `pvs/vgs/lvs`, сетевые утилиты; сначала собирают факты и бэкап метаданных, потом исправляют.
8. FUSE позволяет писать ФС в userspace через `/dev/fuse`; `sshfs`, `gocryptfs`, `rclone mount`, `s3fs`, `bindfs`, `mergerfs`, `fuse-overlayfs`, JuiceFS и др. дают гибкость, но имеют ограничения по производительности и POSIX-семантике; для БД и критичных данных выбирают локальные ФС поверх LVM/RAID/LUKS, а резервные копии и мониторинг обязательны в любом случае.

Вопросы для самопроверки:

1. Чем MBR отличается от GPT и почему в `fstab` используют UUID?
2. Чем раздел отличается от файловой системы и от логического тома LVM?
3. Что такое PV, VG, LV, PE и как расширить LV с ext4/XFS?
4. Почему снапшот LVM не является резервной копией и когда он становится недействительным?
5. Перечислите уровни RAID1/5/6/10, их минимальное число дисков, ёмкость и отказоустойчивость.
6. Как собрать деградировавший RAID1 и что записать в конфигурацию/initramfs?
7. Из каких шести полей состоит строка `/etc/fstab` и зачем нужны `nofail`, `_netdev`, `x-systemd.automount`?
8. Что делать, если `umount` пишет `target is busy`?
9. Почему SQLite опасно размещать на NFS/SMB/FUSE и какую альтернативу выбрать?
10. Как работает FUSE, зачем нужны `/dev/fuse` и `fusermount3` и какие ограничения у FUSE-ФС?
11. Как смонтировать удалённый каталог через `sshfs` и что произойдёт при разрыве SSH?
12. Что хранится в `gocryptfs.conf`/`gocryptfs.diriv` и чем gocryptfs отличается от LUKS?
13. Какие VFS-режимы кеша есть у `rclone mount` и когда нужен `full`?
14. Что такое JuiceFS и почему нужно отдельно резервировать метаданные?
15. Какие команды использовать для диагностики: нет места, `target is busy`, degraded RAID, ошибка ext4 в `dmesg`, недоступный NFS?
