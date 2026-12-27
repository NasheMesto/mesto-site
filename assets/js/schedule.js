(() => {
  const host = document.querySelector('#weekly-events');
  if (!host) return;
  const status = document.querySelector('#schedule-status');
  const controls = document.querySelector('.schedule-controls');
  const previous = document.querySelector('#schedule-prev');
  const next = document.querySelector('#schedule-next');
  const position = document.querySelector('#schedule-position');
  function updateControls() {
    const cards = host.querySelectorAll('.schedule-card');
    if (!controls || !cards.length) return;
    const maxScroll = host.scrollWidth - host.clientWidth;
    controls.hidden = maxScroll <= 2;
    previous.disabled = host.scrollLeft <= 2;
    next.disabled = host.scrollLeft >= maxScroll - 2;
    const viewport = host.getBoundingClientRect();
    const visible = Array.from(cards).map((card, index) => ({ rect: card.getBoundingClientRect(), index }))
      .filter(card => card.rect.left < viewport.right - 8 && card.rect.right > viewport.left + 8);
    if (visible.length) position.textContent = `${visible[0].index + 1}–${visible[visible.length - 1].index + 1} of ${cards.length} events`;
  }
  function move(direction) {
    const card = host.querySelector('.schedule-card');
    if (!card) return;
    const gap = parseFloat(getComputedStyle(host).gap) || 0;
    host.scrollBy({ left: direction * (card.getBoundingClientRect().width + gap),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  previous?.addEventListener('click', () => move(-1));
  next?.addEventListener('click', () => move(1));
  host.addEventListener('scroll', updateControls, { passive: true });
  host.addEventListener('keydown', event => {
    if (event.target !== host || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1);
  });
  window.addEventListener('resize', updateControls);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateControls).observe(host);
  const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short' });
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function todoUrl(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'todo.today') throw new Error('Invalid URL');
    return url.href;
  }
  // Keep local ticket destinations separate from the automatically refreshed Todo feed.
  const ticketedEvents = [
    {
      todoId: 226758, date: '2026-10-31', titleMatch: /scary\s+house/i,
      url: 'events/scary-house-2026-10-31.html',
    },
    {
      date: '2026-11-07', titleMatch: /dungeons\s*(?:&|and|＆)\s*dracula|halloween\s+ball/i,
      url: 'events/dungeons-dracula-2026-11-07.html',
      fallback: {
        id: 'mesto-dungeons-dracula-2026', title: 'Dungeons & Dracula — MESTO Halloween Ball',
        start: '2026-11-07T20:00:00+07:00', end: '2026-11-08T02:00:00+07:00',
        date: '2026-11-07', time: '8:00 PM – 2:00 AM',
        price: '฿500–฿800 · Thai & Myanmar nationals ฿300', booking: 'Online Tickets',
        image: 'images/halloween-ball/poster.jpg',
      },
    },
    {
      date: '2026-12-27', titleMatch: /mesto\s+dreams|dreams/i,
      url: 'events/dreams-2026-12-27.html',
      fallback: {
        id: 'mesto-dreams-2026', title: 'MESTO Dreams — Christmas & New Year Art Festival',
        start: '2026-12-27T16:00:00+07:00', end: '2026-12-28T02:00:00+07:00',
        date: '2026-12-27', time: '4:00 PM – 2:00 AM',
        price: '฿800 · Check online availability until 15:30 on 27 Dec', booking: 'Free entry 16:00–18:00, then ฿800 at the door (Koh Phangan)',
        image: 'assets/dreams/share-poster.png',
      },
    },
  ];
  function matchesTicket(event, ticket) {
    return event.date === ticket.date &&
      ((ticket.todoId && String(event.id) === String(ticket.todoId)) || ticket.titleMatch.test(event.title));
  }
  function combinedEvents(events) {
    const combined = [...events];
    for (const ticket of ticketedEvents) {
      if (ticket.fallback && !events.some(event => matchesTicket(event, ticket))) {
        combined.push(ticket.fallback);
      }
    }
    return combined.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }
  function renderEvents(events) {
    const now = Date.now();
    const active = combinedEvents(events).filter(e => {
      const cutoff = e.end || `${e.date}T23:59:59+07:00`;
      return Date.parse(cutoff) > now;
    });
    const fragment = document.createDocumentFragment();
    for (const event of active) {
      const ticket = ticketedEvents.find(ticket => matchesTicket(event, ticket));
      const card = element('article', '', 'schedule-card');
      const link = element('a');
      link.href = ticket ? ticket.url : todoUrl(event.url);
      if (event.image) {
        const img = element('img');
        img.src = ticket?.fallback === event ? event.image : todoUrl(event.image); img.alt = ''; img.loading = 'lazy';
        link.append(img);
      }
      link.append(element('h3', event.title));
      card.append(element('p', `${dateFormat.format(new Date(event.start))} · ${event.time}`, 'schedule-date'), link);
      const details = element('p', '', 'schedule-details');
      if (ticket?.fallback?.id === 'mesto-dreams-2026') {
        // The Todo feed only carries the door price.
        const cutoff = Date.parse('2026-12-27T15:30:00+07:00');
        const updatePrice = () => {
          details.textContent = Date.now() >= cutoff
            ? 'Free entry 16:00–18:00 · ฿800 at the door only from 18:00 · Online sales closed'
            : ticket.fallback.price + ' · ' + ticket.fallback.booking;
        };
        updatePrice();
        const delay = cutoff - now;
        if (delay > 0 && delay < 2147483647) window.setTimeout(updatePrice, delay + 10);
      } else {
        details.textContent = [event.price, event.booking].filter(Boolean).join(' · ');
      }
      card.append(details);
      const more = element('a', ticket ? 'Details & tickets →' : 'Event details →', 'schedule-link'); more.href = link.href; card.append(more);
      fragment.append(card);
    }
    host.replaceChildren(fragment);
    updateControls();
    if (!active.length) host.append(element('p', 'Next week’s lineup is on its way. Check back Monday, or visit our Todo.Today channel for the latest announcements.'));
    const nextEnd = Math.min(...active.map(event => Date.parse(event.end || `${event.date}T23:59:59+07:00`)));
    if (Number.isFinite(nextEnd)) window.setTimeout(() => renderEvents(events), Math.min(nextEnd - now + 50, 2147483647));
  }
  fetch('data/events.json', { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error('Schedule unavailable');
    return r.json();
  }).then(data => {
    if (!Array.isArray(data.events) || !Number.isFinite(Date.parse(data.updatedAt))) throw new Error('Invalid schedule');
    renderEvents(data.events);
    const now = Date.now();
    const updated = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.updatedAt));
    status.textContent = `Last updated: ${updated} (Koh Phangan time).`;
    if (now - Date.parse(data.updatedAt) > 8 * 86400000) status.textContent += ' Please check Todo.Today for the latest schedule.';
  }).catch(() => {
    renderEvents([]);
    status.textContent = 'The schedule could not be loaded. Please open our Todo.Today channel below.';
  });
})();
