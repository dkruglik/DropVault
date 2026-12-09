# DropVault setup script (Windows PowerShell 5.1+ or pwsh 7). Twin of scripts/dropvault.sh: the same
# subcommands, flags and exit codes (plan it-13). Run it as
#   powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 <subcommand>
# Output rule: PowerShell joins every uncaptured pipeline output into a function's return value, so human
# output goes through Write-Host, --json through [Console]::Out.WriteLine, every unused result is assigned
# to $null, and the Invoke-* functions return exactly one [int].
Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

$EXIT_OK = 0
$EXIT_PROOF_FAILED = 1
$EXIT_MISSING_PREREQ = 2
$EXIT_PORT_CONFLICT = 3
$EXIT_USER_ACTION = 4
$EXIT_DECLINED = 5
$EXIT_STACK_FAILED = 6
$EXIT_ELEVATION_NEEDED = 7
$EXIT_NOTHING_INSTALLABLE = 8
$EXIT_USAGE = 9
$EXIT_UNEXPECTED = 10

$RepoRoot = Split-Path -Parent $PSScriptRoot
# Test hook (DV_TEST=1 only): point the secrets folder at a temp directory.
function Get-SecretsDir {
  if ($env:DV_TEST -eq '1' -and -not [string]::IsNullOrEmpty($env:DV_SECRETS_DIR)) { return $env:DV_SECRETS_DIR }
  return (Join-Path $RepoRoot '.secrets')
}

$SUBCOMMANDS = 'doctor install-prereqs up dev seed reset urls proof logs down'
$VALUE_FLAGS = '--mode --item --os'
$FLAGS_doctor = '--json --mode'
$FLAGS_install_prereqs = '--item --yes --dry-run --os'
$FLAGS_up = ''
$FLAGS_dev = ''
$FLAGS_seed = ''
$FLAGS_reset = '--all --yes'
$FLAGS_urls = '--json --show-password'
$FLAGS_proof = ''
$FLAGS_logs = ''
$FLAGS_down = '--volumes'

$HANDLES = 'admin player1 player2 player3 player4 player5 player6 player7 player8 player9 player10'
$MIN_ENGINE = '25'
$MIN_COMPOSE = '2.24'
$MIN_DISK_BYTES = 4GB
$INSTALLABLE_IDS = 'git docker docker-engine wsl compose node'

$UsageText = @'
usage: powershell -ExecutionPolicy Bypass -File scripts\dropvault.ps1 <subcommand> [flags]
  doctor [--json] [--mode docker|dev]
  install-prereqs [--item <name>] [--yes] [--dry-run] [--os <windows|macos|linux-debian|linux-fedora>]
  up | dev | seed | reset [--all [--yes]]
  urls [--json] [--show-password]
  proof | logs [service] | down [--volumes]
'@

$script:Opt = @{}

function Stop-Usage {
  param([string]$Message)
  throw "DV_USAGE: $Message"
}

function Reset-Options {
  $script:Opt = @{ Sub = ''; Json = $false; Mode = 'docker'; Item = ''; Yes = $false; Dry = $false; Os = ''; All = $false; ShowPw = $false; Volumes = $false; Service = '' }
}

function Get-FlagsFor {
  param([string]$Sub)
  return [string](Get-Variable -Name ('FLAGS_' + ($Sub -replace '-', '_')) -ValueOnly)
}

function Set-Flag {
  param([string]$Flag, [string]$Value)
  switch ($Flag) {
    '--json' { $script:Opt.Json = $true }
    '--yes' { $script:Opt.Yes = $true }
    '--dry-run' { $script:Opt.Dry = $true }
    '--all' { $script:Opt.All = $true }
    '--show-password' { $script:Opt.ShowPw = $true }
    '--volumes' { $script:Opt.Volumes = $true }
    '--mode' {
      if ('docker', 'dev' -notcontains $Value) { Stop-Usage "bad --mode: $Value" }
      $script:Opt.Mode = $Value
    }
    '--item' { $script:Opt.Item = $Value }
    '--os' {
      if ('windows', 'macos', 'linux-debian', 'linux-fedora' -notcontains $Value) { Stop-Usage "bad --os: $Value" }
      $script:Opt.Os = $Value
    }
  }
}

function Test-PgPort {
  if ([string]::IsNullOrEmpty($env:DV_PG_PORT)) { return }
  $number = 0
  if ($env:DV_PG_PORT -notmatch '^[0-9]+$' -or -not [int]::TryParse($env:DV_PG_PORT, [ref]$number) -or $number -lt 1 -or $number -gt 65535) {
    Stop-Usage "DV_PG_PORT: bad value $($env:DV_PG_PORT)"
  }
}

function Test-CheckPorts {
  if ($env:DV_TEST -ne '1' -or [string]::IsNullOrEmpty($env:DV_CHECK_PORTS)) { return }
  foreach ($entry in $env:DV_CHECK_PORTS.Split(',')) {
    $number = 0
    if ($entry -notmatch '^[0-9]+$' -or -not [int]::TryParse($entry, [ref]$number) -or $number -lt 1 -or $number -gt 65535) {
      Stop-Usage "DV_CHECK_PORTS: bad value $entry"
    }
  }
}

