import test from 'node:test';
import assert from 'node:assert/strict';
import { completeNeeds, recoverGroups } from '../src/ai/recover.js';
import { generateBundles } from '../src/ai/optimizer.js';
import { normalizeProducts } from '../src/ai/providers.js';
const prefs = {minItems:4,maxItems:6,budgetVnd:3000000,keep:['mirror'],excluded:['clock']};
const need = category => ({category, id:category, searchQuery:category, priority:'optional',action:'add'});
const needs = ['chair','lamp','table','rug','plant'].map(need);
const products = () => needs.slice(0,3).map(n=>({id:n.id,needId:n.id,category:n.category,priceVnd:500000}));
test('3/4 groups before recovery, then 4 real candidates under budget',async()=>{
  const list=products();
  assert.throws(()=>generateBundles(needs,list,prefs),{code:'ITEM_COUNT_INFEASIBLE'});
  let calls=0;
  await recoverGroups(needs,list,prefs,async n=>{
    calls++;
    return normalizeProducts([{product_link:'https://shop.example/r',thumbnail:'https://shop.example/img',title:'Thảm trải sàn',price:'400.000 ₫',extracted_price:400000}],n);
  },true);
  assert.equal(calls,1);
  assert.equal(generateBundles(needs,list,prefs).bundles[0].totalVnd,1900000);
});
test('bounded retry and no silent relaxation',async()=>{
  for (const enabled of [false,true]) {
    let calls=0;
    await assert.rejects(recoverGroups([...needs,need('art')],products(),prefs,async()=>{calls++;return []},enabled),/3\/4.*Thảm/);
    assert.equal(calls,enabled?2:0);
  }
});
test('preserve exclusions and old needs on a short Gemini response',async()=>{
  const list=needs.slice(0,3);
  await completeNeeds(list,prefs,async()=>({data:{needs:['chair','mirror','clock','rug'].map(need)}}));
  assert.deepEqual(list.map(n=>n.category),['chair','lamp','table','rug']);
});
test('propagate rate limits', async()=>{
  await assert.rejects(recoverGroups(needs,products(),prefs,async()=>{throw Object.assign(Error(),{code:'RATE_LIMITED'})},true),{code:'RATE_LIMITED'});
});
import { isAccessory } from '../src/ai/product-filter.js';
test('avoid outdoor equipment and CPU stands in indoor results',()=>{
  assert.equal(isAccessory('Ghế bành lớn gấp ngoài trời Ghế thư giãn Cắm Trại Dã ngoại Ghế vẽ tranh câu cá','chair'),true);
  assert.equal(isAccessory('Kệ máy tính CPU tiện dụng [kệ treo tường - kệ trang trí - kệ gỗ]','shelf'),true);
  assert.equal(isAccessory('Kệ gỗ treo tường phòng khách','shelf'),false);
  assert.equal(isAccessory('Ghế bành đọc sách','chair'),false);
});
