import {createHash,randomBytes} from 'node:crypto';
import {appendFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,parse,resolve} from 'node:path';
import {verifyWindowsPrivateRoot} from '../consult/windows-private-root.ts';

export type TelemetryStoreOptions={maxBytes?:number;maxFiles?:number;maxAgeMs?:number;verifyAcl?:boolean};
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TEXT=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const safeId=(value:unknown):string|null=>typeof value==='string'&&ID.test(value)?value:null;
const safeText=(value:unknown):string|null=>typeof value==='string'&&TEXT.test(value)?value:null;
const safeStatus=(value:unknown):string=>{
  const status=typeof value==='string'?value.toLowerCase():'';
  return ['completed','unknown','declined','expired','cancelled','unavailable','failed','error','timeout','aborted'].includes(status)?status:'unknown';
};
const MAX_RECORD_BYTES=4096;
const DEFAULT_MAX_BYTES=4*1024*1024;
const DEFAULT_MAX_FILES=8;
const DEFAULT_MAX_AGE_MS=14*24*3600*1000;
const MAX_READ_BYTES=16*1024*1024;

type RecordValue=Record<string,any>;
const isRecord=(value:unknown):value is RecordValue=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const count=(value:unknown):number|null=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
const numberOrNull=(value:unknown):number|null=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const median=(values:number[]):number|null=>{
  if(values.length===0)return null;
  const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return sorted.length%2===1?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
};
const p95=(values:number[]):number|null=>{
  if(values.length===0)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*0.95)-1)];
};
const ms=(value:number|null):string=>value===null?'unknown':Math.round(value)+'ms';
const token=(value:number|null):string=>value===null?'unknown':String(value);

/**
 * Local observational store. It is deliberately separate from the canonical
 * execution ledger and never writes prompt, candidate, tool argument/result or
 * filesystem path content.
 */
export class TelemetryStore{
  readonly root:string;
  readonly available:boolean;
  readonly error:string|null;
  private readonly maxBytes:number;
  private readonly maxFiles:number;
  private readonly maxAgeMs:number;
  private salt='';
  private readonly seen=new Set<string>();
  private droppedWrites=0;

  constructor(root:string,options:TelemetryStoreOptions={}){
    this.root=typeof root==='string'&&isAbsolute(root)?resolve(root):'';
    this.maxBytes=options.maxBytes??DEFAULT_MAX_BYTES;
    this.maxFiles=options.maxFiles??DEFAULT_MAX_FILES;
    this.maxAgeMs=options.maxAgeMs??DEFAULT_MAX_AGE_MS;
    if(!this.root||this.maxBytes<1024||this.maxFiles<1||this.maxAgeMs<1){
      this.available=false;this.error='telemetry root or limits invalid';return;
    }
    try{
      if(existsSync(this.root))this.assertSafePath(this.root);
      else this.assertSafePath(dirname(this.root));
      mkdirSync(this.root,{recursive:true});
      this.assertSafePath(this.root);
      if(!statSync(this.root).isDirectory())throw Error('not a directory');
      if(options.verifyAcl)verifyWindowsPrivateRoot(this.root,parse(this.root).root,[]);
      const saltPath=join(this.root,'salt');
      if(existsSync(saltPath)){
        this.assertSafePath(saltPath);
        const value=readFileSync(saltPath,'utf8').trim();
        if(!/^[a-f0-9]{64}$/.test(value))throw Error('salt invalid');
        this.salt=value;
      }else{
        this.salt=randomBytes(32).toString('hex');
        writeFileSync(saltPath,this.salt,{encoding:'utf8',flag:'wx'});
      }
      this.available=true;this.error=null;
      this.maintain();
    }catch(error){
      this.available=false;this.error=String((error as Error)?.message??'telemetry unavailable');
    }
  }

