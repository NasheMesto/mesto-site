export const BOARD_WIDTH=1800,NOTES_HEIGHT=1100,NOTES_TOP=440,BOARD_HEIGHT=NOTES_HEIGHT+NOTES_TOP,EDGE=28;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function fitScale(width,height){return Math.min(1,width/BOARD_WIDTH,height/BOARD_HEIGHT);}
export function clampCamera(camera,width,height){
 const scale=clamp(camera.scale,fitScale(width,height),3);
 const axis=(value,screen,world)=>screen>=world*scale?(screen-world*scale)/2:clamp(value,screen-world*scale,0);
 return {scale,x:axis(camera.x,width,BOARD_WIDTH),y:axis(camera.y,height,BOARD_HEIGHT)};
}
export function boardPoint(camera,x,y){return {x:(x-camera.x)/camera.scale,y:(y-camera.y)/camera.scale};}
export function zoomCamera(camera,factor,x,y,width,height){const point=boardPoint(camera,x,y),scale=clamp(camera.scale*factor,fitScale(width,height),3);return clampCamera({scale,x:x-point.x*scale,y:y-point.y*scale},width,height);}
export function positionPixels(position,size){return {x:EDGE+clamp(position.x,0,1)*(BOARD_WIDTH-size-EDGE*2),y:EDGE+clamp(position.y,0,1)*(NOTES_HEIGHT-size-EDGE*2)};}
export function relativePosition(x,y,size){return {x:clamp((x-EDGE)/(BOARD_WIDTH-size-EDGE*2),0,1),y:clamp((y-EDGE)/(NOTES_HEIGHT-size-EDGE*2),0,1)};}
export function createNotesBoard({viewport,world,onOpen,onDrop,isOwned}){
 let width=1,height=1,camera={scale:1,x:0,y:0},initialised=false,hand=false,space=false,gesture=null,pinch=null,frame=0;
 const pointers=new Map();
 function dimensions(){const box=viewport.getBoundingClientRect();width=box.width;height=box.height;return box;}
 function paint(){if(frame)return;frame=requestAnimationFrame(()=>{frame=0;world.style.transform=`translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`;document.getElementById('board-scale').textContent=Math.round(camera.scale*100)+'%';document.getElementById('board-minus').disabled=camera.scale<=fitScale(width,height)+.001;document.getElementById('board-plus').disabled=camera.scale>=3;});}
 function cameraTo(value){camera=clampCamera(value,width,height);paint();}
 function fit(){dimensions();cameraTo({scale:fitScale(width,height),x:0,y:0});}
 function focus(x,y){dimensions();cameraTo({...camera,x:width/2-x*camera.scale,y:height/2-y*camera.scale});}
 function home(){endGesture();pointers.clear();pinch=null;dimensions();const scale=width<600?.9:Math.max(.8,fitScale(width,height));cameraTo({scale,x:width/2-BOARD_WIDTH/2*scale,y:0});}
 function start(){if(initialised)return;initialised=true;home();}
 function point(event){const box=viewport.getBoundingClientRect();return {x:event.clientX-box.left,y:event.clientY-box.top};}
 function endGesture(commit=true){if(!gesture)return;const current=gesture;gesture=null;current.card?.classList.remove('dragging');viewport.classList.remove('panning');if(current.kind==='note'&&current.moved){if(commit)onDrop(Number(current.card.dataset.id),relativePosition(parseFloat(current.card.style.left),parseFloat(current.card.style.top),current.card.offsetWidth));} }
 function startPinch(){const [a,b]=[...pointers.values()];pinch={distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),camera:{...camera},center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};}
 viewport.addEventListener('pointerdown',event=>{
  if(event.target.closest('button,a,input,select,textarea,label'))return;
  if(![0,1].includes(event.button)&&event.pointerType==='mouse')return;
  event.preventDefault();dimensions();const p=point(event);pointers.set(event.pointerId,p);viewport.setPointerCapture(event.pointerId);
  if(pointers.size>=2){endGesture();startPinch();return;}
  const card=event.target.closest('.note'),mine=card&&isOwned(Number(card.dataset.id));
  if(card)card.focus({preventScroll:true});
  if(card&&mine&&!hand&&!space&&event.button!==1)gesture={kind:'note',card,canOpen:true,start:p,startLeft:parseFloat(card.style.left),startTop:parseFloat(card.style.top),moved:false};
  else gesture={kind:'pan',card,canOpen:event.button===0,start:p,camera:{...camera},moved:false};
 });
 viewport.addEventListener('pointermove',event=>{
  if(!pointers.has(event.pointerId))return;const p=point(event);pointers.set(event.pointerId,p);
  if(pinch&&pointers.size>=2){const [a,b]=[...pointers.values()],center={x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),anchor=boardPoint(pinch.camera,pinch.center.x,pinch.center.y),scale=clamp(pinch.camera.scale*distance/pinch.distance,fitScale(width,height),3);cameraTo({scale,x:center.x-anchor.x*scale,y:center.y-anchor.y*scale});return;}
  if(!gesture)return;const dx=p.x-gesture.start.x,dy=p.y-gesture.start.y;
  if(!gesture.moved&&Math.hypot(dx,dy)<7)return;gesture.moved=true;
  if(gesture.kind==='pan'){viewport.classList.add('panning');cameraTo({...gesture.camera,x:gesture.camera.x+dx,y:gesture.camera.y+dy});}
  else{const card=gesture.card,position=relativePosition(gesture.startLeft+dx/camera.scale,gesture.startTop+dy/camera.scale,card.offsetWidth),pixels=positionPixels(position,card.offsetWidth);card.classList.add('dragging');card.style.left=pixels.x+'px';card.style.top=pixels.y+'px';}
 });
 function release(event,cancelled=false){
  if(!pointers.has(event.pointerId))return;
  pointers.delete(event.pointerId);try{viewport.releasePointerCapture(event.pointerId);}catch{}
  if(pinch){if(pointers.size<2)pinch=null;gesture=null;return;}
  const current=gesture;endGesture();if(!cancelled&&current?.card&&current.canOpen&&!current.moved&&!hand&&!space)onOpen(Number(current.card.dataset.id));
 }
 viewport.addEventListener('pointerup',event=>release(event));viewport.addEventListener('pointercancel',event=>release(event,true));
 viewport.addEventListener('wheel',event=>{if(event.target.closest('input,select,textarea'))return;event.preventDefault();dimensions();const p=point(event);cameraTo(zoomCamera(camera,Math.exp(-event.deltaY*(event.deltaMode===1?.025:.0015)),p.x,p.y,width,height));},{passive:false});
 viewport.addEventListener('dragstart',event=>event.preventDefault());viewport.addEventListener('contextmenu',event=>event.preventDefault());
 window.addEventListener('keydown',event=>{if(event.defaultPrevented)return;if(event.code==='Space'&&!event.target.closest('input,textarea,select,button,dialog')){event.preventDefault();space=true;viewport.classList.add('hand');}});
 window.addEventListener('keyup',event=>{if(event.code==='Space'){space=false;viewport.classList.toggle('hand',hand);}});
 window.addEventListener('blur',()=>{space=false;endGesture();pointers.clear();pinch=null;viewport.classList.toggle('hand',hand);});
 document.getElementById('board-minus').onclick=()=>cameraTo(zoomCamera(camera,1/1.25,width/2,height/2,width,height));
 document.getElementById('board-plus').onclick=()=>cameraTo(zoomCamera(camera,1.25,width/2,height/2,width,height));
 document.getElementById('board-fit').onclick=fit;
 document.getElementById('board-home').onclick=home;
 document.getElementById('board-hand').onclick=()=>{hand=!hand;document.getElementById('board-hand').setAttribute('aria-pressed',String(hand));viewport.classList.toggle('hand',hand||space);};
 new ResizeObserver(()=>{const old=boardPoint(camera,width/2,height/2);dimensions();if(initialised)cameraTo({...camera,x:width/2-old.x*camera.scale,y:height/2-old.y*camera.scale});}).observe(viewport);
 start();return {focus,fit,gestureId:()=>gesture?.kind==='note'?Number(gesture.card.dataset.id):null};
}
