# Решение уровня 2. Практика 08. Пакеты и репозитории

Команды задач 2.1 и 2.2 выполняются в контейнере
`posix-lab-practice-08` в каталоге `/tmp/posix-practice/08`. Задача 2.3
выполняется в терминале хоста, где доступен Docker.

## Задача 2.1. Собрать `.deb` из C-программы

```bash
cd /tmp/posix-practice/08
rm -rf hello-c-src hello-c-pkg "hello-c_1.0_"*.deb
mkdir -p hello-c-src

cat > hello-c-src/hello.c <<'EOF'
#include <stdio.h>
#include <string.h>

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "-v") == 0) {
        puts("hello-c 1.0");
        return 0;
    }
    if (argc != 1) {
        fputs("usage: hello-c [-v]\n", stderr);
        return 2;
    }
    puts("hello-c installed");
    return 0;
}
EOF

gcc -Wall -Wextra -O2 -s -o hello-c-src/hello-c hello-c-src/hello.c
./hello-c-src/hello-c
./hello-c-src/hello-c -v

ARCH="$(dpkg --print-architecture)"
mkdir -p hello-c-pkg/DEBIAN \
  hello-c-pkg/usr/local/bin \
  hello-c-pkg/usr/share/doc/hello-c
install -m 0755 hello-c-src/hello-c hello-c-pkg/usr/local/bin/hello-c

cat > hello-c-pkg/usr/share/doc/hello-c/README <<'EOF'
Учебная утилита hello-c для практики сборки .deb.
Запуск: hello-c
Версия: hello-c -v
EOF

cat > hello-c-pkg/DEBIAN/control <<EOF
Package: hello-c
Version: 1.0
Section: utils
Priority: optional
Architecture: ${ARCH}
Maintainer: Lab User <lab@example.local>
Depends: libc6
Description: Educational hello utility
 Simple C program packaged for dpkg practice.
EOF

DEB="hello-c_1.0_${ARCH}.deb"
dpkg-deb --build hello-c-pkg "$DEB"

{
  echo '=== Информация о пакете ==='
  dpkg-deb --info "$DEB"
  echo '=== Содержимое пакета ==='
  dpkg-deb --contents "$DEB"

  echo '=== Установка ==='
  sudo dpkg -i "$DEB"
  echo '=== Проверка ==='
  command -v hello-c
  hello-c
  hello-c -v
  dpkg -s hello-c
  dpkg -L hello-c

  echo '=== Удаление ==='
  sudo dpkg -r hello-c
  if command -v hello-c >/dev/null 2>&1; then
    echo 'ОШИБКА: hello-c всё ещё установлен'
  else
    echo 'hello-c удалён: command -v не находит бинарник'
  fi
  dpkg -s hello-c 2>&1 || echo 'dpkg -s: пакет не установлен (ожидаемо)'
} > deb-build-report.txt

cat deb-build-report.txt
```

## Задача 2.2. Исследование репозиториев и зависимостей

```bash
cd /tmp/posix-practice/08

{
  echo '=== apt-get update ==='
  sudo apt-get update
  echo '=== Списки пакетов в /var/lib/apt/lists/ ==='
  sudo find /var/lib/apt/lists -maxdepth 1 -type f -printf '%s %p\n' | sort -nr | head -n 20

  echo '=== Репозитории ==='
  for f in /etc/apt/sources.list /etc/apt/sources.list.d/*; do
    if [[ -f "$f" ]]; then
      echo "--- $f ---"
      cat "$f"
    fi
  done

  for bin in /usr/bin/jq /usr/bin/curl /usr/bin/python3; do
    echo "=== Владелец ${bin} ==="
    dpkg -S "$bin" || echo "${bin}: владелец не найден"
  done

  for pkg in jq curl python3; do
    echo "=== Пакет ${pkg} ==="
    if dpkg -s "$pkg" >/dev/null 2>&1; then
      echo "--- apt-cache policy ${pkg} ---"
      apt-cache policy "$pkg"
      echo "--- apt-cache depends ${pkg} ---"
      apt-cache depends "$pkg"
      echo "--- apt-cache rdepends --installed ${pkg} ---"
      apt-cache rdepends --installed "$pkg"
    else
      echo "${pkg} не установлен; пропускаю depends/rdepends (офлайн-шаг)"
    fi
  done

  echo '=== Повторная установка уже установленного jq ==='
  sudo apt-get install -y --reinstall jq
  jq --version

  echo '=== Объяснение ==='
  echo 'В Debian bookworm репозитории описаны в /etc/apt/sources.list и sources.list.d;'
  echo 'записи deb указывают URL, ветку (bookworm/bookworm-updates/bookworm-security) и компоненты.'
  echo 'Debian stable — текущий стабильный релиз с обновлениями безопасности; oldstable — предыдущий'
  echo 'стабильный релиз. Ubuntu LTS — выпуски с длительной поддержкой (5+ лет), также с ветками'
  echo 'updates/security. Astra Linux — российский дистрибутив на базе Debian с собственными'
  echo 'репозиториями и уровнями защищённости; ветки и пакеты отличаются от Debian.'
  echo 'apt-get update только скачивает индексы метаданных в /var/lib/apt/lists и не устанавливает пакеты.'
  echo 'Он нужен, чтобы apt-get install знал актуальные версии, зависимости и адреса .deb в репозиториях.'
} > repo-report.txt

cat repo-report.txt
```

