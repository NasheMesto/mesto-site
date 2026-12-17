import { NOTE_COLORS, NOTE_TEXTURES, NOTE_FONTS, normalizeNoteAppearance, noteAppearance } from './note-appearance.js';
import { notePlacement } from './notes-layout.js';
const $ = id => document.getElementById(id);
const seen = new Set(), cards = new Map(); let retryAt = 0, timeOffset = 0, sending = false, testMode = false, nextMinutes = 1, source, oldest = Infinity;
const draftKey = 'dreams-note-draft', requestKey = 'dreams-note-request';
let requestId = null;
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
  $('send').disabled = sending || left > 0 || !$('message').value.trim();
  $('counter').textContent = `${$('message').value.length} / 240`;
}
function positionCard(card, note) {
  const box = $('notes').getBoundingClientRect();
  const place = notePlacement(note, box.width, box.height);
  card.style.left = `${place.x}px`; card.style.top = `${place.y}px`;
  card.style.width = card.style.height = `${place.size}px`; card.style.zIndex = place.z;
  card.style.setProperty('--tilt', `${place.angle}deg`);
  card.style.setProperty('--tape-tilt', `${place.tapeAngle}deg`);
  applyAppearance(card,note);
}
function readNote(note) {
  applyAppearance($('read-note'),note);
  $('read-text').textContent = note.text;
  $('read-time').textContent = clock.format(note.time);
  $('read-note').showModal();
}
function addNote(note, animate = false) {
  if (seen.has(note.id)) return; seen.add(note.id); oldest = Math.min(oldest, note.id);
  const card = document.createElement('article'); card.className = 'note' + (note.text.length > 110 || note.text.split('\n').length > 4 ? ' long' : '') + (animate ? ' new' : ''); card.dataset.id = note.id;
  card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', 'Прочитать записку: ' + note.text.slice(0, 70));
  const text = document.createElement('p'); text.textContent = note.text;
  const time = document.createElement('time'); time.dateTime = new Date(note.time).toISOString(); time.textContent = clock.format(note.time); card.append(text, time);
  card.onclick = () => readNote(note);
  card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); readNote(note); } };
  cards.set(note.id, {card, note}); positionCard(card, note); $('notes').append(card); $('empty').hidden = true;
}
new ResizeObserver(() => { for (const {card,note} of cards.values()) positionCard(card,note); }).observe($('notes'));
$('read-close').onclick = () => $('read-note').close();
$('read-note').addEventListener('click', event => { if (event.target === $('read-note')) { const r=$('read-note').getBoundingClientRect(); if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) $('read-note').close(); } });

async function load(older = false) {
  $('older').disabled = true;
  try {
    const res = await fetch('/api/notes' + (older && Number.isFinite(oldest) ? `?before=${oldest}` : ''), {signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw new Error('load'); const data = await res.json();
    testMode = data.testMode; updateState(data.state); for (const note of data.notes) addNote(note);
    $('older').hidden = !data.hasMore || oldest === 1; $('empty').hidden = seen.size > 0; $('add').disabled = false;
    $('world-label').textContent = data.world === 'sandbox' ? 'Песочница · тестовые записки' : 'Общий сон · стена сообщений';
    $('connection').textContent = ''; if (!source) connect();
  } catch { $('connection').textContent = 'Не удалось загрузить записки. Пробуем ещё раз…'; if (!older) setTimeout(() => load(), 3000); }
  finally { $('older').disabled = false; }
}
function connect() {
  source = new EventSource('/api/notes/events?after=' + Math.max(0, ...seen));
  source.onmessage = event => { try { addNote(JSON.parse(event.data), true); } catch {} };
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
  sending = true; updateTimer(); $('send-status').textContent = 'Приклеиваем…';
  requestId ||= crypto.randomUUID(); try { sessionStorage.setItem(requestKey, requestId); } catch {}
  try {
    const res = await fetch('/api/notes', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,text:$('message').value,appearance}),signal:AbortSignal.timeout(15000)});
    const data = await res.json(); updateState(data.state);
    if (res.status === 429) { $('send-status').textContent = 'Немного подожди — записка сохранена в черновике.'; return; }
    if (!res.ok) { $('send-status').textContent = res.status === 400 ? 'Записка должна содержать от 1 до 240 знаков и не больше 8 строк.' : 'Пока не получилось отправить. Попробуй ещё раз.'; return; }
    addNote(data.note, true); $('message').value = ''; requestId = null;
    try { sessionStorage.removeItem(draftKey); sessionStorage.removeItem(requestKey); } catch {}
    $('send-status').textContent = ''; $('compose').close(); $('connection').textContent = 'Твоя записка уже на стене.'; window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  } catch { $('send-status').textContent = 'Связь прервалась. Нажми отправку ещё раз — записка не продублируется.'; }
  finally { sending = false; updateTimer(); }
};
window.addEventListener('pagehide', () => { source?.close(); source = null; });
window.addEventListener('pageshow', event => { if (event.persisted) load(); });
setInterval(updateTimer, 1000); updateTimer(); load();
