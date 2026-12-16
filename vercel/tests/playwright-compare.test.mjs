import test from 'node:test';
import assert from 'node:assert/strict';
import {InMemoryTransport} from '@modelcontextprotocol/server';
import {Client} from '@modelcontextprotocol/client';
import {comparePlaywrightRuns} from '../mcp/playwright-compare.js';
import {createServer} from '../mcp/server.js';

const ref = n => 'https://raw.githubusercontent.com/example/repo/'+String(n).repeat(40)+'/index.html';
const entry = (name,{project='chromium',line=3,verdict='expected',attempts=['passed']}={})=>({
  location:{name,project,file:'cart.spec.ts',suitePath:['cart'],line,column:1},verdict,attempts
});
const report = (n,...tests)=>({ref:ref(n),reportErrors:n===2?1:0,sha256:String(n).repeat(64),tests});
const baseline = report(1,entry('removed'),entry('retries'),entry('moved lines'),entry('expected failure',{attempts:['failed']}),
  entry('skipped now'),entry('changed',{verdict:'unexpected',attempts:['failed']}),entry('browser only',{project:'webkit'}));
const candidate = report(2,entry('retries',{verdict:'flaky',attempts:['failed','passed']}),entry('moved lines',{line:13}),
  entry('expected failure',{attempts:['failed']}),entry('changed'),entry('skipped now',{verdict:'skipped',attempts:['skipped']}),
  entry('ambiguous'),entry('ambiguous',{line:7}));

test('compares browser project presence, expected failures, attempt changes and ambiguous identities',()=>{
  const result = comparePlaywrightRuns(baseline,candidate,{limit:30});
  const findings = Object.fromEntries(result.rows.map(row=>[row.name,row.finding]));
  assert.deepEqual(findings,{
    removed:'Missing in candidate',retries:'New flaky outcome','skipped now':'Outcome or attempts changed',
    changed:'Recovered','browser only':'Project absent from candidate',ambiguous:'Ambiguous identity'
  });
  assert.equal(result.counts.Unchanged,2);
  assert.equal(result.candidate.reportErrors,1);
  const flaky=result.rows.find(row=>row.name==='retries');
  assert.deepEqual(flaky.candidate.attempts,{failed:1,passed:1});
  const scoped=comparePlaywrightRuns(baseline,candidate,{findingFilter:'Project absent from candidate',limit:1});
  assert.equal(scoped.matching,1);
  assert.equal(scoped.rows[0].project,'webkit');
  assert.deepEqual(scoped.counts,result.counts);
  assert.equal(scoped.nextOffset,null);
});

test('native report comparison works via MCP and keeps totals across pages',async()=>{
  const [a,b]=InMemoryTransport.createLinkedPair();
  const server=createServer({fetchRun:async url=>url===ref(1)?baseline:candidate});
  const client=new Client({name:'report-pair-test',version:'1'});
  try {
    await Promise.all([server.connect(a),client.connect(b)]);
    const call=async offset=>(await client.callTool({name:'compare_playwright_runs',arguments:{
      baselineUrl:ref(1),candidateUrl:ref(2),limit:2,offset}})).structuredContent;
    const first=await call(0), second=await call(first.nextOffset);
    assert.equal(first.rows.length,2);
    assert.equal(first.nextOffset,2);
    assert.deepEqual(first.counts,second.counts);
    assert.deepEqual(second.projects,[{name:'chromium',baseline:6,candidate:6},{name:'webkit',baseline:1,candidate:0}]);
  } finally {await client.close();await server.close();}
});
