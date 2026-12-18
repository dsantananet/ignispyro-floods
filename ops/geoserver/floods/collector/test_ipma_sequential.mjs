import test from 'node:test';import assert from 'node:assert/strict';import {readIpmaSources} from './ipma-sequential.mjs';
test('IPMA catalogue and observations never occupy overlapping requests',async()=>{
 let active=0,maximum=0;const sequence=[],signal=new AbortController().signal;
 const get=async(url,s)=>{assert.equal(s,signal);active++;maximum=Math.max(maximum,active);sequence.push(url.split('/').at(-1));await new Promise(r=>setTimeout(r,5));active--;return url.endsWith('/stations.json')?['catalogue']:{rain:0,missing:null};};
 const [catalogue,observations]=await readIpmaSources(get,signal);assert.equal(maximum,1);assert.deepEqual(sequence,['stations.json','observations.json']);assert.deepEqual(catalogue,['catalogue']);assert.equal(observations.rain,0);assert.equal(observations.missing,null);
});
test('source failure bubbles up so the existing collector keeps its last valid file',async()=>{
 let requests=0;await assert.rejects(readIpmaSources(async()=>{requests++;throw Error('network timeout');},new AbortController().signal),/network timeout/);assert.equal(requests,1);
});
