export interface Health {
  service: "SmartSMS";
  database: "ready";
  schema: 2;
}
export interface ApiError {
  error: { code: string; requestId: string };
}

export type MessageState = "queued" | "claimed" | "dispatching" | "submitted" |
  "delivered" | "failed" | "unknown" | "cancelled";
export interface Message {
  id:string; recipient:string; body:string; priority:number; created_at:number;
  state:MessageState; device_id:string|null; attempts:number; updated_at:number;
}
export interface PairingOffer {code:string; expiresIn:number; qrPayload:string; qrSvg:string}
export interface PairedDevice {id:string; token:string}
export interface Heartbeat {
  enabled:boolean; simReady:boolean; battery?:number|null;
  network:"wifi"|"cellular"|"ethernet"|"other"|"unknown"; errorCode?:string;
}
export interface Claim {id:string; recipient:string; body:string; attempt:number; lease_until:number}
export interface DispatchAcknowledgement {acknowledged:true; fresh:boolean}
export type JobResult = {lease:string;kind:"preflight";retryable:boolean} |
  {lease:string;kind:"sent"|"delivery";part:number;outcome:"ok"|"failed"};
export interface IncomingSms {eventKey:string; sender:string; body:string; receivedAt:number}
