export type Task = {
 task_id:string; project:string; title:string; kind:string; owner:string; phase:string;
 status:string; created:number; updated:number; history:[number,string][];
 execution_time:number; depends_on:string[]; reason:string|null; model:string;
 summary:string; changed:string[]; tests:{exit:number;at:number}[]; session:string|null;
 result_revision:string|null; base_revision:string; approval:string|null; reviewed:string|null;
 artifacts:number; priority:number; iterations:number; inBytes:number;outBytes:number; commit:string|null;
 source?:string; parent_id?:string|null; planning_parent?:string; version?:number; criteria?:string;
 milestone?:string|null; module?:string|null; category?:string; routing_reason?:string; profile_version?:number;
 mode:string; retry:string|null
}
