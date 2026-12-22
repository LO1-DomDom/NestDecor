// Explicit local smoke run. Never run by npm test. Uses real third-party quota.
const fs=require('node:fs');
const { randomUUID }=require('node:crypto');
const { once }=require('node:events');
const { setTimeout:wait }=require('node:timers/promises');
const { createApp }=require('../src/app');
function safe(value) {
  let s=String(value);
  for (const key of [process.env.GEMINI_API_KEY,process.env.SERPAPI_API_KEY]) {
    if (key) s=s.split(key).join('[redacted]').split(encodeURIComponent(key)).join('[redacted]');
  }
  return s.replace(/https?:\/\/\S+/gi,'[URL]').replace(/[a-z0-9_.-]{36,}/gi,'[redacted]')
    .replace(/[\x00-\x1f]/g,' ').slice(0,500);
}
async function main() {
  const {file,fields,cheaper,refine,preview:showPreview}=require('./plan-options')(process.argv.slice(2));
  if(process.env.PROVIDER_MODE!=='live') throw Error('Set PROVIDER_MODE=live in .env');
  if(refine) process.env.NESTDECOR_REFINE_ANCHORS='1';
  console.log('Plan:',fields.budgetVnd,'VND',fields.minItems+'–'+fields.maxItems,'items',fields.style);
  if(cheaper) process.env.NESTDECOR_BUDGET_SEARCH='1';
  require('node:diagnostics_channel').subscribe('nestdecor.budget',event=>{
    console.log('[budget]',event.message);
    for(const row of event.rows){
      console.log('  ',row.group,row.required?'(bắt buộc)':'(tùy chọn)',row.price.toLocaleString('vi-VN'),'đ |',row.count,'ứng viên');
    }
    if(event.next) console.log('Tìm giá thấp hơn:',event.next);
    if(event.searchFailed) console.log('Truy vấn bổ sung thất bại, chỉ tính giá trên dữ liệu đã có.');
  });
  const started=Date.now();
  const bytes=fs.readFileSync(file);
  if(bytes.length>3*1024*1024) throw Error('Photo exceeds 3 MiB');
  const {resolveModel}=require('../src/liveAnalysis');
  console.log('Gemini model:',safe(resolveModel()));
  require('node:diagnostics_channel').subscribe('nestdecor.failure',event=>{
    console.error('[diagnostic]',safe([event.stage,event.code,event.cause,event.detail].filter(Boolean).join(' | ')));
  });
  const {app}=createApp({validateResponses:true});
  const server=app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const url='http://127.0.0.1:'+server.address().port+'/api/analysis-jobs';
    const body=new FormData();
    const type=bytes[0]===137?'image/png':bytes[0]===82?'image/webp':'image/jpeg';
    body.append('photo',new Blob([bytes],{type}),'room.'+type.split('/')[1]);
    for(const [k,v] of Object.entries({consentAcceptedAt:new Date().toISOString(),...fields})) body.append(k,v);
    const headers={'X-Device-Id':randomUUID()};
    let res=await fetch(url,{method:'POST',body,headers:{...headers,'Idempotency-Key':randomUUID()}});
    for(;;){
      const job=await res.json();
      if(!res.ok || job.error || job.rejection) throw Error(JSON.stringify(job.error||job.rejection||job));
      console.log(job.stage,job.status);
      if(job.status==='succeeded'){
        if(job.result.source!=='gemini'||!job.result.plan) throw Error('Live plan missing');
        const plan=job.result.plan;
        console.log(JSON.stringify(plan,null,2));
        console.log('Items:',plan.items.length,'Remaining:',plan.budgetVnd-plan.totalVnd,'VND');
        console.log('Markers:',plan.items.filter(i=>i.placement.status==='suggested').length+'/'+plan.items.length,
          'Elapsed:',((Date.now()-started)/1000).toFixed(1)+'s');
        if(showPreview) {
          const preview=await require('./preview-plan')(bytes,plan);
          console.log('Preview:',preview);
          console.log('Local file contains your room photo. Delete after review.');
        }
        return;
      }
      await wait(job.pollAfterMs||2000);
      res=await fetch(url+'/'+job.jobId,{headers});
    }
  } finally { server.close(); }
}
main().catch(e=>{console.error(safe(e.message));process.exitCode=1;});
