$PracticeId = "02"
$PracticeModule = "02-basic-operations"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ModuleDir = Split-Path -Parent $ScriptDir
$LabRoot = Split-Path -Parent $ModuleDir
$BaseImage = if ($env:POSIX_LAB_IMAGE) { $env:POSIX_LAB_IMAGE } else { "posix-lab" }
$PracticeImage = if ($env:POSIX_PRACTICE_IMAGE) { $env:POSIX_PRACTICE_IMAGE } else { "posix-lab-practice-02" }
$Dockerfile = Join-Path $LabRoot "docker\Dockerfile.practice"
$SshPort = if ($env:POSIX_SSH_PORT) { $env:POSIX_SSH_PORT } else { "2222" }
$FtpPort = if ($env:POSIX_FTP_PORT) { $env:POSIX_FTP_PORT } else { "2121" }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Команда docker не найдена. Установите Docker Desktop и откройте новый терминал."
    exit 1
}

docker image inspect $BaseImage *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Базовый образ $BaseImage не найден — собираю..."
    docker build -t $BaseImage (Join-Path $LabRoot "docker")
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Собираю образ практики 02: $PracticeImage..."
docker build --quiet --build-arg "BASE_IMAGE=$BaseImage" --build-arg "PRACTICE_ID=$PracticeId" --build-arg "PRACTICE_MODULE=$PracticeModule" -f $Dockerfile -t $PracticeImage $LabRoot | Out-Null
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Запускаю контейнер практики 02. Для выхода введите exit или нажмите Ctrl+D."
docker run --rm -it `
    --cap-add=SYS_PTRACE `
    --sysctl "net.ipv4.ip_unprivileged_port_start=1024" `
    -p "127.0.0.1:${SshPort}:22" `
    -p "127.0.0.1:${FtpPort}:21" `
    -p "127.0.0.1:21000-21010:21000-21010" `
    $PracticeImage
exit $LASTEXITCODE
