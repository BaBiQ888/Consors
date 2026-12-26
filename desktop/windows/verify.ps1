# Only run on a disposable GitHub-hosted machine with an unused profile.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Programs\Consors Desktop'
$data = Join-Path $env:LOCALAPPDATA 'com.consors.office.desktop'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Consors.Office.Desktop'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Consors Desktop.lnk'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or (Test-Path $root) -or (Test-Path $data) -or
    (Test-Path $key) -or (Test-Path $shortcut)) { throw 'Expected a clean hosted runner' }

function Invoke-Package([string]$File, [string]$ArgsText, [int]$Expected = 0) {
    $process = Start-Process -PassThru -FilePath $File -ArgumentList $ArgsText
    if (!$process.WaitForExit(100000)) { $process.Kill(); throw 'Process timeout' }
    if ($ArgsText -eq '--self-test' -and $process.ExitCode -eq 13 -and !$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS) {
        Write-Output 'WebGL2 unavailable on default adapter. Checking Windows software graphics in a fresh workspace.'
        $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--use-angle=d3d11-warp'
        try { Invoke-Package $File $ArgsText } finally { Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS }
        return
    }
    if ($process.ExitCode -ne $Expected) { throw "Expected $Expected, got $($process.ExitCode) for $File" }
}

$setup = (Resolve-Path (Join-Path $env:CONSORS_WINDOWS_DIST 'Consors-Setup-x64.exe')).Path
$office = Join-Path $root 'app\Consors.exe'
$marker = Join-Path $data 'synthetic.txt'
New-Item $data -ItemType Directory | Out-Null
Set-Content $marker 'M114'
Invoke-Package $setup '/S'
if (!(Test-Path $office) -or !(Test-Path $key) -or !(Test-Path $shortcut)) { throw 'Incomplete install' }
$version = (Get-ItemProperty $key).DisplayVersion
$pe = [Diagnostics.FileVersionInfo]::GetVersionInfo($setup)
if ($version -ne "$($pe.FileMajorPart).$($pe.FileMinorPart).$($pe.FileBuildPart).$($pe.FilePrivatePart)") {
    throw 'Registry and installer versions differ'
}
Set-ItemProperty $key DisplayVersion '65535.0.0.1'
try { Invoke-Package $setup '/S' 8 } finally { Set-ItemProperty $key DisplayVersion $version }
Write-Output 'Installer version and downgrade refusal OK'
$guard = [Threading.Mutex]::new($false, 'Local\Consors.Office.Desktop')
try { Invoke-Package $setup '/S' 2 } finally { $guard.Dispose() }
Invoke-Package $setup '/S'
if ((Get-Content $marker) -ne 'M114' -or (Test-Path (Join-Path $root 'previous'))) { throw 'Upgrade failed' }
# Simulate interruption after the old directory has been moved aside.
Rename-Item (Join-Path $root 'app') -NewName 'previous'
Invoke-Package $setup '/S'
if (!(Test-Path $office) -or (Test-Path (Join-Path $root 'previous')) -or
    (Get-Content $marker) -ne 'M114') { throw 'Interrupted upgrade recovery failed' }
Write-Output 'Install, lock refusal, upgrade and interrupted swap recovery OK'
try {
    if (!(Get-Process explorer -ErrorAction SilentlyContinue)) {
        Start-Process explorer.exe
        Start-Sleep -Seconds 3
    }
    # Simulate the running host handing over the lock to the downloaded installer.
    $guard = [Threading.Mutex]::new($false, 'Local\Consors.Office.Desktop')
    try {
        $upgrade = Start-Process -PassThru -FilePath $setup -ArgumentList '/S /CONSORSUPDATE'
        Start-Sleep -Seconds 2
        if ($upgrade.HasExited) { throw 'Updater did not wait for the old process' }
    } finally { $guard.Dispose() }
    if (!$upgrade.WaitForExit(100000) -or $upgrade.ExitCode) { throw 'Update handoff failed' }
    $launched = Get-Process -Name Consors -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $office }
    if (!$launched) { throw 'Updater did not launch the installed application' }
    $launched | Stop-Process -Force -PassThru | Wait-Process -Timeout 20
    Write-Output 'Updater lock handoff and relaunch OK'
    Invoke-Package $office '--self-test'
    $node = Join-Path $root 'app\node.exe'
    if (Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node }) {
        throw 'The installed service is still running'
    }
    Write-Output 'WebView2, tray, hidden work, return to order, save, restore and service exit OK'
} finally {
    Invoke-Package (Join-Path $root 'app\Uninstall.exe') '/S'
    # NSIS launches a temporary copy of the uninstaller.
    for ($i = 0; $i -lt 100 -and (Test-Path $key); $i++) { Start-Sleep -Milliseconds 100 }
    if ((Test-Path $office) -or (Test-Path $key) -or (Test-Path $shortcut) -or
        (Get-Content $marker) -ne 'M114') { throw 'Uninstall or data retention failed' }
    Write-Output 'Uninstall and retention OK'
}
