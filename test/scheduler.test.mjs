import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dueSlot,
  jitterFor,
  validateAuto,
  runAutoPull,
  nextRun,
  AUTO_DEFAULT,
} from '../lib/scheduler.mjs';
const cfg = { ...AUTO_DEFAULT },
  wed = (h, m) => new Date(2026, 11, 9, h, m);
test('jitter is always 0 to 10 minutes and varies by day', () => {
  const s = new Set();
  for (let d = 1; d <= 28; d++) {
    const j = jitterFor(`2026-12-${String(d).padStart(2, '0')}`, '07:00');
    assert.ok(j >= 0 && j <= 10);
    s.add(j);
  }
  assert.ok(s.size >= 5);
});
test('the 7:00 check lands inside 7:00-7:10 and runs once', () => {
  assert.equal(dueSlot({ now: wed(6, 59), cfg }), null);
  const slot = dueSlot({ now: wed(7, 10), cfg });
  assert.equal(slot.time, '07:00');
  assert.ok(slot.at >= 420 && slot.at <= 430);
  assert.equal(dueSlot({ now: wed(7, 30), cfg, lastSlot: slot.id }), null);
});
test('after sleep, only the latest missed check runs', () => {
  const s = dueSlot({ now: wed(12, 0), cfg });
  assert.equal(s.time, '10:30');
  assert.equal(dueSlot({ now: wed(12, 30), cfg, lastSlot: s.id }), null);
});
test('tomorrow is read only in runs after 3 PM; weekends skipped', () => {
  assert.equal(dueSlot({ now: wed(7, 10), cfg }).includeTomorrow, false);
  assert.equal(dueSlot({ now: wed(16, 45), cfg }).includeTomorrow, true);
  assert.equal(dueSlot({ now: new Date(2026, 11, 12, 8, 0), cfg }), null);
  assert.equal(dueSlot({ now: wed(8, 0), cfg: { ...cfg, enabled: false } }), null);
});
test('next run skips the weekend', () => {
  assert.equal(nextRun({ now: new Date(2026, 11, 11, 17, 30), cfg }).getDay(), 1);
});
test('times must be spaced at least an hour apart, 1 to 8 a day, well formed', () => {
  for (const b of [
    { times: ['07:00', '07:30'] },
    { times: ['7am'] },
    { times: Array.from({ length: 9 }, (_, i) => `${6 + i}:00`) },
    { times: [] },
  ])
    assert.throws(() => validateAuto(b));
  assert.deepEqual(validateAuto({ times: '07:00, 10:00,13:00' }).times, [
    '07:00',
    '10:00',
    '13:00',
  ]);
});
const clients = [
  { key: 'a', name: 'Acme', ats: 'ashby' },
  { key: 'b', name: 'Beta', ats: 'ashby' },
  { key: 'c', name: 'Gamma', ats: 'ashby' },
  { key: 'n', name: 'Never', ats: 'ashby' },
  { key: 'g', name: 'Green', ats: 'greenhouse' },
  { key: 's', name: 'Sample', sample: true },
  { key: 'carrara', name: 'Carrara' },
];
test('a run: reopens only connected windows, skips unconnected ones quietly, reports plainly, never stops on one failure, pauses between clients', async () => {
  const calls = [],
    waits = [],
    notes = [];
  const state = {
    a: { open: false, signedIn: false },
    b: { open: true, signedIn: false },
    c: { open: true, signedIn: true },
    n: { open: false, signedIn: false },
  };
  const res = await runAutoPull({
    includeTomorrow: true,
    cfg: { openRobotChrome: true },
    readClients: async () => clients,
    wait: async a => {
      waits.push(a);
    },
    note: (t, m) => notes.push(m),
    windowFor: c => ({
      hasProfile: () => c.key !== 'n',
      status: async () => state[c.key],
      open: async () => {
        calls.push('open ' + c.key);
        state[c.key] = { open: true, signedIn: true };
      },
    }),
    fetcher: {
      fetchDay: async (c, t) => {
        calls.push(`fetch ${c.key} tomorrow=${t}`);
        return { completed: c.key === 'c' ? 2 : 0 };
      },
    },
    carrara: async () => {},
    day: async () => ({ candidates: [] }),
  });
  assert.deepEqual(
    res.map(r => r.key),
    ['a', 'b', 'c', 'n'],
    'only real Ashby clients',
  );
  assert.ok(calls.includes('open a'), 'a connected client whose window closed gets reopened');
  assert.ok(!calls.includes('open n'), 'a client that was never connected is NEVER opened');
  assert.equal(res[3].error, null);
  assert.equal(
    res[3].skipped,
    'not connected',
    'a never-connected client is skipped quietly, no error, no notification',
  );
  assert.match(res[1].error, /Sign in to Beta/);
  assert.ok(!calls.some(c => c.startsWith('fetch b')));
  assert.equal(res[2].found, 2);
  assert.ok(waits.length === 3 && waits.every(w => w >= 4000));
  assert.ok(notes.some(n => /2 new screens/.test(n)));
});
test('the setting can turn reopening off entirely', async () => {
  const res = await runAutoPull({
    cfg: { openRobotChrome: false },
    readClients: async () => [clients[0]],
    wait: async () => {},
    note: () => {},
    windowFor: () => ({
      hasProfile: () => true,
      status: async () => ({ open: false, signedIn: false }),
      open: async () => {
        throw new Error('must not open');
      },
    }),
    fetcher: { fetchDay: async () => ({ completed: 0 }) },
    carrara: async () => {},
    day: async () => ({ candidates: [] }),
  });
  assert.match(res[0].error, /isn't open/);
});
