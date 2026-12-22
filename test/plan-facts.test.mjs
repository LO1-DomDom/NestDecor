import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {planFacts} from '../src/ai/plan-facts.js';
import {traceJob} from '../src/ai/trace.js';

test('selected four categories and one omitted rug from live trace',()=>{
  const groups=['chair','table','rug','lamp','plant'].map((category,i)=>({category,minVnd:[90000,1120000,1232000,767250,62457][i]}));
  const items=['plant','chair','lamp','table'].map(category=>({category}));
  const facts=planFacts(items,groups,2817250,3000000);
  assert.doesNotMatch(facts.summary,/thảm/);
  assert.match(facts.summary,/cây trang trí, ghế, đèn và bàn/);
  assert.equal(facts.allMinVnd,3271707);
  assert.deepEqual(facts.skipped,[{category:'rug',minVnd:1232000,extraVnd:1049250}]);
});
test('missing groups do not imply unaffordable plans',()=>{
  const f=planFacts([{category:'lamp'}],[{category:'lamp',minVnd:200000},{category:'rug',minVnd:null}],200000,300000);
  assert.equal(f.allMinVnd,null);
  assert.doesNotMatch(f.summary,/vượt/);
});
test('log retains generated product ID while masking phone numbers',()=>{
  const cwd=process.cwd(), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'nest-facts-'));
  const old=process.env.NESTDECOR_LOG;
  try{
    process.chdir(tmp);
    process.env.NESTDECOR_LOG='1';
    const id='p_0123456789c3638a1f';
    traceJob({})('test',{id,phone:'0123456789'});
    const row=JSON.parse(fs.readFileSync(path.join('logs',fs.readdirSync('logs')[0]),'utf8'));
    assert.equal(row.id,id);
    assert.equal(row.phone,'[hidden]');
  }finally{
    process.chdir(cwd);
    if(old==null) delete process.env.NESTDECOR_LOG; else process.env.NESTDECOR_LOG=old;
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
