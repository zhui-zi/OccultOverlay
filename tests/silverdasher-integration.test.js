'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

const start = 1800000000000;
const epoch = start / 1000;
const flush = () => new Promise(resolve => setImmediate(resolve));

function snapshot(number = 2, trackingId = 'abc') {
  return {
    mode: 'on', islands: [{ number, trackingId, lastSeenAt: start, activeClients: 4 }],
    details: [{ number, events: [
      { type: 'ce', id: 33, stage: 1, participants: 8, firstSeenAt: start, stageEndsAt: start + 60000 },
      { type: 'fate', id: 1962, startedAt: start - 10000, progress: 71 },
      { type: 'fate', id: 1976, startedAt: start - 60000 }
    ], history: [{ type: 'ce', id: 37, endedAt: start - 60000 }] }]
  };
}

function load(dc = 101) {
  let time = start;
  const calls = [], replies = [], handlers = {}, alerts = [];
  const host = {
    classList: { toggle() {}, remove() {}, add() {} },
    querySelectorAll() { return []; }, querySelector() { return null; }
  };
  const document = {
    readyState: 'loading', hidden: false, addEventListener() {},
    getElementById: id => id === 'popover' ? host : null
  };
  const OC = {
    Settings: { get: key => ({ dataRegion: dc === 101 ? 'cn' : 'global', lang: 'zh' })[key] },
    Map: { updateHighlights() {} },
    Overlay: {
      connected: true, inOccult: true, territoryId: 1252, playerDc: dc,
      memMeta: {}, memActive: {}, on(name, handler) { handlers[name] = handler; }
    }
  };
  const sandbox = {
    OC, document, Date: class extends Date { static now() { return time; } },
    async fetch(url) {
      calls.push(url);
      if (url.includes('/environment')) return { status: 200, json: () => ({ now: time + 5000 }) };
      if (url.includes('/kills')) {
        const count = url.split(',').length;
        return { status: 200, json: () => ({ counts: Array(count).fill(17), retainedFrom: start - 500000 }) };
      }
      const data = replies.length ? await replies.shift() : snapshot();
      return { status: data.status || 200, json: () => data };
    }
  };
  sandbox.window = sandbox;
  for (const file of ['data', 'i18n', 'api', 'history', 'pots', 'silverdasher', 'ui', 'main']) {
    const path = require.resolve('../js/' + file + '.js');
    vm.runInNewContext(fs.readFileSync(path, 'utf8'), sandbox, { filename: path });
  }
  const app = OC.App;
  app.updateActive = app.syncPanelButtons = app.updateMapPlacement = app.schedulePlacement = () => {};
  app.notifyEncounter = (type, id) => alerts.push([type, id]);
  app.wireOverlay();
  const location = (island, stayId = 'one') => handlers.silverDasherLocation({ territory: 1252, island, stayId });
  return { app, OC, sandbox, document, calls, replies, handlers, alerts, location, host, advance(ms) { time += ms; } };
}

