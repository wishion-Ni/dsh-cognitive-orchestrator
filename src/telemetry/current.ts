import type {TelemetryStore} from './store.ts';

export type ConsultationObservation={
  mode:'cooperative'|'daily';
  sessionId:string;
  proposalId:string;
  status:'completed'|'unavailable'|'declined'|'expired'|'cancelled'|'unknown';
  dispatchStarted:boolean|null;
  proposedAt:number;
  decisionAt:number|null;
  completedAt:number|null;
  proposalToDecisionMs:number|null;
  decisionToResultMs:number|null;
  totalMs:number|null;
  attemptId?:string|null;
  receiptSha256?:string|null;
  code?:string|null;
  taskBytes?:number|null;
};

let active:TelemetryStore|undefined;

export function setTelemetryStore(store:TelemetryStore|undefined):void{active=store;}
export function getTelemetryStore():TelemetryStore|undefined{return active;}

/** Observe one consultation outcome without influencing the consultation result. */
export function observeConsultation(observation:ConsultationObservation):void{
  try{active?.recordConsultation(observation);}catch{}
}
