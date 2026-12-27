import { t, getLanguage, systemLanguage } from './i18n.js';
import { NOTE_COLORS, NOTE_TEXTURES, NOTE_FONTS, normalizeNoteAppearance, noteAppearance } from './note-appearance.js';
import { BOARD_WIDTH,NOTES_HEIGHT,NOTES_TOP,createNotesBoard,positionPixels } from './notes-board.js';
import { notePlacement } from './notes-layout.js';
const $ = id => document.getElementById(id);
const replay = location.pathname === '/notes/replay';
document.body.classList.toggle('notes-replay', replay);
let epoch = 0, openingTimer;
function clearBoard() {
  $('read-note').close(); activeNote = null; readVersion++;
  $('notes').replaceChildren(); cards.clear(); seen.clear(); positions.clear(); ownedIds.clear();
  oldest = Infinity; $('older').hidden = true; $('empty').hidden = replay;
}
function changeEpoch(next) {
  if (!(next > epoch)) return;
  epoch = next; clearTimeout(openingTimer); clearBoard();
  retryAt = 0; nextMinutes = 1; updateTimer();
}
const seen = new Set(), cards = new Map(), ownedIds=new Set(), positions=new Map(), pendingMoves=new Map(); let retryAt = 0, timeOffset = 0, sending = false, testMode = false, nextMinutes = 1, source, oldest = Infinity;
const draftKey = 'dreams-note-draft', requestKey = 'dreams-note-request';
let requestId = null, imageData=null, activeNote=null, readVersion=0;
try { $('message').value = sessionStorage.getItem(draftKey) || ''; requestId = sessionStorage.getItem(requestKey); } catch {}
const appearanceKey = 'dreams-note-appearance';
let appearance = {color:NOTE_COLORS[Math.floor(Math.random()*NOTE_COLORS.length)].id,texture:'plain',font:'hand'};
try { appearance=normalizeNoteAppearance(JSON.parse(sessionStorage.getItem(appearanceKey)))||appearance; } catch {}
function applyAppearance(element, note) {
  const look=noteAppearance(note);
  element.dataset.tone=look.color==='black'?'dark':'light';
  element.dataset.texture=look.texture; element.dataset.font=look.font;
  element.style.setProperty('--paper',look.paper); element.style.setProperty('--note-font',look.family);
}
function previewAppearance() { for(const sample of document.querySelectorAll('.material-sample')) {sample.style.setProperty('--paper',noteAppearance({appearance}).paper);sample.dataset.tone=appearance.color==='black'?'dark':'light';}; applyAppearance($('paper-preview'),{appearance}); }
function rememberAppearance() {
  if(sending) return;
  requestId=null;
  try {sessionStorage.setItem(appearanceKey,JSON.stringify(appearance));sessionStorage.removeItem(requestKey);} catch {}
  previewAppearance();
}
for(const color of NOTE_COLORS) {
  const label=document.createElement('label'), input=document.createElement('input');
  input.type='radio';input.name='paper-color';input.value=color.id;input.setAttribute('aria-label',color.label);input.checked=appearance.color===color.id;input.style.setProperty('--swatch',color.paper);
  input.onchange=()=>{appearance.color=color.id;rememberAppearance();};label.append(input);label.title=color.label;$('paper-colors').append(label);
}
for(const [id,options,key] of [['paper-texture',NOTE_TEXTURES,'texture'],['paper-font',NOTE_FONTS,'font']]) {
  for(const item of options) {const option=document.createElement('option');option.value=item.id;option.textContent=item.label;$(id).append(option);}
  $(id).value=appearance[key];$(id).onchange=()=>{appearance[key]=$(id).value;rememberAppearance();};
}
for(const texture of NOTE_TEXTURES) {
  const label=document.createElement('label'),input=document.createElement('input'),sample=document.createElement('span'),caption=document.createElement('span');
  input.type='radio';input.name='paper-material';input.value=texture.id;input.checked=appearance.texture===texture.id;input.setAttribute('aria-label',texture.label);
  sample.className='material-sample';sample.dataset.texture=texture.id;sample.setAttribute('aria-hidden','true');caption.textContent=texture.label;
  input.onchange=()=>{appearance.texture=texture.id;$('paper-texture').value=texture.id;rememberAppearance();};
  label.append(input,sample,caption);$('paper-materials').append(label);
}
try {sessionStorage.setItem(appearanceKey,JSON.stringify(appearance));} catch {}
previewAppearance();
const currentTime = () => Date.now() + timeOffset;
const clock = new Intl.DateTimeFormat('ru-RU', {timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'});
function updateState(state) { if (!state) return; retryAt = state.retryAt; nextMinutes = state.nextMinutes; timeOffset = state.serverTime - Date.now(); updateTimer(); }
function updateTimer() {
  const left = Math.max(0, Math.ceil((retryAt - currentTime()) / 1000)), time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('dock-status').textContent = left ? `Следующая через ${time}` : '';
  $('cooldown').textContent = left ? `Новую записку можно будет приклеить через ${time}. Пока можно написать её здесь.` : testMode ? 'Песочница: ожидание между записками отключено.' : `После отправки — пауза ${nextMinutes} мин. До 240 знаков и 8 строк.`;
  $('message').readOnly = sending;
  for(const control of document.querySelectorAll('.paper-options input,.paper-options select')) control.disabled=sending;
  $('send').disabled = sending || left > 0 || (!$('message').value.trim()&&!imageData);
  $('note-image').disabled=sending;$('remove-image').disabled=sending;
  $('counter').textContent = `${$('message').value.length} / 240`;
}
function positionCard(card, note) {
  const place = notePlacement(note, BOARD_WIDTH, NOTES_HEIGHT);
  const saved=positions.get(note.id)||note.position;if(saved)Object.assign(place,positionPixels(saved,place.size));
  card.classList.toggle('mine',ownedIds.has(note.id));let badge=card.querySelector('.note-owner');if(ownedIds.has(note.id)){if(!badge){badge=document.createElement('span');badge.className='note-owner';card.append(badge);}badge.textContent=t('Твоя');}else badge?.remove();card.title=ownedIds.has(note.id)?t('Твоя записка — перетащи, чтобы передвинуть'):t('Нажми, чтобы прочитать');
  card.style.left = `${place.x}px`; card.style.top = `${place.y}px`;
  card.style.width = card.style.height = `${place.size}px`; card.style.zIndex = place.z;
  card.style.setProperty('--tilt', `${place.angle}deg`);
  card.style.setProperty('--tape-tilt', `${place.tapeAngle}deg`);
  applyAppearance(card,note);
}
function readNote(note) {
  activeNote=note;readVersion++;$('read-translation').hidden=true;$('read-translation').textContent='';$('translation-status').textContent='';$('translate-note').disabled=!note.text;
  $('read-image').hidden=!note.image;if(note.image)$('read-image').src='/api/notes/image/'+note.image;else $('read-image').removeAttribute('src');
  applyAppearance($('read-note'),note);
  $('read-text').textContent = note.text;
  $('read-time').textContent = clock.format(note.time);
  $('read-note').showModal();
}
function addNote(note, animate = false) {
  if (note.time < epoch || seen.has(note.id)) return; seen.add(note.id); oldest = Math.min(oldest, note.id);
  const card = document.createElement('article'); card.className = 'note' + (note.text.length > 110 || note.text.split('\n').length > 4 ? ' long' : '') + (animate ? ' new' : ''); card.dataset.id = note.id;
  card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', 'Прочитать записку: ' + note.text.slice(0, 70));
  const text = document.createElement('p'); text.textContent = note.text;
  const time = document.createElement('time'); time.dateTime = new Date(note.time).toISOString(); time.textContent = clock.format(note.time); if(note.image){const image=document.createElement('img');image.src='/api/notes/image/'+note.image;image.alt='';image.loading='lazy';card.classList.add('with-image');card.append(image);}card.append(text, time);
  card.onclick = event => {if(event.detail===0)readNote(note);};
  card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); readNote(note); } };
  cards.set(note.id, {card, note}); positionCard(card, note); $('notes').append(card); $('empty').hidden = true;
}
const board=createNotesBoard({viewport:$('board-viewport'),world:$('board-world'),isOwned:id=>ownedIds.has(id),onOpen:id=>{const entry=cards.get(id);if(entry)readNote(entry.note);},onDrop:moveNote});
if(matchMedia('(pointer:fine)').matches)$('board-help').textContent='Свои записки можно двигать. Фон — перемещение доски, колёсико — зум.';
async function moveNote(id,position){
 const entry=cards.get(id);if(!entry)return;
 let pending=pendingMoves.get(id);if(pending){pending.next=position;return;}
 pending={next:position};pendingMoves.set(id,pending);entry.card.classList.add('saving-position');
 try{
  while(pending.next){const next=pending.next;pending.next=null;
   try{const response=await fetch('/api/notes/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,position:next}),signal:AbortSignal.timeout(12000)}),data=await response.json();if(!response.ok)throw Error(data.error);positions.set(id,data.position);entry.note.position=data.position;$('connection').textContent='Положение записки сохранено.';}
   catch{$('connection').textContent='Не удалось передвинуть записку. Попробуй ещё раз.';}
  }
 }finally{pendingMoves.delete(id);entry.card.classList.remove('saving-position');if(board.gestureId()!==id)positionCard(entry.card,entry.note);}
}
function applyPosition(change){
 if(!change||!Number.isInteger(change.id)||!change.position||!['x','y'].every(key=>Number.isFinite(change.position[key])&&change.position[key]>=0&&change.position[key]<=1))return;
 positions.set(change.id,change.position);const entry=cards.get(change.id);if(entry){entry.note.position=change.position;if(board.gestureId()!==change.id&&!pendingMoves.has(change.id))positionCard(entry.card,entry.note);}
}

$('read-close').onclick = () => $('read-note').close();
$('read-note').addEventListener('click', event => { if (event.target === $('read-note')) { const r=$('read-note').getBoundingClientRect(); if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) $('read-note').close(); } });

async function load(older = false) {
  $('older').disabled = true;
  try {
    const res = await fetch('/api/notes' + (older && Number.isFinite(oldest) ? `?before=${oldest}` : ''), {signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw new Error('load'); const data = await res.json();
    if (data.state.epoch < epoch) return;
    changeEpoch(data.state.epoch);
    if (data.state.startAt && !epoch) {
      clearTimeout(openingTimer);
      openingTimer = setTimeout(() => load(), Math.max(50, data.state.startAt - data.state.serverTime + 50));
    }
    ownedIds.clear();for(const id of data.ownedIds||[])ownedIds.add(id);for(const entry of cards.values())positionCard(entry.card,entry.note);
    testMode = data.testMode; updateState(data.state); for (const note of data.notes) addNote(note);
    $('older').hidden = !data.hasMore || oldest === 1; $('empty').hidden = seen.size > 0; $('add').disabled = false;
    $('world-label').textContent = data.world === 'sandbox' ? 'Песочница · тестовые записки' : 'Общий сон · стена сообщений';
    $('connection').textContent = ''; if (!source) connect();
  } catch { $('connection').textContent = 'Не удалось загрузить записки. Пробуем ещё раз…'; if (!older) setTimeout(() => load(), 3000); }
  finally { $('older').disabled = false; }
}
function connect() {
  source = new EventSource('/api/notes/events?after=' + Math.max(0, ...seen));
  source.addEventListener('epoch', event => {
    const next = Number(event.data);
    if (next > epoch) { changeEpoch(next); load(); }
  });
  source.onmessage = event => { try { addNote(JSON.parse(event.data), true); } catch {} };
  source.addEventListener('move',event=>{try{applyPosition(JSON.parse(event.data));}catch{}});
  source.addEventListener('layout',event=>{try{for(const change of JSON.parse(event.data))applyPosition(change);}catch{}});
  source.onopen = () => { $('connection').textContent = ''; };
  source.onerror = () => { $('connection').textContent = 'Восстанавливаем связь со стеной…'; };
}
$('add').onclick = () => { $('compose').showModal(); updateTimer(); $('message').focus(); load(); };
$('close').onclick = () => $('compose').close();
$('compose').addEventListener('click', event => { if (event.target === $('compose')) { const r = $('compose').getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $('compose').close(); } });
$('older').onclick = () => load(true);
$('message').oninput = () => { requestId = null; try { sessionStorage.setItem(draftKey, $('message').value); sessionStorage.removeItem(requestKey); } catch {} $('send-status').textContent = ''; updateTimer(); };
$('note-form').onsubmit = async event => {
  event.preventDefault(); if ($('send').disabled) return;
  if ($('message').value.trim().split('\n').length > 8) { $('send-status').textContent = 'Оставь не больше 8 строк, чтобы записка поместилась на листике.'; return; }
  sending = true; updateTimer(); $('send-status').textContent = imageData?'Проверяем картинку…':'Приклеиваем…';
  requestId ||= crypto.randomUUID(); try { sessionStorage.setItem(requestKey, requestId); } catch {}
  try {
    const res = await fetch('/api/notes', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,text:$('message').value,appearance,...(imageData?{image:imageData}:{})}),signal:AbortSignal.timeout(60000)});
    const data = await res.json();
    if (data.state?.epoch > epoch) changeEpoch(data.state.epoch);
    if (data.error === 'before_start' || data.state?.epoch < epoch) {
      requestId = null;
      try { sessionStorage.removeItem(requestKey); } catch {}
      $('send-status').textContent = 'Стена обновилась. Отправь записку ещё раз.';
      return;
    }
    updateState(data.state);
    if (res.status === 429) { $('send-status').textContent = 'Немного подожди — записка сохранена в черновике.'; return; }
    if(data.queued){$('message').value='';clearImage();requestId=null;try{sessionStorage.removeItem(draftKey);sessionStorage.removeItem(requestKey);}catch{}$('compose').close();$('connection').textContent='Картинка отправлена на проверку организатору.';return;}
    if (!res.ok) { $('send-status').textContent = data.error?.startsWith('image_')||data.error==='format'?'Не удалось проверить картинку. Попробуй позже.':res.status === 400 ? 'Записка должна содержать от 1 до 240 знаков и не больше 8 строк.' : 'Пока не получилось отправить. Попробуй ещё раз.'; return; }
    ownedIds.add(data.note.id);addNote(data.note, true);const own=cards.get(data.note.id);positionCard(own.card,own.note);board.focus(parseFloat(own.card.style.left)+own.card.offsetWidth/2,NOTES_TOP+parseFloat(own.card.style.top)+own.card.offsetHeight/2); $('message').value = ''; clearImage(); requestId = null;
    try { sessionStorage.removeItem(draftKey); sessionStorage.removeItem(requestKey); } catch {}
    $('send-status').textContent = ''; $('compose').close(); $('connection').textContent = 'Твоя записка уже на стене.'; window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  } catch { $('send-status').textContent = 'Связь прервалась. Нажми отправку ещё раз — записка не продублируется.'; }
  finally { sending = false; updateTimer(); }
};
function clearImage(){imageData=null;$('note-image').value='';$('image-preview').hidden=true;$('image-preview').removeAttribute('src');$('remove-image').hidden=true;$('image-status').textContent='';}
$('remove-image').onclick=()=>{if(sending)return;clearImage();requestId=null;try{sessionStorage.removeItem(requestKey);}catch{}updateTimer();};
async function chooseImage(file){
 if(sending||!file)return;
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)){$('image-status').textContent='Выбери JPEG, PNG или WebP.';return;}
 if(file.size>5*1024*1024){$('image-status').textContent='Картинка слишком большая. До 5 МБ.';return;}
 try{
  const bitmap=await createImageBitmap(file);if(bitmap.width*bitmap.height>20000000){bitmap.close();throw Error('size');}
  const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  imageData=canvas.toDataURL('image/jpeg',.82);if(imageData.length>1600000)throw Error('size');
  $('image-preview').src=imageData;$('image-preview').hidden=false;$('remove-image').hidden=false;$('image-status').textContent='';requestId=null;try{sessionStorage.removeItem(requestKey);}catch{}updateTimer();
 }catch{$('image-status').textContent='Выбери JPEG, PNG или WebP.';}
}
$('note-image').onchange=()=>chooseImage($('note-image').files[0]);
$('message').addEventListener('paste',event=>{const file=[...(event.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(file){event.preventDefault();chooseImage(file);}});
const systemTarget=systemLanguage();
for(const lang of [...new Set(['en','ru','th',systemTarget])]){const option=document.createElement('option');option.value=lang;option.textContent=({en:'English',ru:'Русский',th:'ภาษาไทย'})[lang]||lang.toUpperCase();$('translate-target').append(option);}
$('translate-target').value=systemTarget;
$('translate-note').onclick=async()=>{
 const note=activeNote,target=$('translate-target').value,version=readVersion;if(!note?.text)return;$('translate-note').disabled=true;$('translation-status').textContent=t('Переводим…');
 try{const res=await fetch('/api/notes/translate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:note.id,target}),signal:AbortSignal.timeout(40000)}),data=await res.json();if(version!==readVersion)return;if(!res.ok)throw Error(data.error);$('read-translation').textContent=data.text;$('read-translation').lang=target;$('read-translation').hidden=false;$('translation-status').textContent=t(data.original?'Записка уже на этом языке.':'Перевод · MyMemory');}
 catch(error){if(version===readVersion)$('translation-status').textContent=t(error.message==='translation_limit'?'Дневной лимит бесплатного перевода закончился. Оригинал остаётся доступен.':'Не удалось перевести. Попробуй позже.');}
 finally{if(version===readVersion)$('translate-note').disabled=false;}
};
window.addEventListener('dreams-language',()=>{for(const entry of cards.values())positionCard(entry.card,entry.note);});
window.addEventListener('pagehide', () => { source?.close(); source = null; });
if (replay) {
  const { startReplay } = await import('./notes-replay.js');
  startReplay({board, clearBoard, addNote, applyPosition});
} else {
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !epoch) load(); });
  setInterval(updateTimer, 1000); updateTimer(); load();
}
