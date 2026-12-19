#Requires -Version 7.0
# Promote only a verified build. Keep a separate, byte-for-byte copy of the old shortcut.
[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$checked = & (Join-Path $PSScriptRoot 'audit-release.ps1') -VersionedShortcut
$version = $checked.Version
$main = Join-Path $root 'Chimera.lnk'
$new = Join-Path $root "Chimera $version.lnk"
$source = Get-Item -LiteralPath $new
if ($source.LinkType -or $source.PSIsContainer) { throw '候选快捷方式不是常规文件' }
function Get-ChimeraLinkHash([string]$Path) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
}
$sourceHash = Get-ChimeraLinkHash $new
$backup = $null
if (Test-Path -LiteralPath $main) {
    $previous = Get-Item -LiteralPath $main
    if ($previous.LinkType -or $previous.PSIsContainer) { throw '主入口不是常规文件，未修改' }
    $originalHash = Get-ChimeraLinkHash $main
    if ($originalHash -ceq $sourceHash) {
        Write-Output "主入口已指向本次验证的 $version 版。"
        return
    }
    $prior = (New-Object -ComObject WScript.Shell).CreateShortcut($main)
    $target = [IO.Path]::GetFullPath($prior.TargetPath)
    $older = Get-Item -LiteralPath $target
    $oldVersion = $older.VersionInfo.FileVersion
    if ($older.LinkType -or $older.VersionInfo.ProductName -cne 'Chimera' -or
        $oldVersion -notmatch '^\d+\.\d+\.\d+$' -or [version]$oldVersion -ge [version]$version -or $prior.Arguments) {
        throw '主入口并非本工程的旧版默认入口，未修改'
    }
    $oldFolder = if ($oldVersion -eq '0.1.0') { 'Chimera' } else { "Chimera-$oldVersion" }
    $dir = Join-Path $root "release\$oldFolder"
    if ($target -ne (Join-Path $dir 'Chimera.exe') -or $prior.WorkingDirectory -ne $dir) {
        throw '旧版快捷方式指向其他位置，未修改'
    }
    $backup = Join-Path $root "Chimera $oldVersion.lnk"
    if (Test-Path -LiteralPath $backup) {
        if ((Get-Item -LiteralPath $backup).LinkType -or (Get-ChimeraLinkHash $backup) -cne $originalHash) {
            throw '已有不同的旧版快捷方式，未修改'
        }
    }
}
if (!$PSCmdlet.ShouldProcess($main,"保留旧入口，切换到已验证的 $version 版")) { return }
if ($backup) {
    if (!(Test-Path -LiteralPath $backup)) { [IO.File]::Copy($main,$backup,$false) }
    if ((Get-ChimeraLinkHash $backup) -cne $originalHash -or (Get-ChimeraLinkHash $main) -cne $originalHash) {
        throw '原入口或备份发生变化，未修改'
    }
}
$temp = Join-Path $root ('.shortcut-'+[guid]::NewGuid().ToString('N')+'.lnk')
[IO.File]::Copy($new,$temp,$false)
if ((Get-ChimeraLinkHash $temp) -cne $sourceHash) { throw '新版快捷方式校验失败，未切换' }
if ($backup) { [IO.File]::Replace($temp,$main,[System.Management.Automation.Language.NullString]::Value) }
else { [IO.File]::Move($temp,$main) }
if ((Get-ChimeraLinkHash $main) -cne $sourceHash) { throw '主入口切换后核对失败，请保留带版本号的快捷方式' }
[pscustomobject]@{Shortcut=$main;Target=$checked.Shortcut;Previous=$backup;Checks=$checked.Checks}
