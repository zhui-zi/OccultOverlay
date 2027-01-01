'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

const now = 1800000000;
const ms = now * 1000;
const base = 'https://nest.garlandtools.cn';
const path = '/api/hunts/exploration/1252';
const plain = (value) => JSON.parse(JSON.stringify(value));

function load() {
  const calls = [], replies = [];
  const sandbox = {
    Date: class extends Date { static now() { return ms; } },
    async fetch(url, options) {
      calls.push([url, plain(options)]);
      const [status, data, retry] = replies.shift() || [200, {}];
      if (!status) throw new Error('offline');
      return {
        status, headers: { get: (name) => name === 'Retry-After' ? retry : null },
        json() {
          if (data instanceof Error) throw data;
          return Promise.resolve(data);
        }
      };
    }
  };
  sandbox.window = sandbox;
  for (const file of ['data', 'history', 'pots', 'silverdasher']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../js/' + file + '.js'), 'utf8'), sandbox);
  }
  return { sd: sandbox.OC.SilverDasher, OC: sandbox.OC, calls, replies };
}

test('simple credential-free GETs respect query priority and territory scope', async () => {
  const { sd, calls } = load();
  assert.equal((await sd.fetchExploration(1)).status, 400);
  await sd.fetchExploration(1252, { tracking: 'a/b +', island: 3, overview: true });
  await sd.fetchExploration(1252, { island: 3, overview: true });
  await sd.fetchExploration(1252, { island: -1, overview: true });
  await sd.fetchExploration(1252, { island: 1.5 });
  assert.deepEqual(calls, ['?tracking=a%2Fb%20%2B', '?island=3', '?overview=1', '']
    .map((query) => [base + path + query, { credentials: 'omit' }]));
});

test('403 stops requests until reset and 400/404 defer polling', async () => {
  const { sd, calls, replies } = load();
  replies.push([403], [400], [404]);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(plain(await sd.fetchEnvironment()), { ok: false, status: 403, blocked: true, data: null });
  }
  assert.equal(calls.length, 1);
  sd.resetState();
  for (const status of [400, 404]) {
    assert.equal((await sd.fetchExploration(1252)).status, status);
    assert.equal(sd.state.nextAllowedAt, ms + 60000);
  }
});

test('429 honors seconds and HTTP dates, caps fallback and clears on success', async () => {
  const { sd, replies } = load();
  for (const seconds of [30, 60, 120, 300, 300]) {
    replies.push([429]);
    const result = await sd.fetchEnvironment();
    assert.equal(result.retryAfterMs, seconds * 1000);
    assert.equal(sd.state.nextAllowedAt, ms + result.retryAfterMs);
  }
  replies.push([429, null, ' 9 '], [429, null, new Date(ms + 42000).toUTCString()]);
  assert.equal((await sd.fetchEnvironment()).retryAfterMs, 9000);
  assert.equal((await sd.fetchEnvironment()).retryAfterMs, 42000);
  await sd.fetchEnvironment();
  assert.equal(sd.state.backoffMs, 0);
  assert.equal(sd.state.nextAllowedAt, 0);
});

test('transient errors preserve prior data and schedule retries', async () => {
  const { sd, replies } = load();
  replies.push([503], [502], [0], [200, new Error('invalid JSON')]);
  for (const [status, delay] of [[503, 30], [502, 60], [0, 120], [200, 300]]) {
    const result = await sd.fetchEnvironment();
    assert.equal(result.ok, false);
    assert.equal(result.status, status);
    assert.equal(result.preservePrevious, true);
    assert.equal(sd.state.nextAllowedAt, ms + delay * 1000);
  }
});

test('request telemetry distinguishes HTTP, network and JSON failures from success', async () => {
  const { sd, replies } = load();
  for (const reply of [[503], [429], [403], [0], [200, new Error('bad JSON')]]) {
    sd.resetState();
    assert.equal(sd.state.lastErrorAt, 0);
    replies.push(reply);
    await sd.fetchExploration(1252);
    assert.equal(sd.state.lastStatus, reply[0]);
    assert.equal(sd.state.lastErrorAt, ms);
    assert.equal(sd.state.lastOkAt, 0);
  }
  sd.resetState();
  await sd.fetchExploration(1252);
  assert.equal(sd.state.lastStatus, 200);
  assert.equal(sd.state.lastOkAt, ms);
  assert.equal(sd.state.lastErrorAt, 0);
});

