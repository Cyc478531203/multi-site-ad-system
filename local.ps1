param(
    [ValidateSet('start', 'stop', 'restart', 'check', 'db')][string]$Action = 'start',
    [string]$Tomcat = $env:CATALINA_HOME,
    [string]$Postgres = $env:PG_BIN,
    [string]$Jdk = $env:JAVA_HOME,
    [int]$DbPort = 55439
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$run = Join-Path $PSScriptRoot '.run'
$sites = [ordered]@{platform=4311; shop=4310; news=4312; feed=4313}
if (!$Tomcat) { $Tomcat = '..\.tools\lab1\apache-tomcat-10.1.62' }
if (!$Postgres) { $Postgres = '..\.tools\postgresql\pgsql\bin' }
if (!$Jdk) { $Jdk = '..\.tools\lab1\jdk-17.0.21.1+2' }
$Tomcat = (Resolve-Path $Tomcat).Path
$Postgres = (Resolve-Path $Postgres).Path
$Jdk = (Resolve-Path $Jdk).Path
$pgdata = Join-Path $run 'pgdata'
$secrets = Join-Path $run 'secrets.json'
$null = New-Item -ItemType Directory -Force -Path $run
if (!(Test-Path $secrets)) {
    $keys = @{}
    foreach ($key in 'postgres','platform','shop','news','feed','shopKey','newsKey','feedKey','shutdown') {
        $keys[$key] = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    }
    $keys | ConvertTo-Json | Set-Content $secrets -Encoding ascii
}
$keys = Get-Content $secrets -Raw | ConvertFrom-Json

function Invoke-PgTool([string]$tool, [string[]]$parameters) {
    & "$Postgres\$tool.exe" @parameters
    if ($LASTEXITCODE -ne 0) { throw "$tool failed ($LASTEXITCODE)" }
}

function Start-PrismDatabase {
    if (!(Test-Path "$pgdata\PG_VERSION")) {
        $keys.postgres | Set-Content "$run\init.pass" -Encoding ascii
        try {
            Invoke-PgTool initdb @('-D',$pgdata,'-U','postgres','-A','scram-sha-256',"--pwfile=$run\init.pass",'-E','UTF8','--locale=C')
        } finally {
            Remove-Item -LiteralPath "$run\init.pass"
        }
    }
    & "$Postgres\pg_ctl.exe" status -D $pgdata | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Invoke-PgTool pg_ctl @('start','-D',$pgdata,'-l',"$run\postgres.log",'-o',"-p $DbPort -h 127.0.0.1",'-w')
    }
    $oldPassword = $env:PGPASSWORD
    try {
        $env:PGPASSWORD = $keys.postgres
        $options = @('-X','-h','127.0.0.1','-p',"$DbPort",'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-At')
        foreach ($site in $sites.Keys) {
            $db = "prism_$site"
            $role = Invoke-PgTool psql ($options + @('-c',"SELECT 1 FROM pg_roles WHERE rolname='$db'"))
            if (!$role) {
                "CREATE ROLE $db LOGIN PASSWORD '$($keys.$site)';" | & "$Postgres\psql.exe" @options
                if ($LASTEXITCODE -ne 0) { throw "Cannot provision $db" }
            }
            $exists = Invoke-PgTool psql ($options + @('-c',"SELECT 1 FROM pg_database WHERE datname='$db'"))
            if (!$exists) { Invoke-PgTool psql ($options + @('-c',"CREATE DATABASE $db OWNER $db")) }
            Invoke-PgTool psql ($options + @('-c',"REVOKE ALL ON DATABASE $db FROM PUBLIC")) | Out-Null
        }
        $leaks = Invoke-PgTool psql ($options + @('-c',"SELECT rolname,datname FROM pg_roles,pg_database WHERE rolname LIKE 'prism_%' AND datname LIKE 'prism_%' AND rolname<>datname AND has_database_privilege(rolname,datname,'connect')"))
        if ($leaks) { throw "Unexpected cross-site access: $leaks" }
        Write-Output 'Verified isolation of all four databases.'
    } finally {
        $env:PGPASSWORD = $oldPassword
    }
}

