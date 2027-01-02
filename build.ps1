param(
    [string]$Jdk = $env:JAVA_HOME,
    [string]$Maven,
    [string]$Repository = (Join-Path $env:USERPROFILE '.m2\repository'),
    [switch]$Offline,
    [switch]$Bundle
)
$ErrorActionPreference = 'Stop'
if (!$Jdk) { $Jdk = Join-Path $PSScriptRoot '..\.tools\lab1\jdk-17.0.21.1+2' }
if (!(Test-Path "$Jdk\bin\javac.exe")) { throw 'Set JAVA_HOME to the JDK 17 directory.' }
if (!$Maven -and $env:MAVEN_HOME) { $Maven = Join-Path $env:MAVEN_HOME 'bin\mvn.cmd' }
if (!$Maven) { $Maven = (Get-Command mvn.cmd -ErrorAction SilentlyContinue).Source }
if (!$Maven -or !(Test-Path -LiteralPath $Maven)) { throw 'Set MAVEN_HOME or pass -Maven with the path to mvn.cmd.' }
$Maven = (Resolve-Path -LiteralPath $Maven).Path
$oldJava = $env:JAVA_HOME
$env:JAVA_HOME = (Resolve-Path -LiteralPath $Jdk).Path
Push-Location -LiteralPath $PSScriptRoot
try {
    $options = @('-B', '-ntp', "-Dmaven.repo.local=$Repository")
    if ($Offline) { $options += '-o' }
    & $Maven @options clean package
    if ($LASTEXITCODE -ne 0) { throw "Maven build failed ($LASTEXITCODE). Check -Repository and -Offline." }
    $wars = @('shop','platform','news','feed') | ForEach-Object { "$_/target/$_.war" }
    foreach ($war in $wars) {
        if (!(Test-Path -LiteralPath $war)) { throw "Missing $war" }
    }
    if (!$Bundle) { return }

    # Never package a working directory. Only these files belong in the local runtime.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $testFiles = @('tests/flow.mjs','tests/browser.cjs','tests/management.cjs','tests/media-retry.cjs','tests/interests.cjs','tests/rehearsal.mjs')
    $files = $wars + @('local.ps1','start.cmd','stop.cmd','README.md','DEPLOYMENT.md') + $testFiles
    $dist = New-Item -ItemType Directory -Force -Path '.run\dist'
    $output = Join-Path $dist.FullName 'prism-local.zip'
    $temp = Join-Path $dist.FullName ([guid]::NewGuid().ToString('N') + '.tmp')
    $zip = [IO.Compression.ZipFile]::Open($temp, 'Create')
    try {
        foreach ($file in $files) {
            $source = (Resolve-Path -LiteralPath $file).Path
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$source,$file)
        }
    } finally { $zip.Dispose() }
    Move-Item -LiteralPath $temp -Destination $output -Force
    Write-Output "Local package: $output"
} finally {
    Pop-Location
    $env:JAVA_HOME = $oldJava
}
