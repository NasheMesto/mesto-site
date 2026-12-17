export const NOTE_COLORS = [
  {id:'yellow',label:'Жёлтый',paper:'#efd36b'}, {id:'pink',label:'Розовый',paper:'#e99dae'},
  {id:'blue',label:'Голубой',paper:'#89c5d6'}, {id:'green',label:'Зелёный',paper:'#b6cd82'},
  {id:'peach',label:'Персиковый',paper:'#edb086'}, {id:'lilac',label:'Сиреневый',paper:'#b8abcf'},
  {id:'cream',label:'Кремовый',paper:'#e9dfb8'},
];
export const NOTE_TEXTURES = [{id:'plain',label:'Гладкая'},{id:'grid',label:'В клетку'},{id:'lined',label:'В линейку'},{id:'kraft',label:'Крафт'}];
export const NOTE_FONTS = [
  {id:'hand',label:'От руки',family:'"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'},
  {id:'sans',label:'Печатный',family:'Arial, Helvetica, sans-serif'},
  {id:'serif',label:'С засечками',family:'Georgia, "Times New Roman", serif'},
  {id:'type',label:'Машинопись',family:'"Courier New", Courier, monospace'},
];
export function normalizeNoteAppearance(value) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return null;
  if (!['auto',...NOTE_COLORS.map(c=>c.id)].includes(value.color) || !NOTE_TEXTURES.some(t=>t.id===value.texture) || !NOTE_FONTS.some(f=>f.id===value.font)) return null;
  return {color:value.color,texture:value.texture,font:value.font};
}
export function noteAppearance(note) {
  const value=normalizeNoteAppearance(note.appearance)||{color:'auto',texture:'plain',font:'hand'};
  const color=NOTE_COLORS.find(c=>c.id===value.color)||NOTE_COLORS[(Number(note.style)>>>0)%NOTE_COLORS.length];
  return {...value,paper:color.paper,family:NOTE_FONTS.find(f=>f.id===value.font).family};
}
