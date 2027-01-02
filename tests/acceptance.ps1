# Run only against the ZIP built from this checkout. Never use the existing demo databases.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot\..").Path
$archive = Join-Path $root '.run\dist\prism-local.zip'
$work = Join-Path $root ('.run\acceptance-' + [guid]::NewGuid().ToString('N'))
$files = @('shop/target/shop.war','platform/target/platform.war','news/target/news.war',
    'feed/target/feed.war','start.cmd','stop.cmd','local.ps1','README.md','DEPLOYMENT.md',
    'tests/flow.mjs','tests/browser.cjs','tests/management.cjs','tests/media-retry.cjs','tests/interests.cjs','tests/rehearsal.mjs')

function Test-PrismBundle {
    if (!(Test-Path -LiteralPath $archive)) { throw 'Run .\build.ps1 -Bundle first.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        if (Compare-Object $files @($zip.Entries.FullName) -CaseSensitive) {
            throw 'Unexpected ZIP contents. Rebuild the package.'
        }
        $null = New-Item -ItemType Directory -Path $work
        Write-Output "Acceptance directory: $work"
        foreach ($file in $files) {
            $target = Join-Path $work $file
            $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target)
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($file), $target)
            if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $file)).Hash) {
                throw "Stale package entry: $file. Run .\build.ps1 -Bundle again."
            }
        }
    } finally { $zip.Dispose() }
    Write-Output 'PASS  runtime ZIP matches the four WARs, scripts and documentation'
}

function Invoke-PrismTrial([switch]$Rehearsal, [switch]$RestartCheck) {
    $flags = @()
    if ($Rehearsal) { $flags += '-Rehearsal' }
    try {
        & "$work\start.cmd" @flags -StartupTimeoutSeconds 180
        if ($LASTEXITCODE -ne 0) { throw 'Packaged startup failed' }
        & "$work\local.ps1" check -Rehearsal:$Rehearsal -StartupTimeoutSeconds 10
        if ($Rehearsal) {
            $mode = if ($RestartCheck) { '--verify-restart' } else { '--fresh' }
            & node "$work\tests\rehearsal.mjs" $mode
            if ($LASTEXITCODE -ne 0) { throw "Rehearsal failed: $mode" }
        } else {
            $testSecrets = Get-Content -LiteralPath "$work\.run\secrets.json" -Raw | ConvertFrom-Json
            $oldDbPort = $env:PRISM_TEST_DB_PORT
            $oldDbPassword = $env:PRISM_TEST_DB_PASSWORD
            try {
                $env:PRISM_TEST_DB_PORT = '55439'
                $env:PRISM_TEST_DB_PASSWORD = $testSecrets.platform
                foreach ($test in 'flow.mjs','browser.cjs','management.cjs','media-retry.cjs','interests.cjs') {
                    & node "$work\tests\$test"
                    if ($LASTEXITCODE -ne 0) { throw "Regression failed: $test" }
                }
            } finally {
                $env:PRISM_TEST_DB_PORT = $oldDbPort
                $env:PRISM_TEST_DB_PASSWORD = $oldDbPassword
            }
        }
    } finally {
        & "$work\stop.cmd" @flags
        if ($LASTEXITCODE -ne 0) { throw "Cannot stop the test instances in $work" }
    }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $ports = 4310,4311,4312,4313,4410,4411,4412,4413,5310,5311,5312,5313,5410,5411,5412,5413,55439,55440
    $busy = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port |
        Where-Object { $_ -in $ports } | Sort-Object -Unique
    if ($busy) { throw "Stop the other instances first. Ports in use: $($busy -join ', ')" }
    & node -e "if (parseInt(process.versions.node) < 22) process.exit(1); require('playwright')"
    if ($LASTEXITCODE -ne 0) { throw 'Node.js 22+ and Playwright are required.' }
    Test-PrismBundle
    Invoke-PrismTrial
    Invoke-PrismTrial -Rehearsal
    Invoke-PrismTrial -Rehearsal -RestartCheck
} finally { Pop-Location }

# Keep failed runs for diagnosis. Only clean up this run's newly created, stopped copy.
$resolved = (Resolve-Path -LiteralPath $work).Path
if ($resolved -ne $work -or (Split-Path -Parent $resolved) -ne (Join-Path $root '.run') -or
    (Split-Path -Leaf $resolved) -notmatch '^acceptance-[a-f0-9]{32}$' -or
    ((Get-Item -LiteralPath $resolved -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    (Get-ChildItem -LiteralPath $resolved -Force -Recurse -Attributes ReparsePoint) -or
    (Get-ChildItem -LiteralPath $resolved -Force -Recurse -Filter postmaster.pid)) {
    throw "Unexpected path or running database. Retained $work"
}
Remove-Item -LiteralPath $resolved -Recurse -Force
Write-Output 'PASS  complete local bundle acceptance including restart and settlement'
