$ErrorActionPreference = 'Stop'

function Read-HiddenValue([string]$Prompt) {
  $secure = Read-Host $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secure.Dispose()
  }
}

$root = Split-Path -Parent $PSScriptRoot
$nodeScript = Join-Path $PSScriptRoot 'google-drive-migrate.mjs'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js is required. Install Node.js, reopen PowerShell, then run this script again.'
}

$secretNames = @(
  'SUPABASE_SERVICE_ROLE_KEY',
  'GOOGLE_DRIVE_CLIENT_ID',
  'GOOGLE_DRIVE_CLIENT_SECRET',
  'GOOGLE_DRIVE_REFRESH_TOKEN'
)
$previousValues = @{}

try {
  $previousValues['SUPABASE_URL'] = $env:SUPABASE_URL
  $env:SUPABASE_URL = 'https://wgdzcchleuojkbnqvbfl.supabase.co'

  foreach ($name in $secretNames) {
    $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, (Read-HiddenValue "Enter $name (input is hidden)"), 'Process')
  }

  Push-Location $root
  try {
    Write-Host 'Checking Supabase file inventory (dry run)...'
    & node $nodeScript --dry-run --state '.google-drive-migration-state.json' --report 'google-drive-dry-run.json'
    if ($LASTEXITCODE -ne 0) { throw 'Dry run failed. Review the error above; no files were copied.' }

    $answer = Read-Host 'Dry run completed. Start copying all files to Google Drive and verify checksums? (Y/N)'
    if ($answer -notin @('Y', 'y', 'Yes', 'yes')) {
      Write-Host 'Cancelled before copying. No files were changed.'
      return
    }

    Write-Host 'Copying files and checking each file checksum...'
    & node $nodeScript --state '.google-drive-migration-state.json' --report 'google-drive-migration-report.json'
    if ($LASTEXITCODE -ne 0) { throw 'Copy or checksum verification failed. Supabase originals were kept; review google-drive-migration-report.json.' }

    Write-Host 'Running a separate verification pass...'
    & node $nodeScript --verify-only --state '.google-drive-migration-state.json' --report 'google-drive-verification-report.json'
    if ($LASTEXITCODE -ne 0) { throw 'Verification failed. Supabase originals were kept; review google-drive-verification-report.json.' }

    Write-Host 'Migration and verification completed. Supabase originals are still intact. The app has not been switched to Drive yet.'
  } finally {
    Pop-Location
  }
} finally {
  foreach ($name in @('SUPABASE_URL') + $secretNames) {
    [Environment]::SetEnvironmentVariable($name, $previousValues[$name], 'Process')
  }
}
