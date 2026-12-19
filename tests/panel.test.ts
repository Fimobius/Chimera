import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {splitOpinion} from '../src/shared/panel'

test('会诊按双方原文对齐，未单列的部分不代为推断',()=>{
  const a=splitOpinion('概览\n## 结论\n要等\n## 证据\n记录 1\n记录 2\n## 潜在分歧\n数据量不足\n## 核验方法\n另取样本')
  assert.equal(a['结论'],'要等')
  assert.equal(a['证据'],'记录 1\n记录 2')
  assert.equal(a['潜在分歧'],'数据量不足')
  const b=splitOpinion('**结论**：原地测试\n2. 证据：试验一\n3. 核验方法：再测一次')
  assert.equal(b['核验方法'],'再测一次')
  assert.equal(b['结论'],'原地测试')
  assert.equal(b['潜在分歧'],undefined)
  assert.deepEqual(splitOpinion('没有分栏的普通回答'),{})
})