test('environment synchronizes the client clock', async () => {
  const { sd, replies, calls } = load();
  replies.push([200, { now: ms + 2345 }]);
  await sd.fetchEnvironment(1346);
  assert.equal(calls[0][0], base + '/api/environment?territory=1346');
  assert.equal(sd.state.clockOffsetMs, 2345);
  assert.equal(sd.state.lastEnvAt, ms);
  assert.equal(sd.nowMs(), ms + 2345);
  assert.equal(sd.nowSec(), now + 2);
  sd.resetState();
  assert.equal(sd.nowMs(), ms);
});

test('unsupported kill territories fail before batching or fetching', async () => {
  const { sd, calls } = load();
  for (const windows of [[], sd.buildKillWindows(1252, 2, [], 0, ms)]) {
    assert.deepEqual(plain(await sd.fetchKills(999, windows)), { ok: false, status: 400, data: null });
  }
  assert.equal(calls.length, 0);
});

test('kill windows use newest CE completion, stable fallback and retention limits', async () => {
  const { sd, replies, calls } = load();
  const history = [5000, 3000, 4000].map((age) => ({ type: 'ce', id: '33', endedAt: ms - age }));
  const windows = sd.buildKillWindows(1252, 2, history, ms - 7000, ms);
  assert.equal(windows.length, 6);
  assert.equal(windows[0].startMs, ms - 3000);
  assert.equal(windows[0].isLowerBound, false);
  assert.equal(windows[1].startMs, ms - 600000);
  assert.equal(windows[1].isLowerBound, true);
  assert.equal(sd.buildKillWindows(1252, 2, history, ms - 1, ms)[0].isLowerBound, true);
  const north = sd.buildKillWindows(1346, 1, [], 0, ms + 12345);
  assert.equal(north.length, 4);
  assert.equal(north[0].startMs, ms - 21600000);
  assert.deepEqual(plain(await sd.fetchKills(1252, [])), { ok: true, status: 200, countsByCe: {}, retainedFrom: 0 });
  replies.push([200, { counts: [12, 0], retainedFrom: ms - 2000 }]);
  windows[1].endMs = ms;
  const result = await sd.fetchKills(1252, windows.slice(0, 2));
  assert.equal(calls[0][0], base + path + '/kills?w=2:' + (ms - 3000) + '::13879,2:' + (ms - 600000) + ':' + ms + ':13875');
  assert.equal(sd.state.retainedFromMs, ms - 2000);
  assert.deepEqual(plain(result.countsByCe[33]), { count: 12, mobId: 13879, startMs: ms - 3000, isLowerBound: true });
  assert.equal(result.countsByCe[37].count, 0);
  replies.push([200, { counts: Array(120).fill(0) }]);
  await sd.fetchKills(1252, Array(121).fill(windows[0]));
  assert.equal(calls[1][0].split(',').length, 120);
});

const island = { number: 2, trackingId: 'abc', lastSeenAt: ms - 200000, activeClients: 3, islandId: null };
function snapshot(sd, events, history = []) {
  return sd.normalizeSnapshot(1252, {
    mode: 'on', islands: [island], details: [{ number: 2, events, history }]
  }, { overview: true }).rows[0];
}

test('missing target, shadow and unavailable snapshots never fabricate detail', () => {
  const { sd } = load();
  const data = { mode: 'on', islands: [island], events: [], history: [] };
  for (const options of [{ tracking: 'gone', island: 2 }, { island: 3 }]) {
    const missing = sd.normalizeSnapshot(1252, data, options);
    assert.equal(missing.found, false);
    assert.equal(missing.rows.length, 0);
  }
  assert.equal(sd.normalizeSnapshot(1252, data, { tracking: 'abc', island: 4 }).rows.length, 1);
  assert.equal(sd.normalizeSnapshot(1252, data).rows.length, 0);
  const shadow = sd.normalizeSnapshot(1252, { ...data, mode: 'shadow' }, { island: 2 });
  assert.equal(shadow.preservePrevious, false);
  assert.equal(shadow.found, true);
  assert.equal(shadow.rows.length, 0);
  for (const value of [null, { mode: 'unavailable' }]) {
    assert.equal(sd.normalizeSnapshot(1252, value).preservePrevious, true);
  }
});