function Invoke-PrismSite([string]$site, [string]$operation) {
    $port = $sites[$site]
    $control = $port + 1000
    $base = Join-Path $run $site
    if ($operation -eq 'stop' -and !(Test-Path "$base\conf\server.xml")) { return }
    if ($operation -eq 'start') {
        if (!(Test-Path "$site\target\$site.war")) { throw "Build first: mvn package" }
        foreach ($dir in 'conf','logs','webapps','temp','work') {
            $null = New-Item -ItemType Directory -Force -Path "$base\$dir"
        }
        Copy-Item -Path "$Tomcat\conf\*" -Destination "$base\conf" -Recurse -Force
        @"
<Server address="127.0.0.1" port="$control" shutdown="$($keys.shutdown)">
  <Service name="Catalina">
    <Connector address="127.0.0.1" port="$port" maxThreads="35" maxPostSize="65536" />
    <Engine name="Catalina" defaultHost="localhost">
      <Host name="localhost" appBase="webapps" unpackWARs="false" autoDeploy="false" />
    </Engine>
  </Service>
</Server>
"@ | Set-Content "$base\conf\server.xml" -Encoding ascii
        Copy-Item "$site\target\$site.war" "$base\webapps\ROOT.war" -Force
    }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = "$Jdk\bin\java.exe"
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WorkingDirectory = $base
    $info.Arguments = "-Xmx180m -Dfile.encoding=UTF-8 -Dcatalina.home=""$Tomcat"" -Dcatalina.base=""$base"" -Djava.io.tmpdir=""$base\temp"" -Djava.util.logging.config.file=""$base\conf\logging.properties"" -Djava.util.logging.manager=org.apache.juli.ClassLoaderLogManager -cp ""$Tomcat\bin\bootstrap.jar;$Tomcat\bin\tomcat-juli.jar"" org.apache.catalina.startup.Bootstrap $operation"
    $vars = $info.EnvironmentVariables
    $vars['DB_URL'] = "jdbc:postgresql://127.0.0.1:$DbPort/prism_$site"
    $vars['DB_USER'] = "prism_$site"
    $vars['DB_PASSWORD'] = $keys.$site
    $vars['LOCAL_DEMO'] = 'true'
    foreach ($name in $sites.Keys) {
        $vars[$name.ToUpper() + '_URL'] = "http://127.0.0.1:$($sites[$name])"
        if ($name -ne 'platform' -and ($site -eq 'platform' -or $name -eq $site)) {
            $vars[$name.ToUpper() + '_KEY'] = $keys.($name + 'Key')
        }
    }
    $proc = [System.Diagnostics.Process]::Start($info)
    if ($operation -eq 'stop') { $null = $proc.WaitForExit(10000) }
    else { $proc.Id | Set-Content "$base\process.id" }
}

function Test-PrismSite([string]$name) {
    try {
        $health = Invoke-RestMethod "http://127.0.0.1:$($sites[$name])/api/health" -TimeoutSec 2
        return ($health.ok -and $health.site -eq $name)
    } catch { return $false }
}

if ($Action -in 'stop','restart') {
    foreach ($site in $sites.Keys) {
        $pidFile = "$run\$site\process.id"
        if (Test-Path $pidFile) {
            $processId = [int](Get-Content $pidFile)
            if (Get-Process -Id $processId -ErrorAction SilentlyContinue) {
                Invoke-PrismSite $site stop
                Wait-Process -Id $processId -Timeout 20 -ErrorAction SilentlyContinue
                if (Get-Process -Id $processId -ErrorAction SilentlyContinue) { throw "Could not stop $site" }
            }
        }
    }
    if ($Action -eq 'stop') {
        if (Test-Path "$pgdata\postmaster.pid") { Invoke-PgTool pg_ctl @('stop','-D',$pgdata,'-m','fast','-w') }
        return
    }
}
Start-PrismDatabase
if ($Action -eq 'db') { return }
foreach ($site in $sites.Keys) {
    if ($Action -ne 'check' -and !(Test-PrismSite $site)) { Invoke-PrismSite $site start }
}
foreach ($site in $sites.Keys) {
    $deadline = (Get-Date).AddSeconds(40)
    while (!(Test-PrismSite $site)) {
        if ((Get-Date) -gt $deadline) { throw "Check $run\$site\logs" }
        Start-Sleep -Milliseconds 400
    }
    Write-Output "$site http://127.0.0.1:$($sites[$site])"
}
