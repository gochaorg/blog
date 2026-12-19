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

# Непривилегированный пользователь lab с sudo без пароля:
# так удобно доустанавливать пакеты для разовых экспериментов.
RUN useradd --create-home --uid 1000 --shell /bin/bash lab \
    && echo 'lab ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/lab \
    && chmod 0440 /etc/sudoers.d/lab

USER lab
WORKDIR /lab
CMD ["bash"]
