$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LabRoot = Split-Path -Parent $ScriptDir
$Image = if ($env:POSIX_LAB_IMAGE) { $env:POSIX_LAB_IMAGE } else { "posix-lab" }

docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Образ $Image не найден — собираю..."
    docker build -t $Image $ScriptDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

docker run --rm -it `
    --cap-add=SYS_PTRACE `
    -v "${LabRoot}:/lab" `
    -w /lab `
    $Image `
    bash
exit $LASTEXITCODE
