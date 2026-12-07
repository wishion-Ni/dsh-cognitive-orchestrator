// Evaluation-only finite rubrics. These do not authenticate an independent reviewer.
export type Assessment = {verdict:string; reason:string; basis:string; rubricId:string|null};
const out=(verdict:string,reason:string,r:any):Assessment=>({verdict,reason,basis:'author-created synthetic rubric',rubricId:r?.id??null});
const rational=(v:any):string|null=>{
  if(typeof v!=='string'||v.length>128||!/^[-+]?\d+(?:\/[-+]?\d+)?$/.test(v.trim()))return null;
  const parts=v.trim().split('/');let n=BigInt(parts[0]),d=parts.length===2?BigInt(parts[1]):1n;
  if(d===0n)return null;if(d<0n){n=-n;d=-d;}
  let a=n<0n?-n:n,b=d;while(b){const t=a%b;a=b;b=t;}const g=a||1n;
  return (n/g).toString()+'/'+(d/g).toString();
};
export function assessCandidate(candidate:any,rubric:any):Assessment{
  if(!candidate||typeof candidate.text!=='string'||!['completed','partial'].includes(candidate.status))
    return out('unverifiable','malformed or contradictory candidate',rubric);
  if(candidate.remaining!==undefined&&(!Array.isArray(candidate.remaining)||candidate.remaining.some((x:any)=>typeof x!=='string')||
     candidate.status==='completed'&&candidate.remaining.length))return out('unverifiable','contradictory remaining work',rubric);
  if(candidate.status==='partial')return out('partial','candidate explicitly incomplete',rubric);
  if(!rubric||typeof rubric.id!=='string'||!rubric.id.trim())return out('unverifiable','missing rubric',rubric);
  if(rubric.type==='not_applicable')
    return typeof rubric.justification==='string'&&rubric.justification.trim().length>=8
      ?out('not_applicable','explicitly outside substantive scoring',rubric):out('unverifiable','missing applicability basis',rubric);
  if(rubric.type==='choice'){
    if(!Array.isArray(rubric.options)||!rubric.options.length||rubric.options.some((x:any)=>typeof x!=='string'||x!==x.trim().toLowerCase())||!rubric.options.includes(rubric.answer)||new Set(rubric.options).size!==rubric.options.length)
      return out('unverifiable','invalid choice rubric',rubric);
    const value=candidate.text.trim().toLowerCase();
    if(!rubric.options.includes(value))return out('unverifiable','unsupported choice representation',rubric);
    return out(value===rubric.answer?'verified_correct':'verified_defective','finite choice comparison',rubric);
  }
  if(rubric.type==='rational'){
    const expected=rational(rubric.answer),actual=rational(candidate.text);
    if(!expected||!actual)return out('unverifiable','unsupported rational representation',rubric);
    return out(actual===expected?'verified_correct':'verified_defective','exact rational comparison',rubric);
  }
  if(rubric.type==='conditions'){
    let value;try{value=JSON.parse(candidate.text);}catch{return out('unverifiable','invalid conditions JSON',rubric);}
    if(JSON.stringify(value)!==candidate.text.trim())return out('unverifiable','unsupported or duplicate-key JSON',rubric);
    if(!Array.isArray(rubric.required)||!rubric.required.length||rubric.required.some((x:any)=>typeof x!=='string'||!x)||new Set(rubric.required).size!==rubric.required.length||!Array.isArray(value?.conditions)||
       Object.keys(value).join(',')!=='conditions'||value.conditions.some((x:any)=>typeof x!=='string')||
       new Set(value.conditions).size!==value.conditions.length)
      return out('unverifiable','invalid conditions shape',rubric);
    if(value.conditions.some((x:string)=>!rubric.required.includes(x)))return out('unverifiable','unsupported condition',rubric);
    return out(rubric.required.every((x:string)=>value.conditions.includes(x))?'verified_correct':'partial','required conditions comparison',rubric);
  }
  if(rubric.type==='logic_table'){
    let rows;try{rows=JSON.parse(candidate.text);}catch{return out('unverifiable','invalid table JSON',rubric);}
    if(JSON.stringify(rows)!==candidate.text.trim())return out('unverifiable','unsupported or duplicate-key JSON',rubric);
    if(!Array.isArray(rows)||!Array.isArray(rubric.rows)||!rubric.rows.length||
       rubric.rows.some((x:any)=>!x||Object.keys(x).sort().join(',')!=='input,output'||!Number.isSafeInteger(x.input)||!Number.isSafeInteger(x.output))||
       new Set(rubric.rows.map((x:any)=>x.input)).size!==rubric.rows.length||
       rows.some((x:any)=>!x||Object.keys(x).sort().join(',')!=='input,output'||!Number.isSafeInteger(x.input)||!Number.isSafeInteger(x.output))||
       new Set(rows.map((x:any)=>x.input)).size!==rows.length)
      return out('unverifiable','invalid logic table',rubric);
    if(rows.some((x:any)=>!rubric.rows.some((y:any)=>y.input===x.input)))return out('unverifiable','outside finite domain',rubric);
    if(rows.some((x:any)=>rubric.rows.find((y:any)=>y.input===x.input).output!==x.output))
      return out('verified_defective','finite logic table mismatch',rubric);
    return out(rows.length===rubric.rows.length?'verified_correct':'partial','finite logic table coverage',rubric);
  }
  return out('unverifiable','unsupported rubric type',rubric);
}