function Read-FlagValue {
  param([string]$Flag, [bool]$HasValue, [string]$Value, [string[]]$Rest)
  $isValueFlag = (' ' + $VALUE_FLAGS + ' ').Contains(' ' + $Flag + ' ')
  if (-not $isValueFlag) {
    if ($HasValue) { Stop-Usage "$Flag takes no value" }
    return [pscustomobject]@{ Value = ''; Used = 0 }
  }
  $used = 0
  if (-not $HasValue) {
    if ($Rest.Count -eq 0) { Stop-Usage "$Flag needs a value" }
    $Value = $Rest[0]
    $used = 1
    if ($Value.StartsWith('--')) { Stop-Usage "$Flag needs a value" }
  }
  if ([string]::IsNullOrEmpty($Value)) { Stop-Usage "$Flag needs a value" }
  return [pscustomobject]@{ Value = $Value; Used = $used }
}

function Read-Arguments {
  param([string[]]$Arguments)
  Reset-Options
  if ($Arguments.Count -eq 0 -or [string]::IsNullOrEmpty($Arguments[0])) { Stop-Usage 'missing subcommand' }
  $sub = $Arguments[0]
  if (-not (' ' + $SUBCOMMANDS + ' ').Contains(' ' + $sub + ' ')) { Stop-Usage "unknown subcommand: $sub" }
  $script:Opt.Sub = $sub
  $allowed = ' ' + (Get-FlagsFor $sub) + ' '
  $i = 1
  while ($i -lt $Arguments.Count) {
    $flag = [string]$Arguments[$i]
    $i++
    $value = ''
    $hasValue = $false
    if ($flag.StartsWith('--') -and $flag.Contains('=')) {
      $value = $flag.Substring($flag.IndexOf('=') + 1)
      $flag = $flag.Substring(0, $flag.IndexOf('='))
      $hasValue = $true
    }
    if (-not $flag.StartsWith('-')) {
      if ($sub -eq 'logs' -and $script:Opt.Service -eq '') { $script:Opt.Service = $flag; continue }
      Stop-Usage "unexpected argument: $flag"
    }
    if (-not $allowed.Contains(' ' + $flag + ' ')) { Stop-Usage "unknown flag for ${sub}: $flag" }
    $rest = @()
    if ($i -lt $Arguments.Count) { $rest = @($Arguments[$i..($Arguments.Count - 1)]) }
    $read = Read-FlagValue $flag $hasValue $value $rest
    $i += $read.Used
    Set-Flag $flag $read.Value
  }
  Test-CheckPorts
  Test-PgPort
  if ($script:Opt.Os -ne '' -and -not $script:Opt.Dry -and $script:Opt.Os -ne 'windows' -and $env:DV_TEST -ne '1') {
    Stop-Usage "--os $($script:Opt.Os) can only be used with --dry-run on this host"
  }
}

function Test-FailHook {
  param([string]$Name)
  if ($env:DV_TEST -eq '1' -and $env:DV_TEST_FAIL_IN -eq $Name) { throw "DV_TEST_FAIL_IN=$Name" }
}

function Test-TtyIn {
  if ($env:DV_TEST -eq '1' -and -not [string]::IsNullOrEmpty($env:DV_TEST_TTY)) { return $true }
  return ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected)
}

function Test-TtyOut {
  if ($env:DV_TEST -eq '1' -and -not [string]::IsNullOrEmpty($env:DV_TEST_TTY)) { return $true }
  return (-not [Console]::IsOutputRedirected)
}

