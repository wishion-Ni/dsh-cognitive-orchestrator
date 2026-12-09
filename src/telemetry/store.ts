import {createHash,randomBytes} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';

export type TelemetryStoreOptions={maxBytes?:number;maxFiles?:number;maxAgeMs?:number};
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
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

  constructor(root:string,options:TelemetryStoreOptions={}){
    this.root=resolve(root);
    this.maxBytes=options.maxBytes??DEFAULT_MAX_BYTES;
    this.maxFiles=options.maxFiles??DEFAULT_MAX_FILES;
    this.maxAgeMs=options.maxAgeMs??DEFAULT_MAX_AGE_MS;
    if(!isAbsolute(this.root)||this.maxBytes<1024||this.maxFiles<1||this.maxAgeMs<1){
      this.available=false;this.error='telemetry root or limits invalid';return;
    }
    try{
      mkdirSync(this.root,{recursive:true});
      if(!statSync(this.root).isDirectory())throw Error('not a directory');
      const saltPath=join(this.root,'salt');
      if(existsSync(saltPath)){
        const value=readFileSync(saltPath,'utf8').trim();
        if(!/^[a-f0-9]{64}$/.test(value))throw Error('salt invalid');
        this.salt=value;
      }else{
        this.salt=randomBytes(32).toString('hex');
        writeFileSync(saltPath,this.salt,{encoding:'utf8',flag:'wx'});
      }
      this.available=true;this.error=null;
    }catch(error){
      this.available=false;this.error=String((error as Error)?.message??'telemetry unavailable');
    }
  }

  sessionKey(sessionId:string):string{
    return sha(this.salt+'\0'+sessionId).slice(0,24);
  }

  recordTurn(input:RecordValue):void{
    if(!this.available)return;
    const sessionKey=typeof input.sessionKey==='string'?input.sessionKey:null;
    const turn=count(input.turn);
    if(!sessionKey||turn===null)return;
    const at=numberOrNull(input.at);
    if(at===null)return;
    this.append({v:1,kind:'turn',eventKey:`turn|${sessionKey}|${turn}|${at}`,at,sessionKey,turn,
      startedAt:numberOrNull(input.startedAt),endedAt:at,durationMs:numberOrNull(input.durationMs),
      wallDurationMs:numberOrNull(input.wallDurationMs),provider:typeof input.provider==='string'?input.provider:null,
      model:typeof input.model==='string'?input.model:null,usage:this.usage(input.usage),coverage:this.coverage(input.coverage),
      attempts:count(input.attempts)??0,sampled:count(input.sampled)??0,invalidSamples:count(input.invalidSamples)??0,
      retries:count(input.retries)??0,toolCalls:count(input.toolCalls)??0,outcome:typeof input.outcome==='string'?input.outcome:'unknown',
      errorCode:typeof input.errorCode==='string'?input.errorCode:null,context:this.context(input.context),
      sessionUsage:this.usage(input.sessionUsage),
      cost:{apiListPriceEquivalent:null,actualIncremental:null,subscriptionQuotaConsumption:null}});
  }

  recordTool(input:RecordValue):void{
    if(!this.available)return;
    const sessionKey=typeof input.sessionKey==='string'?input.sessionKey:null;
    const callId=typeof input.callId==='string'?input.callId:null;
    if(!sessionKey||!callId)return;
    const at=numberOrNull(input.at);
    if(at===null)return;
    const callIdHash=sha(this.salt+'\0'+callId).slice(0,16);
    this.append({v:1,kind:'tool',eventKey:`tool|${sessionKey}|${callIdHash}|${at}`,at,sessionKey,
      turn:count(input.turn),name:typeof input.name==='string'?input.name.slice(0,128):'unknown',
      callIdHash,wallDurationMs:numberOrNull(input.wallDurationMs),observedDurationMs:numberOrNull(input.observedDurationMs),
      outcome:typeof input.outcome==='string'?input.outcome:'unknown',errorCode:typeof input.errorCode==='string'?input.errorCode:null});
  }

  recordConsultation(input:RecordValue):void{
    if(!this.available)return;
    const proposalId=typeof input.proposalId==='string'?input.proposalId:null;
    const sessionId=typeof input.sessionId==='string'?input.sessionId:null;
    if(!proposalId||!sessionId)return;
    this.append({v:1,kind:'consultation',eventKey:`consult|${proposalId}`,at:numberOrNull(input.completedAt)??Date.now(),
      sessionKey:this.sessionKey(sessionId),proposalId,mode:typeof input.mode==='string'?input.mode:'unknown',
      status:typeof input.status==='string'?input.status:'unknown',dispatchStarted:input.dispatchStarted===true,
      proposedAt:numberOrNull(input.proposedAt),decisionAt:numberOrNull(input.decisionAt),completedAt:numberOrNull(input.completedAt),
      proposalToDecisionMs:numberOrNull(input.proposalToDecisionMs),postDecisionMs:numberOrNull(input.postDecisionMs),
      totalMs:numberOrNull(input.totalMs),attemptId:typeof input.attemptId==='string'?input.attemptId:null,
      receiptSha256:typeof input.receiptSha256==='string'?input.receiptSha256:null,
      code:typeof input.code==='string'?input.code:null,taskBytes:count(input.taskBytes),usage:null,
      cost:{apiListPriceEquivalent:null,actualIncremental:null,subscriptionQuotaConsumption:null}});
  }

  recordFeedback(proposalId:string,rating:number):boolean{
    if(!this.available||typeof proposalId!=='string'||!proposalId)return false;
    if(!Number.isSafeInteger(rating)||rating<0||rating>4)return false;
    const records=this.readRecords();
    if(!records.some(record=>record.kind==='consultation'&&record.proposalId===proposalId))return false;
    this.append({v:1,kind:'feedback',eventKey:`feedback|${proposalId}|${Date.now()}|${rating}`,at:Date.now(),
      proposalId,rating,source:'human'});
    return true;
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
    const records=this.readRecords();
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
    const sum=(key:'inputTokens'|'outputTokens'|'cacheReadTokens'|'cacheWriteTokens'|'reasoningTokens'|'totalTokens'):number|null=>{
      const values=tokenTurns.map(record=>record.usage?.[key]).filter((value:unknown):value is number=>typeof value==='number');
      return values.length===0?null:values.reduce((a,b)=>a+b,0);
    };
    const statusCounts:Record<string,number>={};
    for(const record of consultations)statusCounts[record.status]=(statusCounts[record.status]??0)+1;
    const coverage={complete:0,partial:0,missing:0};
    for(const record of turns)if(record.coverage in coverage)coverage[record.coverage as keyof typeof coverage]++;
    const turnLatency=turns.map(record=>numberOrNull(record.durationMs)).filter((value):value is number=>value!==null);
    const consultLatency=consultations.map(record=>numberOrNull(record.totalMs)).filter((value):value is number=>value!==null);
    const proposalLatency=consultations.map(record=>numberOrNull(record.proposalToDecisionMs)).filter((value):value is number=>value!==null);
    const toolLatency=tools.map(record=>numberOrNull(record.wallDurationMs)).filter((value):value is number=>value!==null);
    const ratings=feedback.map(record=>record.rating).filter((value:unknown):value is number=>Number.isSafeInteger(value));
    const recent=turns.slice(-1);
    const lines=[
      'DCO telemetry ('+scope+')',
      'observed turns: '+turns.length+' (last turn at '+(recent[0]?new Date(recent[0].at).toISOString():'unknown')+')',
      'covered model requests: '+turns.reduce((sum,record)=>sum+(record.attempts??0),0)+' (sampled '+
        turns.reduce((sum,record)=>sum+(record.sampled??0),0)+', invalid '+
        turns.reduce((sum,record)=>sum+(record.invalidSamples??0),0)+')',
      'usage coverage: complete='+coverage.complete+' partial='+coverage.partial+' missing='+coverage.missing,
      'tokens (complete turns only): input='+token(sum('inputTokens'))+' cacheRead='+token(sum('cacheReadTokens'))+
        ' cacheWrite='+token(sum('cacheWriteTokens'))+' output='+token(sum('outputTokens'))+
        ' reasoning='+token(sum('reasoningTokens'))+' total='+token(sum('totalTokens')),
      'observed consultation proposals: '+consultations.length+' outcomes: '+
        (Object.keys(statusCounts).length?Object.entries(statusCounts).map(([key,value])=>key+'='+value).join(' '):'none'),
      'possible dispatch attempts: '+consultations.filter(record=>record.dispatchStarted===true).length,
      'latency: turn p50='+ms(median(turnLatency))+' p95='+ms(p95(turnLatency))+
        ' tool p50='+ms(median(toolLatency))+' consultation p50='+ms(median(consultLatency))+
        ' proposal->decision p50='+ms(median(proposalLatency)),
      'human-rated benefit: '+(ratings.length?('n='+ratings.length+' mean='+(ratings.reduce((a,b)=>a+b,0)/ratings.length).toFixed(2)+' levels='+
        [0,1,2,3,4].map(level=>level+':'+ratings.filter(value=>value===level).length).join(' ')):'unrated')+
        ' (feedback records='+feedback.length+')',
      'cost: apiListPriceEquivalent=unknown actualIncremental=unknown subscriptionQuotaConsumption=unknown',
      'coverage note: turn count is not an independent research-task count; Fast Path ratio is not reported without complete turn coverage.',
    ];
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
      source:typeof value.source==='string'?value.source:'unknown'};
  }
  private coverage(value:unknown):string{return value==='complete'||value==='partial'||value==='missing'?value:'missing';}

  private append(record:RecordValue):void{
    try{
      if(this.seen.has(record.eventKey))return;
      const line=JSON.stringify(record);
      if(line.length>MAX_RECORD_BYTES)return;
      this.seen.add(record.eventKey);
      appendFileSync(join(this.root,'events.jsonl'),line+'\n',{encoding:'utf8'});
      this.maintain();
    }catch{}
  }

  private files():string[]{
    try{return readdirSync(this.root).filter(name=>/^events.*\.jsonl$/.test(name)).sort().map(name=>join(this.root,name));}
    catch{return[];}
  }

  private maintain():void{
    try{
      const current=join(this.root,'events.jsonl');
      if(!existsSync(current))return;
      const files=this.files(),now=Date.now();
      for(const file of files.slice(0,-this.maxFiles))rmSync(file,{force:true});
      for(const file of files){
        if(file===current)continue;
        if(now-statSync(file).mtimeMs>this.maxAgeMs)rmSync(file,{force:true});
      }
      if(statSync(current).size>this.maxBytes){
        renameSync(current,join(this.root,'events-'+(new Date().toISOString().replace(/[:.]/g,'-'))+'.jsonl'));
      }
    }catch{}
  }

  private readRecords():RecordValue[]{
    const all=new Map<string,RecordValue>();
    let remaining=MAX_READ_BYTES;
    const files=this.files().reverse();
    for(const file of files){
      if(remaining<=0)break;
      let text='';try{text=readFileSync(file,'utf8');}catch{continue;}
      if(Buffer.byteLength(text)>remaining)text=text.slice(-remaining);
      remaining-=Buffer.byteLength(text);
      for(const line of text.split(/\r?\n/)){
        if(!line)continue;
        try{
          const record=JSON.parse(line);
          if(!isRecord(record)||record.v!==1||typeof record.kind!=='string'||typeof record.eventKey!=='string')continue;
          all.set(record.eventKey,record);
        }catch{}
      }
    }
    return [...all.values()].sort((a,b)=>(a.at??0)-(b.at??0));
  }
}