  private assertSafePath(path:string):void{
    let current=resolve(path);
    while(true){
      try{
        const stat=lstatSync(current);
        if(stat.isSymbolicLink())throw Error('telemetry path is a link');
        if(realpathSync(current).toLowerCase()!==current.toLowerCase())throw Error('telemetry path is a reparse point');
      }catch(error:any){
        if(error?.code!=='ENOENT')throw error;
      }
      const parent=dirname(current);
      if(parent===current)break;
      current=parent;
    }
  }

  sessionKey(sessionId:string):string{
    return sha(this.salt+'\0'+sessionId).slice(0,24);
  }

  recordTurn(input:RecordValue):void{
    if(!this.available)return;
    const sessionKey=safeId(input.sessionKey);
    const turn=count(input.turn);
    if(!sessionKey||turn===null)return;
    const at=numberOrNull(input.at);
    if(at===null)return;
    const coverage=this.coverage(input.coverage),usage=this.usage(input.usage),fieldCoverage=this.fieldCoverage(input.fieldCoverage);
    if(coverage==='complete')for(const key of Object.keys(usage) as Array<keyof typeof usage>)
      if(usage[key]!==null)fieldCoverage[key]='complete';
    this.append({v:1,kind:'turn',eventKey:`turn|${sessionKey}|${turn}|${at}`,at,sessionKey,turn,
      startedAt:numberOrNull(input.startedAt),endedAt:at,durationMs:numberOrNull(input.durationMs),
      wallDurationMs:numberOrNull(input.wallDurationMs),provider:safeText(input.provider),model:safeText(input.model),usage,coverage,
      attempts:count(input.attempts)??0,sampled:count(input.sampled)??0,invalidSamples:count(input.invalidSamples)??0,
      retries:count(input.retries)??0,toolCalls:count(input.toolCalls)??0,outcome:safeStatus(input.outcome),
      errorCode:safeId(input.errorCode),context:this.context(input.context),
      sessionUsage:this.usage(input.sessionUsage),knownUsage:this.usage(input.knownUsage),
      fieldCoverage,
      routes:Array.isArray(input.routes)?input.routes.slice(0,8).map((route:any)=>({
        provider:safeText(route?.provider)??'unknown',model:safeText(route?.model)??'unknown'})).slice(0,8):[],
      attribution:input.attribution==='single'||input.attribution==='mixed'||input.attribution==='unknown'?input.attribution:'unknown',
      cost:{apiListPriceEquivalent:null,actualIncremental:null,subscriptionQuotaConsumption:null}});
  }

  recordTool(input:RecordValue):void{
    if(!this.available)return;
    const sessionKey=safeId(input.sessionKey);
    const callId=safeId(input.callId);
    if(!sessionKey||!callId)return;
    const at=numberOrNull(input.at);
    if(at===null)return;
    const callIdHash=sha(this.salt+'\0'+callId).slice(0,16);
    this.append({v:1,kind:'tool',eventKey:`tool|${sessionKey}|${callIdHash}|${at}`,at,sessionKey,
      turn:count(input.turn),name:safeText(input.name)??'unknown',
      callIdHash,wallDurationMs:numberOrNull(input.wallDurationMs),observedDurationMs:numberOrNull(input.observedDurationMs),
      outcome:safeStatus(input.outcome),errorCode:safeId(input.errorCode)});
  }

