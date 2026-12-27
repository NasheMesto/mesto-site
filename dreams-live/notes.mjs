import { normalizeNoteAppearance } from './public/note-appearance.js';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, existsSync } from 'node:fs';
export const NOTE_LIMIT = 240, NOTE_RESET = 3600000;
export class NotesStore {
  constructor(file, { testMode = false, now = Date.now, startAt = 0, onStart = () => {} } = {}) {
    this.file = file; this.testMode = testMode; this.now = now;
    this.startAt = startAt;
    this.onStart = onStart;
    this.epoch = startAt && now() >= startAt ? startAt : 0;
    this.lastId = 0;
    this.timeline = [];
    this.retired = new Set();
    this.notes = []; this.devices = new Map(); this.requests = new Map();
    if (existsSync(file)) for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
      let note; try { note = JSON.parse(line); } catch { continue; }
      if (note.kind === 'move') {
        const original = this.notes.find(n => n.id === note.noteId);
        if (original && validPosition(note.position) && note.time >= this.epoch) {
          original.position = note.position;
          this.timeline.push({kind:'move', id:original.id, time:note.time, position:note.position});
        }
        continue;
      }
      if (!Number.isInteger(note.id) || typeof note.text !== 'string' || typeof note.device !== 'string') continue;
      this.lastId = Math.max(this.lastId, note.id);
      if (this.epoch && !(note.time >= this.epoch)) {
        this.retired.add(note.device + ':' + note.requestId);
        continue;
      }
      this.timeline.push(this.public(note));
      this.notes.push(note); this.devices.set(note.device, note); this.requests.set(note.device + ':' + note.requestId, note);
    }
  }
  // Only rotate the public view. Never truncate the journal or reuse an ID.
  advance(now = this.now()) {
    if (!this.startAt || this.epoch || now < this.startAt) return;
    this.epoch = this.startAt;
    for (const key of this.requests.keys()) this.retired.add(key);
    this.notes.length = this.timeline.length = 0;
    this.devices.clear();
    this.requests.clear();
    this.onStart(this.epoch);
  }
  public(note) { return { id: note.id, text: note.text, time: note.time, style: note.style, ...(note.appearance ? {appearance:note.appearance} : {}), ...(note.image?{image:note.image}:{}),...(note.position?{position:note.position}:{}) }; }
  ownedIds(device){return this.notes.filter(n=>n.device===device).map(n=>n.id);}
  move(device,body){
    const time = this.now(); this.advance(time);
    const note=this.notes.find(n=>n.id===body.id);if(!note)return {status:404,error:'not_found'};
    if(note.device!==device)return {status:403,error:'not_owner'};
    if(!validPosition(body.position))return {status:400,error:'position'};
    const position={x:body.position.x,y:body.position.y};
    appendFileSync(this.file,JSON.stringify({kind:'move',noteId:note.id,position,time})+'\n');note.position=position;
    this.timeline.push({kind:'move', id:note.id, position, time});
    return {status:200,id:note.id,position};
  }
  state(device, now = this.now()) {
    this.advance(now);
    const last = this.devices.get(device), streak = last && now - last.time < NOTE_RESET ? last.streak : 0;
    const retryAt = !this.testMode && streak ? last.time + Math.min(10, streak) * 60000 : 0;
    return { epoch:this.epoch, startAt:this.startAt, retryAt: Math.max(now, retryAt), nextMinutes: Math.min(10, streak + 1), serverTime: now };
  }
  page(before = Infinity, limit = 100) {
    this.advance();
    const end = Number.isFinite(before) ? this.notes.findIndex(note => note.id >= before) : -1;
    const until = end < 0 ? this.notes.length : end, start = Math.max(0, until - limit);
    return { notes: this.notes.slice(start, until).map(note => this.public(note)), hasMore: start > 0, total: this.notes.length };
  }
  submit(device, body, {force=false}={}) {
    if (typeof body.requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.requestId)) return { status: 400, error: 'request_id' };
    const now = this.now(); this.advance(now);
    const key = device + ':' + body.requestId, previous = this.requests.get(key);
    if (this.retired.has(key)) return {status:409, error:'before_start'};
    if (previous) return { status: 200, note: this.public(previous), state: this.state(device), duplicate: true };
    if (typeof body.text !== 'string') return { status: 400, error: 'text' };
    const text = body.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
    if ((!text && !body.image) || text.length > NOTE_LIMIT || text.split('\n').length > 8) return { status: 400, error: 'text', limit: NOTE_LIMIT };
    const appearance = body.appearance === undefined ? undefined : normalizeNoteAppearance(body.appearance);
    if (body.appearance !== undefined && !appearance) return { status:400, error:'appearance' };
    if(body.image!==undefined && (typeof body.image!=='string'||!/^[a-f0-9-]{36}$/.test(body.image)))return {status:400,error:'image'};
    const state = this.state(device, now);
    if (!force && state.retryAt > state.serverTime) return { status: 429, error: 'cooldown', state };
    const last = this.devices.get(device);
    const streak = last && now - last.time < NOTE_RESET ? last.streak + 1 : 1;
    const note = { id: this.lastId + 1, requestId: body.requestId, device, text, time: now, streak, ...(appearance ? {appearance} : {}), ...(body.image?{image:body.image}:{}), style: parseInt(randomUUID().slice(0, 8), 16) };
    appendFileSync(this.file, JSON.stringify(note) + '\n');
    this.lastId = note.id;
    this.timeline.push(this.public(note));
    this.notes.push(note); this.devices.set(device, note); this.requests.set(key, note);
    return { status: 201, note: this.public(note), state: this.state(device, now), duplicate: false };
  }
}

export function validPosition(value){return value&&typeof value==='object'&&!Array.isArray(value)&&['x','y'].every(k=>Number.isFinite(value[k])&&value[k]>=0&&value[k]<=1);}
