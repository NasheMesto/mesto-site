import { translations } from './translations.js';
export const languages=['en','ru','th'];
let language='en';
try { const saved=localStorage.getItem('dreams-language'); if(languages.includes(saved)) language=saved; } catch {}
export const getLanguage=()=>language;
const patterns=Object.entries(translations).filter(([key])=>key.includes('{0}')).map(([key,value])=>({pattern:new RegExp('^'+key.split('{0}').map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('(.+?)')+'$'),value}));
const auraWords={
 'Космическая пыльца':['Cosmic dust','ละอองจักรวาล'],'Морозная свежесть':['Frost','น้ำค้างแข็ง'],'Цветение':['Bloom','ดอกไม้บาน'],'Призма':['Prism','ปริซึม'],'Облака':['Clouds','เมฆ'],'Пузыри':['Bubbles','ฟองสบู่'],'Огонь':['Fire','ไฟ'],'Молния':['Lightning','สายฟ้า'],'Радужные завитки':['Rainbow swirls','เกลียวสายรุ้ง'],
 'космическая пыльца':['cosmic dust','ละอองจักรวาล'],'морозная свежесть':['frost','น้ำค้างแข็ง'],'цветение':['bloom','ดอกไม้บาน'],'облака':['clouds','เมฆ'],'лунный нектар':['moon nectar','น้ำหวานจันทรา'],'жидкий сон':['liquid dream','ความฝันเหลว'],'невесомость':['weightlessness','ไร้น้ำหนัก'],'пламя':['flame','เปลวไฟ'],'огонёк':['little flame','เปลวไฟเล็ก'],'молния':['lightning','สายฟ้า'],'разряд':['spark','ประกายไฟ'],'радужные завитки':['rainbow swirls','เกลียวสายรุ้ง'],'неоновая радуга':['neon rainbow','สายรุ้งนีออน'],
 'Лавандовая':['Lavender','ลาเวนเดอร์'],'Мятная':['Mint','มิ้นต์'],'Персиковое':['Peach','พีช'],'Голубая':['Sky blue','ฟ้า'],'Розовая':['Pink','ชมพู'],'Сиреневое':['Lilac','ไลแลค'],'Лавандовые':['Lavender','ลาเวนเดอร์'],'Персиковая':['Peach','พีช'],'Бирюзовый':['Turquoise','เทอร์ควอยซ์'],'Сиреневый':['Lilac','ไลแลค'],'Персиковое':['Peach','พีช'],'Розовый':['Pink','ชมพู'],'Лиловый':['Lilac','ไลแลค'],'Мятные':['Mint','มิ้นต์'],
 'лаванда':['Lavender','ลาเวนเดอร์'],'мята':['Mint','มิ้นต์'],'персик':['Peach','พีช'],'небо':['Sky','ฟ้า'],'роза':['Rose','กุหลาบ'],'сирень':['Lilac','ไลแลค'],'перламутр':['Pearl','มุก'],'лимон':['Lemon','มะนาว'],'свет':['Light','แสง'],
 'красный':['red','แดง'],'оранжевый':['orange','ส้ม'],'жёлтый':['yellow','เหลือง'],'лаймовый':['lime','เขียวมะนาว'],'зелёный':['green','เขียว'],'бирюзовый':['turquoise','เทอร์ควอยซ์'],'голубой':['sky blue','ฟ้า'],'синий':['blue','น้ำเงิน'],'фиолетовый':['violet','ม่วง'],'розовый':['pink','ชมพู']
};
export function t(source,lang=language) {
 if(lang==='ru'||typeof source!=='string') return source;
 const slot=lang==='th'?1:0, key=source.trim(), exact=translations[key];
 if(exact) return source.replace(key,exact[slot]);
 for(const {pattern,value} of patterns){const match=key.match(pattern);if(match)return value[slot].replace('{0}',match[1]);}
 if(source.startsWith('Прочитать записку: '))return (lang==='th'?'อ่านโน้ต: ':'Read note: ')+source.slice(19);
 if(key.includes('сохранена часть')) return source.replace('Идёт запись','Recording').replace('сохранена часть',lang==='th'?'บันทึกส่วนที่':'saved part').replace('в выбранную папку',lang==='th'?'ในโฟลเดอร์ที่เลือก':'in the selected folder').replace('скачай по ссылкам ниже',lang==='th'?'ดาวน์โหลดจากลิงก์ด้านล่าง':'download using the links below');
 if(Object.keys(auraWords).some(word=>key.includes(word))) {
  let result=source;for(const [word,values] of Object.entries(auraWords).sort((a,b)=>b[0].length-a[0].length))result=result.replaceAll(word,values[slot]);return result;
 }
 return source;
}
export function systemLanguage(value=typeof navigator==='undefined'?'en':navigator.language){const code=value?.split('-')[0];return /^[a-z]{2,3}$/.test(code)?code:'en';}
const original=new WeakMap();
const skip=el=>el?.closest('[data-no-translate],.note p,#read-text,#read-image,textarea,.language-switch');
function text(node){if(skip(node.parentElement)||!node.nodeValue?.trim())return;const old=original.get(node),source=old&&node.nodeValue===old.output?old.source:node.nodeValue,output=t(source);original.set(node,{source,output});if(node.nodeValue!==output)node.nodeValue=output;}
function walk(root){
 if(root.nodeType===3){text(root);return;}if(root.nodeType!==1&&root.nodeType!==9)return;
 if(root.nodeType===1&&!skip(root))for(const attr of ['aria-label','placeholder','title']){if(!root.hasAttribute(attr))continue;let values=original.get(root)||{};const current=root.getAttribute(attr),old=values[attr],source=old&&current===old.output?old.source:current,output=t(source);values[attr]={source,output};original.set(root,values);if(current!==output)root.setAttribute(attr,output);}
 for(const child of root.childNodes)walk(child);
}
let observer;
function refresh(){observer?.disconnect();document.documentElement.lang=language;walk(document.documentElement);for(const b of document.querySelectorAll('.language-switch button'))b.setAttribute('aria-pressed',String(b.dataset.language===language));observer?.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','placeholder','title']});}
export function setLanguage(value){if(!languages.includes(value))return;language=value;try{localStorage.setItem('dreams-language',value);}catch{}if(typeof document!=='undefined'){refresh();window.dispatchEvent(new Event('dreams-language'));}}
if(typeof document!=='undefined'){
 const nav=document.createElement('div');nav.className='language-switch';nav.setAttribute('role','group');nav.setAttribute('aria-label','Language / Язык / ภาษา');
 const flags={en:'<rect width="36" height="24" fill="#23366f"/><path d="M0 0 36 24M36 0 0 24" stroke="white" stroke-width="6"/><path d="M0 0 36 24M36 0 0 24" stroke="#cf3148" stroke-width="2"/><path d="M18 0v24M0 12h36" stroke="white" stroke-width="9"/><path d="M18 0v24M0 12h36" stroke="#cf3148" stroke-width="5"/>',ru:'<path fill="white" d="M0 0h36v8H0z"/><path fill="#2853a4" d="M0 8h36v8H0z"/><path fill="#d9434a" d="M0 16h36v8H0z"/>',th:'<path fill="#be3347" d="M0 0h36v24H0z"/><path fill="white" d="M0 4h36v16H0z"/><path fill="#27366b" d="M0 8h36v8H0z"/>'};
 for(const [lang,label] of [['en','English'],['ru','Русский'],['th','ภาษาไทย']]){const b=document.createElement('button');b.type='button';b.dataset.language=lang;b.setAttribute('aria-label',label);b.title=label;b.innerHTML='<svg viewBox="0 0 36 24" aria-hidden="true">'+flags[lang]+'</svg><span>'+lang.toUpperCase()+'</span>';b.onclick=()=>setLanguage(lang);nav.append(b);}
 document.querySelector('header').append(nav);
 observer=new MutationObserver(records=>{observer.disconnect();for(const r of records){if(r.type==='childList')for(const n of r.addedNodes)walk(n);else walk(r.target);}observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','placeholder','title']});});refresh();
}
