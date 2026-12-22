param([ValidateSet('dev','load','check')][string]$Mode='dev')
$ErrorActionPreference='Stop'
if (-not ('Krikbuzz.Power' -as [type])) {
  Add-Type -Namespace Krikbuzz -Name Power -MemberDefinition '[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
}
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED. Display sleep is still allowed.
$previous=[Krikbuzz.Power]::SetThreadExecutionState(2147483649)
if (!$previous) { throw 'Could not request an awake system.' }
$oldMixed=$env:MIXED
$oldDuration=$env:LOAD_SECONDS
Push-Location $PSScriptRoot
try {
  if ($Mode -eq 'check') { Write-Output 'Awake request accepted.' }
  elseif ($Mode -eq 'load') {
    $env:MIXED='1'
    $env:LOAD_SECONDS=if($oldDuration){$oldDuration}else{'1800'}
    npm.cmd run test:load -w server
  } else { npm.cmd run dev }
  if ($Mode -ne 'check' -and $LASTEXITCODE) { throw 'Runner failed. Check the output above.' }
} finally {
  [void][Krikbuzz.Power]::SetThreadExecutionState($previous)
  $env:MIXED=$oldMixed
  $env:LOAD_SECONDS=$oldDuration
  Pop-Location
}