  recordConsultation(input:RecordValue):void{
    if(!this.available)return;
    const proposalId=safeId(input.proposalId);
    const sessionId=typeof input.sessionId==='string'?input.sessionId:null;
    if(!proposalId||!sessionId)return;
    const mode=input.mode==='cooperative'||input.mode==='daily'?input.mode:'unknown';
    this.append({v:1,kind:'consultation',eventKey:`consult|${proposalId}`,at:numberOrNull(input.completedAt)??Date.now(),
      sessionKey:this.sessionKey(sessionId),proposalId,mode,
      status:safeStatus(input.status),
      dispatchStarted:input.dispatchStarted===true?true:input.dispatchStarted===false?false:null,
      proposedAt:numberOrNull(input.proposedAt),decisionAt:numberOrNull(input.decisionAt),completedAt:numberOrNull(input.completedAt),
      proposalToDecisionMs:numberOrNull(input.proposalToDecisionMs),decisionToResultMs:numberOrNull(input.decisionToResultMs),
      totalMs:numberOrNull(input.totalMs),attemptId:safeId(input.attemptId),
      receiptSha256:typeof input.receiptSha256==='string'&&/^[a-f0-9]{64}$/.test(input.receiptSha256)?input.receiptSha256:null,
      code:safeId(input.code),taskBytes:count(input.taskBytes),usage:null,
      cost:{apiListPriceEquivalent:null,actualIncremental:null,subscriptionQuotaConsumption:null}});
  }

  recordFeedback(proposalId:string,rating:number):boolean{
    if(!this.available||safeId(proposalId)===null)return false;
    if(!Number.isSafeInteger(rating)||rating<0||rating>4)return false;
    const {records}=this.readRecords();
    if(!records.some(record=>record.kind==='consultation'&&record.proposalId===proposalId))return false;
    return this.append({v:1,kind:'feedback',eventKey:`feedback|${proposalId}|${Date.now()}|${rating}`,at:Date.now(),
      proposalId,rating,source:'human'});
  }

  command(line:string,sessionId?:string):{kind:'success'|'error';text:string}{
    const parts=String(line??'').trim().split(/\s+/);
    if(parts[0]!=='stats'&&parts[0]!=='feedback')return {kind:'error',text:'usage: stats [session|last|today|week] | stats clear | feedback <proposalId> <0-4>'};
    if(parts[0]==='stats'){
      if(parts[1]==='clear'){
        if(parts.length!==2)return {kind:'error',text:'usage: stats clear'};
        return this.clear();
      }
      if(parts.length>2)return {kind:'error',text:'usage: stats [session|last|today|week]'};
      return this.stats(parts[1]??'last',sessionId);
    }
    if(parts.length!==3)return {kind:'error',text:'usage: feedback <proposalId> <0-4>'};
    const rating=Number(parts[2]);
    if(!Number.isSafeInteger(rating)||rating<0||rating>4)return {kind:'error',text:'feedback rating must be 0..4'};
    return this.recordFeedback(parts[1],rating)?{kind:'success',text:'DCO feedback recorded for '+parts[1]+' = '+rating}:
      {kind:'error',text:'consultation proposal not found or telemetry unavailable'};
  }