## Задача 2.3. Разобрать Docker-образ как tar-архив (на хосте)

Выполняйте в терминале хоста из корня репозитория, где доступна команда
`docker`:

```bash
docker save -o /tmp/posix-lab-image.tar posix-lab
rm -rf /tmp/posix-lab-image
mkdir -p /tmp/posix-lab-image
tar -xf /tmp/posix-lab-image.tar -C /tmp/posix-lab-image
MANIFEST="$(find /tmp/posix-lab-image -name manifest.json | head -n 1)"

{
  echo '=== Размер архива ==='
  ls -lh /tmp/posix-lab-image.tar
  echo '=== Первые файлы tar ==='
  tar -tf /tmp/posix-lab-image.tar | head -n 30
  echo '=== Файлы распакованного образа ==='
  find /tmp/posix-lab-image -maxdepth 2 -type f | head -n 30
  echo "manifest.json: ${MANIFEST}"
  if [[ -n "${MANIFEST}" ]]; then
    if command -v jq >/dev/null 2>&1; then
      echo '=== manifest.json (начало) ==='
      jq . "${MANIFEST}" | head -n 60
      echo '=== Число слоёв ==='
      jq '.[0].Layers | length' "${MANIFEST}"
      echo '=== Слои ==='
      jq -r '.[0].Layers[]' "${MANIFEST}"
    else
      echo 'jq не установлен на хосте; показываю manifest.json как текст'
      head -n 60 "${MANIFEST}"
    fi
  else
    echo 'manifest.json не найден: это OCI-layout, смотрим blobs/sha256'
    find /tmp/posix-lab-image -maxdepth 3 -type f | head -n 40
  fi

  echo '=== Загрузка образа обратно в Docker ==='
  docker load -i /tmp/posix-lab-image.tar
  docker images posix-lab

  echo '=== Объяснение ==='
  echo 'Образ — это tar-архив: метаданные (manifest.json, config json) и слои файловой системы.'
  echo 'Каждая инструкция RUN/COPY/ADD в Dockerfile создаёт новый слой поверх базового образа Debian.'
  echo 'В Dockerfile стенда пять инструкций RUN и две COPY — это семь слоёв поверх слоёв базового образа'
  echo '(точное число видно в jq .[0].Layers). Контейнер добавляет к образу изменяемый верхний слой,'
  echo 'который живёт только пока контейнер существует.'
} > /tmp/posix-practice-08-image-tar-report.txt 2>/dev/null \
  || true

# Если каталог /tmp/posix-practice/08 есть на хосте, сохраняем отчёт туда;
# иначе сохраняем в текущий каталог.
if [[ -d /tmp/posix-practice/08 ]]; then
  mv /tmp/posix-practice-08-image-tar-report.txt \
    /tmp/posix-practice/08/image-tar-report.txt
  cat /tmp/posix-practice/08/image-tar-report.txt
else
  mv /tmp/posix-practice-08-image-tar-report.txt image-tar-report.txt
  cat image-tar-report.txt
fi

rm -rf /tmp/posix-lab-image /tmp/posix-lab-image.tar
```