test('source status follows region, service modes, binding, uploads and pause precedence', async () => {
  const global = load(1);
  assert.equal(global.app.sourceConnectionStates().silverDasher.badge, '仅国服');
  assert.equal(global.calls.length, 0);
  const { app, OC, location, replies, advance } = load();
  const status = () => app.sourceConnectionStates();
  assert.equal(status().tracker.badge, '连接中…');
  assert.equal(status().silverDasher.badge, '连接中…');
  replies.push({ mode: 'unavailable' }, { mode: 'shadow', islands: [] });
  await app.fetchSilverDasher();
  assert.equal(status().silverDasher.badge, '暂无数据');
  advance(15000);
  await app.fetchSilverDasher();
  assert.equal(status().silverDasher.badge, '仅岛列表');
  advance(15000);
  await app.fetchSilverDasher();
  assert.equal(status().tracker.badge, '连接中…');
  assert.equal(status().silverDasher.tone, 'ok');
  location(0);
  assert.match(status().silverDasher.detail, /银山雀儿识别中… · 1 个岛/);
  location(2);
  assert.match(status().silverDasher.detail, /雀#2 · 插件日志定位/);
  await app.selectSdIslandManual('abc');
  assert.match(status().silverDasher.detail, /手动选择/);
  app.closePanel();
  OC.Api.fetchDcPots = async () => { throw new Error('offline'); };
  await app.fetchDc();
  assert.equal(status().tracker.tone, 'err');
  OC.Api.fetchDcPots = async () => [];
  await app.fetchDc();
  assert.equal(status().tracker.badge, '已连接');
  assert.match(status().tracker.detail, /0 个岛/);
  app.myIslandRowId = 123456;
  app._bindingConfirmed = true;
  OC.Api.state.lastUploadOk = false;
  assert.match(status().tracker.detail, /已绑定当前岛 · 自动上报 · #3456 · 上报失败/);
  OC.Api.state.lastUploadOk = true;
  assert.match(status().tracker.detail, /已上报/);
  OC.Overlay.inOccult = false;
  assert.equal(status().tracker.badge, '离岛暂停');
  assert.equal(status().silverDasher.badge, '离岛暂停');
  Object.assign(OC.Api.state, { lastStatus: 502, lastErrorAt: start });
  assert.equal(status().tracker.detail, 'HTTP 502');
  OC.SilverDasher.state.blocked = true;
  assert.equal(status().silverDasher.badge, '已拒绝 (403)');
});

test('Settings updates only the status container when countdown text changes', async () => {
  const { app, host, replies, advance, OC } = load();
  let writes = 0, markup = '';
  const card = { set innerHTML(value) { markup = value; writes++; } };
  host.querySelector = selector => selector === '[data-source-status]' ? card : null;
  Object.defineProperty(host, 'innerHTML', { set() { assert.fail('panel replaced'); } });
  app.renderPanel = app.renderSettings = () => assert.fail('panel redrawn');
  app.openPanel = 'settings';
  replies.push({ status: 429 });
  await app.fetchSilverDasher();
  assert.equal(writes, 1);
  assert.match(markup, /限流退避/);
  assert.match(markup, /429 · 30s 后重试/);
  advance(999);
  app.updateSettingsStatus();
  assert.equal(writes, 1);
  advance(1);
  app.updateSettingsStatus();
  assert.equal(writes, 2);
  assert.match(markup, /429 · 29s 后重试/);
  OC.SilverDasher.state.lastStatus = 503;
  app.updateSettingsStatus();
  assert.match(markup, /HTTP 503 · 29s 后重试/);
  app.openPanel = null;
  advance(1000);
  app.updateSettingsStatus();
  assert.equal(writes, 3);
});

test('polling tolerates a missing visibility API', () => {
  const { app, sandbox } = load();
  delete sandbox.document;
  assert.equal(app.shouldPollSilverDasher(), true);
  sandbox.document = null;
  assert.equal(app.shouldPollSilverDasher(), true);
});

test('manual selection attaches only the selected island tracker, including after refresh', async () => {
  const { app, OC } = load();
  await app.fetchSilverDasher();
  const selected = app.sdRow('abc');
  const a = { id: 7, tracker_id: 'A', territory: 1252, datacenter: 101, last_update: epoch };
  app.myIslandRowId = a.id;
  app.myIslandId = a.tracker_id;
  app._dcRows = [a];
  app.applyIslandRecord(a, 'A');
  const requests = [];
  OC.Api.fetchTrackerRow = async id => {
    requests.push(id);
    return app._dcRows.find(row => row.id === id);
  };
  await app.selectSdIslandManual('abc');
  assert.deepEqual(requests, []);
  assert.equal(OC.State.detail.source, 'silverdasher');
  app.applyIslandRecord(a, 'A');
  assert.equal(OC.State.detail.source, 'silverdasher');
  assert.equal(app.currentMergedIsland().source, 'silverdasher');
  app._dcRows.push({ ...a, id: 8, tracker_id: 'B',
    fate_history: JSON.stringify(selected.fate_history), pot_history: JSON.stringify(selected.pot_history) });
  await app.selectSdIslandManual('abc');
  assert.deepEqual(requests, [8]);
  assert.equal(OC.State.detail.source, 'both');
  app._dcRows = [a];
  await app.selectSdIslandManual('abc');
  assert.deepEqual(requests, [8, 8]);
});

test('a verified stay survives renumbering before the island list catches up', async () => {
  const { app, replies, location, advance } = load();
  const stale = snapshot();
  stale.islands.push({ number: 1, trackingId: 'old-1' });
  replies.push(stale, snapshot(1));
  await app.fetchSilverDasher();
  location(2, 'stayA');
  location(1, 'stayA');
  assert.equal(app.mySdTrackingId, 'abc');
  advance(15000);
  await app.fetchSilverDasher();
  assert.equal(app.mySdTrackingId, 'abc');
  assert.equal(app.mySdNumber, 1);
});

test('a failed tracker request keeps SilverDasher detail usable', async () => {
  const { app, OC, host } = load();
  await app.fetchSilverDasher();
  OC.Api.fetchTrackerRow = async () => { throw new Error('offline'); };
  await app.showSdIsland('abc', 2, 9, 'tracker');
  assert.equal(OC.State.detail.source, 'silverdasher');
  assert.equal(OC.State.detailError, false);
  assert.match(host.innerHTML, /雀#2/);
});

test('global, hidden, blocked, deferred and off-island polling guards cover all endpoints', async () => {
  for (const mode of ['global', 'hidden', 'blocked', 'deferred', 'outside']) {
    const { app, OC, document, calls } = load(mode === 'global' ? 1 : 101);
    document.hidden = mode === 'hidden';
    OC.Overlay.inOccult = mode !== 'outside';
    OC.SilverDasher.state.blocked = mode === 'blocked';
    OC.SilverDasher.state.nextAllowedAt = mode === 'deferred' ? start + 1 : 0;
    app.openPanel = 'battle';
    OC.State.detail = { sdNumber: 2, sdTrackingId: 'abc', territory: 1252 };
    app.pollSilverDasher();
    await flush();
    assert.equal(calls.length, 0, mode);
    if (mode === 'outside') {
      app.openPanel = 'dcpots';
      await app.fetchSilverDasher();
      assert.match(calls[0], /overview=1$/);
    }
  }
});

test('a concurrent successful response cannot clear snapshot backoff', async () => {
  const { app, OC, replies, advance, calls } = load();
  replies.push({ status: 429 });
  const request = app.fetchSilverDasher();
  const concurrent = OC.SilverDasher.requestJson('/api/hunts/exploration/1346');
  await Promise.all([request, concurrent]);
  assert.equal(OC.SilverDasher.state.nextAllowedAt, start + 30000);
  assert.equal(app.sourceConnectionStates().silverDasher.tone, 'warn');
  advance(15000);
  app.pollSilverDasher();
  assert.equal(calls.length, 2);
});

test('linked detail loads tracker data without binding and ignores a late response after switching', async () => {
  const { app, OC, replies, host } = load();
  const data = snapshot();
  const other = snapshot(3, 'second');
  data.islands.push(other.islands[0]);
  data.details.push(other.details[0]);
  replies.push(data);
  await app.fetchSilverDasher();
  const tracker = { id: 9, datacenter: 101, territory: 1252, last_update: epoch,
    encounter_history: JSON.stringify([{ fate_id: 48, killed_ces: 4 }]) };
  OC.Api.fetchTrackerRow = async id => {
    assert.equal(id, 9);
    return tracker;
  };
  await app.showSdIsland('abc', 2, 9, 'tracker');
  assert.equal(OC.State.detail.source, 'both');
  assert.equal(OC.State.detail.ce.find(e => e.fate_id === 48).killed_ces, 4);
  assert.equal(app.mySdTrackingId, null);
  assert.match(host.innerHTML, /data-sd-select-tracking="abc"/);
  let finish;
  OC.Api.fetchTrackerRow = () => new Promise(resolve => { finish = resolve; });
  const first = app.showSdIsland('abc', 2, 9, 'tracker');
  app.showSdIsland('second', 3);
  finish(tracker);
  await first;
  assert.equal(OC.State.detail.sdTrackingId, 'second');
  assert.equal(OC.State.detail.source, 'silverdasher');
});

test('forced kill polling enforces both the switch delay and per-island minimum', async () => {
  const { app, OC, advance, calls } = load();
  app.openPanel = 'battle';
  async function select(number) {
    OC.State.detail = { territory: 1252, sdTrackingId: String(number), sdNumber: number,
      sdRawHistory: [], ce: [], pot: [], fate: [] };
    await app.fetchSilverDasherKills(true);
  }
  await select(2);
  advance(4999);
  await select(3);
  assert.equal(calls.length, 1);
  advance(1);
  await select(3);
  assert.equal(calls.length, 2);
  advance(5000);
  await select(2);
  assert.equal(calls.length, 2);
  advance(10000);
  await select(2);
  assert.equal(calls.length, 3);
});

test('snapshot and environment use independent intervals and switch query by panel', async () => {
  const { app, OC, calls, advance, location } = load();
  await app.fetchSilverDasher();
  await app.fetchSilverDasherEnv();
  assert.match(calls[0], /1252\?overview=1$/);
  assert.match(calls[1], /environment\?territory=1252$/);
  location(2);
  advance(14999);
  app.pollSilverDasher();
  assert.equal(calls.length, 2);
  advance(1);
  await app.fetchSilverDasher();
  assert.match(calls[2], /tracking=abc$/);
  app.openPanel = 'dcpots';
  advance(9999);
  await app.fetchSilverDasher(true);
  assert.equal(calls.length, 3);
  advance(1);
  await app.fetchSilverDasher(true);
  assert.match(calls[3], /overview=1$/);
  advance(575000);
  await app.fetchSilverDasherEnv();
  assert.equal(calls.length, 5);
  OC.Overlay.territoryId = 1346;
  await app.fetchSilverDasherEnv();
  assert.match(calls[5], /territory=1346$/);
});

test('in-flight snapshots cannot overlap or apply across resets', async () => {
  const { app, advance, calls, replies } = load();
  let finish;
  replies.push(new Promise(resolve => { finish = resolve; }));
  const pending = app.fetchSilverDasher();
  advance(30000);
  app.fetchSilverDasher();
  assert.equal(calls.length, 1);
  app.resetIsland();
  finish(snapshot());
  await pending;
  assert.equal(app._sdRows.length, 0);
  assert.equal(app._sdFetching, false);
});

test('log numbers require verification and a stay change releases the old binding', async () => {
  const { app, location, replies, advance } = load();
  location(0);
  assert.equal(app.sdLocatingOptions().identifying, true);
  location(21552);
  await flush();
  assert.equal(app.mySdTrackingId, null);
  location(2);
  assert.equal(app.mySdBindMode, 'log');
  assert.equal(app.mySdTrackingId, 'abc');
  const moved = snapshot(1);
  moved.islands.push({ number: 2, trackingId: 'other' });
  replies.push(moved);
  advance(15000);
  await app.fetchSilverDasher();
  app.resolveMySdIsland();
  location(2);
  assert.equal(app.mySdNumber, 1);
  assert.equal(app.mySdTrackingId, 'abc');
  location(0, 'two');
  assert.equal(app.mySdTrackingId, null);
  location(1, 'two');
  assert.equal(app.mySdTrackingId, 'abc');
});

test('shadow, unavailable and failures preserve history, two verified misses release tracking', async () => {
  const { app, location, replies, advance, calls } = load();
  location(2);
  await flush();
  const hist = app._sdIsland;
  assert.ok(hist);
  for (const response of [{ mode: 'shadow', islands: [] }, { mode: 'unavailable' },
    { status: 503 }, { mode: 'on', islands: [] }]) {
    advance(30000);
    replies.push(response);
    await app.fetchSilverDasher();
    assert.equal(app._sdIsland, hist);
  }
  advance(15000);
  replies.push({ mode: 'on', islands: [] });
  await app.fetchSilverDasher();
  assert.equal(app.mySdTrackingId, null);
  advance(15000);
  await app.fetchSilverDasher();
  assert.match(calls.at(-1), /overview=1$/);
});

test('exact ACT evidence and corroborated tracker records can bind without the plugin', async () => {
  const { app, OC } = load();
  OC.Overlay.memMeta[1962] = { spawnTrusted: true, spawnEpoch: epoch - 10, spawnQuality: 'exact' };
  await app.fetchSilverDasher();
  assert.equal(app.mySdBindMode, 'evidence');
  app.releaseSdBinding();
  OC.Overlay.memMeta = {};
  app.myIslandRowId = 9;
  app._bindingConfirmed = true;
  app._dcRows = [{ id: 9, territory: 1252, datacenter: 101,
    fate_history: JSON.stringify(app._sdRows[0].fate_history),
    pot_history: JSON.stringify(app._sdRows[0].pot_history) }];
  app.resolveMySdIsland();
  assert.equal(app.mySdBindMode, 'linked');
});

test('the current island opens immediately and tracker-only navigation can enrich a matching row', async () => {
  const { app, OC, location, host, handlers } = load();
  await app.fetchSilverDasher();
  location(2);
  app.showMyIsland();
  assert.equal(OC.State.detail.source, 'silverdasher');
  assert.equal(OC.State.detailLocating, false);
  handlers.silverDasherCe({ territory: 1252, island: 2, ceId: 33, stage: 3, progress: 48, observedAt: start });
  assert.match(host.innerHTML, /战斗 · 48%/);
  app.closePanel();
  app.releaseSdBinding();
  const tracker = {
    id: 45, territory: 1252, datacenter: 101, last_update: epoch,
    fate_history: JSON.stringify(app._sdRows[0].fate_history),
    pot_history: JSON.stringify(app._sdRows[0].pot_history)
  };
  OC.Api.fetchTrackerRow = async () => tracker;
  await app.showIsland('tracker', 45);
  assert.equal(OC.State.detail.source, 'both');
  assert.equal(OC.State.detail.sdTrackingId, 'abc');
  assert.equal(app.mySdTrackingId, null);
});

test('tracker payload stays identical after binding, merging and applying live CE messages', async () => {
  const { app, OC, handlers, location, alerts } = load();
  app._island = { territory: 1252, lastUpdate: epoch, ce: [], fate: [], pot: [] };
  const build = () => JSON.stringify(app.buildLocalTrackerRecord('A'.repeat(64)));
  const baseline = build();
  assert.ok(JSON.parse(baseline).encounter_history);
  location(2);
  await flush();
  assert.equal(alerts.length, 0);
  const msg = { ceId: 34, stage: 2, participants: 9, progress: 27, stageEndsAtSec: epoch + 40,
    observedAt: start + 1000, territory: 1252, island: 2 };
  handlers.silverDasherCe({ ...msg, island: 3 });
  assert.equal(app._sdIsland.ce.some(e => e.fate_id === 34), false);
  handlers.silverDasherCe(msg);
  handlers.silverDasherCe(msg);
  const live = app.currentMergedIsland().ce.find(e => e.fate_id === 34);
  assert.deepEqual([live.sd_stage, live.sd_progress, live.sd_participants], [2, 27, 9]);
  assert.deepEqual(alerts, [['ce', 34]]);
  assert.equal(OC.State.highlights.includes(34), true);
  assert.equal(OC.State.highlights.includes(1962), false);
  assert.equal(build(), baseline);
  assert.equal(app._island.ce.length, 0);
});

test('local directors override cloud Pot liveness, CE highlights and alerts', async () => {
  const { app, OC, location, alerts, handlers } = load();
  OC.Overlay.memMeta[33] = { directorSeen: true, directorActive: false };
  OC.Overlay.memMeta[34] = { directorSeen: true, directorActive: false };
  location(2);
  await flush();
  assert.equal(OC.State.highlights.includes(33), false);
  handlers.silverDasherCe({ territory: 1252, island: 2, ceId: 34, stage: 1, observedAt: start });
  assert.equal(alerts.length, 0);
  await app.fetchSilverDasherEnv();
  assert.equal(app.localPotInfo().alive, false);
  assert.equal(app.localPotInfo().etaSec, 1735);
  app._localPot = { 1976: { active: true, spawnTrusted: true, spawnEpoch: epoch - 15, lastSeen: epoch } };
  assert.equal(app.localPotInfo().alive, true);
  assert.equal(app.localPotInfo().anchorEpoch, epoch - 15);
});

test('overview, manual picker, Battle metadata and throttled kills use the same island', async () => {
  const { app, OC, calls, host, location, advance, document } = load();
  await app.fetchSilverDasher();
  await app.fetchSilverDasherEnv();
  app.fetchSilverDasherKills(true);
  assert.equal(calls.length, 2);
  OC.UI.renderDcPots(host, app._dc, false);
  assert.match(host.innerHTML, /data-sd-tracking="abc"/);
  assert.match(host.innerHTML, /雀#2/);
  location(0);
  OC.UI.renderBattlePanel(host, null, null, true);
  assert.match(host.innerHTML, /银山雀儿识别中/);
  assert.match(host.innerHTML, /button type="button" class="sd-island-btn" data-sd-select-tracking="abc"/);
  app.selectSdIslandManual('abc');
  await flush();
  assert.equal(app.mySdBindMode, 'manual');
  assert.equal(app.openPanel, 'battle');
  assert.match(calls[2], /kills\?w=2:/);
  assert.match(host.innerHTML, /战斗 · 雀#2/);
  assert.match(host.innerHTML, /data-sd-unbind/);
  assert.match(host.innerHTML, /报名 0:55/);
  assert.match(host.innerHTML, /8人/);
  assert.match(host.innerHTML, /71%/);
  assert.match(host.innerHTML, /已击杀 17\+/);
  assert.match(host.innerHTML, /已击杀 17</);
  assert.match(host.innerHTML, /约冷却 58:55/);
  assert.match(host.innerHTML, /class="bdg unk">—/);
  assert.match(host.innerHTML, /data-battle-filter="ready"[^>]*>[^<]*<b>0/);
  advance(19999);
  await app.fetchSilverDasherKills(true);
  assert.equal(calls.length, 3);
  advance(1);
  await app.fetchSilverDasherKills();
  assert.equal(calls.length, 4);
  const timer = { className: 'bdg gone', getAttribute: key => ({ 'data-tk': 'sd_cd', 'data-tv': epoch + 25 })[key] };
  document.querySelectorAll = () => [timer];
  assert.equal(OC.UI.tickPanel(), true);
  assert.equal(timer.className, 'bdg canpop');
  app.clearSdIslandManual();
  assert.equal(app.mySdTrackingId, null);
  assert.equal(OC.State.detail, null);
  app.closePanel();
  advance(20000);
  app.fetchSilverDasherKills(true);
  assert.equal(calls.length, 4);
});
