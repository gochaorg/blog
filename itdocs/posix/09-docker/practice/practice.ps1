$PracticeId = "09"
$PracticeModule = "09-docker"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ModuleDir = Split-Path -Parent $ScriptDir
$LabRoot = Split-Path -Parent $ModuleDir
$BaseImage = if ($env:POSIX_LAB_IMAGE) { $env:POSIX_LAB_IMAGE } else { "posix-lab" }
$PracticeImage = if ($env:POSIX_PRACTICE_IMAGE) { $env:POSIX_PRACTICE_IMAGE } else { "posix-lab-practice-09" }
$Dockerfile = Join-Path $LabRoot "docker\Dockerfile.practice"
$WorkDir = if ($env:POSIX_DOCKER_PRACTICE_DIR) { $env:POSIX_DOCKER_PRACTICE_DIR } else { Join-Path $HOME "posix-docker-practice" }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Команда docker не найдена. Установите Docker Desktop и откройте новый терминал."
    exit 1
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker-демон недоступен. Запустите Docker Desktop и повторите."
    exit 1
}

docker image inspect $BaseImage *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Базовый образ $BaseImage не найден — собираю..."
    docker build -t $BaseImage (Join-Path $LabRoot "docker")
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Собираю образ материалов практики 09: $PracticeImage..."
docker build --quiet --build-arg "BASE_IMAGE=$BaseImage" --build-arg "PRACTICE_ID=$PracticeId" --build-arg "PRACTICE_MODULE=$PracticeModule" -f $Dockerfile -t $PracticeImage $LabRoot | Out-Null
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
Write-Host "============================================================"
Write-Host "Практика 09. Docker"
Write-Host "Образ материалов: $PracticeImage (материалы курса в /lab)"
Write-Host "Базовый образ для заданий: $BaseImage"
Write-Host "Рабочий каталог на хосте: $WorkDir"
Write-Host "Практика выполняется в терминале хоста: доступ к Docker проверен."
Write-Host "Выход из подготовленной оболочки: exit"
Write-Host "============================================================"

$ShellExe = (Get-Process -Id $PID).Path
$EscapedWorkDir = $WorkDir.Replace("'", "''")
& $ShellExe -NoLogo -NoExit -Command "Set-Location -LiteralPath '$EscapedWorkDir'"
exit $LASTEXITCODE