function Test-Tool {
  param([string]$Name)
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-Elevated {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Runs one native command and returns {Output; ExitCode}. Throws on a missing binary and, unless
# -AllowExit, on a non-zero exit. Stderr lines become plain text, so progress output never throws.
function Invoke-Native {
  param([string]$Exe, [string[]]$Arguments = @(), [switch]$AllowExit, [switch]$Show)
  if (-not (Get-Command $Exe -ErrorAction SilentlyContinue)) { throw "command not found: $Exe" }
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 0
  try {
    $lines = @(& $Exe @Arguments 2>&1 | ForEach-Object {
        $text = "$_"
        if ($Show) { Write-Host $text }
        $text
      })
  } finally {
    $ErrorActionPreference = $previous
  }
  $code = [int]$global:LASTEXITCODE
  if ($code -ne 0 -and -not $AllowExit) { throw "$Exe $($Arguments -join ' ') exited with code $code" }
  return [pscustomobject]@{ Output = $lines; ExitCode = $code }
}

function Invoke-Docker {
  param([string[]]$Arguments, [switch]$Show)
  return Invoke-Native 'docker' $Arguments -AllowExit -Show:$Show
}

function ConvertTo-VersionParts {
  param([string]$Text)
  $clean = ($Text.Trim() -replace '^v', '') -replace '[^0-9.].*$', ''
  $parts = @($clean.Split('.') | ForEach-Object { if ($_ -match '^[0-9]+$') { [int]$_ } else { 0 } })
  while ($parts.Count -lt 3) { $parts += 0 }
  return , $parts
}

function Test-VersionGe {
  param([string]$Actual, [string]$Required)
  $a = ConvertTo-VersionParts $Actual
  $b = ConvertTo-VersionParts $Required
  for ($i = 0; $i -lt 3; $i++) {
    if ($a[$i] -gt $b[$i]) { return $true }
    if ($a[$i] -lt $b[$i]) { return $false }
  }
  return $true
}

# The commands (one per element) that install or fix one item on one OS.
function Get-InstallCmds {
  param([string]$Item, [string]$Os)
  switch ("${Item}:$Os") {
    'git:windows' { return @('winget install -e --id Git.Git') }
    'git:macos' { return @('brew install git') }
    'git:linux-debian' { return @('sudo apt-get install -y git') }
    'git:linux-fedora' { return @('sudo dnf install -y git') }
    'wsl:windows' { return @('wsl --install') }
    'compose:windows' { return @('winget upgrade -e --id Docker.DockerDesktop') }
    'compose:macos' { return @('brew upgrade --cask docker') }
    'compose:linux-debian' { return @('sudo apt-get install -y docker-compose-plugin') }
    'compose:linux-fedora' { return @('sudo dnf install -y docker-compose-plugin') }
    'docker:windows' {
      return @('wsl --install', 'winget install -e --id Docker.DockerDesktop', 'Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"')
    }
    'docker:macos' { return @('brew install --cask docker', 'open -a Docker') }
    'docker:linux-debian' { return Get-DockerDebianCmds }
    'docker:linux-fedora' {
      return @(
        'sudo dnf -y install dnf-plugins-core',
        'sudo dnf config-manager addrepo --from-repofile=https://download.docker.com/linux/fedora/docker-ce.repo',
        'sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin',
        'sudo systemctl enable --now docker',
        'sudo usermod -aG docker "$USER"')
    }
    'docker-engine:windows' { return @('Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"') }
    'docker-engine:macos' { return @('open -a Docker') }
    'docker-engine:linux-debian' { return @('sudo systemctl start docker') }
    'docker-engine:linux-fedora' { return @('sudo systemctl start docker') }
    'node:windows' { return @('winget install -e --id Schniz.fnm', 'fnm install') }
    'node:macos' { return @('brew install fnm', 'fnm install') }
    'node:linux-debian' { return @('curl -fsSL https://fnm.vercel.app/install | bash', 'fnm install') }
    'node:linux-fedora' { return @('curl -fsSL https://fnm.vercel.app/install | bash', 'fnm install') }
  }
  return @()
}

function Get-DockerDebianCmds {
  return @(
    'sudo apt-get update',
    'sudo apt-get install -y ca-certificates curl',
    'sudo install -m 0755 -d /etc/apt/keyrings',
    'sudo curl -fsSL "https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg" -o /etc/apt/keyrings/docker.asc',
    'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null',
    'sudo apt-get update',
    'sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin',
    'sudo systemctl enable --now docker',
    'sudo usermod -aG docker "$USER"')
}

function Join-InstallCmds {
  param([string]$Item, [string]$Os)
  return (@(Get-InstallCmds $Item $Os) -join ' && ')
}

# ---------------------------------------------------------------- doctor

function New-Doctor {
  param([string]$Os)
  return @{ Os = $Os; Items = (New-Object System.Collections.ArrayList); Ports = (New-Object System.Collections.ArrayList); Missing = 0; Busy = 0; EngineUp = $false }
}

function Add-Item {
  param($Doctor, [string]$Id, [string]$Status, [string]$Detail, [bool]$Installable, [string]$Command)
  $null = $Doctor.Items.Add([pscustomobject]@{ id = $Id; status = $Status; detail = $Detail; installable = $Installable; command = $Command })
  if ($Status -eq 'fail') { $Doctor.Missing++ }
}

function Add-DockerItems {
  param($Doctor)
  $os = $Doctor.Os
  if (-not (Test-Tool 'docker')) {
    Add-Item $Doctor 'docker' 'fail' 'missing' $true (Join-InstallCmds 'docker' $os)
    Add-Item $Doctor 'docker-engine' 'skip' 'needs the Docker CLI' $true ''
    Add-Item $Doctor 'compose' 'skip' 'needs the Docker CLI' $true ''
    return
  }
  Add-Item $Doctor 'docker' 'ok' 'docker CLI found' $true ''
  $engine = Invoke-Docker @('version', '--format', '{{.Server.Version}}')
  $version = (@($engine.Output) -join '').Trim()
  if ($engine.ExitCode -eq 0 -and $version -ne '') {
    $Doctor.EngineUp = $true
    if (Test-VersionGe $version $MIN_ENGINE) {
      Add-Item $Doctor 'docker-engine' 'ok' "engine $version" $true ''
    } else {
      Add-Item $Doctor 'docker-engine' 'fail' "engine $version is older than $MIN_ENGINE" $true (Join-InstallCmds 'compose' $os)
    }
  } else {
    Add-Item $Doctor 'docker-engine' 'fail' 'engine not running' $true (Join-InstallCmds 'docker-engine' $os)
  }
  $compose = Invoke-Docker @('compose', 'version', '--short')
  $composeVersion = (@($compose.Output) -join '').Trim()
  if ($compose.ExitCode -ne 0 -or $composeVersion -eq '') {
    Add-Item $Doctor 'compose' 'fail' 'compose v2 missing' $true (Join-InstallCmds 'compose' $os)
  } elseif (Test-VersionGe $composeVersion $MIN_COMPOSE) {
    Add-Item $Doctor 'compose' 'ok' "compose $composeVersion" $true ''
  } else {
    Add-Item $Doctor 'compose' 'fail' "compose $composeVersion is older than $MIN_COMPOSE" $true (Join-InstallCmds 'compose' $os)
  }
}

function Add-WslItem {
  param($Doctor)
  $installCmd = Join-InstallCmds 'wsl' 'windows'
  if (-not (Test-Tool 'wsl')) {
    Add-Item $Doctor 'wsl' 'fail' 'missing' $true $installCmd
    return
  }
  $status = Invoke-Native 'wsl' @('--status') -AllowExit
  if ($status.ExitCode -eq 0) { Add-Item $Doctor 'wsl' 'ok' 'WSL2 available' $true '' } else { Add-Item $Doctor 'wsl' 'fail' 'WSL2 not set up' $true $installCmd }
}

function Add-DiskItem {
  param($Doctor)
  $free = -1
  try {
    $free = ([System.IO.DriveInfo]([System.IO.Path]::GetPathRoot($RepoRoot))).AvailableFreeSpace
  } catch {
    $free = -1
  }
  if ($free -lt 0) {
    Add-Item $Doctor 'disk' 'ok' 'free space unknown' $false ''
  } elseif ($free -ge $MIN_DISK_BYTES) {
    Add-Item $Doctor 'disk' 'ok' ('{0} GB free' -f [int]($free / 1GB)) $false ''
  } else {
    Add-Item $Doctor 'disk' 'fail' ('only {0} MB free, need 4 GB: free disk space' -f [int]($free / 1MB)) $false ''
  }
}

function Add-NodeItem {
  param($Doctor)
  $installCmd = Join-InstallCmds 'node' $Doctor.Os
  if (-not (Test-Tool 'node')) {
    Add-Item $Doctor 'node' 'fail' 'missing' $true $installCmd
    return
  }
  $version = (@((Invoke-Native 'node' @('--version') -AllowExit).Output) -join '').Trim()
  if ((ConvertTo-VersionParts $version)[0] -ne 24) {
    Add-Item $Doctor 'node' 'fail' "node $version, need 24" $true $installCmd
  } elseif (-not (Test-Tool 'npm')) {
    Add-Item $Doctor 'node' 'fail' 'npm missing' $true $installCmd
  } else {
    Add-Item $Doctor 'node' 'ok' "node $version" $true ''
  }
}

function Get-PortList {
  if ($env:DV_TEST -eq '1' -and -not [string]::IsNullOrEmpty($env:DV_CHECK_PORTS)) { return @($env:DV_CHECK_PORTS.Split(',')) }
  $pg = '5432'
  if (-not [string]::IsNullOrEmpty($env:DV_PG_PORT)) { $pg = $env:DV_PG_PORT }
  return @('5173', '8080', '8081', '8025', $pg)
}

function Test-PortBusy {
  param([int]$Port)
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $connect = $client.ConnectAsync('127.0.0.1', $Port)
    return ($connect.Wait(500) -and $client.Connected)
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

# Returns the owning process name and id, or $null when unknown (no tool, no row, unreadable process).
function Get-PortOwner {
  param([int]$Port)
  if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { return $null }
  $row = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) | Select-Object -First 1
  if ($null -eq $row) { return $null }
  $process = Get-Process -Id $row.OwningProcess -ErrorAction SilentlyContinue
  if ($null -eq $process) { return $null }
  return [pscustomobject]@{ Name = [string]$process.ProcessName; Id = [int]$row.OwningProcess }
}

function Add-PortItem {
  param($Doctor, [string]$Port, [string]$OwnPorts)
  $row = { param($status, $detail) $null = $Doctor.Ports.Add([pscustomobject]@{ port = [int]$Port; status = $status; detail = $detail }) }
  if (-not (Test-PortBusy ([int]$Port))) { & $row 'ok' 'free'; return }
  if ($OwnPorts.Contains(":$Port->")) { & $row 'ok' 'in use by dropvault (OK)'; return }
  $Doctor.Busy++
  $owner = Get-PortOwner ([int]$Port)
  if ($null -eq $owner) {
    & $row 'fail' 'in use; owner unknown (run as the owning user or with sudo to see it)'
  } elseif ($owner.Name -eq 'node') {
    & $row 'fail' "in use by node (pid $($owner.Id)); a dev session may already be running: stop it with Ctrl+C in its terminal"
  } else {
    & $row 'fail' "in use by $($owner.Name) (pid $($owner.Id))"
  }
}

function Add-PortItems {
  param($Doctor)
  $own = ''
  if ($Doctor.EngineUp) {
    $ps = Invoke-Docker @('ps', '--filter', 'label=com.docker.compose.project=dropvault', '--format', '{{.Ports}}')
    if ($ps.ExitCode -eq 0) { $own = (@($ps.Output) -join "`n") }
  }
  foreach ($port in (Get-PortList)) { Add-PortItem $Doctor ([string]$port) $own }
}

function Write-DoctorText {
  param($Doctor, [string]$Mode)
  Write-Host "DropVault doctor (os: $($Doctor.Os), mode: $Mode)"
  $labels = @{ ok = ' OK '; fail = 'FAIL'; skip = 'SKIP' }
  foreach ($item in $Doctor.Items) {
    Write-Host "  [$($labels[$item.status])] $($item.id): $($item.detail)"
    if ($item.status -eq 'fail' -and $item.command -ne '') { Write-Host "         fix: $($item.command)" }
  }
  foreach ($port in $Doctor.Ports) { Write-Host "  [$($labels[$port.status])] port $($port.port): $($port.detail)" }
}

function Invoke-Doctor {
  Test-FailHook 'doctor'
  $doctor = New-Doctor 'windows'
  Add-Item $doctor 'git' $(if (Test-Tool 'git') { 'ok' } else { 'fail' }) $(if (Test-Tool 'git') { 'installed' } else { 'missing' }) $true $(if (Test-Tool 'git') { '' } else { Join-InstallCmds 'git' 'windows' })
  Add-WslItem $doctor
  Add-DockerItems $doctor
  Add-DiskItem $doctor
  if ($script:Opt.Mode -eq 'dev') { Add-NodeItem $doctor }
  Add-PortItems $doctor
  $code = $EXIT_OK
  if ($doctor.Busy -gt 0) { $code = $EXIT_PORT_CONFLICT }
  if ($doctor.Missing -gt 0) { $code = $EXIT_MISSING_PREREQ }
  if ($script:Opt.Json) {
    $report = [ordered]@{ os = $doctor.Os; mode = $script:Opt.Mode; exit = $code; items = @($doctor.Items); ports = @($doctor.Ports) }
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $report -Depth 5 -Compress))
  } else {
    Write-DoctorText $doctor $script:Opt.Mode
  }
  return [int]$code
}

