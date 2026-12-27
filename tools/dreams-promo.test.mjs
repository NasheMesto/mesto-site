import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../assets/js/dreams-promo.js', import.meta.url), 'utf8');
const endsAt = Date.parse('2026-12-28T02:00:00+07:00');
function page({ home = false, now = endsAt - 1000 } = {}) {
  let time = now;
  const timers = [];
  const listeners = new Map();
  class Element {
    children = [];
    removed = false;
    classes = new Set();
    classList = { add: (...names) => names.forEach(name => this.classes.add(name)),
      remove: (...names) => names.forEach(name => this.classes.delete(name)) };
    append(...children) { this.children.push(...children); }
    before(child) { this.children.push(child); }
    remove() { this.removed = true; }
    setAttribute() {}
    querySelector() { return logo; }
  }
  const content = new Element(), hero = new Element(), header = new Element(), logo = new Element();
  const events = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
  };
  class FixedDate extends Date { static now() { return time; } }
  vm.runInNewContext(source, {
    Date: FixedDate, URLSearchParams,
    location: { pathname: '/events.html', search: '' },
    document: {
      ...events, documentElement: { lang: 'en' }, getElementById: () => null,
      querySelector: selector => selector === '#main,main' ? content :
        selector === '.home-page .hero-layout' ? (home ? hero : null) : header,
      querySelectorAll: () => [header, logo], createElement: () => new Element(),
    },
    window: events, setTimeout: (fn, delay) => timers.push({ fn, delay }),
  });
  return { hero, header, logo, timers, listeners, setTime: value => { time = value; } };
}

test('Dreams banner disappears exactly at 02:00 in an open home or inner page', () => {
  for (const home of [true, false]) {
    const p = page({ home });
    const banner = (home ? p.hero : p.header).children[0];
    assert.equal(banner.id, 'mesto-dreams-promo');
    assert.equal(banner.removed, false);
    assert.equal(p.timers.length, 1);
    assert.equal(p.timers[0].delay, 1000);
    p.setTime(endsAt);
    p.timers[0].fn();
    assert.equal(banner.removed, true);
    assert.equal(p.hero.classes.size + p.header.classes.size + p.logo.classes.size, 0);
    assert.equal(p.listeners.size, 0);
  }
});

test('Dreams does not appear on a page loaded at or after its end', () => {
  for (const now of [endsAt, endsAt + 86400000]) {
    const p = page({ now });
    assert.equal(p.header.children.length, 0);
    assert.equal(p.timers.length, 0);
  }
});

test('returning to a suspended or restored page removes an expired banner', () => {
  for (const name of ['visibilitychange', 'pageshow']) {
    const p = page();
    p.setTime(endsAt + 60000);
    p.listeners.get(name)();
    assert.equal(p.header.children[0].removed, true);
  }
});
