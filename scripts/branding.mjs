import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {NtExecutable,NtExecutableResource,Data,Resource} from 'resedit'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')

// Only read the pinned Electron package. The output belongs to this private
// application. Distribute it unsigned and keep Electron's notices with it.
export function brand(source,root,version){
  const image=readFileSync('Chimera.ico')
  const dest=join(root,'Chimera.exe')
  const build=join('.local','packaging')
  mkdirSync(build,{recursive:true})
  const marker=join(build,'runtime.json')
  const input=hash([readFileSync(join(source,'version'),'utf8'),version,hash(image),hash(readFileSync(new URL(import.meta.url)))].join(':'))
  if(existsSync(dest)&&existsSync(marker)){
    const previous=JSON.parse(readFileSync(marker,'utf8'))
    if(previous.input===input&&previous.output===hash(readFileSync(dest)))return
  }
  const exe=NtExecutable.from(readFileSync(join(source,'electron.exe')),{ignoreCert:true})
  const resources=NtExecutableResource.from(exe)
  const group=Resource.IconGroupEntry.fromEntries(resources.entries)[0]
  const icons=Data.IconFile.from(image).icons.map(item=>item.data)
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons)
  const info=Resource.VersionInfo.fromEntries(resources.entries)[0]
  for(const locale of info.getAllLanguagesForStringValues()){
    info.setFileVersion(version,locale.lang)
    info.setProductVersion(version,locale.lang)
    info.setStringValues(locale,{CompanyName:'Chimera',FileDescription:'Chimera',InternalName:'Chimera',
      ProductName:'Chimera',OriginalFilename:'Chimera.exe',FileVersion:version,ProductVersion:version,
      LegalCopyright:'Chimera. Includes Electron, Copyright GitHub, Inc. and contributors.'})
  }
  info.outputToResourceEntries(resources.entries)
  resources.outputResource(exe)
  const binary=Buffer.from(exe.generate())
  const temp=join(build,'Chimera.new.exe')
  writeFileSync(temp,binary)
  renameSync(temp,dest)
  writeFileSync(marker,JSON.stringify({input,output:hash(binary)}))
}