# ---------------------------------------------------------------- install-prereqs

function Get-ReportOnlyAdvice {
  param([string]$Item)
  switch ($Item) {
    'disk' { return 'disk: free at least 4 GB on the drive that holds the repository; the script cannot do that for you' }
    'ports' { return 'ports: stop the program that holds the port (doctor names it), or set DV_PG_PORT for PostgreSQL' }
  }
  return "unknown item: $Item; valid ids: $INSTALLABLE_IDS (report-only: disk ports)"
}

function Read-Confirmation {
  if ($script:Opt.Yes) { return $true }
  if (-not (Test-TtyIn)) {
    [Console]::Error.WriteLine('no terminal and no --yes: nothing was run')
    return $false
  }
  $answer = Read-Host 'Run these commands? [y/N]'
  return ($answer -match '^(y|yes)$')
}

function Invoke-InstallCommand {
  param([string]$Command)
  $interactive = Test-TtyIn
  if ($Command.StartsWith('winget') -or $Command.StartsWith('wsl ')) {
    if (-not $interactive -and -not (Test-Elevated) -and $Command -match 'wsl|Docker') { return $EXIT_ELEVATION_NEEDED }
    if ($interactive -and -not (Test-Elevated) -and $Command -match 'wsl --install|Docker.DockerDesktop') {
      $process = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-Command', $Command) -Verb RunAs -Wait -PassThru
      return $(if ($process.ExitCode -eq 0) { $EXIT_OK } else { $EXIT_MISSING_PREREQ })
    }
  }
  if (-not $interactive -and $Command -match '^winget (install|upgrade) ') {
    $Command = $Command + ' --accept-source-agreements --accept-package-agreements'
  }
  $global:LASTEXITCODE = 0
  # Out-Host keeps the command's output out of this function's return value (it must return one [int]).
  Invoke-Expression $Command | Out-Host
  if ($global:LASTEXITCODE -ne 0) { return $EXIT_MISSING_PREREQ }
  return $EXIT_OK
}

