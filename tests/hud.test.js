const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

function load(storage = {}) {
  const elements = {};
  const timers = [];
  const OC = {
    Settings: { get: key => key === 'lang' ? 'en' : true },
    Overlay: { connected: true, inOccult: true, territoryId: 1346 },
    MAP: { territory: 1346, variant: 'surface', encounters: {} },
    TERRITORIES: { 1252: {}, 1346: {} },
    CES: {}, POTS: {}, FATES: {}, Api: {},
    localName: name => name,
  };
  const sandbox = {
    OC, document: { readyState: 'loading', addEventListener() {}, getElementById: id => elements[id] },
    setTimeout(fn, delay) { timers.push({ fn, delay }); return timers.length; },
    clearTimeout() {},
    localStorage: { getItem: k => storage[k], setItem(k, v) { storage[k] = v; } },
  };
  sandbox.window = sandbox;
  for (const name of ['i18n', 'pots', 'map', 'ui', 'main']) {
    const path = require.resolve('../js/' + name + '.js');
    vm.runInNewContext(fs.readFileSync(path, 'utf8'), sandbox, { filename: path });
  }
  return { OC, app: OC.App, elements, timers, sandbox };
}

test('visibility and host focus follow confirmed off-island zones only', () => {
  const { OC, app, elements, sandbox } = load();
  function node() {
    const classes = new Set();
    return {
      style: {},
      classList: {
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
        contains(name) { return classes.has(name); },
      },
    };
  }
  const doc = sandbox.document;
  doc.documentElement = node();
  doc.body = node();
  elements.app = node();
  elements.toasts = node();
  const anchors = node();
  doc.querySelector = selector => selector === '.resize-anchors' ? anchors : null;
  const focus = [];
  sandbox.OverlayPluginApi = { setAcceptFocus(value) { focus.push(value); } };

  function check(territoryId, inOccult, connected, hidden) {
    Object.assign(OC.Overlay, { territoryId, inOccult, connected, zoneName: '' });
    app.updateMapVisible();
    for (const root of [doc.documentElement, doc.body]) {
      assert.equal(root.classList.contains('outside-hidden'), hidden);
    }
    for (const el of [elements.app, elements.toasts, anchors]) {
      assert.equal(el.style.display, hidden ? 'none' : '');
    }
    assert.equal(focus.at(-1), !hidden);
  }

  check(null, false, true, false);
  check(0, false, true, false);
  check(1278, false, true, true);
  check(1278, false, true, true);
  check(1252, true, true, false);
  check(1278, false, true, true);
  check(1278, false, false, false);
  assert.deepEqual(focus, [true, false, true, false, true]);

  sandbox.OverlayPluginApi.setAcceptFocus = () => { throw Error('host unavailable'); };
  app.updateMapVisible();
  OC.Overlay.connected = true;
  assert.doesNotThrow(() => app.updateMapVisible());
  assert.equal(anchors.style.display, 'none');
});

