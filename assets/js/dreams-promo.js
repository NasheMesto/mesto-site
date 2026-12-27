/* Shared public event announcement. It expires at the event's actual end. */
(() => {
 'use strict';
 const endsAt=Date.parse('2026-12-28T02:00:00+07:00');
 if(Date.now() >= endsAt || location.pathname.endsWith('/dreams-2026-12-27.html'))return;
 const content=document.querySelector('#main,main');
 if(!content||document.getElementById('mesto-dreams-promo'))return;
 const lang=new URLSearchParams(location.search).get('lang')||document.documentElement.lang;
 const copy={en:['Christmas & New Year Art Festival','Exhibition · Music · Immersive experiences','Discover Dreams'],ru:['Рождественский и новогодний фестиваль искусства','Выставка · Музыка · Инсталляции','О фестивале'],th:['เทศกาลศิลปะฉลองคริสต์มาสและปีใหม่','นิทรรศการ · ดนตรี · ศิลปะจัดวาง','รู้จัก Dreams']}[lang]||['Christmas & New Year Art Festival','Exhibition · Music · Immersive experiences','Discover Dreams'];
 const link=document.createElement('a');link.id='mesto-dreams-promo';
 link.href='/events/dreams-2026-12-27.html'+(['ru','th'].includes(lang)?'?lang='+lang:'');
 const date=document.createElement('span');date.className='dreams-promo-date';date.innerHTML='27<span>DEC</span>';
 const image=document.createElement('img');image.src='/assets/dreams/dreams-logo-v3.webp';image.alt='MESTO Dreams';image.width=1987;image.height=800;image.decoding='async';
 const text=document.createElement('span');text.className='dreams-promo-copy';
 const title=document.createElement('strong');title.textContent=copy[0];const detail=document.createElement('span');detail.textContent=copy[1];const meta=document.createElement('span');const cutoff=Date.parse('2026-12-27T00:00:00+07:00');
 const updatePromo=()=>{
  const [early,door]=({
   ru:['Онлайн 500 ฿ по 26 дек','27 дек до 18:00 бесплатно, потом 800 ฿ на входе'],
   th:['ออนไลน์ 500 บาท ถึง 26 ธ.ค.','27 ธ.ค. เข้าฟรีก่อน 18:00 น. จากนั้น 800 บาท หน้างาน']
  })[lang]||['฿500 online through 26 Dec','27 Dec free before 18:00, then ฿800 at the door'];
  detail.textContent=Date.now()<cutoff?early:copy[1];
  meta.textContent='16:00–02:00 · '+door;
 };
 updatePromo();
 const delay=cutoff-Date.now();
 if(delay>0&&delay<2147483647)setTimeout(updatePromo,delay+10);
 text.append(title,detail,meta);const cta=document.createElement('span');cta.className='dreams-promo-cta';cta.textContent=copy[2];
 link.append(date,image,text,cta);
 const hero=document.querySelector('.home-page .hero-layout');
 const expirePromo=()=>{
  const remaining=endsAt-Date.now();
  if(remaining>0){setTimeout(expirePromo,Math.min(remaining,2147483647));return;}
  link.remove();
  hero?.classList.remove('has-dreams-promo');
  document.querySelectorAll('.dreams-compact-header,.dreams-compact-logo').forEach(element=>{
   element.classList.remove('dreams-compact-header','dreams-compact-logo');
  });
  document.removeEventListener('visibilitychange',checkExpiry);
  window.removeEventListener('pageshow',checkExpiry);
 };
 const checkExpiry=()=>{if(Date.now()>=endsAt)expirePromo();};
 document.addEventListener('visibilitychange',checkExpiry);
 window.addEventListener('pageshow',checkExpiry);
 expirePromo();
 if(hero){hero.classList.add('has-dreams-promo');hero.append(link);return;}
 // Every inner page places its announcement beside the centred MESTO logo.
 const header=document.querySelector('.event-header-layout, .page > header, .ticket-header');
 const logo=header&&header.querySelector('.logo, .ticket-logo, .brand');
 if(logo){
  header.classList.add('dreams-compact-header');
  logo.classList.add('dreams-compact-logo');
  link.classList.add('dreams-promo-compact');
  link.setAttribute('aria-label','MESTO Dreams · 27 DEC · '+copy[2]);
  header.append(link);
 }else{content.before(link);}
})();