function Invoke-ItemCommands {
  param([string[]]$Commands)
  foreach ($command in $Commands) {
    $code = Invoke-InstallCommand $command
    if ($code -eq $EXIT_ELEVATION_NEEDED) {
      [Console]::Error.WriteLine('elevation needed: run the commands above in an administrator PowerShell, then rerun doctor')
      return $EXIT_ELEVATION_NEEDED
    }
    if ($code -ne $EXIT_OK) {
      [Console]::Error.WriteLine("command failed: $command")
      return $EXIT_MISSING_PREREQ
    }
  }
  return $EXIT_OK
}

function Get-ItemCommands {
  param([string]$Item, [string]$Os)
  if ($Item -eq 'docker-engine' -and $script:Opt.Os -eq '' -and (Test-Tool 'docker')) {
    $engine = Invoke-Docker @('version', '--format', '{{.Server.Version}}')
    if ($engine.ExitCode -eq 0) { return @(Get-InstallCmds 'compose' $Os) }
  }
  return @(Get-InstallCmds $Item $Os)
}

function Invoke-PrereqItem {
  param([string]$Item, [string]$Os)
  $commands = @(Get-ItemCommands $Item $Os)
  Write-Host "== $Item ($Os)"
  foreach ($command in $commands) { Write-Host "  `$ $command" }
  if ($script:Opt.Dry) { return [int]$EXIT_OK }
  if ($Os -ne 'windows') {
    [Console]::Error.WriteLine('use scripts/dropvault.sh on macOS and Linux')
    return [int]$EXIT_USAGE
  }
  if (-not (Read-Confirmation)) { return [int]$EXIT_DECLINED }
  $code = Invoke-ItemCommands $commands
  if ($code -ne $EXIT_OK) { return [int]$code }
  if ($Item -in @('docker', 'wsl')) {
    Write-Host 'user action needed: reboot or re-login, accept the Docker Desktop first-run dialog, then rerun doctor'
    return [int]$EXIT_USER_ACTION
  }
  if ($Item -eq 'docker-engine') {
    $info = Invoke-Docker @('info')
    if ($info.ExitCode -ne 0) {
      Write-Host 'the engine does not answer yet: wait for it to start, then rerun doctor'
      return [int]$EXIT_USER_ACTION
    }
  }
  return [int]$EXIT_OK
}

