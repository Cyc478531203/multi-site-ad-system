param(
    [ValidateSet('start', 'stop', 'restart', 'check', 'db')][string]$Action = 'start',
    [string]$Tomcat = $env:CATALINA_HOME,
    [string]$Postgres = $env:PG_BIN,
    [string]$Jdk = $env:JAVA_HOME,
    [switch]$Rehearsal,
    [int]$DbPort = 55439,
    [ValidateRange(1,600)][int]$StartupTimeoutSeconds = 120
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$run = Join-Path $PSScriptRoot '.run'
$sites = [ordered]@{platform=4311; shop=4310; news=4312; feed=4313}
$accounts = @('seller','admin','shop','news','feed')
if ($Rehearsal) {
    if ($PSBoundParameters.ContainsKey('DbPort')) { throw 'Rehearsal uses a dedicated database port (55440).' }
    $DbPort = 55440
    $run = Join-Path $run 'rehearsal'
    $sites = [ordered]@{platform=4411; shop=4410; news=4412; feed=4413}
}
if (!$Tomcat) { $Tomcat = '..\.tools\lab1\apache-tomcat-10.1.62' }
if (!$Postgres) { $Postgres = '..\.tools\postgresql\pgsql\bin' }
if (!$Jdk) { $Jdk = '..\.tools\lab1\jdk-17.0.21.1+2' }
$Tomcat = (Resolve-Path $Tomcat).Path
$Postgres = (Resolve-Path $Postgres).Path
$Jdk = (Resolve-Path $Jdk).Path
$pgdata = Join-Path $run 'pgdata'
$secrets = Join-Path $run 'secrets.json'
$startHint = '.\local.ps1 start'
if ($Rehearsal) { $startHint += ' -Rehearsal' }
if ($Action -eq 'check' -and (!(Test-Path $secrets) -or !(Test-Path "$pgdata\PG_VERSION"))) {
    throw "This environment has not been initialized. Run $startHint first."
}
if ($Action -eq 'stop' -and !(Test-Path $secrets) -and !(Test-Path "$pgdata\PG_VERSION")) { return }
if ($Action -in 'start','restart') {
    $missing = @($sites.Keys | Where-Object { !(Test-Path "$_\target\$_.war") })
    if ($missing.Count) {
        if (!(Test-Path 'pom.xml')) { throw "Incomplete local package. Missing WARs: $($missing -join ', ')" }
        & "$PSScriptRoot\build.ps1" -Jdk $Jdk
    }
}
$null = New-Item -ItemType Directory -Force -Path $run
if ((Test-Path "$pgdata\PG_VERSION") -and !(Test-Path $secrets)) {
    throw "Restore the original secrets for $pgdata before continuing."
}
if (!(Test-Path $secrets)) {
    $keys = @{}
    $names = @('postgres','platform','shop','news','feed','shopKey','newsKey','feedKey','shutdown')
    if ($Rehearsal) { $names += $accounts | ForEach-Object { $_ + 'Password' } }
    foreach ($key in $names) {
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
        if ($Action -eq 'check') { throw "Database is not running. Run $startHint first." }
        Invoke-PgTool pg_ctl @('start','-D',$pgdata,'-l',"$run\postgres.log",'-o',"-p $DbPort -h 127.0.0.1",'-w')
    }
    $oldPassword = $env:PGPASSWORD
    try {
        $env:PGPASSWORD = $keys.postgres
        $options = @('-X','-h','127.0.0.1','-p',"$DbPort",'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-At')
        $provision = if ($Action -ne 'check') { $sites.Keys }
        foreach ($site in $provision) {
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
    # Never forward a shell's production endpoint or another site's credentials.
    foreach ($key in 'PLATFORM_INTERNAL_URL','PGPASSWORD','SHOP_KEY','NEWS_KEY','FEED_KEY') {
        $vars.Remove($key)
    }
    foreach ($account in $accounts) {
        $key = $account.ToUpperInvariant() + '_PASSWORD'
        $vars.Remove($key)
        if ($Rehearsal -and (($site -eq 'shop' -and $account -eq 'seller') -or
                             ($site -eq 'platform' -and $account -ne 'seller'))) {
            $vars[$key] = $keys.($account + 'Password')
        }
    }
    $vars['DB_URL'] = "jdbc:postgresql://127.0.0.1:$DbPort/prism_$site"
    $vars['DB_USER'] = "prism_$site"
    $vars['DB_PASSWORD'] = $keys.$site
    $vars['LOCAL_DEMO'] = if ($Rehearsal) { 'false' } else { 'true' }
    foreach ($name in $sites.Keys) {
        $vars[$name.ToUpperInvariant() + '_URL'] = "http://127.0.0.1:$($sites[$name])"
        if ($name -ne 'platform' -and ($site -eq 'platform' -or $name -eq $site)) {
            $vars[$name.ToUpperInvariant() + '_KEY'] = $keys.($name + 'Key')
        }
    }
    $proc = [System.Diagnostics.Process]::Start($info)
    if ($operation -eq 'stop') { $null = $proc.WaitForExit(10000) }
    else { $proc.Id | Set-Content "$base\process.id" }
}

function Test-PrismSite([string]$name) {
    try {
        $baseUrl = "http://127.0.0.1:$($sites[$name])/api"
        $health = Invoke-RestMethod "$baseUrl/health" -TimeoutSec 2 -UseBasicParsing
        if (!$health.ok -or $health.site -ne $name) { return $false }
        $config = Invoke-RestMethod "$baseUrl/config" -TimeoutSec 2 -UseBasicParsing
        $expected = [ordered]@{
            shop = "http://127.0.0.1:$($sites.shop)"
            platform = "http://127.0.0.1:$($sites.platform)"
            news = "http://127.0.0.1:$($sites.news)"
            feed = "http://127.0.0.1:$($sites.feed)"
            site = $name
            demo = !$Rehearsal
        }
        $actualNames = @($config.PSObject.Properties.Name)
        if ($actualNames.Count -ne $expected.Count) { return $false }
        foreach ($key in $expected.Keys) {
            if ($key -cnotin $actualNames -or ![object]::Equals($config.$key, $expected[$key])) { return $false }
        }
        return $true
    } catch { return $false }
}

function Get-PrismProcessId([string]$site) {
    $pidFile = Join-Path $run "$site\process.id"
    if (!(Test-Path -LiteralPath $pidFile)) { return }
    $processId = [int](Get-Content -LiteralPath $pidFile)
    $java = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$processId AND Name='java.exe'"
    # Windows can reuse a PID after a reboot. Match this Tomcat instance as well.
    if ($java.CommandLine -and $java.CommandLine.Contains("-Dcatalina.base=`"$run\$site`"")) {
        return $processId
    }
}

if ($Action -in 'start','restart','check') {
    # A second extracted copy must not accidentally use the first copy's sites.
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port
    foreach ($site in $sites.Keys) {
        $port = $sites[$site]
        if (!(Get-PrismProcessId $site)) {
            if ($port -in $listeners -or ($port + 1000) -in $listeners) {
                throw "Port for $site is already in use. Check $port and $($port + 1000)."
            }
            if ($Action -eq 'check') { throw "$site is not running. Run $startHint first." }
        }
    }
}
if ($Action -in 'stop','restart') {
    foreach ($site in $sites.Keys) {
        $processId = Get-PrismProcessId $site
        if (!$processId) { continue }
        Invoke-PrismSite $site stop
        Wait-Process -Id $processId -Timeout 20 -ErrorAction SilentlyContinue
        if (Get-PrismProcessId $site) { throw "Could not stop $site" }
    }
    if ($Action -eq 'stop') {
        if (Test-Path "$pgdata\postmaster.pid") { Invoke-PgTool pg_ctl @('stop','-D',$pgdata,'-m','fast','-w') }
        return
    }
}
Start-PrismDatabase
if ($Action -eq 'db') { return }
if ($Action -ne 'check') {
    foreach ($site in $sites.Keys) {
        if (!(Test-PrismSite $site) -and !(Get-PrismProcessId $site)) {
            Invoke-PrismSite $site start
        }
    }
}

# All four instances start in parallel. Give them a single readiness window.
$timer = [System.Diagnostics.Stopwatch]::StartNew()
$pending = @($sites.Keys)
while ($pending.Count -gt 0) {
    foreach ($site in $pending) {
        if (Test-PrismSite $site) {
            Write-Output "$site http://127.0.0.1:$($sites[$site])"
            $pending = @($pending | Where-Object { $_ -ne $site })
        } elseif (!(Get-PrismProcessId $site)) {
            throw "$site exited before becoming ready. Check $run\$site\logs"
        }
    }
    if (!$pending.Count) { break }
    if ($timer.Elapsed.TotalSeconds -ge $StartupTimeoutSeconds) {
        throw "Health check timed out after $StartupTimeoutSeconds seconds. Pending: $($pending -join ', '). Check $run\<site>\logs"
    }
    Start-Sleep -Milliseconds 400
}
