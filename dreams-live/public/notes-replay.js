const $ = id => document.getElementById(id);
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone:'Asia/Bangkok', hour:'2-digit', minute:'2-digit', second:'2-digit'
});

export function startReplay({board, clearBoard, addNote, applyPosition}) {
  const player = $('note-player'), slider = $('note-seek'), pause = $('note-pause');
  const status = $('note-status'), refresh = $('note-refresh');
  document.title = player.querySelector('strong').textContent + ' · Dreams';
  document.body.append(document.querySelector('.language-switch'), $('board-fit'));
  player.hidden = false;
  let events = [], index = 0, from = 0, to = 0, time = 0, playing = false;
  let last = 0, frame = 0, retry;
  new ResizeObserver(() => {
    document.body.style.setProperty('--player-height', (player.offsetHeight + 24) + 'px');
    board.fit();
  }).observe(player);
  board.fit();

  function render(target, animate = false) {
    if (target < time) { clearBoard(); index = 0; }
    time = target;
    while (index < events.length && events[index].time <= time) {
      const event = events[index++];
      if (event.kind === 'move') applyPosition(event);
      else addNote({...event}, animate);
    }
    const label = clock.format(time);
    if ($('note-clock').textContent !== label) {
      $('note-clock').textContent = label;
      slider.setAttribute('aria-valuetext', label);
    }
    slider.value = Math.round(10000 * (time - from) / (to - from));
    if (time >= to) {
      setPlaying(false);
      status.textContent = 'Это все записки на данный момент.';
    } else if (status.textContent) status.textContent = '';
  }
  function tick(now) {
    const delta = Math.max(0, Math.min(250, now - last));
    last = now;
    render(Math.min(to, time + delta * Number($('note-speed').value)), true);
    if (playing) frame = requestAnimationFrame(tick);
  }
  function setPlaying(value) {
    cancelAnimationFrame(frame);
    playing = value;
    pause.textContent = playing ? 'Пауза' : time >= to ? 'С начала' : 'Продолжить';
    if (playing) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }
  function restart() {
    clearBoard(); index = 0;
    render(Math.max(from, events[0].time - 3000));
    setPlaying(true);
  }
  async function load() {
    clearTimeout(retry);
    setPlaying(false);
    refresh.disabled = true;
    status.textContent = 'Загружаем память вечера…';
    try {
      const response = await fetch('/api/notes/history', {signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw Error('history');
      const data = await response.json();
      if (!data.events.length) {
        const wait = data.startAt - data.serverTime;
        status.textContent = wait > 0 ? 'Начало 27 декабря в 16:00 по Бангкоку.' : 'Ждём первую записку.';
        retry = setTimeout(load, Math.max(10000, wait));
        return;
      }
      events = data.events;
      from = data.startAt || events[0].time;
      to = events.at(-1).time + 4000;
      $('from-time').textContent = clock.format(from);
      $('to-time').textContent = clock.format(to);
      pause.disabled = slider.disabled = $('note-again').disabled = false;
      restart();
    } catch {
      status.textContent = 'Не получилось загрузить историю. Нажми «Обновить историю» ещё раз.';
      if (!events.length) retry = setTimeout(load, 15000);
    } finally { refresh.disabled = false; }
  }
  pause.onclick = () => time >= to ? restart() : setPlaying(!playing);
  $('note-again').onclick = restart;
  refresh.onclick = load;
  slider.oninput = () => {
    render(from + Number(slider.value) / 10000 * (to - from));
    setPlaying(false);
  };
  $('read-note').addEventListener('focusin', () => setPlaying(false));
  load();
}
