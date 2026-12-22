import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {run} from '../src/ai/pipeline.js';
import {normalizeProducts} from '../src/ai/providers.js';
const row = (title,i) => ({title,product_id:String(i),price:(65050+i*100000)+' ₫',extracted_price:65050+i*100000,product_link:'https://shop.example/'+i,thumbnail:'https://images.example/l.jpg'});
const titles=['Đèn phát hiện trứng LED OMXILOYI, có Đèn pin Máy kiểm tra nến trứng bằng thép không gỉ, Máy ấp trứng ánh sáng lạnh cầm tay cho tất cả gà vịt đen trứng','Đèn cây đứng A','Đèn sàn B','Đèn bàn học C'];
test('exclude egg tester and desk lamp for floor lighting',()=>{
  assert.deepEqual(normalizeProducts(titles.map(row),{category:'lamp',id:'l',searchQuery:'đèn đứng'}).map(x=>x.title),titles.slice(1,3));
  assert.equal(normalizeProducts([row(titles[0],0)],{category:'lamp',id:'l'}).length,0);
});
for(const mode of ['reason','explicit','uncertain','twice']) test(mode,async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original});
  let rounds=0, rejected;
  global.fetch=async(url,opt)=>{
    if(String(url).startsWith('https://serpapi.com'))return Response.json({shopping_results:titles.map(row)});
    const body=JSON.parse(opt.body);
    const prompt=body.contents[0].parts[0].text;
    let data;
    const review=body.generationConfig.responseJsonSchema.properties.verdicts;
    if (review) {
      data={verdicts:Object.fromEntries(review.required.map(id=>[id,'KEEP']))};
    } else if(body.generationConfig.responseJsonSchema.properties.needs){
      data={verdict:'OK',roomSummary:'Phòng',observation:{style:'minimalism',palette:['#ffffff'],lightLevel:'normal',detectedObjects:[],quality:{brightness:0.7,sharpness:0.8}},needs:[{id:'n1',category:'lamp',priority:'required',action:'add',reason:'Đọc sách',searchQuery:'đèn đứng '+mode}]};
    }else{
      rounds++;
      const input=JSON.parse(prompt.split('Input: ')[1]);
      const b=input.bundles[0], pid=b.productIds[0];
      const title=input.products.find(p=>p.id===pid).title;
      if(rounds===1)rejected=title;
      else assert.notEqual(title,rejected);
      data={selectedBundleId:b.id,summary:'Đèn đọc sách',rejectedProductIds:mode==='twice'||(mode==='explicit'&&rounds===1)?[pid]:[],placements:[{productId:pid,anchorX:null,anchorY:null,status:'uncertain',placementHint:'Không gian phòng',reason:mode==='reason'&&rounds===1?'Sản phẩm không phù hợp với chức năng chiếu sáng phòng khách.':'Chưa thấy rõ vị trí.'}]};
    }
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(data)}]}}]});
  };
  const jpeg=await sharp({create:{width:40,height:32,channels:3,background:'white'}}).jpeg().toBuffer();
  const task=run(jpeg,{budgetVnd:500000,minItems:1,maxItems:1,style:'auto',keepItems:[],replaceItems:[],addItems:[],prompt:''},()=>{},{geminiKey:'test',serpKey:'test',geminiModel:'test'});
  if(mode==='twice')await assert.rejects(task,{code:'NO_SUITABLE_BUNDLE'});
  else{
    const {plan}=await task;
    const item=plan.items[0];
    assert.equal(plan.totalVnd,item.priceVnd);
    if(mode!=='uncertain')assert.ok([item,...item.alternatives].every(p=>p.title!==rejected));
    else assert.equal(item.placement.status,'uncertain');
  }
  assert.equal(rounds,mode==='uncertain'?1:2);
});
