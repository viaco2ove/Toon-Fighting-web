# Go toolchain setup for building Ikemen GO web wasm (build-engine-wasm skill template)
#
# Usage (PowerShell):
#   .\env-setup.ps1 -GoZip "D:\path\go1.23.4.windows-amd64.zip" -GoRoot "D:\Go" -GoPath "D:\go-workspace"
#
# Steps:
#   1) Verify zip sha256 (compare with the official list from
#      https://golang.google.cn/dl/?mode=json&include=all )
#   2) Extract to $GoRoot (78k files - slow, run in background)
#   3) Persist user env vars: PATH += $GoRoot\bin ; GOPATH = $GoPath
#
# NOTE: this file is intentionally ASCII-only. Windows PowerShell 5 reads
# UTF-8-without-BOM files as ANSI, which mangles CJK comments and can break
# parsing. Keep non-ASCII out of .ps1 files.
# {{GoZip}}          = go1.23.x.windows-amd64.zip path
# {{GoRoot}}         = Go install root (default D:Go)
# {{GoPath}}         = GOPATH module cache (default D:go-workspace)
# {{ExpectedSha256}} = official sha256; leave empty to skip verification
param(
  [Parameter(Mandatory = $true)][string]$GoZip,
  [string]$GoRoot = 'D:\Go',
  [string]$GoPath = 'D:\go-workspace',
  [string]$ExpectedSha256 = ''
)

$ErrorActionPreference = 'Stop'

# --- 1) verify ---
if ($ExpectedSha256) {
  $hash = (Get-FileHash -Path $GoZip -Algorithm SHA256).Hash.ToLower()
  if ($hash -ne $ExpectedSha256.ToLower()) {
    throw ("sha256 mismatch: expected " + $ExpectedSha256 + ", got " + $hash)
  }
  Write-Output 'OK sha256 verified'
}

# --- 2) extract ---
if (Test-Path (Join-Path $GoRoot 'bin\go.exe')) {
  Write-Output ('Go already present: ' + $GoRoot + ' (skip extract)')
} else {
  Write-Output ('Extracting to ' + $GoRoot + ' (78k files, slow)...')
  Expand-Archive -Path $GoZip -DestinationPath (Split-Path -Parent $GoRoot) -Force
  Write-Output 'OK extracted'
}

$goExe = Join-Path $GoRoot 'bin\go.exe'
if (-not (Test-Path $goExe)) { throw ('missing ' + $goExe) }
Write-Output (& $goExe version)

# --- 3) persist user env vars ---
$k = 'HKCU:\Environment'
$goBin = Join-Path $GoRoot 'bin'

$cur = (Get-ItemProperty -Path $k -Name 'Path' -ErrorAction SilentlyContinue).Path
if ($null -eq $cur) { $cur = '' }
if ($cur -notlike ('*' + $goBin + '*')) {
  Set-ItemProperty -Path $k -Name 'Path' -Value ($cur.TrimEnd(';') + ';' + $goBin)
  Write-Output ('OK PATH += ' + $goBin)
} else {
  Write-Output ('PATH already has ' + $goBin)
}

$curGo = (Get-ItemProperty -Path $k -Name 'GOPATH' -ErrorAction SilentlyContinue).GOPATH
if ($curGo -ne $GoPath) {
  Set-ItemProperty -Path $k -Name 'GOPATH' -Value $GoPath
  Write-Output ('OK GOPATH = ' + $GoPath)
} else {
  Write-Output ('GOPATH already ' + $GoPath)
}

Write-Output ''
Write-Output 'Open a new shell to pick up the env vars.'
Write-Output 'Offline build check (all deps cached):'
Write-Output '  cd <engine repo> && GOPROXY=off GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 go build -trimpath -buildvcs=false -o bin/ikemen-v2.wasm ./src'
