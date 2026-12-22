const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const sharp=require('sharp');
const {createApp}=require('../src/app');

test('Live HTTP contract using intercepted provider responses (no paid calls)',async t=>{
  const previousPipeline=process.env.NESTDECOR_PIPELINE;
  process.env.NESTDECOR_PIPELINE='legacy';
  t.after(()=>{if(previousPipeline===undefined)delete process.env.NESTDECOR_PIPELINE;else process.env.NESTDECOR_PIPELINE=previousPipeline;});
  process.env.GEMINI_API_KEY='test-only';
  process.env.SERPAPI_API_KEY='test-only';
  const {app}=createApp({validateResponses:true,rateLimit:false,jobs:{mode:'live',maxCreatesPer10Min:30}});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/api/analysis-jobs';
  const request=global.fetch;
  t.after(()=>{global.fetch=request;server.close();});
  const jpeg=await sharp({create:{width:40,height:32,channels:3,background:'white'}}).jpeg().toBuffer();
  let unresolvedId, refinements=0;
  let mode='ok', analyses=0, searches=0, selections=0;
  global.fetch=async(url,opts)=>{
    if (String(url).startsWith('https://serpapi.com/')) {
      searches++;
      return Response.json({shopping_results:[{product_id:'1',title:'Đèn bàn',price:'199.000 ₫',
        extracted_price:199000,product_link:'https://shop.example/lamp',thumbnail:'https://images.example/lamp.jpg'}]});
    }
    assert.match(String(url),/^https:\/\/generativelanguage\.googleapis\.com\//);
    const body=JSON.parse(opts.body);
    const text=body.contents[0].parts[0].text;
    let data;
    const review=body.generationConfig.responseJsonSchema.properties.verdicts;
    if (review) {
      data={verdicts:Object.fromEntries(review.required.map(id=>[id,'KEEP']))};
    } else if (body.generationConfig.responseJsonSchema.properties.needs) {
      analyses++;
      assert.ok(body.contents[0].parts[1].inlineData.data);
      if(mode==='limited') return new Response('',{status:429});
      data={verdict:mode==='dark'?'TOO_DARK':'OK',roomSummary:'Phòng ngủ',
        observation:{style:'minimalism',palette:['#ffffff'],lightLevel:'normal',
          detectedObjects:[{category:'desk',label:'Bàn',confidence:0.9}],quality:{brightness:0.7,sharpness:0.8}},
        needs:[{id:'n1',category:'lamp',priority:'required',action:'add',reason:'Đọc sách',searchQuery:'đèn bàn'}]};
    } else if (body.generationConfig.responseJsonSchema.properties.points) {
      refinements++;
      assert.equal(body.contents[0].parts.length,2);
      data={points:[{productId:unresolvedId,x:350,y:610,hint:'Trên bàn'}]};
    } else {
      selections++;
      const input=JSON.parse(text.split('Input: ')[1]);
      data={selectedBundleId:mode==='invalid'?'fake':input.bundles[0].id,summary:'Đèn đọc sách',
        placements:[{productId:input.products[0].id,anchorX:0.25,anchorY:0.7,placementHint:'Trên bàn',reason:'Đọc sách',status:'suggested'}]};
    }
    if(mode==='missing' && data.placements){
      unresolvedId=data.placements[0].productId;
      Object.assign(data.placements[0],{status:'uncertain',anchorX:null,anchorY:null});
    }
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(data)}]}}]});
  };
  const consentAcceptedAt=new Date().toISOString();
  async function upload(extra={},key=randomUUID()) {
    const body=new FormData();
    body.append('photo',new Blob([jpeg],{type:'image/jpeg'}),'room.jpg');
    for(const [k,v] of Object.entries({consentAcceptedAt,budgetVnd:'500000',minItems:'1',maxItems:'3',style:'auto',keepItems:'bed',...extra})) body.append(k,v);
    const r=await request(base,{method:'POST',body,headers:{'Idempotency-Key':key,'X-Debug-Scenario':'http_503'}});
    const data=await r.json();
    assert.ok([200,202].includes(r.status),JSON.stringify(data));
    return data.jobId;
  }
  async function poll(id) {
    for(let i=0;i<200;i++){
      const r=await request(base+'/'+id);
      const job=await r.json();
      assert.equal(r.status,200,JSON.stringify(job));
      if(!['queued','running'].includes(job.status)) return job;
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    throw Error('poll timeout');
  }
  const key=randomUUID(), id=await upload({},key);
  assert.equal(await upload({},key),id);
  const job=await poll(id);
  assert.equal(job.status,'succeeded',JSON.stringify(job));
  assert.equal(job.result.source,'gemini');
  assert.equal(job.result.plan.totalVnd,199000);
  assert.equal(job.result.plan.items[0].placement.anchorX,0.25);
  assert.deepEqual([analyses,searches,selections],[1,1,1]);
  assert.equal((await poll(await upload({budgetVnd:'100000'}))).error.code,'BUDGET_INFEASIBLE');
  assert.equal(selections,1);
  assert.equal((await poll(await upload({minItems:'13',maxItems:'20'}))).error.code,'ITEM_COUNT_INFEASIBLE');
  assert.equal((await poll(await upload({addItems:'bed'}))).error.retryable,false);
  mode='dark';
  assert.equal((await poll(await upload())).rejection.code,'TOO_DARK');
  mode='invalid';
  assert.equal((await poll(await upload())).error.code,'AI_INVALID_OUTPUT');
  mode='limited';
  const failed=await upload();
  assert.equal((await poll(failed)).error.code,'AI_RATE_LIMITED');
  mode='ok';
  assert.equal((await request(base+'/'+failed+'/retry',{method:'POST'})).status,202);
  assert.equal((await poll(failed)).status,'succeeded');
  assert.equal(searches,1);
  mode='missing';
  const previous=process.env.NESTDECOR_REFINE_ANCHORS;
  t.after(()=>{if(previous===undefined) delete process.env.NESTDECOR_REFINE_ANCHORS; else process.env.NESTDECOR_REFINE_ANCHORS=previous;});
  process.env.NESTDECOR_REFINE_ANCHORS='0';
  const plain=await poll(await upload());
  assert.equal(plain.result.plan.items[0].placement.anchorX,null);
  assert.equal(refinements,0);
  process.env.NESTDECOR_REFINE_ANCHORS='1';
  const extra=await poll(await upload());
  assert.equal(extra.result.plan.items[0].placement.anchorX,0.35);
  assert.equal(extra.result.plan.totalVnd,plain.result.plan.totalVnd);
  assert.equal(refinements,1);
});

