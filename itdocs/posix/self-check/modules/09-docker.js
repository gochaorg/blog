// Модуль курса POSIX. Чтобы добавить новый модуль, создайте такой же файл
// в itdocs/posix/self-check/modules/ и подключите его в index.html и verify.html.
(function (SC) {
  "use strict";
  SC.registerModule({
    id: "09-docker",
    num: "09",
    title: "Docker и контейнеризация",
    subtitle: "Namespaces/cgroups, образы/слои, Dockerfile, save/load, registry, безопасность",
    theory: "../09-docker/theory/theory.md",
    practice: "../09-docker/practice/practice.md",
    statements: [
      // ——— Утверждения, которые верны ———
      { t: true, text: "Могу объяснить, чем контейнер отличается от виртуальной машины, перечислить основные namespaces и объяснить, что ограничивают cgroups v2.", why: "Контейнер — процессы хоста в namespaces/cgroups с общим ядром; VM запускает отдельную ОС под гипервизором. namespaces (pid, net, mnt, uts, ipc, user, cgroup) изолируют, cgroups ограничивают ресурсы через memory.max/current, cpu.max, pids.max." },
      { t: true, text: "Могу объяснить, чем образ отличается от контейнера, что происходит с записываемым верхним слоем при docker rm и как сохранить данные через volume/bind mount.", why: "Образ — неизменяемые слои; контейнер добавляет записываемый слой (copy-on-write). При rm верхний слой удаляется; для сохранения данных используют named volume или bind mount." },
      { t: true, text: "Могу посмотреть локальные образы, контейнеры и использование диска через docker images, docker ps -a, docker system df и объяснить ключи docker run: -it, -d, --rm, --name, -p, -v, -e, --entrypoint.", why: "images — образы, ps -a — все контейнеры, system df — размер по категориям. -it интерактивный TTY, -d в фоне, --rm удалить после выхода, --name имя, -p публикация порта, -v том/монтирование, -e переменная, --entrypoint переопределяет entrypoint." },
      { t: true, text: "Могу объяснить формат -p 127.0.0.1:2222:22, почему публикация только на loopback безопаснее и чем EXPOSE в Dockerfile отличается от -p.", why: "Порт 2222 на 127.0.0.1 хоста перенаправляется на 22 контейнера; loopback не открывает порт внешним интерфейсам. EXPOSE — только документация (метаданные), -p публикует порт на хосте." },
      { t: true, text: "Могу объяснить разницу между bind mount (-v /host:/ctr) и named volume (-v name:/data).", why: "Bind mount привязывает путь хоста, зависит от ФС/прав хоста; volume управляется Docker и хранится в его каталоге, удобен для данных." },
      { t: true, text: "Могу объяснить разницу между ENTRYPOINT и CMD и как аргументы docker run влияют на CMD.", why: "ENTRYPOINT — исполняемый файл/скрипт, CMD — аргументы по умолчанию; аргументы в docker run заменяют CMD, но не ENTRYPOINT (если не --entrypoint)." },
      { t: true, text: "Могу перечислить основные инструкции Dockerfile: FROM, RUN, COPY/ADD, ENV, ARG, WORKDIR, USER, EXPOSE, ENTRYPOINT/CMD, HEALTHCHECK.", why: "FROM задаёт базу, RUN выполняет в сборке, COPY копирует файлы, ENV/ARG — переменные, WORKDIR — каталог, USER — пользователь, EXPOSE документирует порт, HEALTHCHECK — проверка." },
      { t: true, text: "Могу объяснить, как работает кэш слоёв, почему порядок инструкций важен и почему Dockerfile лучше docker commit.", why: "Каждая инструкция создаёт слой; при изменении инструкции перестраиваются она и последующие, поэтому часто меняющийся код ставят после зависимостей. Dockerfile воспроизводим и версионируем; commit сохраняет случайный слой без истории." },
      { t: true, text: "Могу объяснить multi-stage build и зачем нужен .dockerignore.", why: "Сборка в образе с компилятором и копирование только артефактов в runtime-образ (COPY --from=build) уменьшает размер и поверхность атаки. .dockerignore исключает файлы из контекста сборки и не даёт секретам/мусору попасть в образ." },
      { t: true, text: "Могу посмотреть логи контейнера через docker logs, узнать код выхода/ошибку через docker inspect и объяснить, почему --rm мешает отладке упавшего контейнера.", why: "docker logs показывает stdout/stderr; inspect .State.Status/.ExitCode/.Error/.OOMKilled помогает расследовать падение. --rm удаляет контейнер вместе с логами/состоянием, поэтому при отладке запускают без --rm." },
      { t: true, text: "Могу объяснить, как передать образ через docker save/load, что такое registry, как работают docker tag, push, pull и почему digest образа надёжнее тега.", why: "save/load упаковывают/загружают tar со слоями и метаданными; registry — HTTP-хранилище образов; tag задаёт имя:тег. Digest — SHA-256 манифеста, неизменяем, в отличие от тега, и фиксирует точное содержимое." },
      { t: true, text: "Могу объяснить, что делают --read-only, --tmpfs /tmp, --cap-drop=ALL, --security-opt no-new-privileges и --user, почему --privileged опасен и почему нельзя хранить секреты в ENV/ARG/слоях.", why: "Корневая ФС только для чтения, /tmp в tmpfs, удаление capabilities, запрет повышения прав через SUID, запуск от непривилегированного пользователя. --privileged даёт почти все права root и ослабляет изоляцию; ENV/ARG видны в inspect/history и слоях." },
      { t: true, text: "Могу запустить контейнер с лимитами памяти/CPU/pids и проверить их в /sys/fs/cgroup внутри контейнера, а также объяснить HEALTHCHECK и отличие unhealthy от running.", why: "--memory=128m → memory.max=134217728; --cpus=0.5 → cpu.max=50000 100000; --pids-limit=64 → pids.max=64. HEALTHCHECK выполняет команду внутри контейнера; процесс может быть running, но health = unhealthy." },
      { t: true, text: "Могу объяснить, чем Docker CLI и демон отличаются, зачем нужен /var/run/docker.sock и что такое Docker Compose и Kubernetes.", why: "CLI общается с демоном через сокет; доступ к docker.sock фактически даёт root на хосте. Compose описывает несколько контейнеров/сетей/томов на одном хосте; для кластера с автомасштабированием и самовосстановлением нужен оркестратор (Kubernetes)." },
      { t: true, text: "Могу объяснить, что показывает docker diff, что делают docker history и docker image inspect, и почему не стоит скачивать образы только по тегу latest.", why: "docker diff показывает A/C/D изменения верхнего слоя; history/inspect показывают слои и метаданные; latest — плавающий тег, может меняться, поэтому фиксируют тег/версию или digest." },

      // ——— Утверждения, которые неверны ———
      { t: false, text: "Могу объяснить, что контейнер — это полноценная виртуальная машина со своим ядром Linux.", why: "Неверно: контейнер использует ядро хоста и изолирован namespaces/cgroups; своё ядро есть у VM." },
      { t: false, text: "Могу объяснить, что cgroups изолируют процессы, а namespaces ограничивают память и CPU.", why: "Наоборот: namespaces изолируют пространства имён (PID, сеть, ФС, hostname), cgroups ограничивают ресурсы." },
      { t: false, text: "Могу объяснить, что docker run --rm сохраняет контейнер после выхода, чтобы можно было посмотреть его логи и inspect.", why: "Неверно: --rm удаляет контейнер сразу после остановки, вместе с логами/состоянием." },
      { t: false, text: "Могу объяснить, что EXPOSE 80 в Dockerfile автоматически публикует порт 80 на хосте.", why: "Неверно: EXPOSE только документирует порт; для публикации нужен -p/--publish." },
      { t: false, text: "Могу объяснить, что ENTRYPOINT можно заменить аргументами, переданными в docker run image arg.", why: "Неверно: аргументы заменяют CMD, а ENTRYPOINT остаётся; для замены нужен --entrypoint." },
      { t: false, text: "Могу объяснить, что --privileged делает контейнер безопаснее, потому что даёт ему больше прав.", why: "Неверно: --privileged ослабляет изоляцию и повышает риск для хоста; безопаснее минимум capabilities и запрет no-new-privileges." }
    ]
  });
})(globalThis.SelfCheck);
