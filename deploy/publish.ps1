# Builds the Angular site and the API into one folder, ready to upload to the host.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File deploy\publish.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'publish'

Push-Location (Join-Path $root 'frontend')
try {
    npm run build -- --configuration production
    if ($LASTEXITCODE -ne 0) { throw 'Angular build failed.' }
} finally { Pop-Location }

# Emptied rather than deleted, so it works while the folder is open in Explorer or FileZilla.
if (Test-Path $out) { Get-ChildItem $out -Force | Remove-Item -Recurse -Force }
dotnet publish (Join-Path $root 'backend\UserAdmin.Api\UserAdmin.Api.csproj') -c Release -o $out
if ($LASTEXITCODE -ne 0) { throw 'API publish failed.' }

$site = Join-Path $root 'frontend\dist\frontend\browser'
New-Item -ItemType Directory -Force (Join-Path $out 'wwwroot') | Out-Null
Copy-Item (Join-Path $site '*') (Join-Path $out 'wwwroot') -Recurse -Force

if (-not (Test-Path (Join-Path $out 'appsettings.Production.json'))) {
    Write-Warning 'appsettings.Production.json is missing: the app will refuse to start on the host.'
}
Write-Host "Ready to upload: $out"