# Returns @{ Items = string[]; ReportOnly = int } for the chosen scope, or $null after printing advice (exit 8).
function Select-PrereqItems {
  param([string]$Os)
  $item = $script:Opt.Item
  if ($item -ne '') {
    if (-not (' ' + $INSTALLABLE_IDS + ' ').Contains(' ' + $item + ' ')) { Write-Host (Get-ReportOnlyAdvice $item); return $null }
    if ($item -eq 'wsl' -and $Os -ne 'windows') { Write-Host 'wsl: Windows only'; return $null }
    return @{ Items = @($item); ReportOnly = 0 }
  }
  if ($script:Opt.Os -ne '' -and $script:Opt.Dry) {
    $all = @('git', 'docker', 'docker-engine', 'compose', 'node')
    if ($Os -eq 'windows') { $all += 'wsl' }
    return @{ Items = $all; ReportOnly = 0 }
  }
  $doctor = New-Doctor $Os
  Add-Item $doctor 'git' $(if (Test-Tool 'git') { 'ok' } else { 'fail' }) '' $true ''
  Add-DockerItems $doctor
  Add-DiskItem $doctor
  $missing = @($doctor.Items | Where-Object { $_.status -eq 'fail' })
  return @{ Items = @($missing | Where-Object { $_.installable } | ForEach-Object { $_.id }); ReportOnly = @($missing | Where-Object { -not $_.installable }).Count }
}

function Invoke-InstallPrereqs {
  Test-FailHook 'install-prereqs'
  $os = $script:Opt.Os
  if ($os -eq '') { $os = 'windows' }
  $selection = Select-PrereqItems $os
  if ($null -eq $selection) { return [int]$EXIT_NOTHING_INSTALLABLE }
  if ($selection.Items.Count -eq 0) {
    if ($selection.ReportOnly -gt 0) {
      Write-Host 'only report-only items are missing (free disk space); the script cannot fix them'
      return [int]$EXIT_NOTHING_INSTALLABLE
    }
    Write-Host 'nothing to install'
    return [int]$EXIT_OK
  }
  $failed = $false
  $action = $false
  $declined = $false
  foreach ($item in $selection.Items) {
    $code = Invoke-PrereqItem $item $os
    if ($code -eq $EXIT_ELEVATION_NEEDED -or $code -eq $EXIT_USAGE) { return [int]$code }
    if ($code -eq $EXIT_MISSING_PREREQ) { $failed = $true }
    if ($code -eq $EXIT_USER_ACTION) { $action = $true }
    if ($code -eq $EXIT_DECLINED) { $declined = $true }
  }
  if ($failed) { return [int]$EXIT_MISSING_PREREQ }
  if ($action) { return [int]$EXIT_USER_ACTION }
  if ($declined) { return [int]$EXIT_DECLINED }
  return [int]$EXIT_OK
}

# ---------------------------------------------------------------- stack subcommands

function Get-SecretsHash {
  if (-not (Test-Path -LiteralPath (Get-SecretsDir))) { return '' }
  $files = @(Get-ChildItem -LiteralPath (Get-SecretsDir) -Directory | ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -File })
  $lines = @($files | Sort-Object FullName | ForEach-Object { $_.Directory.Name + '/' + $_.Name + ' ' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash })
  return ($lines -join "`n")
}