test('off-island CSS removes all painted HUD roots and prevents pointer capture', () => {
  const css = fs.readFileSync(require.resolve('../css/style.css'), 'utf8');
  assert.match(css, /html, body, #app, \.map-layer\s*\{\s*pointer-events: none;/);
  assert.match(css, /\.rail, \.popover, \.chip, \.chips-active\s*\{\s*pointer-events: auto;/);
  assert.match(css, /html\.outside-hidden, html\.outside-hidden body\s*\{\s*pointer-events: none;\s*background: transparent;/);
  assert.match(css, /html\.outside-hidden #app, html\.outside-hidden #toasts, html\.outside-hidden \.resize-anchors\s*\{\s*display: none;\s*pointer-events: none;/);
});

test('SilverDasher island controls have keyboard focus and minimum click targets', () => {
  const css = fs.readFileSync(require.resolve('../css/style.css'), 'utf8');
  assert.match(css, /\.sd-island-btn,[^{]*\.sd-bind-btn\s*\{[^}]*min-height: 24px;[^}]*min-width: 24px;/);
  assert.match(css, /\.sd-island-btn:focus-visible, \.sd-bind-btn:focus-visible\s*\{\s*outline: 2px solid var\(--accent\); outline-offset: 2px;/);
});

test('skip off-island polls, clamp manual overview and ignore stale results', async () => {
  const { OC, app } = load();
  OC.Overlay.inOccult = false;
  OC.Overlay.territoryId = 920;
  const territories = [];
  OC.Api.fetchDcPots = async (_, __, territory) => {
    territories.push(territory);
    return [{ id: 12 }];
  };
  await app.fetchDc();
  assert.deepEqual(territories, []);
  app.openPanel = 'dcpots';
  const pending = app.fetchDc();
  app.resetIsland();
  await pending;
  assert.deepEqual(territories, [1346]);
  assert.equal(app._dcLoaded, false);
  assert.equal(app._dcRows.length, 0);
});

test('use overview row once and poll separately only on a miss', async () => {
  const { OC, app } = load();
  const row = { id: 99, tracker_id: 'current' };
  app.myIslandId = 'current';
  app.myIslandRowId = 99;
  app.resolveMyIsland = () => 'current';
  let polls = 0;
  const applied = [];
  app.pollMyIsland = () => polls++;
  app.applyIslandRecord = (record, id) => applied.push([record, id]);
  OC.Api.fetchDcPots = async () => [row];
  await app.fetchDc();
  assert.deepEqual(applied, [[row, 'current']]);
  assert.equal(polls, 0);
  OC.Api.fetchDcPots = async () => [];
  await app.fetchDc();
  assert.equal(polls, 1);
});

test('alerts share a tab lock, reset across islands and space audio only', () => {
  const storage = {};
  const { OC, app, timers } = load(storage);
  const other = load(storage);
  const shown = [], spoken = [];
  for (const ctx of [OC, other.OC]) {
    ctx.App.myIslandRowId = 7;
    ctx.CES[49] = { name: 'CE' };
    ctx.UI.toast = (_, message) => shown.push(message);
    ctx.UI.speak = message => { spoken.push(message); return true; };
    ctx.App.alertEncounter(49);
    ctx.App.alertEncounter(49);
  }
  assert.equal(shown.length, 1);
  app.fireAlert('pot', 'Pot', 'spawn:2072');
  assert.equal(shown.length, 2);
  assert.equal(spoken.length, 1);
  assert.equal(timers[0].delay, 3500);
  timers[0].fn();
  assert.equal(spoken[1], 'Pot');
  app.resetIsland();
  app.myIslandRowId = 8;
  app.alertEncounter(49);
  assert.equal(shown.length, 3);
  assert.equal(shown[2], shown[0]);
});

test('detail errors offer retry and recover on success', async () => {
  const { OC, app, elements } = load();
  const pop = elements.popover = {
    classList: { remove() {}, toggle() {} }, querySelector() {}, querySelectorAll: () => [],
  };
  for (const fetch of [async () => null, async () => { throw Error('offline'); }]) {
    OC.Api.fetchTrackerRow = fetch;
    await app.showIsland('row', 5);
    assert.match(pop.innerHTML, /data-retry>Retry/);
  }
  OC.Api.fetchTrackerRow = async () => ({ territory: 1346 });
  await app.showIsland('row', 5);
  assert.doesNotMatch(pop.innerHTML, /data-retry/);
  assert.match(pop.innerHTML, /battle-filters/);
});

test('chip ticks update time in place, coalesce layout and rebuild only on expiry', () => {
  const { OC, app, elements, sandbox } = load();
  let builds = 0, writes = 0, frames = 0;
  sandbox.requestAnimationFrame = () => frames++;
  OC.Pots.dcOverview = () => { builds++; return []; };
  app.resolveMyIsland = () => null;
  app.localPotInfo = () => null;
  for (const id of ['chip-conn', 'chip-pot']) {
    elements[id] = { classList: { toggle() {} }, set innerHTML(value) { writes++; } };
  }
  const now = Math.floor(Date.now() / 1000);
  const item = { nextEpoch: now + 120, lastUpdate: now - 10 };
  app._dcRows = [];
  const missing = { nextEpoch: now + 60, ago: 5 };
  app._dc = [item, missing];
  app.updateChips();
  app.updateChips();
  assert.equal(missing.ago, 5);
  assert.equal(writes, 2);
  assert.equal(frames, 1);
  assert.equal(builds, 0);
  assert.equal(item.etaSec + item.ago, 130);
  item.nextEpoch = now;
  app.updateChips();
  assert.equal(builds, 1);
});

test('map layers retain markup, filter floors and safely render edge pings', () => {
  const { OC, app, elements, timers } = load();
  const layers = {};
  const root = elements.mapLayer = { querySelector(key) {
    return layers[key] ||= { writes: 0, set innerHTML(value) { this.writes++; this.markup = value; } };
  } };
  OC.Overlay.playerPos = { x: 1, z: 2, h: NaN };
  OC.Radar = { mapTargets: () => [
    { x: 1, y: -71, z: 3, kind: 'bronze' }, { x: 1, y: -70, z: 3, kind: 'silver' },
  ] };
  OC.Treasure = { view: () => ({ active: true, territory: 1346, candidates: [{ x: 1, z: 2 }] }) };
  OC.MAP.encounters = { 49: [-1000, -1000], 50: [1000, 100] };
  OC.CES[49] = { name: '"<&>\'' };
  OC.State.highlights = [49];
  for (let i = 0; i < 2; i++) {
    for (const fn of ['updatePlayer', 'updateHighlights', 'updateTreasure', 'updateRadar', 'updateRoute']) OC.Map[fn](root);
    OC.Overlay.playerPos.x += 0.01;
  }
  for (const layer of Object.values(layers)) assert.equal(layer.writes, 1);
  assert.doesNotMatch(layers['.you-wrap'].markup, /NaN/);
  assert.match(layers['.hi-wrap'].markup, /y="116" text-anchor="start".*&quot;&lt;&amp;&gt;&#39;/);
  assert.match(layers['.radar-wrap'].markup, /radar-silver/);
  assert.doesNotMatch(layers['.radar-wrap'].markup, /radar-bronze/);
  assert.match(layers['.treasure-wrap'].markup, /treasure-candidate/);
  OC.MAP.variant = 'subterrane';
  OC.Map.updateRadar(root);
  OC.Map.updateTreasure(root);
  assert.match(layers['.radar-wrap'].markup, /radar-bronze/);
  assert.doesNotMatch(layers['.radar-wrap'].markup, /radar-silver/);
  assert.equal(layers['.treasure-wrap'].markup, '');
  app.pingEncounter(50);
  assert.match(layers['.hi-wrap'].markup, /hi-mark ping.*text-anchor="end"/);
  timers[0].fn();
  assert.doesNotMatch(layers['.hi-wrap'].markup, /hi-mark ping/);
  assert.deepEqual(OC.State.highlights, [49]);
});

test('preview patrol uses the selected map and Japanese zone labels', () => {
  const { OC, app } = load();
  OC.Overlay.territoryId = null;
  let zone;
  OC.Route = { open(id) { zone = id; } };
  app.toggleRouteGuide();
  assert.equal(zone, 1346);
  OC.Settings.get = () => 'ja';
  assert.equal(OC.i18n.t('title'), 'クレセントアイル');
  assert.equal(OC.i18n.t('in_occult'), 'クレセントアイル');
});

test('unbound tabs share spawn claims across generations and release only their own', () => {
  const storage = {};
  const first = load(storage), second = load(storage);
  const shown = [];
  for (const [tab, generation] of [[first, 1], [second, 3]]) {
    tab.app._locateGeneration = generation;
    tab.OC.UI.toast = (_, message) => shown.push(message);
    tab.OC.UI.speak = () => true;
    tab.app.fireAlert('ce', 'A', 'spawn:49');
  }
  assert.deepEqual(shown, ['A']);
  second.app.resetIsland();
  second.app.fireAlert('ce', 'A', 'spawn:49');
  assert.deepEqual(shown, ['A']);
  second.app.fireAlert('ce', 'B', 'spawn:50');
  first.app.resetIsland();
  first.app.fireAlert('ce', 'A', 'spawn:49');
  first.app.fireAlert('ce', 'B', 'spawn:50');
  assert.deepEqual(shown, ['A', 'B', 'A']);
});

test('only a full island reset closes expanded monster maps', () => {
  const { OC, app } = load();
  OC.State.expandedMonsters[49] = true;
  app.resetIsland(true);
  assert.equal(OC.State.expandedMonsters[49], true);
  app.resetIsland();
  assert.equal(OC.State.expandedMonsters[49], undefined);
});

test('a burst retains only the three newest toasts', () => {
  const { OC, elements, sandbox } = load();
  const children = [];
  elements.toasts = {
    appendChild(el) { children.push(el); },
    get firstElementChild() { return children[0]; },
    get childElementCount() { return children.length; },
  };
  sandbox.document.createElement = () => ({ remove() { children.splice(children.indexOf(this), 1); } });
  for (const message of ['A', 'B', 'C', 'D', 'E']) OC.UI.toast('ce', message, '');
  assert.deepEqual(children.map(el => el.innerHTML.match(/>(.)</)[1]), ['C', 'D', 'E']);
});
