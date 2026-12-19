FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

# build-essential: gcc, g++, make
# python3: интерпретатор Python
# openjdk-17-jdk-headless: javac и java (в том числе запуск одиночных .java файлов)
# strace, lsof, procps, iproute2, netcat-openbsd: диагностика процессов, дескрипторов и сокетов
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash \
        build-essential \
        ca-certificates \
        iproute2 \
        less \
        lsof \
        netcat-openbsd \
        openjdk-17-jdk-headless \
        procps \
        python3 \
        strace \
        sudo \
        vim-tiny \
    && rm -rf /var/lib/apt/lists/*

# Удалённый доступ для редактирования файлов и администрирования:
# openssh-server — SSH и SFTP, vsftpd — FTP-сервер.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openssh-server \
        vsftpd \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /run/sshd /var/run/vsftpd/empty \
    && ssh-keygen -A

# Инструменты для практических занятий курса:
# curl/wget/jq/openssl/rsync/mc, сетевые утилиты, man, file, tree, архивы.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash-completion \
        curl \
        dnsutils \
        file \
        iputils-ping \
        jq \
        lftp \
        libcap2-bin \
        man-db \
        manpages \
        mc \
        openssl \
        psmisc \
        rsync \
        socat \
        tar \
        traceroute \
        tree \
        unzip \
        wget \
        xz-utils \
        zip \
    && rm -rf /var/lib/apt/lists/*

# Системы хранения: диски/разделы, файловые системы, LVM, RAID, диагностика,
# сетевые утилиты и FUSE-клиенты. В непривилегированном контейнере часть
# операций (LVM, RAID, FUSE-монтирование) недоступна; утилиты работают с
# файлами-образами и для просмотра/подготовки конфигураций.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        btrfs-progs \
        cifs-utils \
        cryptsetup \
        dosfstools \
        e2fsprogs \
        exfatprogs \
        fdisk \
        fuse3 \
        gocryptfs \
        lvm2 \
        mdadm \
        nfs-common \
        ntfs-3g \
        parted \
        rclone \
        smartmontools \
        sqlite3 \
        sshfs \
        util-linux \
        xfsprogs \
    && rm -rf /var/lib/apt/lists/*

# Непривилегированный пользователь lab с sudo без пароля.
# Пароль lab:lab нужен только для учебного стенда!
# SSH: вход по паролю для lab, root запрещён; SFTP обслуживает openssh-sftp-server.
RUN useradd --create-home --uid 1000 --shell /bin/bash lab \
    && echo 'lab:lab' | chpasswd \
    && echo 'lab ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/lab \
    && chmod 0440 /etc/sudoers.d/lab \
    && printf '%s\n' \
        'PasswordAuthentication yes' \
        'PubkeyAuthentication yes' \
        'PermitRootLogin no' \
        > /etc/ssh/sshd_config.d/10-posix-lab.conf \
    && chmod 0644 /etc/ssh/sshd_config.d/10-posix-lab.conf \
    && printf '%s\n' '[ -t 0 ] && cd /lab' > /etc/profile.d/posix-lab-cwd.sh \
    && chmod 0644 /etc/profile.d/posix-lab-cwd.sh

COPY vsftpd.conf /etc/vsftpd.conf
COPY entrypoint.sh /usr/local/bin/posix-lab-entrypoint
RUN chmod 0755 /usr/local/bin/posix-lab-entrypoint

USER lab
WORKDIR /lab

# SSH (22), FTP (21) и пассивный диапазон FTP (21000-21010)
EXPOSE 22 21 21000-21010

ENTRYPOINT ["/usr/local/bin/posix-lab-entrypoint"]
CMD ["bash"]
