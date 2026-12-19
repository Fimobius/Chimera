export const templates={
  通用:['目标','已确认','下一步'],
  科研:['研究问题','原始材料','竞争假设','数据与模型','复现与检验','证据缺口'],
  开发:['需求','技术决策','问题记录','验证结果'],
  创作:['受众','大纲','素材','发布清单'],
  学习:['知识起点','核心概念','例题','复习清单']
} as const
export type Template=keyof typeof templates
export type Field={name:string;path:string;content:string;revision:string}
export type SearchHit={field:string;line:number;text:string}
export type Saved={saved:boolean;conflict?:string}
export type Source={chat:string;turn?:string;item?:string;engine:string;native?:string
  fingerprint?:string;state?:'current'|'missing'|'changed'|'unverified'}
export type Version={id:string;time:number;content:string;source?:Source}
export type Evidence={ref?:import('./files').Reference;id:string;title:string;locator:string;excerpt:string;time:number;source?:Source;verified:boolean;path:string
  revision:string;edited?:boolean;reviews?:{time:number;verified:boolean;revision:string}[]}

export type PagePreview={title:string;body:string;revision:string;count:number}
export type PageHeader=Omit<PagePreview,'body'>&{id:string;chat:string;time:number}
export type SavedPage=PageHeader&{edited:boolean;changed:boolean;body:string;path:string}