  stats(scope:string,sessionId?:string):{kind:'success'|'error';text:string}{
    if(!this.available)return {kind:'error',text:'DCO telemetry is unavailable: '+String(this.error)};
    const {records,filesRead,truncated,corrupt}=this.readRecords();
    const now=Date.now();
    let cutoff=0,sessionKey:string|null=null;
    if(scope==='session'){
      if(!sessionId)return {kind:'error',text:'stats session requires a caller session'};
      sessionKey=this.sessionKey(sessionId);
    }else if(scope==='today'){
      const start=new Date(now);start.setHours(0,0,0,0);cutoff=start.getTime();
    }else if(scope==='week'){
      cutoff=now-7*24*3600*1000;
    }else if(scope!=='last'){
      return {kind:'error',text:'usage: stats [session|last|today|week]'};
    }
    let turns=records.filter(record=>record.kind==='turn'&&(sessionKey===null||record.sessionKey===sessionKey)&&record.at>=cutoff);
    if(scope==='last'&&turns.length>20){
      turns=turns.slice(-20);cutoff=turns[0].at;
    }
    const consultations=records.filter(record=>record.kind==='consultation'&&record.at>=cutoff&&(sessionKey===null||record.sessionKey===sessionKey));
    const tools=records.filter(record=>record.kind==='tool'&&record.at>=cutoff&&(sessionKey===null||record.sessionKey===sessionKey));
    const proposalIds=new Set(consultations.map(record=>record.proposalId));
    const feedback=records.filter(record=>record.kind==='feedback'&&record.at>=cutoff&&proposalIds.has(record.proposalId));
    const tokenTurns=turns.filter(record=>record.coverage==='complete');
    const safeIntegerSum=(values:number[]):number|null=>{
      let total=0;for(const value of values){total+=value;if(!Number.isSafeInteger(total))return null;}return values.length?total:null;
    };
    const sum=(key:'inputTokens'|'outputTokens'|'cacheReadTokens'|'cacheWriteTokens'|'reasoningTokens'|'totalTokens'):number|null=>{
      const values=tokenTurns.map(record=>record.usage?.[key]).filter((value:unknown):value is number=>typeof value==='number');
      return safeIntegerSum(values);
    };
    const partialSum=(key:'inputTokens'|'outputTokens'|'cacheReadTokens'|'cacheWriteTokens'|'reasoningTokens'|'totalTokens'):number|null=>{
      const values=turns.filter(record=>record.coverage==='partial').map(record=>record.knownUsage?.[key])
        .filter((value:unknown):value is number=>typeof value==='number');
      return safeIntegerSum(values);
    };
    const totalAttempts=safeIntegerSum(turns.map(record=>record.attempts??0))??null;
    const totalSampled=safeIntegerSum(turns.map(record=>record.sampled??0))??null;
    const totalInvalid=safeIntegerSum(turns.map(record=>record.invalidSamples??0))??null;
    const statusCounts:Record<string,number>={};
    for(const record of consultations)statusCounts[record.status]=(statusCounts[record.status]??0)+1;
    const coverage={complete:0,partial:0,missing:0};
    for(const record of turns)if(record.coverage in coverage)coverage[record.coverage as keyof typeof coverage]++;
    const turnLatency=turns.map(record=>numberOrNull(record.durationMs)).filter((value):value is number=>value!==null);
    const consultLatency=consultations.map(record=>numberOrNull(record.totalMs)).filter((value):value is number=>value!==null);
    const proposalLatency=consultations.map(record=>numberOrNull(record.proposalToDecisionMs)).filter((value):value is number=>value!==null);
    const toolLatency=tools.map(record=>numberOrNull(record.wallDurationMs)).filter((value):value is number=>value!==null);
    const latestFeedback=new Map<string,RecordValue>();
    for(const record of feedback)if(!latestFeedback.has(record.proposalId)||record.at>latestFeedback.get(record.proposalId)!.at)
      latestFeedback.set(record.proposalId,record);
    const latestRatings=[...latestFeedback.values()].map(record=>record.rating).filter((value):value is number=>Number.isSafeInteger(value));
    const recent=turns.slice(-1);
    const fieldNames=['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens'] as const;
    const fieldCoverage=fieldNames.map(field=>field+':'+['complete','known_subtotal','missing'].map(state=>
      turns.filter(record=>record.fieldCoverage?.[field]===state).length+' '+state).join('/')).join(' ');
    const lines=[
      'DCO telemetry ('+scope+')',
      'observed turns: '+turns.length+' (last turn at '+(recent[0]?new Date(recent[0].at).toISOString():'unknown')+')',
      'covered model requests: '+(totalAttempts??'unknown')+' (sampled '+(totalSampled??'unknown')+
        ', invalid '+(totalInvalid??'unknown')+')',
      'usage coverage: complete='+coverage.complete+' partial='+coverage.partial+' missing='+coverage.missing,
      'field coverage: '+fieldCoverage,
      'tokens (complete turns only): input='+token(sum('inputTokens'))+' cacheRead='+token(sum('cacheReadTokens'))+
        ' cacheWrite='+token(sum('cacheWriteTokens'))+' output='+token(sum('outputTokens'))+
        ' reasoning='+token(sum('reasoningTokens'))+' total='+token(sum('totalTokens')),
      'known subtotal (partial turns only; never a complete total): input='+
        token(partialSum('inputTokens'))+' output='+token(partialSum('outputTokens'))+
        ' cacheRead='+token(partialSum('cacheReadTokens'))+' cacheWrite='+token(partialSum('cacheWriteTokens')),
      'routes: mixed-attribution turns='+turns.filter(record=>record.attribution==='mixed').length+
        ' unknown-attribution turns='+turns.filter(record=>record.attribution==='unknown').length+
        ' (mixed/unknown usage is not assigned to a last-known model)',
      'observed consultation proposals: '+consultations.length+' outcomes: '+
        (Object.keys(statusCounts).length?Object.entries(statusCounts).map(([key,value])=>key+'='+value).join(' '):'none'),
      'approval outcomes: declined='+(statusCounts.declined??0)+' expired='+(statusCounts.expired??0)+
        ' cancelled='+(statusCounts.cancelled??0),
      'completed results: '+(statusCounts.completed??0),
      'possible dispatch attempts: '+consultations.filter(record=>record.dispatchStarted===true).length+
        ' unknown dispatch attempts: '+consultations.filter(record=>record.dispatchStarted!==true&&record.dispatchStarted!==false).length,
      'latency: turn p50='+ms(median(turnLatency))+' p95='+ms(p95(turnLatency))+
        ' tool p50='+ms(median(toolLatency))+' consultation p50='+ms(median(consultLatency))+
        ' proposal->decision p50='+ms(median(proposalLatency)),
      'human-rated benefit: '+(latestRatings.length?('n='+latestRatings.length+' mean='+(latestRatings.reduce((a,b)=>a+b,0)/latestRatings.length).toFixed(2)+' levels='+
        [0,1,2,3,4].map(level=>level+':'+latestRatings.filter(value=>value===level).length).join(' ')):'unrated')+
        ' (revisions='+feedback.length+', unrated='+(consultations.length-latestRatings.length)+')',
      'cost: apiListPriceEquivalent=unknown actualIncremental=unknown subscriptionQuotaConsumption=unknown',
      'read coverage: files='+filesRead+' truncated='+truncated+' corrupt='+corrupt+' droppedWrites='+this.droppedWrites,
      'coverage note: turn count is not an independent research-task count; Fast Path ratio is not reported without complete turn coverage.',
    ];
    if(scope==='last'&&consultations.length){
      const latest=consultations[consultations.length-1],rated=latestFeedback.get(latest.proposalId);
      lines.push('latest consultation: proposal='+latest.proposalId+' status='+latest.status+
        ' dispatchStarted='+(latest.dispatchStarted===true?'true':latest.dispatchStarted===false?'false':'unknown')+
        ' proposal->decision='+ms(numberOrNull(latest.proposalToDecisionMs))+
        ' decision->result='+ms(numberOrNull(latest.decisionToResultMs))+' total='+ms(numberOrNull(latest.totalMs))+
        ' attempt='+(latest.attemptId??'unknown')+' rated='+(rated?String(rated.rating):'unrated'));
    }
    return {kind:'success',text:lines.join('\n')};
  }