test('snapshot isolates IDs, suppresses ghosts and keeps valid event times', () => {
  const { sd, OC } = load();
  const row = snapshot(sd, [
    { type: 'ce', id: 33, stage: 2, stageEndsAt: ms + 30000, firstSeenAt: ms - 5000, lastSeenAt: ms, progress: 0, participants: 15 },
    { type: 'ce', id: 65 }, { type: 'fate', id: 2074 },
    { type: 'fate', id: 1962, startedAt: ms - 98000 },
    { type: 'fate', id: 1963, firstSeenAt: ms - 2000, progress: 23 },
    { type: 'fate', id: 1976, startedAt: null, firstSeenAt: ms }
  ], [
    { type: 'ce', id: 34, endedAt: ms - 5000 }, { type: 'ce', id: 48, endedAt: ms - 10000 },
    { type: 'fate', id: 1962, startedAt: ms - 100000, endedAt: ms - 50000 },
    { type: 'fate', id: 1977, startedAt: null, firstSeenAt: ms - 200000, endedAt: ms - 100000 }
  ]);
  assert.equal(row.id, 0);
  assert.equal(row.tracker_id, 'sd:1252:abc');
  assert.equal(row.last_fate, OC.Pots.contextFingerprint(101, 1962, now - 100));
  assert.equal(row.last_update, now);
  const hist = sd.rowToHistory(row);
  assert.equal(hist.ce.length, 3);
  assert.deepEqual(plain(hist.ce[0]), {
    fate_id: 33, state: 2, pop_time: now + 30, last_seen: now, spawn_time: now - 5, death_time: -1,
    sd_stage: 2, sd_stage_ends_at: now + 30, sd_progress: 0, sd_participants: 15, sd_cooldown_sec: 3600
  });
  assert.equal(hist.ce[1].sd_cooldown_sec, 7200);
  assert.equal(hist.ce[1].sd_ended_at, now - 5);
  assert.equal(hist.ce[2].sd_cooldown_sec, 0);
  assert.equal(hist.fate.length, 2);
  assert.equal(hist.fate[0].death_time, now - 50);
  assert.equal(hist.fate[1].sd_progress, 23);
  assert.equal(OC.historyAlive(hist.fate[1], hist.lastUpdate, now), true);
  assert.equal(hist.pot.length, 0);
});

test('missing Pot starts preserve tracker countdowns in both merges', () => {
  const { sd, OC } = load();
  const t = tracker();
  const fates = [1962, 1963].map((id) => ({ fate_id: id, spawn_time: now - id }));
  t.fate_history = fates;
  const row = snapshot(sd, [
    { type: 'fate', id: 1976, startedAt: null, lastSeenAt: ms }
  ], fates.map((f) => ({
    type: 'fate', id: f.fate_id, startedAt: f.spawn_time * 1000, endedAt: ms - 50000
  })));
  const merged = sd.mergeIslandHistories({ pot: t.pot_history }, sd.rowToHistory(row));
  assert.deepEqual(plain(merged.pot), t.pot_history);
  const overview = sd.mergeOverviewLists(null, [t], [row], now);
  assert.equal(overview.length, 1);
  assert.equal(overview[0].source, 'both');
  assert.equal(overview[0].etaSec, OC.Pots.status(t.pot_history, now).etaSec);
  assert.deepEqual(plain(overview[0].potHistory), t.pot_history);
});

test('unordered history retains the latest completion per ID and all FATE cycles', () => {
  const { sd } = load();
  const history = [90, 10, 50].flatMap((age) => [
    { type: 'ce', id: 33, endedAt: ms - age * 1000 },
    { type: 'fate', id: 1962, startedAt: ms - (age + 5) * 1000, endedAt: ms - age * 1000 }
  ]);
  const row = snapshot(sd, [], history);
  assert.equal(row.encounter_history[0].sd_ended_at, now - 10);
  assert.equal(row.fate_history[0].spawn_time, now - 15);
  assert.equal(row.sd_fate_events.length, 3);
});

