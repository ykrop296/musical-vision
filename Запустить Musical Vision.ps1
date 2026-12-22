$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$address = 'http://127.0.0.1:5173/'

function Test-MusicalVision {
    try {
        $response = Invoke-WebRequest -Uri $address -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -eq 200 -and $response.Content -like '*Musical Vision*'
    } catch {
        return $false
    }
}

if (-not (Test-MusicalVision)) {
    if (-not (Test-Path (Join-Path $project 'node_modules\vite\bin\vite.js'))) {
        Write-Host 'Сначала нужно установить зависимости: npm install' -ForegroundColor Yellow
        Read-Host 'Нажмите Enter для выхода'
        exit 1
    }

    $npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
    if (-not $npm) {
        Write-Host 'Не найден Node.js/npm. Установите Node.js и попробуйте снова.' -ForegroundColor Red
        Read-Host 'Нажмите Enter для выхода'
        exit 1
    }

    # Keep the server in its own terminal window, which can be closed to stop it.
    Start-Process -FilePath $env:ComSpec -ArgumentList '/k', 'npm run dev -- --host 127.0.0.1 --strictPort' -WorkingDirectory $project

    $ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 500
        if (Test-MusicalVision) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Host 'Сервер не запустился. Проверьте окно терминала с ошибкой.' -ForegroundColor Red
        Read-Host 'Нажмите Enter для выхода'
        exit 1
    }
}

Start-Process $address