  clear():{kind:'success'|'error';text:string}{
    if(!this.available)return {kind:'error',text:'DCO telemetry is unavailable: '+String(this.error)};
    try{
      for(const name of readdirSync(this.root))if(/^events.*\.jsonl$/.test(name))unlinkSync(join(this.root,name));
      this.seen.clear();
      return {kind:'success',text:'DCO telemetry records cleared; canonical ledger untouched.'};
    }catch(error){return {kind:'error',text:'DCO telemetry clear failed: '+String((error as Error)?.message??'unknown')};}
  }

  private usage(value:unknown){
    if(!isRecord(value))return {inputTokens:null,outputTokens:null,cacheReadTokens:null,cacheWriteTokens:null,reasoningTokens:null,totalTokens:null};
    return {inputTokens:numberOrNull(value.inputTokens),outputTokens:numberOrNull(value.outputTokens),
      cacheReadTokens:numberOrNull(value.cacheReadTokens),cacheWriteTokens:numberOrNull(value.cacheWriteTokens),
      reasoningTokens:numberOrNull(value.reasoningTokens),totalTokens:numberOrNull(value.totalTokens)};
  }
  private context(value:unknown){
    if(!isRecord(value))return null;
    return {pressureTokens:numberOrNull(value.pressureTokens),contextWindow:numberOrNull(value.contextWindow),
      measureTotalTokens:numberOrNull(value.measureTotalTokens),baselineKind:typeof value.baselineKind==='string'?value.baselineKind:'unknown',
      source:typeof value.source==='string'?value.source:'unknown'};
  }
  private fieldCoverage(value:unknown){
    const empty={inputTokens:'missing',outputTokens:'missing',cacheReadTokens:'missing',cacheWriteTokens:'missing',
      reasoningTokens:'missing',totalTokens:'missing'};
    if(!isRecord(value))return empty;
    const allowed=new Set(['complete','known_subtotal','missing']);
    return Object.fromEntries(Object.entries(empty).map(([key])=>[key,allowed.has(String(value[key]))?value[key]:'missing']));
  }
  private coverage(value:unknown):string{return value==='complete'||value==='partial'||value==='missing'?value:'missing';}