test('fresh tracker observations without a positive CE state retain live stage details', () => {
  const { sd } = load();
  const h = sd.rowToHistory(snapshot(sd, [{
    type: 'ce', id: 33, stage: 2, stageEndsAt: ms + 30000, lastSeenAt: ms - 1000,
    progress: 12, participants: 8
  }]));
  for (const state of [undefined, 0]) {
    const ce = [{ fate_id: 33, state, spawn_time: now - 20, death_time: -1, last_seen: now }];
    const [entry] = sd.mergeIslandHistories({ ce }, h).ce;
    assert.equal(entry.last_seen, now);
    assert.equal(entry.sd_stage, 2);
    assert.equal(entry.sd_stage_ends_at, now + 30);
    assert.equal(entry.sd_progress, 12);
    assert.equal(entry.sd_participants, 8);
  }
});

function tracker() {
  return {
    id: 7, tracker_id: 'tracker', territory: 1252, datacenter: 103, last_update: now - 10,
    fate_history: JSON.stringify([{ fate_id: 1962, spawn_time: now - 100, death_time: now - 70 }]),
    pot_history: [{ fate_id: 1976, spawn_time: now - 200, last_seen: now - 10, death_time: -1 }]
  };
}

test('distinct evidence across older cycles, Pot anchors, deaths and CE deadlines', () => {
  const { sd, OC } = load();
  const t = tracker();
  const row = snapshot(sd, [{ type: 'fate', id: 1962, startedAt: ms - 5000 }], [
    { type: 'fate', id: 1962, startedAt: ms - 40000, endedAt: ms - 20000 },
    { type: 'fate', id: 1962, startedAt: ms - 115000, endedAt: ms - 70000 }
  ]);
  assert.equal(sd.corroborationScore(t, row).score, 1);
  assert.equal(sd.findMatchingSdRow(t, [row]), null);
  row.pot_history = t.pot_history;
  assert.equal(sd.corroborationScore(t, row).potAnchorMatched, true);
  assert.equal(sd.findMatchingSdRow(OC.Pots.dcOverview([t], now)[0], [row]), row);
  assert.equal(sd.findMatchingSdRow({ ...t, datacenter: 1 }, [row]), null);
  assert.equal(sd.findMatchingSdRow({ ...t, territory: 1346 }, [row]), null);
  const other = { ...row, sd_tracking_id: 'other', sd_number: 3 };
  assert.equal(sd.findMatchingSdRow(t, [row, other]), null);
  t.encounter_history = [{ fate_id: 33, state: 2, pop_time: now + 10, last_seen: now }];
  row.encounter_history = [{ fate_id: 33, state: 2, pop_time: now + 12 }];
  assert.equal(sd.findMatchingSdRow(t, [other, row]), row);
  row.pot_history = [];
  assert.equal(sd.findMatchingSdRow(OC.Pots.islandList([t], now)[0], [row], 0), row);
  row.encounter_history[0].pop_time++;
  assert.equal(sd.findMatchingSdRow(t, [row]), null);
});

test('history merge preserves Tower data, stage, progress and kills without sharing inputs', () => {
  const { sd } = load();
  const t = {
    lastUpdate: now - 1, ce: [{ fate_id: 48, killed_ces: 7, killed_fates: 4, respawn_times: [5], last_seen: now - 10 }],
    fate: [{ fate_id: 1962, last_seen: now - 5 }], pot: []
  };
  const h = sd.rowToHistory(snapshot(sd, [
    { type: 'ce', id: 48, stage: 3, lastSeenAt: ms }, { type: 'fate', id: 1962, progress: 52 }
  ]));
  h.sdKills = { 33: { count: 15 } };
  const before = plain([t, h]);
  const merged = sd.mergeIslandHistories(t, h);
  assert.equal(merged.source, 'both');
  assert.equal(merged.lastUpdate, now);
  assert.equal(merged.ce[0].killed_ces, 7);
  assert.equal(merged.ce[0].killed_fates, 4);
  assert.equal(merged.ce[0].sd_stage, 3);
  assert.equal(merged.ce[0].sd_cooldown_sec, 0);
  assert.equal(merged.fate[0].sd_progress, 52);
  assert.equal(merged.sdKills[33].count, 15);
  merged.ce[0].respawn_times.push(6);
  merged.sdKills[33].count++;
  assert.deepEqual(plain([t, h]), before);
  assert.equal(sd.mergeIslandHistories(t, null).source, 'tracker');
  assert.equal(sd.mergeIslandHistories(null, h).source, 'silverdasher');
});

