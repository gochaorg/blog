# Решение уровня 2. Практика 02. Основные операции

Команды выполняются в контейнере `posix-lab-practice-02` в каталоге
`/tmp/posix-practice/02`.

## Задача 2.1. Разбор журнала ошибок

```bash
cd /tmp/posix-practice/02
mkdir -p logs
cat > logs/app.log <<'EOF'
2026-01-01 10:00:01 INFO  start
2026-01-01 10:00:02 INFO  connected 10.0.0.5
2026-01-01 10:00:05 ERROR timeout 10.0.0.7
2026-01-01 10:00:06 INFO  connected 10.0.0.5
2026-01-01 10:00:10 ERROR refused 10.0.0.9
2026-01-01 10:00:11 WARN  slow response 10.0.0.5
2026-01-01 10:00:15 ERROR timeout 10.0.0.7
EOF

{
  echo '# всего строк: wc -l < logs/app.log'
  wc -l < logs/app.log
  echo '# строк с ERROR: grep -c ERROR logs/app.log'
  grep -c 'ERROR' logs/app.log
  echo '# уникальные IP из строк ERROR:'
  grep ' ERROR ' logs/app.log | grep -Eo '([0-9]{1,3}\.){3}[0-9]{1,3}' | sort -u
  echo '# повторяющиеся ERROR по IP:'
  grep ' ERROR ' logs/app.log | grep -Eo '([0-9]{1,3}\.){3}[0-9]{1,3}' | sort | uniq -c
  echo '# последняя строка: tail -n 1 logs/app.log'
  tail -n 1 logs/app.log
} > logs/report.txt

cat logs/report.txt
```

`logs/app.log` не изменяется: `grep` и `tail` только читают файл, а вывод
перенаправляется в отдельный `logs/report.txt`.

## Задача 2.2. Безопасная уборка и поиск «иголки»

```bash
cd /tmp/posix-practice/02
rm -rf cleanup
mkdir -p cleanup/{keep,tmp,old,sub/deep}
touch cleanup/keep/important.conf
touch cleanup/keep/notes.txt
touch cleanup/tmp/cache1.tmp cleanup/tmp/cache2.tmp
touch cleanup/old/backup-1.bak cleanup/old/backup-2.bak
printf 'needle: token=ABC123\n' > cleanup/sub/deep/found.txt

# 1. Список файлов к удалению
find cleanup -type f \( -name '*.tmp' -o -name '*.bak' \) | sort > cleanup/to-delete.txt
cat cleanup/to-delete.txt

# 2. Удаляем только файлы из списка, сохраняя пробелы в именах
while IFS= read -r file; do
  [ -n "$file" ] && rm -f -- "$file"
done < cleanup/to-delete.txt

# 3. Поиск файла с ABC123
grep -R -l 'ABC123' cleanup | tee cleanup/found-path.txt

# 4. Недавно изменённые обычные файлы
find cleanup -type f -mmin -5 -print

# 5. Права файлов
chmod 600 cleanup/keep/important.conf
chmod 644 cleanup/keep/notes.txt

# Проверка
find cleanup \( -name '*.tmp' -o -name '*.bak' \) -print
stat -c '%a %U:%G %n' cleanup/keep/important.conf cleanup/keep/notes.txt
```

Ожидается, что `find` не найдёт `*.tmp` и `*.bak`, а в
`cleanup/found-path.txt` будет путь `cleanup/sub/deep/found.txt`.

## Задача 2.3. Паспорт стенда за одну минуту

```bash
cd /tmp/posix-practice/02
{
  echo '=== USER ==='
  id
  whoami
  echo '=== OS ==='
  uname -a
  head -n 5 /etc/os-release
  echo '=== TIME ==='
  date -u
  uptime
  echo '=== DISK ==='
  df -h / /tmp
  echo '=== ENV ==='
  printf 'HOME=%s\n' "$HOME"
  printf 'USER=%s\n' "${USER:-}"
  printf 'PATH=%s\n' "$PATH"
  printf 'LANG=%s\n' "${LANG:-}"
  echo '=== LOCALE ==='
  locale
} > report-stand.txt

cat report-stand.txt
```

Все разделы сформированы командами через группировку `{ ...; } > report-stand.txt`.
Повторный запуск команды воспроизводит отчёт без ручного редактирования.
