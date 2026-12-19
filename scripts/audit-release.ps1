#Requires -Version 7.0
# Read-only final check in the Windows account that will run Chimera.
param([switch]$VersionedShortcut)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$dir = Join-Path $root '.local\packaging'
$release = Join-Path $root 'release'
$releaseVersion = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
$program = Join-Path $release "Chimera-$releaseVersion"
function Read-ChimeraJson([string]$Name) {
    return Get-Content -LiteralPath (Join-Path $dir $Name) -Raw -Encoding utf8 | ConvertFrom-Json
}
function Get-ChimeraSha([string]$Path) {
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}
function Assert-ChimeraRelease([bool]$Condition, [string]$Detail) {
    if (!$Condition) { throw $Detail }
}
$manifest = Read-ChimeraJson 'files.json'
$full = Read-ChimeraJson 'verification.json'
$unpack = Read-ChimeraJson 'unpacked.json'
$launch = Read-ChimeraJson 'archive-test.json'
$meta = Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$version = $meta.version
Assert-ChimeraRelease ($version -match '^\d+\.\d+\.\d+$' -and $version -ceq $manifest.version) '版本不符'
$bundle = Join-Path $release "Chimera-$version-Windows-x64.zip"
$shaFile = "$bundle.sha256"
$shortcut = if ($VersionedShortcut) { Join-Path $root "Chimera $version.lnk" } else { Join-Path $root 'Chimera.lnk' }
$binary = Join-Path $program 'Chimera.exe'
foreach ($file in @($shortcut, $binary, $bundle, $shaFile)) {
    $entry = Get-Item -LiteralPath $file
    Assert-ChimeraRelease (!$entry.LinkType -and !$entry.PSIsContainer) "入口或文件异常 $file"
    Assert-ChimeraRelease (!(Get-Acl -LiteralPath $file).AreAccessRulesProtected) "请检查构建账户的文件权限 $file"
}
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
Assert-ChimeraRelease ($link.TargetPath -eq $binary -and !$link.Arguments -and $link.WorkingDirectory -eq $program) '快捷方式异常'
Assert-ChimeraRelease ($link.IconLocation -eq ((Join-Path $program 'resources\app\icon.ico')+',0')) '快捷方式图标异常'
$attributes = (Get-Item -LiteralPath $binary).VersionInfo
Assert-ChimeraRelease ($attributes.ProductName -ceq 'Chimera' -and $attributes.FileVersion -ceq $version) '版本资源不符'
foreach ($pair in @(@('docs\11-使用说明.md','使用说明.txt'),@('docs\12-版本说明.md','版本说明.txt'),@('Chimera.ico','resources\app\icon.ico'))) {
    $source = Get-ChimeraSha (Join-Path $root $pair[0])
    Assert-ChimeraRelease ($source -ceq (Get-ChimeraSha (Join-Path $program $pair[1]))) "附带说明或图标不符 $($pair[1])"
}
$guide = "Chimera-$version-使用手册.pdf"
Assert-ChimeraRelease ((Get-ChimeraSha (Join-Path $program $guide)) -ceq (Get-ChimeraSha (Join-Path $root "output\pdf\$guide"))) '手册不符'
$sha = Get-ChimeraSha $bundle
$checksum = (Get-Content -LiteralPath $shaFile -Raw -Encoding ascii).Trim()
Assert-ChimeraRelease ($checksum -ceq ($sha+'  '+(Split-Path $bundle -Leaf))) '外部校验文件不符'
Assert-ChimeraRelease ($sha -ceq $unpack.sha256 -and $unpack.archive -eq $bundle -and $sha -ceq $launch.sha256) '实测的压缩包已变化'
Assert-ChimeraRelease ($launch.passed -and $launch.version -ceq $version -and $full.version -ceq $version) '解压版启动或版本核对失败'
Assert-ChimeraRelease ($full.complete -and $full.unchanged -and $full.digest -ceq $unpack.digest -and $full.digest -ceq $launch.digest) '主验收对应的发行文件已变化'
$tested = @($full.tests)
$expected = @($full.all)
$runScript = Get-Content -LiteralPath (Join-Path $root 'scripts\verify.mjs') -Raw
$registered = [regex]::Match($runScript, '(?s)const suites=\[(.*?)\]').Groups[1].Value
$names = @([regex]::Matches($registered, "'([a-z0-9-]+)'") | ForEach-Object { $_.Groups[1].Value })
Assert-ChimeraRelease ($names.Count -gt 0 -and !(Compare-Object $expected $names)) '主验收清单和现有测试脚本不一致'
Assert-ChimeraRelease ($tested.Count -eq ($names.Count+1) -and !(Compare-Object (@('tests')+$names) @($tested.name))) '主验收未覆盖所有批次'
# A focused report only adds coverage when it belongs to this exact build.
if (Test-Path -LiteralPath (Join-Path $dir 'focused.json')) {
    $more = Read-ChimeraJson 'focused.json'
    if ($more.digest -ceq $full.digest -and $more.version -ceq $version) {
        Assert-ChimeraRelease ($more.unchanged) '补充验收期间程序内容变化'
        $tested += @($more.tests)
        $expected += @($more.all)
    }
}
$expected = @(@('tests')+$expected | Sort-Object -Unique)
Assert-ChimeraRelease (!(Compare-Object $expected @($tested.name | Sort-Object -Unique))) '有未验收的批次'
foreach ($test in $tested) {
    Assert-ChimeraRelease ($test.passed -and $test.code -eq 0) "未通过 $($test.name)"
}
$files = @(Get-ChildItem -LiteralPath $program -File -Recurse -Force)
Assert-ChimeraRelease ($files.Count -eq $manifest.files.Count -and $launch.count -eq $files.Count) '应用目录的文件数已变化'
$zip = [IO.Compression.ZipFile]::OpenRead($bundle)
$hash = [Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
try {
    Assert-ChimeraRelease ($zip.Entries.Count -eq $files.Count) '压缩包文件数错误'
    for ($index=0; $index -lt $manifest.files.Count; $index++) {
        $name = $manifest.files[$index]
        $entry = $zip.Entries[$index]
        $path = [IO.Path]::GetFullPath($name, $program)
        Assert-ChimeraRelease ($entry.FullName -ceq ('Chimera/'+$name) -and $path.StartsWith(($program+'\'), [StringComparison]::Ordinal)) "程序文件路径错误 $name"
        $stream = $entry.Open()
        try { $zipped = (Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash.ToLowerInvariant() }
        finally { $stream.Dispose() }
        Assert-ChimeraRelease ($zipped -ceq (Get-ChimeraSha $path)) "压缩文件与本机程序不符 $name"
        $hash.AppendData([Text.Encoding]::UTF8.GetBytes($name+[char]0+$zipped+[char]10))
    }
    $fingerprint = [Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
    Assert-ChimeraRelease ($fingerprint -ceq $full.digest) '程序内容与验收报告不一致'
} finally {
    $zip.Dispose()
    $hash.Dispose()
}
[pscustomobject]@{
    Version = $version
    Shortcut = $link.TargetPath
    Checks = $expected.Count
    Files = $files.Count
    ProgramDigest = $fingerprint
    ArchiveBytes = (Get-Item -LiteralPath $bundle).Length
    ArchiveSHA256 = $sha
    ExtractedLaunch = $launch.passed
}