test('newer completions win and old progress cannot leak into a fresh spawn', () => {
  const { sd } = load();
  const h = sd.rowToHistory(snapshot(sd, [
    { type: 'ce', id: 33, stage: 2, lastSeenAt: ms - 10000 },
    { type: 'fate', id: 1962, startedAt: ms - 30000, lastSeenAt: ms - 10000, progress: 80 }
  ]));
  const t = {
    ce: [{ fate_id: 33, state: 0, death_time: now - 5 }],
    fate: [{ fate_id: 1962, spawn_time: now - 2, last_seen: now, death_time: now - 5 }]
  };
  const merged = sd.mergeIslandHistories(t, h);
  assert.equal(merged.ce[0].state, 0);
  assert.equal(merged.ce[0].sd_stage, undefined);
  assert.equal(merged.ce[0].sd_cooldown_sec, 3600);
  assert.equal(merged.fate[0].sd_progress, undefined);
  t.fate[0].spawn_time = now - 30;
  t.fate[0].death_time = now - 50;
  assert.equal(sd.mergeIslandHistories(t, h).fate[0].sd_progress, 80);
});

test('overview links one island, recomputes Pot status and retains unmatched islands', () => {
  const { sd } = load();
  const t = tracker();
  const second = { ...t, id: 8, tracker_id: 'separate', fate_history: [],
    pot_history: [{ fate_id: 1977, spawn_time: now - 500, death_time: -1 }] };
  const row = snapshot(sd, [{ type: 'fate', id: 1962, startedAt: ms - 100000, lastSeenAt: ms }],
    [{ type: 'fate', id: 1976, startedAt: ms - 200000, endedAt: ms - 5000 }]);
  const other = { ...row, sd_tracking_id: 'other', sd_number: 3, tracker_id: 'sd:1252:other' };
  const ambiguous = sd.mergeOverviewLists(null, [t], [row, other], now);
  assert.equal(ambiguous.length, 3);
  assert.equal(ambiguous.some((item) => item.source === 'both'), false);
  other.sd_fate_events = [];
  other.sd_raw_history = [];
  other.pot_history = [{ fate_id: 1976, spawn_time: now - 50, death_time: -1 }];
  const result = sd.mergeOverviewLists(null, [t, second], [row, other], now);
  assert.deepEqual(plain(result.map((e) => e.source)), ['tracker', 'silverdasher', 'both']);
  assert.equal(result[1].rowId, 0);
  assert.equal(result[2].rowId, 7);
  assert.equal(result[2].alive, false);
  assert.equal(result[2].sources, 2);
  assert.equal(result[2].ago, 0);
  assert.equal(result[2].sdTrackingId, 'abc');
});

test('live messages update only the bound island and replace active metadata on completion', () => {
  const { sd } = load();
  const h = sd.rowToHistory(snapshot(sd, []));
  const msg = { ceId: 33, territory: 1252, island: 2, stage: 1, stageEndsAtSec: now + 5,
    progress: 3, participants: 8, observedAt: ms };
  const active = sd.applyLiveCeMessage(h, msg);
  assert.equal(h.ce.length, 0);
  assert.equal(active.ce[0].sd_stage_ends_at, now + 5);
  assert.equal(active.ce[0].sd_participants, 8);
  assert.equal(sd.applyLiveCeMessage(h, { ...msg, island: 4 }).ce.length, 0);
  const ended = sd.applyLiveCeMessage(active, { ...msg, stage: 0, observedAt: ms + 2345 });
  assert.equal(active.ce[0].state, 1);
  assert.equal(ended.ce[0].state, 0);
  assert.equal(ended.ce[0].death_time, now + 2);
  assert.equal(ended.ce[0].sd_ended_at, now + 2);
  assert.equal(ended.ce[0].sd_stage, undefined);
});
