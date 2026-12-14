const byId = id => document.getElementById(id);
const form = byId('pw-form'), status = byId('pw-status'), results = byId('pw-results');
const next = byId('pw-next'), previous = byId('pw-previous');
const pageSize = 20;
let request, offset = 0, nextOffset = null;

async function call(method,params) {
  const response = await fetch('/api/mcp',{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error('The Playwright service returned HTTP '+response.status+'.');
  const body = await response.text();
  const event = body.split(/\r?\n/).find(line=>line.startsWith('data: '));
  const {result,error} = JSON.parse(event ? event.slice(6) : body);
  if (error || !result || result.isError) throw Error(error?.message || result?.content?.[0]?.text || 'Comparison unavailable.');
  return result;
}

function node(tag,value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

const tally = counts => Object.entries(counts).map(([label,count])=>count+' '+label).join(', ');
function showEvidence(evidence) {
  const cell = node('td',evidence ? tally(evidence.verdicts) : 'No report entry');
  if (evidence) {
    cell.append(node('small',tally(evidence.attempts) || 'No attempts recorded'));
    cell.append(node('small',evidence.locations.map(({line,column})=>line+':'+column).join(', ') +
      (evidence.locationCount>evidence.locations.length ? ' and more' : '')));
  }
  return cell;
}

function showReport(report,newOffset) {
  byId('pw-counts').textContent = Object.entries(report.counts).map(([label,count])=>label+' '+count).join(' · ') || 'No test identities in either report.';
  const projects = report.projects.map(({name,baseline,candidate})=>node('li',
    (name||'Default project')+' · '+baseline+' → '+candidate+' reported identities'));
  if (report.projectCount>projects.length) projects.push(node('li','Showing '+projects.length+' of '+report.projectCount+' projects.'));
  byId('pw-projects').replaceChildren(...projects);
  byId('pw-sources').replaceChildren(...['baseline','candidate'].map(side=>{
    const source=report[side], label=side==='baseline'?'Baseline':'Candidate';
    const link=node('a',label+' Playwright report');
    link.href=source.ref;
    const item=node('li','');
    item.append(link,node('small','SHA-256 '+source.sha256),node('small',source.reportErrors===null ?
      'Report error count unavailable' : source.reportErrors+' report-level errors'));
    return item;
  }));
  byId('pw-rows').replaceChildren(...report.rows.map(row=>{
    const tr=node('tr',''), title=node('th',row.name);
    title.scope='row';
    title.append(node('small',[row.project||'Default project',row.file,...row.suitePath].join(' / ')));
    tr.append(title,showEvidence(row.baseline),showEvidence(row.candidate),node('td',row.finding));
    return tr;
  }));
  offset=newOffset;
  nextOffset=report.nextOffset;
  byId('pw-page').textContent = report.matching ? (offset+1)+'–'+(offset+report.rows.length)+' of '+report.matching+' findings' : 'No changed or outstanding findings.';
  results.hidden=false;
}

async function compare(newOffset,{example=false,start=false}={}) {
  const controls=[...form.elements,next,previous];
  status.textContent='Reading the public Playwright reports…';
  if (start) {
    results.hidden=true;
    offset=0;
    nextOffset=null;
    if (!example) request=Object.fromEntries(new FormData(form));
  }
  controls.forEach(control=>control.disabled=true);
  try {
    if (example) {
      const resource = await call('resources/read',{uri:'releaseradar://examples/playwright-comparison'});
      request=JSON.parse(resource.contents[0].text);
      for (const [name,value] of Object.entries(request)) form.elements.namedItem(name).value=value;
    }
    const report = await call('tools/call',{name:'compare_playwright_runs',arguments:{...request,offset:newOffset,limit:pageSize}});
    showReport(report.structuredContent,newOffset);
    status.textContent='Comparison ready. Project counts describe what the reports contain.';
  } catch (error) {
    status.textContent=error.message;
  } finally {
    controls.forEach(control=>control.disabled=false);
    next.disabled=nextOffset===null;
    previous.disabled=offset===0;
  }
}

form.addEventListener('submit',event=>{event.preventDefault();compare(0,{start:true});});
byId('pw-example').addEventListener('click',()=>compare(0,{example:true,start:true}));
next.addEventListener('click',()=>compare(nextOffset));
previous.addEventListener('click',()=>compare(Math.max(0,offset-pageSize)));
