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
