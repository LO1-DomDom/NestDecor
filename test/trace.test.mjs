import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {traceJob} from '../src/ai/trace.js';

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
    assert.equal(row.phone, '[phone]');
  }finally{
    process.chdir(cwd);
    if(old==null) delete process.env.NESTDECOR_LOG; else process.env.NESTDECOR_LOG=old;
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