function Write-FailureLogs {
  $ps = Invoke-Docker @('compose', 'ps', '--all', '--format', '{{.Service}} {{.State}} {{.ExitCode}} {{.Health}}')
  $services = @()
  foreach ($line in @($ps.Output)) {
    $f = ([string]$line).Split(' ')
    if ($f.Count -ge 4 -and (($f[1] -eq 'exited' -and $f[2] -ne '0') -or $f[3] -eq 'unhealthy' -or $f[1] -eq 'restarting')) { $services += $f[0] }
  }
  if ($services.Count -eq 0) {
    $null = Invoke-Docker @('compose', 'logs', '--tail', '50', '--no-color') -Show
    return
  }
  foreach ($service in $services) {
    Write-Host "--- $service (last 50 log lines)"
    $null = Invoke-Docker @('compose', 'logs', '--tail', '50', '--no-color', $service) -Show
  }
}

function Stop-StackFailed {
  param([string]$Message)
  [Console]::Error.WriteLine($Message)
  Write-FailureLogs
  return [int]$EXIT_STACK_FAILED
}

function Invoke-Up {
  Test-FailHook 'up'
  $doctorCode = Invoke-Doctor
  if ($doctorCode -ne $EXIT_OK) { return [int]$doctorCode }
  $null = New-Item -ItemType Directory -Force -Path (Get-SecretsDir)
  $before = Get-SecretsHash
  if ((Invoke-Docker @('compose', 'up', '-d', '--build', '--wait') -Show).ExitCode -ne 0) { return Stop-StackFailed 'docker compose up failed' }
  $after = Get-SecretsHash
  if ($before -ne '' -and $before -ne $after) {
    Write-Host 'secrets changed: recreating backend and mock-pay with the new values'
    if ((Invoke-Docker @('compose', 'up', '-d', '--wait', '--force-recreate', '--no-deps', 'backend', 'mock-pay') -Show).ExitCode -ne 0) {
      return Stop-StackFailed 'recreating backend and mock-pay failed'
    }
  }
  return [int](Invoke-Urls)
}

# Returns $false when `fnm use` fails (reported as a stack failure, like in dropvault.sh).
function Invoke-LoadFnm {
  if (-not (Test-Tool 'fnm')) { return $true }
  $fnmEnv = Invoke-Native 'fnm' @('env', '--use-on-cd')
  Invoke-Expression ((@($fnmEnv.Output) -join "`n")) | Out-Host
  return ((Invoke-Native 'fnm' @('use') -AllowExit -Show).ExitCode -eq 0)
}

function Invoke-Dev {
  Test-FailHook 'dev'
  $script:Opt.Mode = 'dev'
  $doctorCode = Invoke-Doctor
  if ($doctorCode -ne $EXIT_OK) { return [int]$doctorCode }
  $null = New-Item -ItemType Directory -Force -Path (Get-SecretsDir)
  if ((Invoke-Docker @('compose', 'stop', 'web', 'backend', 'mock-pay') -Show).ExitCode -ne 0) { return Stop-StackFailed 'could not stop the Docker web, backend and mock-pay' }
  if (-not (Invoke-LoadFnm)) { return Stop-StackFailed 'fnm use failed' }
  $steps = @(
    @('npm', @('ci'), 'npm ci failed'),
    @('docker', @('compose', 'up', '-d', '--wait', 'postgres', 'mailpit'), 'docker compose up failed'),
    @('node', @('scripts/with-host-env.mjs', 'npm', 'run', 'db:migrate', '-w', 'backend'), 'db:migrate failed'),
    @('node', @('scripts/with-host-env.mjs', 'npm', 'run', 'db:seed', '-w', 'backend'), 'db:seed failed'))
  foreach ($step in $steps) {
    if ((Invoke-Native $step[0] $step[1] -AllowExit -Show).ExitCode -ne 0) { return Stop-StackFailed $step[2] }
  }
  # Not through Invoke-Native: the long-running runner must own the console (Ctrl+C) and stream its output.
  if (-not (Test-Tool 'node')) { throw 'command not found: node' }
  $global:LASTEXITCODE = 0
  & node scripts/dev.mjs | Out-Host
  return [int]$global:LASTEXITCODE
}

function Invoke-SeedReset {
  Test-FailHook $script:Opt.Sub
  $script = 'db:seed'
  if ($script:Opt.Sub -eq 'reset') { $script = 'demo:reset' }
  if ((Invoke-Docker @('compose', 'run', '--rm', 'migrate', 'npm', 'run', $script) -Show).ExitCode -ne 0) { return Stop-StackFailed "$script failed" }
  return [int]$EXIT_OK
}

function Invoke-ResetAll {
  Test-FailHook 'reset'
  $doctorCode = Invoke-Doctor
  if ($doctorCode -ne $EXIT_OK) { return [int]$doctorCode }
  if (-not $script:Opt.Yes) {
    if (-not (Test-TtyIn)) {
      [Console]::Error.WriteLine('reset --all deletes the database and .secrets/. No terminal and no --yes: nothing was done')
      return [int]$EXIT_DECLINED
    }
    $answer = Read-Host 'Delete the database volume and .secrets/ and start fresh? [y/N]'
    if ($answer -notmatch '^(y|yes)$') { return [int]$EXIT_DECLINED }
  }
  if ((Invoke-Docker @('compose', 'down', '--volumes') -Show).ExitCode -ne 0) { return Stop-StackFailed 'docker compose down failed' }
  if (Test-Path -LiteralPath (Get-SecretsDir)) { Remove-Item -LiteralPath (Get-SecretsDir) -Recurse -Force }
  return [int](Invoke-Up)
}

