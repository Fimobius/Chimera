import type {Engine} from './model'
export const modes={manual:'指定任务',review:'独立复核',check:'检查答案',panel:'会诊',auto:'自动派活'}
export type JobMode=keyof typeof modes
export interface Job{
  id:string;group:string;parent:string;project:string;engine:Engine;mode:JobMode
  prompt:string;created:number;ended?:number;native?:string;turn?:string
  status:'preparing'|'running'|'completed'|'failed'|'stopped'|'unknown'
  text:string;error?:string
}
export type Assignment={id:string;mode:Exclude<JobMode,'auto'>;engines:Engine[];prompt:string}
