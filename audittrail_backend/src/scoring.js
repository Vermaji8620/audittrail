export function aggregateCheckStatus(outcomes) {
  return ['failed','pending','passed','excluded'].find(status=>outcomes.includes(status));
}

// Keep all resource outcomes from the latest scan for each account and check.
export function resultStatusAt(scans, results) {
  const completed=new Map(scans.filter(s=>['completed','partial'].includes(s.status))
    .map(s=>[s.id,Date.parse(s.finishedAt||s.startedAt)]));
  const byCheck=new Map();
  for(const result of results){
    const finished=completed.get(result.scanId);
    if(!Number.isFinite(finished))continue;
    const key=JSON.stringify([result.accountId,result.checkId]);
    if(!byCheck.has(key))byCheck.set(key,[]);
    byCheck.get(key).push({result,finished,evaluated:Date.parse(result.evaluatedAt)});
  }
  for(const rows of byCheck.values())rows.sort((a,b)=>b.evaluated-a.evaluated||b.finished-a.finished);
  return (accountId,checkId,at)=>{
    const rows=byCheck.get(JSON.stringify([accountId,checkId]))||[];
    const eligible=rows.filter(row=>row.evaluated<=at&&row.finished<=at);
    if(!eligible.length)return undefined;
    const scanId=eligible[0].result.scanId;
    return aggregateCheckStatus(eligible.filter(row=>row.result.scanId===scanId).map(row=>row.result.status));
  };
}

export function assessmentCounts(statuses) {
  const counts={passed:0,failed:0,pending:0,excluded:0};
  for(const status of statuses){
    if(status==='passed')counts.passed++;
    else if(status==='failed')counts.failed++;
    else if(status==='excluded')counts.excluded++;
    else counts.pending++;
  }
  return counts;
}

export function assessmentScore(counts) {
  const eligible=counts.passed+counts.failed;
  return eligible?Math.round(counts.passed/eligible*1000)/10:null;
}