  private append(record:RecordValue):boolean{
    try{
      if(this.seen.has(record.eventKey))return false;
      if(this.seen.size>4096){for(const key of this.seen){this.seen.delete(key);if(this.seen.size<=2048)break;}}
      const line=JSON.stringify(record);
      if(line.length>MAX_RECORD_BYTES){this.droppedWrites++;return false;}
      const target=join(this.root,'events.jsonl');
      this.assertSafePath(target);
      this.seen.add(record.eventKey);
      appendFileSync(target,line+'\n',{encoding:'utf8'});
      this.maintain();
      return true;
    }catch{this.droppedWrites++;return false;}
  }

  private files():string[]{
    try{return readdirSync(this.root).filter(name=>/^events.*\.jsonl$/.test(name)).sort().map(name=>join(this.root,name));}
    catch{return[];}
  }

  private maintain():void{
    try{
      const current=join(this.root,'events.jsonl'),now=Date.now();
      const prune=()=>{
        const files=this.files();
        for(const file of files.slice(0,-this.maxFiles))rmSync(file,{force:true});
        for(const file of this.files()){
          try{if(now-statSync(file).mtimeMs>this.maxAgeMs)rmSync(file,{force:true});}catch{}
        }
      };
      prune();
      if(existsSync(current)&&statSync(current).size>this.maxBytes)
        renameSync(current,join(this.root,'events-'+(new Date().toISOString().replace(/[:.]/g,'-'))+'.jsonl'));
      prune();
    }catch{}
  }

  private readRecords():{records:RecordValue[];filesRead:number;truncated:boolean;corrupt:number}{
    this.maintain();
    const all=new Map<string,RecordValue>();
    let remaining=MAX_READ_BYTES,truncated=false,corrupt=0,filesRead=0;
    const files=this.files().reverse();
    for(const file of files){
      if(remaining<=0){truncated=true;break;}
      let text='';try{
        this.assertSafePath(file);
        text=readFileSync(file,'utf8');filesRead++;
      }catch{corrupt++;continue;}
      if(Buffer.byteLength(text)>remaining){text=text.slice(-remaining);truncated=true;}
      remaining-=Buffer.byteLength(text);
      for(const line of text.split(/\r?\n/)){
        if(!line)continue;
        try{
          const record=JSON.parse(line);
          if(!isRecord(record)||record.v!==1||typeof record.kind!=='string'||typeof record.eventKey!=='string'){corrupt++;continue;}
          all.set(record.eventKey,record);
        }catch{corrupt++;}
      }
    }
    return {records:[...all.values()].sort((a,b)=>(a.at??0)-(b.at??0)),filesRead,truncated,corrupt};
  }
}
