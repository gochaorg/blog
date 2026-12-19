$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LabRoot = Split-Path -Parent $ScriptDir
$Image = if ($env:POSIX_LAB_IMAGE) { $env:POSIX_LAB_IMAGE } else { "posix-lab" }
$SshPort = if ($env:POSIX_SSH_PORT) { $env:POSIX_SSH_PORT } else { "2222" }
$FtpPort = if ($env:POSIX_FTP_PORT) { $env:POSIX_FTP_PORT } else { "2121" }
$StartSsh = if ($env:POSIX_LAB_START_SSH) { $env:POSIX_LAB_START_SSH } else { "1" }
$StartFtp = if ($env:POSIX_LAB_START_FTP) { $env:POSIX_LAB_START_FTP } else { "1" }

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Образ $Image не найден — собираю..."
    docker build -t $Image $ScriptDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

docker run --rm -it `
    --cap-add=SYS_PTRACE `
    --sysctl "net.ipv4.ip_unprivileged_port_start=1024" `
    -p "127.0.0.1:${SshPort}:22" `
    -p "127.0.0.1:${FtpPort}:21" `
    -p "127.0.0.1:21000-21010:21000-21010" `
    -e "POSIX_LAB_START_SSH=${StartSsh}" `
    -e "POSIX_LAB_START_FTP=${StartFtp}" `
    -v "${LabRoot}:/lab" `
    -w /lab `
    $Image `
    bash
exit $LASTEXITCODE
