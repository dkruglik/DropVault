# Pester tests for scripts\dropvault.ps1 (run on the Windows CI runner: Invoke-Pester scripts\tests\doctor.ps1.Tests.ps1).
# The script is dot-sourced, so nothing runs until a test calls Invoke-Main. Native tools are simulated by
# mocking the script function Invoke-Native; Get-NetTCPConnection and Get-Process are mocked as well.

BeforeAll {
  . (Join-Path $PSScriptRoot '..\dropvault.ps1')

  function Start-TestListener {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Parse('127.0.0.1'), 0)
    $listener.Start()
    return $listener
  }
}

Describe 'doctor port owners' {
  BeforeEach {
    $script:Lines = @()
    $script:Listener = Start-TestListener
    $env:DV_TEST = '1'
    $env:DV_CHECK_PORTS = [string]$script:Listener.LocalEndpoint.Port
    Mock Write-Host { $script:Lines += [string]$Object }
    Mock Test-Tool { $true }
    Mock Invoke-Native { [pscustomobject]@{ Output = @('27.0.1'); ExitCode = 0 } }
    Mock Invoke-Native { [pscustomobject]@{ Output = @('v24.1.0'); ExitCode = 0 } } -ParameterFilter { $Exe -eq 'node' }
    Mock Get-NetTCPConnection { [pscustomobject]@{ OwningProcess = 4242 } }
  }
  AfterEach {
    $script:Listener.Stop()
    Remove-Item Env:\DV_TEST, Env:\DV_CHECK_PORTS -ErrorAction SilentlyContinue
  }

  It 'names the owning process and exits 3' {
    Mock Get-Process { [pscustomobject]@{ ProcessName = 'chrome' } }
    Invoke-Main @('doctor') | Should -Be 3
    ($script:Lines -join "`n") | Should -Match 'in use by chrome \(pid 4242\)'
  }

  It 'says owner unknown when the process is not readable and exits 3' {
    Mock Get-Process { $null }
    Invoke-Main @('doctor') | Should -Be 3
    ($script:Lines -join "`n") | Should -Match 'owner unknown'
  }

  It 'adds the Ctrl+C hint for a node owner in docker mode and in dev mode' {
    Mock Get-Process { [pscustomobject]@{ ProcessName = 'node' } }
    foreach ($mode in 'docker', 'dev') {
      $script:Lines = @()
      Invoke-Main @('doctor', '--mode', $mode) | Should -Be 3
      ($script:Lines -join "`n") | Should -Match 'stop it with Ctrl\+C in its terminal'
    }
  }

  It 'returns 10, never 1, when Get-Process throws' {
    Mock Get-Process { throw 'boom' }
    Invoke-Main @('doctor') | Should -Be 10
  }
}

Describe 'usage errors and unexpected errors' {
  BeforeEach {
    Mock Write-Host {}
    $env:DV_TEST = '1'
  }
  AfterEach {
    Remove-Item Env:\DV_TEST, Env:\DV_CHECK_PORTS, Env:\DV_TEST_FAIL_IN -ErrorAction SilentlyContinue
  }

  It 'returns 9 for <argv>' -ForEach @(
    @{ argv = @('bogus') }
    @{ argv = @('install-prereqs', '--item') }
    @{ argv = @('doctor', '--mode', 'bad') }
    @{ argv = @('up', '--nope') }
    @{ argv = @('install-prereqs', '--item', '--yes') }
  ) {
    Mock Invoke-Native { throw 'a native command ran before the usage check' }
    Invoke-Main $argv | Should -Be 9
    Should -Invoke Invoke-Native -Times 0
  }

  It 'returns 9 for a bad DV_CHECK_PORTS with DV_TEST=1' {
    $env:DV_CHECK_PORTS = 'abc'
    Invoke-Main @('doctor') | Should -Be 9
  }

  It 'returns 9 for a non-numeric DV_PG_PORT' {
    $env:DV_PG_PORT = 'abc'
    try { Invoke-Main @('doctor') | Should -Be 9 } finally { Remove-Item Env:\DV_PG_PORT -ErrorAction SilentlyContinue }
  }

  It 'returns 9 for --os other than windows without --dry-run (outside test mode)' {
    Remove-Item Env:\DV_TEST -ErrorAction SilentlyContinue
    Invoke-Main @('install-prereqs', '--os=macos') | Should -Be 9
  }

  It 'returns 10 when a subcommand hits DV_TEST_FAIL_IN' {
    $env:DV_TEST_FAIL_IN = 'urls'
    Invoke-Main @('urls') | Should -Be 10
  }
}

