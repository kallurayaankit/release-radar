function index(run) {
  const projects = new Map(), cases = new Map();
  for (const {location,verdict,attempts} of run.tests) {
    const {project,file,suitePath,name,line,column} = location;
    const key = JSON.stringify([project,file,suitePath,name]);
    if (!cases.has(key)) {
      projects.set(project,(projects.get(project)||0)+1);
      cases.set(key,{project,file,suitePath,name,locations:new Map(),verdicts:{},attempts:{}});
    }
    const entry = cases.get(key);
    entry.locations.set(JSON.stringify([line,column]),{line,column});
    entry.verdicts[verdict] = (entry.verdicts[verdict]||0)+1;
    for (const status of attempts) entry.attempts[status]=(entry.attempts[status]||0)+1;
  }
  return {projects,cases,summary:{ref:run.ref,sha256:run.sha256,reportErrors:run.reportErrors,identities:cases.size}};
}

function findings(before,after,project) {
  if (before?.locations.size>1 || after?.locations.size>1) return 'Ambiguous identity';
  if (!project.candidate) return 'Project absent from candidate';
  if (!project.baseline) return 'Project new in candidate';
  if (!after) return 'Missing in candidate';
  if (!before) return 'New in candidate';
  if (after.verdicts.unexpected && !before.verdicts.unexpected) return 'New unexpected outcome';
  if (after.verdicts.flaky && !after.verdicts.unexpected && !before.verdicts.flaky) return 'New flaky outcome';
  if ((before.verdicts.flaky || before.verdicts.unexpected) && !after.verdicts.unexpected &&
      !after.verdicts.flaky && !after.verdicts.skipped && after.attempts.passed) return 'Recovered';
  const equalCounts = (a,b) => [...new Set([...Object.keys(a),...Object.keys(b)])].every(key=>a[key]===b[key]);
  if (!equalCounts(before.verdicts,after.verdicts) || !equalCounts(before.attempts,after.attempts)) return 'Outcome or attempts changed';
  if (after.verdicts.unexpected || after.verdicts.flaky) return 'Outstanding unexpected or flaky outcome';
  return 'Unchanged';
}

function observations(entry) {
  return entry ? {locations:[...entry.locations.values()].slice(0,5),locationCount:entry.locations.size,
    verdicts:entry.verdicts,attempts:entry.attempts} : null;
}

export function comparePlaywrightRuns(baseline,candidate,{offset=0,limit=25,changesOnly=true,findingFilter}={}) {
  const a=index(baseline),b=index(candidate);
  const projects=new Map([...new Set([...a.projects.keys(),...b.projects.keys()])].map(name=>[name,{
    name,baseline:a.projects.get(name)||0,candidate:b.projects.get(name)||0
  }]));
  const counts={}, rows=[];
  let matching=0;
  for (const key of new Set([...a.cases.keys(),...b.cases.keys()])) {
    const before=a.cases.get(key),after=b.cases.get(key);
    const {project,file,suitePath,name}=before||after;
    const finding=findings(before,after,projects.get(project));
    counts[finding]=(counts[finding]||0)+1;
    if (findingFilter ? finding!==findingFilter : (changesOnly && finding==='Unchanged')) continue;
    if (matching++<offset || rows.length>=limit) continue;
    rows.push({project,file,suitePath,name,finding,baseline:observations(before),candidate:observations(after)});
  }
  const summary=[...projects.values()];
  return {baseline:a.summary,candidate:b.summary,projects:summary.slice(0,50),projectCount:summary.length,
    counts,rows,matching,nextOffset:offset+rows.length<matching?offset+rows.length:null};
}
