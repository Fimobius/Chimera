"""Build and integrity-check the exact Windows files exercised by verify.mjs."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
from uuid import uuid4
import zipfile

root = Path(__file__).resolve().parents[1]
release = root / 'release'
release_version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
program = release / ('Chimera-' + release_version)
pack = root / '.local' / 'packaging'


def require(value, detail):
    if not value:
        raise RuntimeError(detail)


def filehash(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def fingerprint(directory, files):
    h = hashlib.sha256()
    for name in files:
        path = directory / name
        require(path.resolve(strict=True) == path and path.is_relative_to(directory), '包含不安全的链接')
        info = path.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, '仅允许常规文件')
        h.update((name+'\0'+filehash(path)+'\n').encode())
    return h.hexdigest()


def check_paths(files):
    guide='Chimera-'+release_version+'-使用手册.pdf'
    require({guide,'Chimera.exe', '使用说明.txt', '版本说明.txt', 'resources/app/main.cjs',
             'resources/app/preload.cjs', 'resources/app/licenses/NOTICE.txt',
             'resources/app/licenses/Chimera-LICENSE.txt',
             'resources/app/licenses/Chimera-NOTICE.txt'}.issubset(files),
            '发行文件不完整')
    for name in ('LICENSE', 'NOTICE'):
        require(filehash(root / name) == filehash(program / 'resources/app/licenses' / ('Chimera-' + name + '.txt')),
                '请重新打包以更新 ' + name)
    require(len({s.casefold() for s in files}) == len(files), '重复文件名')
    for s in files:
        p = PurePosixPath(s)
        require(str(p) == s and ':' not in s and '\\' not in s and not p.is_absolute(), '路径不合法')
        require(all(not k.startswith('.') and k == k.rstrip(' .') for k in p.parts), '隐藏文件或相对路径')
        require(p.suffix.lower() not in {'.sqlite', '.sqlite3', '.db', '.log', '.gguf', '.env', '.jsonl',
                                         '.toml', '.pem', '.key', '.yml', '.yaml', '.ps1', '.cmd', '.lnk'},
                '不得带入运行数据和测试资源')
        if len(p.parts) == 1:
            require(s in {guide,'Chimera.exe','使用说明.txt','版本说明.txt','LICENSE','LICENSES.chromium.html',
                          'version','resources.pak','chrome_100_percent.pak','chrome_200_percent.pak',
                          'icudtl.dat','v8_context_snapshot.bin','snapshot_blob.bin','vk_swiftshader_icd.json'}
                    or p.suffix == '.dll', '未知根文件 '+s)
        else:
            require(s.startswith('locales/') and p.suffix == '.pak'
                    or s.startswith('resources/app/') and p.suffix not in ('.exe','.dll'),
                    '未知运行资源 '+s)
    require({p.relative_to(program).as_posix() for p in program.rglob('*') if p.is_file()} == set(files),
            '程序目录中存在未登记的文件，请核对后重新打包')


def main():
    data = json.loads((pack / 'files.json').read_text(encoding='utf8'))
    verification = json.loads((pack / 'verification.json').read_text(encoding='utf8'))
    version, files = data['version'], data['files']
    require(re.fullmatch(r'\d+\.\d+\.\d+', version), '版本号不合法')
    require(version == release_version, '请重建当前版本')
    check_paths(files)
    digest = fingerprint(program, files)
    require(verification['complete'] and verification['version'] == version and verification['digest'] == digest,
            '请先对相同发行文件完成统一验收')
    # A Windows mkdtemp directory gives its creator a private ACL. The ZIP and
    # extracted files need the normal inherited project permissions so the
    # desktop user can run the exact build produced by the build account.
    stage = pack / ('unpack-' + uuid4().hex)
    require(pack.resolve(strict=True) == pack, '打包路径异常')
    stage.mkdir()
    bundle = release / ('Chimera-'+version+'-Windows-x64.zip')
    temp = stage / 'package.zip'
    with zipfile.ZipFile(temp, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for s in files:
            z.write(program / s, 'Chimera/'+s)
    with zipfile.ZipFile(temp) as z:
        require(z.namelist() == ['Chimera/'+s for s in files], 'ZIP 内容错误')
        for s in files:
            dest = stage / 'Chimera' / s
            dest.parent.mkdir(exist_ok=True, parents=True)
            with z.open('Chimera/'+s) as source, dest.open('xb') as output:
                shutil.copyfileobj(source, output, 1024*1024)
    require(fingerprint(stage / 'Chimera', files) == digest, '解压后文件校验失败')
    sha = filehash(temp)
    require(release.resolve() == release and not bundle.is_symlink(), '压缩包位置异常')
    temp.replace(bundle)
    checksum = stage / 'hash.txt'
    checksum.write_text(sha+'  '+bundle.name+'\n', encoding='ascii')
    checksum.replace(bundle.with_suffix('.zip.sha256'))
    result = dict(binary=str(stage / 'Chimera' / 'Chimera.exe'), files=len(files),
                  archive=str(bundle), digest=digest, sha256=sha, bytes=bundle.stat().st_size)
    (pack / 'unpacked.json').write_text(json.dumps(result, indent=2), encoding='utf8')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