test('Anchors: one optional pass for unresolved items, preserve existing points and totals',async()=>{
  const {refine}=await import('../src/ai/anchors.js');
  const saved={productId:'a',status:'suggested',anchorX:0.1,anchorY:0.7};
  const pending=id=>({productId:id,status:'uncertain',anchorX:null,anchorY:null,placementHint:'Sàn'});
  const data={placements:[{...saved},pending('b'),pending('c'),pending('d')]};
  const products=data.placements.map(p=>({id:p.productId,title:'Rug',category:'rug'}));
  const warnings=[];
  let calls=0;
  await refine(data,products,{},async parts=>{
    calls++;
    assert.ok(!parts[0].text.includes('"productId":"a"'));
    const point=(id,x)=>({productId:id,x,y:710,hint:'Sàn'});
    return {data:{points:[point('a',600),point('b',325),point('c',-5),point('d',50),point('d',75)]}};
  },warnings);
  assert.equal(calls,1);
  assert.deepEqual(data.placements[0],saved);
  assert.equal(data.placements[1].anchorX,0.325);
  assert.equal(data.placements[1].anchorY,0.71);
  assert.equal(data.placements[2].anchorX,null);
  assert.equal(data.placements[3].anchorX,null);
  await refine({placements:[saved]},products,{},async()=>{calls++;},warnings);
  assert.equal(calls,1);
  const before=JSON.stringify(data);
  await refine(data,products,{},async()=>{throw Error('timeout');},warnings);
  assert.equal(JSON.stringify(data),before);
  assert.equal(warnings.length,1);
});

test('Selection isolates foreign and duplicate markers and restores original IDs', async()=>{
  const {selectionContext,readChoice,restoreIds}=await import('../src/ai/selection.js');
  const template={properties:{placements:{items:{properties:{}}}}};
  const products=['shelf','rug','lamp','table','chair'].map(name=>({id:'long_original_'+name}));
  const ids=products.map(p=>p.id);
  const bundles=[{id:'bundle_1',productIds:ids.slice(0,4)},{id:'bundle_2',productIds:ids.slice(1)}];
  const ctx=selectionContext(bundles,products,template);
  assert.deepEqual(ctx.schema.properties.selectedBundleId.enum,['bundle_1','bundle_2','NONE']);
  assert.deepEqual(ctx.schema.properties.placements.items.properties.productId.enum,['P1','P2','P3','P4','P5']);
  const pin=(productId,anchorX=0.4)=>({productId,anchorX,anchorY:0.3,status:'suggested',placementHint:'A',reason:'B'});
  const raw={selectedBundleId:'bundle_1',summary:'Test',placements:[pin('P1'),pin('P2'),pin('P2',0.9),pin('P3',100),pin('P5')]};
  const warnings=[];
  const fixed=restoreIds(readChoice(raw,ctx,warnings),ctx,bundles,products);
  assert.deepEqual(fixed.placements.map(p=>p.productId),ids.slice(0,4));
  assert.deepEqual(fixed.placements.map(p=>p.anchorX),[0.4,null,null,null]);
  assert.equal(warnings.length,1);
  assert.throws(()=>readChoice({...raw,selectedBundleId:'bundle_99'},ctx,[]),
    e=>e.code==='AI_SELECTION_INVALID' && e.details.detail==='UNKNOWN_BUNDLE_ID');
  assert.throws(()=>readChoice({...raw,selectedBundleId:'NONE'},ctx,[]),e=>e.code==='NO_SUITABLE_BUNDLE');
});

test('Mobile alternatives stay in the same need, skip duplicates and preserve original ID',async()=>{
 const {withAlternatives}=await import('../src/ai/alternatives.js');
 const item={id:'a',category:'lamp',needId:'light',priceVnd:500000,productUrl:'https://example.org/a'};
 const other={...item,id:'b',productUrl:'https://example.org/b',priceVnd:450000};
 const output=withAlternatives({productIds:['a']},[item,other,{...other,id:'dupe'},{...other,id:'wrong',category:'chair',productUrl:'https://example.org/c'}],[{productId:'a'}]);
 assert.equal(output[0].id,'a');
 assert.deepEqual(output[0].alternatives.map(o=>o.id),['b']);
 const {preferences}=await import('../src/ai/pipeline.js');
 const p=preferences({budgetVnd:3000000,minItems:1,maxItems:4,style:'auto',prompt:'',keepItems:['lamp'],replaceItems:['desk'],addItems:[],excludeItems:['rug']});
 assert.deepEqual(p.keep,['lamp']);assert.deepEqual(p.replace,['table']);assert.deepEqual(p.excluded,['rug']);
});
