@{
  Severity = @('Error', 'Warning')
  ExcludeRules = @(
    'PSAvoidUsingWriteHost',   # human output goes through Write-Host by design (plan it-13 output rule)
    'PSUseSingularNouns',      # subcommand-named functions such as Invoke-Urls
    'PSUseShouldProcessForStateChangingFunctions',
    'PSUseDeclaredVarsMoreThanAssignments', # the FLAGS_* tables are read through Get-Variable
    'PSAvoidUsingInvokeExpression' # install commands are printed text, run only after confirmation
  )
  Rules = @{
    PSUseCompatibleSyntax = @{ Enable = $true; TargetVersions = @('5.1') }
  }
}
