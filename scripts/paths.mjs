import {readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'

export const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('版本号格式异常')
export const program=resolve('release','Chimera-'+version)
export const programExe=join(program,'Chimera.exe')