Describe 'Invoke-Main returns a single [int]' {
  BeforeEach {
    Mock Write-Host {}
    Mock Test-Tool { $true }
    Mock Invoke-Native { [pscustomobject]@{ Output = @('27.0.1'); ExitCode = 0 } }
    $env:DV_TEST = '1'
    $env:DV_CHECK_PORTS = '1'
  }
  AfterEach {
    Remove-Item Env:\DV_TEST, Env:\DV_CHECK_PORTS -ErrorAction SilentlyContinue
  }

  It 'for <name>' -ForEach @(
    @{ name = 'urls'; argv = @('urls') }
    @{ name = 'doctor'; argv = @('doctor') }
    @{ name = 'doctor --json'; argv = @('doctor', '--json') }
  ) {
    $result = Invoke-Main $argv
    @($result).Count | Should -Be 1
    $result | Should -BeOfType ([int])
  }
}

Describe 'Invoke-Native' {
  BeforeAll {
    $script:StubDir = Join-Path ([System.IO.Path]::GetTempPath()) ('dv-pester-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $script:StubDir
    Set-Content -LiteralPath (Join-Path $script:StubDir 'fail1.cmd') -Value '@exit /b 1' -Encoding Ascii
    Set-Content -LiteralPath (Join-Path $script:StubDir 'noisy.cmd') -Value '@echo progress 1>&2 & exit /b 0' -Encoding Ascii
    Set-Content -LiteralPath (Join-Path $script:StubDir 'ok.cmd') -Value '@exit /b 0' -Encoding Ascii
    $script:OldPath = $env:PATH
    $env:PATH = $script:StubDir + ';' + $env:PATH
  }
  AfterAll {
    $env:PATH = $script:OldPath
    Remove-Item -LiteralPath $script:StubDir -Recurse -Force
  }

  It 'throws on a non-zero exit without -AllowExit' {
    { Invoke-Native 'fail1' @() } | Should -Throw
  }

  It 'treats stderr output with exit 0 as success' {
    $result = Invoke-Native 'noisy' @()
    $result.ExitCode | Should -Be 0
    ($result.Output -join ' ') | Should -Match 'progress'
  }

  It 'returns the exit code with -AllowExit and resets LASTEXITCODE for the next call' {
    (Invoke-Native 'fail1' @() -AllowExit).ExitCode | Should -Be 1
    (Invoke-Native 'ok' @()).ExitCode | Should -Be 0
    $global:LASTEXITCODE | Should -Be 0
  }

  It 'throws a clear error for a missing binary' {
    { Invoke-Native 'dv-no-such-binary' @() } | Should -Throw '*command not found*'
  }
}

Describe 'Invoke-Native failure inside a subcommand' {
  BeforeAll {
    $script:FailDir = Join-Path ([System.IO.Path]::GetTempPath()) ('dv-pester-fail-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $script:FailDir
    Set-Content -LiteralPath (Join-Path $script:FailDir 'fail1.cmd') -Value '@exit /b 1' -Encoding Ascii
    $script:OldFailPath = $env:PATH
    $env:PATH = $script:FailDir + ';' + $env:PATH
  }
  AfterAll {
    $env:PATH = $script:OldFailPath
    Remove-Item -LiteralPath $script:FailDir -Recurse -Force
  }

  It 'returns 10 when the real Invoke-Native sees a non-zero exit without -AllowExit' {
    Mock Write-Host {}
    Mock Test-Tool { $true }
    Mock Invoke-Docker { Invoke-Native 'fail1' @() }
    Invoke-Main @('doctor') | Should -Be 10
  }
}

Describe 'Invoke-InstallCommand and install-prereqs' {
  BeforeEach {
    Mock Write-Host {}
    $env:DV_TEST = '1'
  }
  AfterEach {
    Remove-Item Env:\DV_TEST, Env:\DV_TEST_TTY -ErrorAction SilentlyContinue
  }

  It 'returns exactly one 0 for a successful command that writes output' {
    $result = Invoke-InstallCommand 'Write-Output "installed"'
    @($result).Count | Should -Be 1
    $result | Should -Be 0
  }

  It 'returns 2 for a failing command' {
    Invoke-InstallCommand '$global:LASTEXITCODE = 3' | Should -Be 2
  }

  It 'exits 0 when every confirmed install succeeds' {
    Mock Invoke-InstallCommand { 0 }
    Invoke-Main @('install-prereqs', '--item', 'git', '--yes') | Should -Be 0
    Should -Invoke Invoke-InstallCommand -Times 1
  }

  It 'relays a failed install as 2 and an elevation request as 7' {
    Mock Invoke-InstallCommand { 2 }
    Invoke-Main @('install-prereqs', '--item', 'git', '--yes') | Should -Be 2
    Mock Invoke-InstallCommand { 7 }
    Invoke-Main @('install-prereqs', '--item', 'git', '--yes') | Should -Be 7
  }

  It 'exits 5 without --yes and without a terminal, running nothing' {
    Mock Invoke-InstallCommand { 0 }
    Invoke-Main @('install-prereqs', '--item', 'git') | Should -Be 5
    Should -Invoke Invoke-InstallCommand -Times 0
  }

  It 'exits 8 for the report-only item disk' {
    Invoke-Main @('install-prereqs', '--item', 'disk') | Should -Be 8
  }
}

Describe 'up and reset --all' {
  BeforeEach {
    $script:Calls = @()
    $script:Secrets = Join-Path ([System.IO.Path]::GetTempPath()) ('dv-pester-sec-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path (Join-Path $script:Secrets 'backend') -Force
    Set-Content -LiteralPath (Join-Path $script:Secrets 'backend\pg_password') -Value 'old'
    $env:DV_TEST = '1'
    $env:DV_CHECK_PORTS = '1'
    $env:DV_SECRETS_DIR = $script:Secrets
    Mock Write-Host {}
    Mock Test-Tool { $true }
    Mock Invoke-Native { [pscustomobject]@{ Output = @('27.0.1'); ExitCode = 0 } }
    Mock Invoke-Docker {
      $script:Calls += ($Arguments -join ' ')
      [pscustomobject]@{ Output = @('27.0.1'); ExitCode = 0 }
    }
  }
  AfterEach {
    Remove-Item Env:\DV_TEST, Env:\DV_CHECK_PORTS, Env:\DV_SECRETS_DIR, Env:\DV_TEST_TTY -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $script:Secrets -Recurse -Force -ErrorAction SilentlyContinue
  }

  It 'up exits 0 and does not force-recreate when the secrets did not change' {
    Invoke-Main @('up') | Should -Be 0
    ($script:Calls -join "`n") | Should -Not -Match 'force-recreate'
  }

  It 'up exits 6 when compose up fails' {
    Mock Invoke-Docker {
      $script:Calls += ($Arguments -join ' ')
      [pscustomobject]@{ Output = @('27.0.1'); ExitCode = $(if ($Arguments -contains '--build') { 1 } else { 0 }) }
    }
    Invoke-Main @('up') | Should -Be 6
  }

  It 'up recreates backend and mock-pay when the secret copies changed' {
    Mock Invoke-Docker {
      $script:Calls += ($Arguments -join ' ')
      if ($Arguments -contains '--build') { Set-Content -LiteralPath (Join-Path $script:Secrets 'backend\pg_password') -Value 'new' }
      [pscustomobject]@{ Output = @('27.0.1'); ExitCode = 0 }
    }
    Invoke-Main @('up') | Should -Be 0
    ($script:Calls -join "`n") | Should -Match 'up -d --wait --force-recreate --no-deps backend mock-pay'
  }

  It 'reset --all answering n exits 5 and touches nothing' {
    $env:DV_TEST_TTY = '1'
    Mock Read-Host { 'n' }
    Invoke-Main @('reset', '--all') | Should -Be 5
    Test-Path (Join-Path $script:Secrets 'backend\pg_password') | Should -BeTrue
    ($script:Calls -join "`n") | Should -Not -Match 'down'
  }

  It 'reset --all --yes runs down --volumes, deletes the secrets, then up' {
    Mock Invoke-Up {
      $script:Calls += ('up secrets-present=' + (Test-Path -LiteralPath $script:Secrets))
      0
    }
    Invoke-Main @('reset', '--all', '--yes') | Should -Be 0
    $down = [array]::IndexOf($script:Calls, 'compose down --volumes')
    $down | Should -BeGreaterThan -1
    $script:Calls[-1] | Should -Be 'up secrets-present=False'
    $down | Should -BeLessThan ($script:Calls.Count - 1)
  }
}
