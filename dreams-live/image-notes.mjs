import { Worker } from 'node:worker_threads';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import {mkdirSync,existsSync,readFileSync,writeFileSync,appendFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
export function needsReview(predictions){const p=Object.fromEntries(predictions.map(x=>[x.className,x.probability]));return !['Porn','Hentai','Sexy','Neutral','Drawing'].every(k=>Number.isFinite(p[k]))||p.Porn>=.15||p.Hentai>=.2||p.Sexy>=.6||p.Porn+p.Hentai>=.25;}
export class ImageNotes {
 constructor(dataDir,{classify}={}){
  this.dir=path.join(dataDir,'images');mkdirSync(this.dir,{recursive:true});this.log=path.join(dataDir,'moderation.jsonl');this.entries=new Map();this.rate=new Map();this.jobs=new Map();this.queue=[];this.sequence=0;this.busy=false;this.classifyOverride=classify;
  if(existsSync(this.log))for(const line of readFileSync(this.log,'utf8').split('\n').filter(Boolean)){try{const e=JSON.parse(line);if(e.kind==='pending')this.entries.set(e.id,e);if(e.kind==='approved'&&this.entries.has(e.id))this.entries.get(e.id).approved=true;}catch{}}
  const credential=path.join(dataDir,'organiser-access.txt');if(!existsSync(credential))writeFileSync(credential,randomBytes(32).toString('base64url'),{mode:0o600,flag:'wx'});this.token=readFileSync(credential,'utf8').trim();
  this.bytes=readdirSync(this.dir).filter(f=>f.endsWith('.jpg')).reduce((n,f)=>n+statSync(path.join(this.dir,f)).size,0);
 }
 authorised(token){if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||token.length!==this.token.length)return false;return timingSafeEqual(Buffer.from(token),Buffer.from(this.token));}
 pending(device,requestId){return [...this.entries.values()].find(e=>e.device===device&&e.requestId===requestId&&!e.approved);}
 async inspect(data,device){
  if(typeof data!=='string'||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(data)||data.length>1600000)throw Error('image_format');
  if(this.bytes>200*1024*1024||this.entries.size>1000)throw Error('image_storage');
  const now=Date.now(), recent=(this.rate.get(device)||[]).filter(x=>now-x<60000);if(recent.length>=4)throw Error('image_rate');recent.push(now);this.rate.set(device,recent);if(this.rate.size>5000)for(const [k,v]of this.rate)if(now-v.at(-1)>60000)this.rate.delete(k);
  if(this.queue.length>=4)throw Error('image_busy');
  const buffer=Buffer.from(data.slice(data.indexOf(',')+1),'base64');
  const result=this.classifyOverride?await this.classifyOverride(buffer):await this.run(buffer);
  const id=randomUUID(),jpeg=Buffer.from(result.jpeg);writeFileSync(this.file(id),jpeg,{flag:'wx'});this.bytes+=jpeg.length;
  return {id,predictions:result.predictions,review:needsReview(result.predictions)};
 }
 run(bytes){return new Promise((resolve,reject)=>{this.queue.push({id:++this.sequence,bytes,resolve,reject});this.pump();});}
 pump(){if(this.busy)return;if(!this.queue.length){this.worker?.unref();return;}if(!this.worker){this.worker=new Worker(new URL('./image-worker.mjs',import.meta.url));this.worker.on('message',r=>{const job=this.current;this.current=null;this.busy=false;if(r.error)job.reject(Error(r.error));else job.resolve(r);this.pump();});const currentWorker=this.worker;this.worker.on('error',()=>{if(this.worker===currentWorker)this.failed();});this.worker.on('exit',()=>{if(this.worker===currentWorker&&this.busy)this.failed();});this.worker.unref();}this.busy=true;this.current=this.queue.shift();this.worker.ref();this.worker.postMessage({id:this.current.id,bytes:this.current.bytes});}
 failed(){this.current?.reject(Error('image_check'));for(const job of this.queue)job.reject(Error('image_check'));this.queue=[];this.current=null;this.busy=false;this.worker=null;}
 file(id){if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id');return path.join(this.dir,id+'.jpg');}
 archive(device,body,image){const e={kind:'pending',id:image.id,device,requestId:body.requestId,text:body.text,appearance:body.appearance,time:Date.now(),predictions:image.predictions,reason:'possible_explicit_image'};appendFileSync(this.log,JSON.stringify(e)+'\n');this.entries.set(e.id,e);return e;}
 approved(id){appendFileSync(this.log,JSON.stringify({kind:'approved',id,time:Date.now()})+'\n');this.entries.get(id).approved=true;}
 close(){this.worker?.terminate();}
}
