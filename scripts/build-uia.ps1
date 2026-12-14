$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$SrcDir = Join-Path $Root "native\BumbleBee.UIA"
$OutDir = Join-Path $SrcDir "bin"
$OutExe = Join-Path $OutDir "BumbleBee.UIA.exe"

if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$FrameworkDir = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319"
$Csc = Join-Path $FrameworkDir "csc.exe"

if (-not (Test-Path $Csc)) {
    throw "C# compiler not found at $Csc"
}

$WpfDir = Join-Path $FrameworkDir "WPF"
$Sources = @(
    (Join-Path $SrcDir "Program.cs"),
    (Join-Path $SrcDir "WindowInputHelper.cs"),
    (Join-Path $SrcDir "UiaHelper.cs"),
    (Join-Path $SrcDir "AppLauncher.cs"),
    (Join-Path $SrcDir "AudioAndSystemHelper.cs")
)

$Args = @(
    "/nologo",
    "/target:exe",
    "/platform:x64",
    "/optimize+",
    "/out:$OutExe",
    "/reference:System.dll",
    "/reference:System.Core.dll",
    "/reference:System.Drawing.dll",
    "/reference:System.Windows.Forms.dll",
    "/reference:System.Web.Extensions.dll",
    "/reference:Microsoft.CSharp.dll",
    "/reference:$WpfDir\UIAutomationClient.dll",
    "/reference:$WpfDir\UIAutomationTypes.dll",
    "/reference:$WpfDir\WindowsBase.dll",
    "/reference:$WpfDir\System.Speech.dll"
) + $Sources

& $Csc @Args
if ($LASTEXITCODE -ne 0) {
    throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Built $OutExe successfully."