function Invoke-Urls {
  Test-FailHook 'urls'
  $handles = @($HANDLES.Split(' '))
  if ($script:Opt.Json) {
    $report = [ordered]@{
      frontend = 'http://localhost:5173'; backend = 'http://localhost:8080'; backendHealth = 'http://localhost:8080/healthz'
      mockPay = 'http://localhost:8081'; mailpit = 'http://localhost:8025'; handles = $handles
    }
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $report -Depth 4 -Compress))
    return [int]$EXIT_OK
  }
  Write-Host 'Frontend     http://localhost:5173'
  Write-Host 'Backend API  http://localhost:8080 (health: http://localhost:8080/healthz)'
  Write-Host 'Mock pay     http://localhost:8081'
  Write-Host 'Mailpit      http://localhost:8025'
  Write-Host ('Logins       ' + ($handles -join ', '))
  $passwordFile = Join-Path (Get-SecretsDir) 'demo_password'
  if ($script:Opt.ShowPw -or (Test-TtyOut)) {
    if (Test-Path -LiteralPath $passwordFile) { Write-Host ('Password     ' + (Get-Content -LiteralPath $passwordFile -Raw).Trim()) } else { Write-Host 'Password     (not generated yet: run up first)' }
  } else {
    Write-Host "Password     not shown here; run 'scripts\dropvault.ps1 urls' in your own terminal or read .secrets\demo_password"
  }
  return [int]$EXIT_OK
}

function Test-ServiceHealthy {
  param([string]$Service)
  $ps = Invoke-Docker @('ps', '--filter', 'label=com.docker.compose.project=dropvault', '--filter', "label=com.docker.compose.service=$Service", '--filter', 'health=healthy', '--format', '{{.Names}}')
  return ($ps.ExitCode -eq 0 -and (@($ps.Output) -join '').Trim() -ne '')
}

function Invoke-Proof {
  Test-FailHook 'proof'
  foreach ($service in @('backend', 'mock-pay')) {
    if (-not (Test-ServiceHealthy $service)) {
      [Console]::Error.WriteLine('stack not running, run up')
      [Console]::Error.WriteLine('the proof tests run against the Docker stack: in dev mode stop dev with Ctrl+C, then run up')
      return [int]$EXIT_STACK_FAILED
    }
  }
  if ((Invoke-Docker @('compose', '--profile', 'tools', 'run', '--rm', 'proof') -Show).ExitCode -eq 0) { return [int]$EXIT_OK }
  return [int]$EXIT_PROOF_FAILED
}

function Invoke-Logs {
  Test-FailHook 'logs'
  $logArgs = @('compose', 'logs', '--tail', '200', '--no-color')
  if ($script:Opt.Service -ne '') { $logArgs += $script:Opt.Service }
  $null = Invoke-Docker $logArgs -Show
  return [int]$EXIT_OK
}

function Invoke-Down {
  Test-FailHook 'down'
  $downArgs = @('compose', 'down')
  if ($script:Opt.Volumes) { $downArgs += '--volumes' }
  if ((Invoke-Docker $downArgs -Show).ExitCode -ne 0) { return Stop-StackFailed 'docker compose down failed' }
  return [int]$EXIT_OK
}

function Invoke-Subcommand {
  switch ($script:Opt.Sub) {
    'doctor' { return [int](Invoke-Doctor) }
    'install-prereqs' { return [int](Invoke-InstallPrereqs) }
    'up' { return [int](Invoke-Up) }
    'dev' { return [int](Invoke-Dev) }
    'seed' { return [int](Invoke-SeedReset) }
    'reset' { if ($script:Opt.All) { return [int](Invoke-ResetAll) } else { return [int](Invoke-SeedReset) } }
    'urls' { return [int](Invoke-Urls) }
    'proof' { return [int](Invoke-Proof) }
    'logs' { return [int](Invoke-Logs) }
    'down' { return [int](Invoke-Down) }
  }
  return [int]$EXIT_USAGE
}

function Invoke-Main {
  param([object[]]$Arguments)
  try {
    Read-Arguments @($Arguments | ForEach-Object { [string]$_ })
    Set-Location -LiteralPath $RepoRoot
    $code = Invoke-Subcommand
    return [int]$code
  } catch {
    $message = $_.Exception.Message
    if ($message.StartsWith('DV_USAGE: ')) {
      [Console]::Error.WriteLine($message.Substring(10))
      [Console]::Error.WriteLine($UsageText)
      return [int]$EXIT_USAGE
    }
    [Console]::Error.WriteLine(('unexpected error at line {0}: {1}' -f $_.InvocationInfo.ScriptLineNumber, $message))
    return [int]$EXIT_UNEXPECTED
  }
}

if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-Main $args) }
