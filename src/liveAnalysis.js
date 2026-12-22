// Adapter for the original in-memory, device-scoped job API.
const messages = {
  TOO_DARK:'Ảnh quá tối. Hãy bật đèn rồi chụp lại.',
  TOO_BLURRY:'Ảnh quá mờ. Hãy giữ máy ổn định.',
  NOT_A_ROOM:'Hãy chọn ảnh chụp bên trong phòng.'
};
const permanent = new Set(['BUDGET_INFEASIBLE','ITEM_COUNT_INFEASIBLE','REQUIRED_PRODUCT_UNAVAILABLE',
  'NO_SUITABLE_BUNDLE','INVALID_IMAGE','UNSUPPORTED_CATEGORY','INVALID_PREFERENCES']);
function resolveModel() {
  const model = process.env.GEMINI_MODEL?.trim();
  return !model || model==='gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : model;
}
function createLiveAnalysis() {
  const config = {mode:'live',geminiKey:process.env.GEMINI_API_KEY,
    serpKey:process.env.SERPAPI_API_KEY,geminiModel:resolveModel()};
  if (!config.geminiKey || !config.serpKey) throw Error('Live requires GEMINI_API_KEY and SERPAPI_API_KEY');
  // Cap simultaneous requests plus retained retry images (3 MiB each).
  const photos = new Map();
  function start(job,photo) {
    const previous = photos.get(job.id);
    if (!photo && !previous) throw Object.assign(Error('Upload the photo again with a new key.'),
      {status:409,code:'JOB_NOT_RETRYABLE'});
    if (!previous && photos.size>=8) throw Object.assign(Error('Busy. Try again later.'),
      {status:429,code:'TOO_MANY_JOBS',retryAfterSec:15});
    clearTimeout(previous?.timer);
    const entry = {photo:photo || previous.photo};
    photos.set(job.id,entry);
    job.startAtMs=Date.now();
    job.finishAtMs=Infinity;
    job.liveStage='analyzing';
    job.progress=undefined;
    job.outcome=null;
    void execute(job,entry);
  }
  async function execute(job,entry) {
    try {
      const mode=process.env.NESTDECOR_PIPELINE;
      const {run}=await import(mode==='legacy' ? './ai/pipeline.js' :
        mode==='quality' ? './ai/quality.js' : './ai/iterative.js');
      job.result=await run(entry.photo,job.requirements,(s,progress)=>{
        job.liveStage=s;
        job.progress=progress;
      },{...config,jobId:job.id,attempt:job.attempt});
      job.outcome={kind:'succeeded'};
    } catch (e) {
      // Diagnostics stay in the local smoke tool. Never send upstream details to mobile.
      require('node:diagnostics_channel').channel('nestdecor.failure').publish({
        stage:job.liveStage, code:e.code || e.name, cause:e.cause?.code,
        detail:e.details?.detail || (e.issues ? e.issues.map(i=>i.path.join('.')+' '+i.code).join(', ') :
          e.code==='PROVIDER_ERROR' ? e.message : e.rejection || '')
      });
      if (messages[e.rejection]) {
        job.outcome={kind:'rejected',code:e.rejection,message:messages[e.rejection]};
      } else {
        const fixed=permanent.has(e.code);
        const code=fixed ? e.code : e.name==='TimeoutError' ? 'AI_TIMEOUT' :
          e.code==='RATE_LIMITED' ? 'AI_RATE_LIMITED' :
          e.name==='ZodError' || ['AI_SELECTION_INVALID','ROOM_ANALYSIS_FAILED','INVALID_BUNDLE'].includes(e.code)
            ? 'AI_INVALID_OUTPUT' : 'UPSTREAM_ERROR';
        job.outcome={kind:'failed',code,retryable:!fixed && ![400,401,403,404].includes(e.details?.status) && job.attempt<3,
          message:fixed ? e.message : 'Không hoàn tất được yêu cầu. Kiểm tra dịch vụ và hạn mức API.'};
      }
    } finally {
      job.progress=undefined;
      job.finishAtMs=Date.now();
      if (job.outcome?.retryable) {
        entry.timer=setTimeout(()=>{
          photos.delete(job.id);
          job.outcome.retryable=false;
        },120000);
        entry.timer.unref();
      } else photos.delete(job.id);
    }
  }
  return start;
}
module.exports={createLiveAnalysis,resolveModel};
