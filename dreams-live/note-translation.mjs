import { createHash } from 'node:crypto';
import {existsSync,readFileSync,appendFileSync} from 'node:fs';
export const sourceLanguage=text=>/[\u0e00-\u0e7f]/.test(text)?'th':/[А-Яа-яЁё]/.test(text)?'ru':'en';
export class NoteTranslations {
 constructor(file,{request=fetch}={}){this.file=file;this.request=request;this.cache=new Map();this.inflight=new Map();this.day='';this.used=0;if(existsSync(file))for(const line of readFileSync(file,'utf8').split('\n').filter(Boolean)){try{const x=JSON.parse(line);if(x.kind==='usage'&&x.day===new Date().toISOString().slice(0,10)){this.day=x.day;this.used+=x.chars;}if(x.key&&typeof x.text==='string')this.cache.set(x.key,x.text);}catch{}}}
 async translate(text,target,source=sourceLanguage(text)){
  if(!/^[a-z]{2,3}(?:-[a-zA-Z]{2})?$/.test(target)||!['en','ru','th'].includes(source))throw Error('language');
  if(source===target)return {text,source,target,original:true};
  const key=createHash('sha256').update(text+'|'+source+'|'+target).digest('hex');if(this.cache.has(key))return {text:this.cache.get(key),source,target,cached:true};
  if(this.inflight.has(key))return this.inflight.get(key);
  const task=this.perform(text,source,target,key);this.inflight.set(key,task);try{return await task;}finally{this.inflight.delete(key);}
 }
 async perform(text,source,target,key){
  const day=new Date().toISOString().slice(0,10);if(this.day!==day){this.day=day;this.used=0;}if(this.used+text.length>4900)throw Error('translation_limit');this.used+=text.length;appendFileSync(this.file,JSON.stringify({kind:'usage',day,chars:text.length})+'\n');
  const chunks=[];for(const paragraph of text.split('\n')){let chunk='';for(const c of paragraph){if(Buffer.byteLength(chunk+c)>450){chunks.push(chunk);chunk='';}chunk+=c;}chunks.push(chunk);}
  const output=[];for(const chunk of chunks){if(!chunk){output.push('');continue;}const url=new URL('https://api.mymemory.translated.net/get');url.search=new URLSearchParams({q:chunk,langpair:source+'|'+target}).toString();const res=await this.request(url,{signal:AbortSignal.timeout(15000)});if(!res.ok)throw Error('translation_unavailable');const d=await res.json();if(d.quotaFinished||d.responseStatus===429)throw Error('translation_limit');if(Number(d.responseStatus)!==200||typeof d.responseData?.translatedText!=='string')throw Error('translation_unavailable');output.push(d.responseData.translatedText);}
  const translated=output.join('\n');if(translated.length>4000)throw Error('translation_unavailable');this.cache.set(key,translated);appendFileSync(this.file,JSON.stringify({key,text:translated})+'\n');return {text:translated,source,target,provider:'MyMemory'};
 }
}
