import {test} from 'node:test'
import assert from 'node:assert/strict'
import {figures} from '../src/shared/figures'
import {figureDocument} from '../src/main/figureDocument'

test('图解只接受完整的指定代码块，提取标题、不把指令文本当可执行页面',()=>{
  const docs=figures('## 一次实验\n\n```mermaid\nflowchart LR\n A --> B\n```\n\n```ts\nalert(0)\n```\n```html\n<html>incomplete')
  assert.equal(docs.length,1)
  assert.equal(docs[0].title,'一次实验')
  assert.equal(docs[0].type,'mermaid')
  const html=figureDocument({...docs[0],raw:'x</script><script>document.write(123)</script>'})
  assert.ok(!html.includes('</script><script>document.write(123)'))
})
