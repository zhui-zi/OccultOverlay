const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let writes = 0;
let markup = '';
const activeBox = {
  get innerHTML() {
    return markup;
  },
  set innerHTML(value) {
    writes += 1;
    markup = value;
  },
};

let showActiveChips = true;
let alertAllEncounters = false;
let alertTower = false;
let alertPot = false;
let potAlertSeconds = [180];
let alertColors = {};
let treasureGuide = true;
let radarCoffers = true;
let radarCarrots = true;
let radarPinned = false;
let radarVoice = true;
const treasureEnabledCalls = [];
const radarEnabledCalls = [];
let currentLanguage = 'en';
let currentDataRegion = 'global';
const sandbox = {
  console,
  document: {
    readyState: 'loading',
    addEventListener() {},
    getElementById(id) {
      return id === 'chips-active' ? activeBox : null;
    },
  },
  OC: {
    CES: {
      49: { name: { en: 'Test CE' }, drops: [50974], weakness: ['fire'] },
      64: { name: { en: 'Test Tower' }, drops: [], type: 'tower' },
    },
    FATES: {
      2074: { name: { en: 'Test FATE' }, drops: [50974], weakness: ['ice'] },
    },
    POTS: {
      2072: { name: { en: 'Test Pot' }, side: 'north', territory: 1346, drops: [50974], weakness: ['lightning'] },
    },
    TERRITORIES: {
      1346: { towerId: 64 },
    },
    ITEMS: {
      47744: { name: { en: 'Test Demiatma 1' } },
      47745: { name: { en: 'Test Demiatma 2' } },
      47746: { name: { en: 'Test Demiatma 3' } },
      47747: { name: { en: 'Test Demiatma 4' } },
      47748: { name: { en: 'Test Demiatma 5' } },
      47749: { name: { en: 'Test Demiatma 6' } },
      50974: { name: { en: 'Test Dispeller' } },
      50975: { name: { en: 'Test Dispeller Beta' } },
      50976: { name: { en: 'Test Dispeller Gamma' } },
    },
    Overlay: {
      territoryId: 1346,
      playerDc: 103,
      playerWorld: 1177,
      connected: true,
      inOccult: true,
      memActive: {},
    },
    MAP: {
      territory: 1346,
    },
    Map: {
      updateHighlights() {},
      updateTreasure() {},
      updateRadar() {},
    },
    Radar: {
      targets() { return []; },
      setEnabled(value) { radarEnabledCalls.push(value); },
    },
    Pots: {
      merge(shared, local) {
        sandbox._lastPotMerge = {
          shared: Array.from(shared || []),
          local: Array.from(local || []),
        };
        return (shared || []).concat(local || []);
      },
      status(entries) {
        if (!entries || !entries.length) return null;
        const entry = entries[entries.length - 1];
        return {
          alive: entry.death_time <= 0 || entry.death_time < entry.spawn_time,
          nextEpoch: entry.spawn_time + 1800,
          etaSec: 1800,
          side: entry.fate_id === 2072 ? 'north' : 'south',
        };
      },
    },
    Settings: {
      get(key) {
        if (key === 'showActiveChips') return showActiveChips;
        if (key === 'alertAllEncounters') return alertAllEncounters;
        if (key === 'alertTower') return alertTower;
        if (key === 'alertPot') return alertPot;
        if (key === 'potAlertSeconds') return potAlertSeconds;
        if (key === 'alertColors') return alertColors;
        if (key === 'treasureGuide') return treasureGuide;
        if (key === 'radarCoffers') return radarCoffers;
        if (key === 'radarCarrots') return radarCarrots;
        if (key === 'radarPinned') return radarPinned;
        if (key === 'radarVoice') return radarVoice;
        if (key === 'lang') return currentLanguage;
        if (key === 'dataRegion') return currentDataRegion;
        return null;
      },
      set(key, value) {
        if (key === 'lang') currentLanguage = value;
        if (key === 'dataRegion') currentDataRegion = value;
        if (key === 'alertTower') alertTower = value;
        if (key === 'alertPot') alertPot = value;
        if (key === 'potAlertSeconds') potAlertSeconds = value;
        if (key === 'treasureGuide') treasureGuide = value;
        if (key === 'radarCoffers') radarCoffers = value;
        if (key === 'radarCarrots') radarCarrots = value;
        if (key === 'radarPinned') radarPinned = value;
        if (key === 'radarVoice') radarVoice = value;
      },
      getRaw(key) {
        if (key === 'lang') return currentLanguage;
        return null;
      },
    },
    Treasure: {
      setEnabled(value) { treasureEnabledCalls.push(value); },
      view() { return { active: false }; },
    },
    UI: {
      esc(value) {
        return String(value);
      },
      rewardSuffix() {
        return '';
      },
      weaknessIcons(values) {
        if (!values || !values.length) return '';
        return '<span class="weaknesses">' + values.map(value => '<i data-weakness="' + value + '"></i>').join('') + '</span>';
      },
    },
    i18n: {
      t(key) {
        return {
          notify_ce: 'CE', notify_fate: 'FATE', notify_pot: 'Pot', pot_north: 'N', pot_south: 'S',
          pot_pre_alert: 'Pot spawning soon', minute_short: 'min', second_short: 'sec',
          radar_empty: 'No coffer or carrot detected', radar_silver: 'Silver coffer', direction_east: 'East',
        }[key] || key;
      },
    },
    localName(value) {
      return value.en;
    },
  },
};
sandbox.window = sandbox;

for (const file of ['../js/history.js', '../js/main.js']) {
  const source = fs.readFileSync(require.resolve(file), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: file });
}

assert.equal(sandbox.OC.App.displayScale(1024, 600, 1), 0.9);
assert.equal(sandbox.OC.App.displayScale(1093, 614, 1.25), 0.9);
assert.equal(sandbox.OC.App.displayScale(1280, 720, 1), 0.95);
assert.equal(sandbox.OC.App.displayScale(1366, 768, 1), 0.95);
assert.equal(sandbox.OC.App.displayScale(1920, 1080, 1), 1);
assert.equal(sandbox.OC.App.displayScale(3840, 2160, 1), 1.5);
assert.equal(sandbox.OC.App.displayScale(3072, 1728, 1.25), 1, 'OS DPI scaling must not be applied twice');
assert.equal(sandbox.OC.App.effectiveUiScale(1, 3840, 2160, 1), 1.5);
assert.equal(sandbox.OC.App.effectiveUiScale(2, 3840, 2160, 1), 2, 'combined scaling must remain bounded');
assert.equal(sandbox.OC.App.effectiveUiScale(0.8, 1024, 600, 1), 0.8, 'small-screen scaling must remain readable');
for (let i = 0; i < 100; i += 1) {
  const delay = sandbox.OC.App.trackerCheckDelayMs();
  assert.ok(delay >= 2500 && delay < 4000, 'tracker lookup jitter must stay within the upstream range');
}
const trackerFingerprint = 'A'.repeat(64);
const trackerRecord = sandbox.OC.App.buildLocalTrackerRecord(trackerFingerprint, {
  fingerprint: trackerFingerprint,
  fateId: 2074,
  spawnEpoch: 1786123456,
});
assert.equal(trackerRecord.version, 'OccultOverlay-v73-dev');
assert.equal(trackerRecord.datacenter, 101, 'CN uploads must normalize to canonical datacenter 101');
assert.equal(trackerRecord.server, 1177);
assert.equal(trackerRecord.fate, 2074);
assert.equal(trackerRecord.fate_timestamp, 1786123456);
const unmatchedTrackerRecord = sandbox.OC.App.buildLocalTrackerRecord('B'.repeat(64), {
  fingerprint: trackerFingerprint,
  fateId: 2074,
  spawnEpoch: 1786123456,
});
assert.equal(unmatchedTrackerRecord.fate, undefined, 'debug fields must match the uploaded fingerprint');
assert.equal(unmatchedTrackerRecord.fate_timestamp, undefined);

const towerProgress = {
  fate_id: 64,
  spawn_time: -1,
  death_time: -1,
  last_seen: -1,
  state: 0,
  killed_ces: 0,
  killed_fates: 0,
};
sandbox.OC.App._island = { ce: [towerProgress], fate: [], pot: [] };
assert.equal(sandbox.OC.App.recordTowerCompletion(49), true);
const firstPendingTowerProgress = sandbox.OC.App._pendingTowerProgress;
assert.equal(sandbox.OC.App.recordTowerCompletion(2074), true);
assert.notEqual(
  sandbox.OC.App._pendingTowerProgress,
  firstPendingTowerProgress,
  'a later completion must not mutate the tower progress captured by an in-flight upload',
);
assert.equal(sandbox.OC.App.recordTowerCompletion(2072), true);
let towerUpload = sandbox.OC.App.localTrackerHistory([64], sandbox.OC.App._island.ce)[0];
assert.equal(towerUpload.killed_ces, 1, 'a completed CE must reduce the normal tower timer');
assert.equal(towerUpload.killed_fates, 2, 'FATEs and pots must share the one-minute reduction counter');
sandbox.OC.App._island = { ce: [{ ...towerProgress }], fate: [], pot: [] };
towerUpload = sandbox.OC.App.localTrackerHistory([64], sandbox.OC.App._island.ce)[0];
assert.equal(towerUpload.killed_ces, 1, 'a tracker refresh must not discard a pending tower reduction');
assert.equal(towerUpload.killed_fates, 2, 'pending FATE reductions must also survive a tracker refresh');
sandbox.OC.Overlay.memActive = { 64: true };
assert.equal(sandbox.OC.App.recordTowerCompletion(49), false, 'encounters during an active tower must not reduce its next cycle');
sandbox.OC.Overlay.memActive = {};
sandbox.OC.App._island.ce[0].state = 3;
sandbox.OC.App._island.ce[0].last_seen = Math.floor(Date.now() / 1000);
sandbox.OC.App._island.lastUpdate = sandbox.OC.App._island.ce[0].last_seen;
assert.equal(sandbox.OC.App.recordTowerCompletion(2074), false, 'shared active tower state must also block reductions');
sandbox.OC.App._island.ce[0].state = 0;
assert.equal(sandbox.OC.App.recordTowerCompletion(64), true);
towerUpload = sandbox.OC.App.localTrackerHistory([64], sandbox.OC.App._island.ce)[0];
assert.equal(towerUpload.killed_ces, 0, 'North Horn tower completion must reset CE reductions');
assert.equal(towerUpload.killed_fates, 0, 'North Horn tower completion must reset FATE reductions');
sandbox.OC.App._island.ce[0].state = 3;
assert.equal(sandbox.OC.App.recordTowerCompletion(2074), true, 'a completed tower must override stale shared active state');
towerUpload = sandbox.OC.App.localTrackerHistory([64], sandbox.OC.App._island.ce)[0];
assert.equal(towerUpload.killed_fates, 1, 'events after tower completion must count toward the new cycle');
sandbox.OC.Overlay.memMeta = {
  64: { active: false, spawnEpoch: 100, spawnTrusted: true, deathEpoch: 200, lastSeen: 200 },
};
towerUpload = sandbox.OC.App.localTrackerHistory([64], [{ ...towerProgress, state: 3, spawn_time: 100 }])[0];
assert.equal(towerUpload.state, 0, 'a local North Horn tower removal must clear stale shared active state');
sandbox.OC.App._island = null;
sandbox.OC.App._pendingTowerProgress = null;
sandbox.OC.Overlay.memMeta = {};
const ceDeadline = 1785643097;
sandbox.OC.Overlay.memMeta = {
  49: {
    active: true,
    ceStatus: 2,
    cePopTime: ceDeadline,
    lastSeen: ceDeadline - 10,
  },
};
const ceUpload = sandbox.OC.App.localTrackerHistory(
  [49],
  [{ fate_id: 49, state: 1, pop_time: ceDeadline - 60, spawn_time: -1, death_time: -1 }],
)[0];
assert.equal(ceUpload.state, 2);
assert.equal(ceUpload.pop_time, ceDeadline, 'CE phase deadline must be uploaded separately from spawn_time');
assert.equal(ceUpload.spawn_time, -1, 'CE phase deadline must never overwrite spawn_time');
sandbox.OC.Overlay.memMeta = {};
delete sandbox.OC.Overlay.playerDc;
assert.equal(sandbox.OC.App.showsCnDcOverview(), false);
assert.deepEqual(Array.from(sandbox.OC.App.trackerDatacenters()), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
assert.equal(sandbox.OC.App.isDatacenterInScope(3), true);
assert.equal(sandbox.OC.App.isDatacenterInScope(103), false);
sandbox.OC.Overlay.playerDc = 103;
assert.deepEqual(Array.from(sandbox.OC.App.trackerDatacenters()), [101, 102, 103, 104]);
assert.equal(sandbox.OC.App.isDatacenterInScope(103), true, 'detected CN DC must override a fresh origin setting');
currentLanguage = 'zh';
assert.equal(sandbox.OC.App.showsCnDcOverview(), false, 'language alone must not change the data region');
currentDataRegion = 'cn';
assert.equal(sandbox.OC.App.showsCnDcOverview(), true);
assert.deepEqual(Array.from(sandbox.OC.App.trackerDatacenters()), [101, 102, 103, 104]);
assert.equal(sandbox.OC.App.isDatacenterInScope(103), true);
assert.equal(sandbox.OC.App.isDatacenterInScope(3), false);
sandbox.OC.Overlay.playerDc = 3;
assert.deepEqual(Array.from(sandbox.OC.App.trackerDatacenters()), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
assert.equal(sandbox.OC.App.isDatacenterInScope(3), true, 'detected global DC must override the saved CN overview setting');
delete sandbox.OC.Overlay.playerDc;
currentLanguage = 'en';
assert.equal(sandbox.OC.App.showsCnDcOverview(), true, 'the selected data region must survive language changes');
currentDataRegion = 'global';

const originalRegionHandlers = {
  resetIsland: sandbox.OC.App.resetIsland,
  refreshRail: sandbox.OC.App.refreshRail,
  updateChips: sandbox.OC.App.updateChips,
  fetchDc: sandbox.OC.App.fetchDc,
};
const regionActions = [];
sandbox.OC.App.resetIsland = preserveLocal => regionActions.push(['reset', preserveLocal]);
sandbox.OC.App.refreshRail = () => regionActions.push(['rail']);
sandbox.OC.App.updateChips = () => regionActions.push(['chips']);
sandbox.OC.App.fetchDc = throttled => regionActions.push(['fetch', throttled]);
sandbox.OC.App.changeDataRegion('cn');
assert.equal(currentDataRegion, 'cn');
assert.deepEqual(regionActions, [['reset', true], ['rail'], ['chips'], ['fetch', true]]);
Object.assign(sandbox.OC.App, originalRegionHandlers);
currentDataRegion = 'global';

let detectedHostLanguage = null;
let appliedLanguageMode = null;
const originalChangeLanguage = sandbox.OC.App.changeLanguage;
sandbox.OC.Settings.setSystemLanguage = language => {
  detectedHostLanguage = language;
  return true;
};
sandbox.OC.App.changeLanguage = mode => { appliedLanguageMode = mode; };
currentLanguage = 'auto';
assert.equal(sandbox.OC.App.applySystemLanguage('Japanese'), true);
assert.equal(detectedHostLanguage, 'Japanese');
assert.equal(appliedLanguageMode, 'auto');
currentLanguage = 'en';
appliedLanguageMode = null;
assert.equal(sandbox.OC.App.applySystemLanguage('Japanese'), false, 'ACT language must not override an explicit UI language');
assert.equal(appliedLanguageMode, null);
sandbox.OC.App.changeLanguage = originalChangeLanguage;
delete sandbox.OC.Settings.setSystemLanguage;

const styles = fs.readFileSync(require.resolve('../css/style.css'), 'utf8');
const activeChipRule = styles.match(/\.chip\.chip-act\s*\{([^}]*)\}/);
assert.ok(activeChipRule, 'active capsule style must exist');
assert.match(activeChipRule[1], /backdrop-filter:\s*none/);
assert.match(activeChipRule[1], /background:\s*rgb\(14,\s*20,\s*30\)/);

const resizeAnchorRule = styles.match(/\.resize-anchor\s*\{([^}]*)\}/);
assert.ok(resizeAnchorRule, 'ACT resize anchors must exist');
assert.match(resizeAnchorRule[1], /width:\s*16px/);
assert.match(resizeAnchorRule[1], /height:\s*16px/);
assert.match(resizeAnchorRule[1], /rgba\(0,\s*0,\s*0,\s*0\.01\)/, 'resize anchors must paint a nonzero alpha');
assert.match(resizeAnchorRule[1], /pointer-events:\s*none/, 'resize anchors must not block overlay controls');
const resizeAnchorsRule = styles.match(/\.resize-anchors\s*\{([^}]*)\}/);
assert.ok(resizeAnchorsRule, 'ACT resize anchor layer must exist');
assert.match(resizeAnchorsRule[1], /position:\s*fixed/);
assert.match(resizeAnchorsRule[1], /inset:\s*0/, 'resize anchors must follow every viewport resize');
assert.match(resizeAnchorsRule[1], /pointer-events:\s*none/, 'resize anchor layer must not block overlay controls');
const treasureGuideRule = styles.match(/\.treasure-guide\s*\{([^}]*)\}/);
assert.ok(treasureGuideRule, 'treasure guide style must exist');
assert.match(treasureGuideRule[1], /width:\s*100%/, 'all guidance windows must share the stack width');
assert.match(treasureGuideRule[1], /background:\s*rgba\(14,\s*20,\s*30,\s*var\(--app-opacity\)\)/,
  'treasure guidance must follow the live opacity setting');
const scaledLeft = /left:\s*calc\(8px \/ var\(--ui-scale, 1\)\)/;
assert.match(styles.match(/\.chips\s*\{([^}]*)\}/)[1], scaledLeft);
assert.match(styles, /\.battle-filters\s*\{[^}]*top: -10px;[^}]*margin: -10px 0 6px/);
assert.match(styles, /@media \(max-height: 800px\)\s*\{\s*\.battle-filters\s*\{[^}]*top: -8px/);
const guideStackRule = styles.match(/\.guide-stack\s*\{([^}]*)\}/);
assert.ok(guideStackRule, 'shared guidance stack style must exist');
assert.match(guideStackRule[1], scaledLeft, 'guidance windows must stay against the left edge');
assert.match(guideStackRule[1], /width:\s*min\(248px/, 'guidance windows must match the fixed radar width');
assert.match(guideStackRule[1], /flex-direction:\s*column/, 'simultaneous guidance windows must stack vertically');
assert.match(styles, /\.route-guide\s*\{[^}]*--guide-color:\s*#70e7d2/,
  'patrol guidance must use the shared guide shell with its own accent');
assert.match(treasureGuideRule[1], /pointer-events:\s*none/,
  'guidance panels must keep the map clickable outside their action buttons');
const routeDockRule = styles.match(/\.route-dock\s*\{([^}]*)\}/);
assert.ok(routeDockRule, 'patrol guide dock style must exist');
assert.match(routeDockRule[1], /position:\s*absolute/);
assert.match(routeDockRule[1], /top:\s*100%/, 'patrol guidance must default below the available page');
assert.match(routeDockRule[1], /pointer-events:\s*none/, 'the patrol dock must not create a full-width click blocker');
assert.match(styles, /\.route-dock \.route-guide\s*\{[^}]*zoom:\s*var\(--ui-scale,\s*1\)/,
  'patrol content scaling must not move its dock above the map edge');
assert.match(styles, /\.route-transition-step\s*\{[^}]*grid-template-columns:\s*22px minmax\(0,\s*1fr\)/,
  'patrol transitions must keep numbered instructions inside the guide width');
const radarPanelRule = styles.match(/\.radar-panel\s*\{([^}]*)\}/);
assert.ok(radarPanelRule, 'radar panel style must exist');
assert.match(radarPanelRule[1], scaledLeft, 'radar guidance must stay against the left edge');
assert.match(radarPanelRule[1], /width:\s*min\(248px/, 'the fixed radar must be 20% narrower');
assert.match(radarPanelRule[1], /background:\s*rgba\(14,\s*20,\s*30,\s*var\(--app-opacity\)\)/,
  'radar guidance must follow the live opacity setting');
const radarRowRule = styles.match(/\.radar-row\s*\{([^}]*)\}/);
assert.ok(radarRowRule, 'radar row style must exist');
assert.match(radarRowRule[1], /grid-template-columns:\s*22px 24px minmax\(0,\s*1fr\)/,
  'narrow radar rows must keep the label and bearing inside the panel');
assert.match(styles, /#app\.no-map \.radar-panel:not\(\.pinned\)\s*\{\s*display:\s*none;/,
  'collapsing the map must hide an unpinned radar');
assert.doesNotMatch(styles, /\.toast-radar\s*\{[^}]*border-left/,
  'radar alert popups must not use a left accent stripe');
const toastsRule = styles.match(/(?:^|\n)#toasts\s*\{([^}]*)\}/);
assert.ok(toastsRule, 'toast container style must exist');
assert.match(toastsRule[1], scaledLeft, 'popup notifications must stay against the left edge');
assert.match(toastsRule[1], /align-items:\s*flex-start/, 'stacked notifications must share a left edge');
assert.doesNotMatch(toastsRule[1], /translateX/, 'left-aligned notifications must not retain centering transform');
const mapLayerRule = styles.match(/\.map-layer\s*\{([^}]*)\}/);
assert.ok(mapLayerRule, 'map layer style must exist');
assert.match(mapLayerRule[1], /right:\s*56px/, 'the map must stop before the right-side control rail');
const railRule = styles.match(/\.rail\s*\{([^}]*)\}/);
assert.ok(railRule, 'right-side control rail style must exist');
for (const edge of ['top', 'right', 'bottom']) {
  assert.ok(railRule[1].includes(edge + ': calc(8px / var(--ui-scale, 1))'));
}
assert.match(railRule[1], /background:\s*rgba\(0,\s*0,\s*0,\s*0\.01\)/,
  'the control rail must keep a nonzero alpha hit target for locked Browsingway overlays');
assert.match(styles, /\.rbtn-icon\s*\{[^}]*width:\s*30px[^}]*height:\s*30px/, 'rail icons must fit inside the circular controls');
assert.doesNotMatch(styles, /\.rail-tool-group\s*\{/,
  'the survey, patrol, and CN pot controls must use the normal rail layout');
assert.match(styles, /\.rbtn\[data-layer="potN"\]\s*\{[^}]*--pot-label:\s*'N'/,
  'the north Magic Pot control must carry an N marker');
assert.match(styles, /\.rbtn\[data-layer="potS"\]\s*\{[^}]*--pot-label:\s*'S'/,
  'the south Magic Pot control must carry an S marker');
assert.match(styles, /\.rbtn\[data-layer="reroll"\]\s*\{[^}]*--pot-direction:\s*#8b3fc0/,
  'the reroll control must carry a distinct badge color');
assert.match(styles, /\.rbtn\[data-layer\^="pot"\]::after,\s*\.rbtn\[data-layer="reroll"\]::after\s*\{[^}]*border-radius:\s*50%[^}]*background:\s*var\(--pot-direction\)[^}]*color:\s*#fff/,
  'Magic Pot and reroll markers must use matching solid circular badges');
assert.match(styles, /\.rbtn\[data-layer="reroll"\]::after\s*\{\s*content:\s*attr\(data-layer-label\)/,
  'the reroll badge must read its localized marker');
const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
assert.equal((index.match(/class="resize-anchor /g) || []).length, 4, 'all four ACT resize corners must remain hit-testable');
assert.match(index, /js\/treasure\.js\?v=156/, 'the treasure state machine must load in the overlay');
assert.match(index, /js\/radar\.js\?v=156/, 'the radar state machine must load in the overlay');
assert.match(index, /js\/route\.js\?v=156/, 'the patrol state machine must load in the overlay');
assert.ok(index.indexOf('data/mapPoints.js?v=156') < index.indexOf('js/treasure.js?v=156'), 'treasure points must load before guidance');
assert.ok(index.indexOf('data/treasureRoutes.js?v=156') < index.indexOf('js/route.js?v=156'), 'patrol points must load before route planning');
assert.ok(index.indexOf('js/route.js?v=156') < index.indexOf('js/map.js?v=156'), 'patrol state must load before map rendering');
assert.ok(index.indexOf('js/radar.js?v=156') < index.indexOf('js/map.js?v=156'), 'radar state must load before map rendering');
const mapSource = fs.readFileSync(require.resolve('../js/map.js'), 'utf8');
const layerSandbox = {};
layerSandbox.window = layerSandbox;
vm.runInNewContext(mapSource, layerSandbox, { filename: '../js/map.js' });
assert.deepEqual(JSON.parse(JSON.stringify(layerSandbox.OC.MAP_LAYERS.map(layer => [layer.key, layer.icon]))), [
  ['bronze', 'assets/map-icons/bronze-treasure.png'],
  ['silver', 'assets/map-icons/silver-treasure.png'],
  ['potN', 'assets/map-icons/magic-pot.png'],
  ['potS', 'assets/map-icons/magic-pot.png'],
  ['reroll', 'assets/map-icons/reroll.png'],
  ['bunny', 'assets/map-icons/carrot.png'],
  ['survey', 'assets/map-icons/survey-point.png'],
], 'rail controls must use the upstream Fast Switch game icons');
Array.from(new Set(layerSandbox.OC.MAP_LAYERS.map(layer => layer.icon))).forEach(iconPath => {
  const icon = fs.readFileSync(require.resolve('../' + iconPath));
  assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', iconPath + ' must be a bundled PNG');
});
const mainSource = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
const i18nSource = fs.readFileSync(require.resolve('../js/i18n.js'), 'utf8');
['卡纳克城塞', '沉没圣堂前', '腐坏的街道前', '浮游遗迹', '妖火渔村'].forEach(name => {
  assert.match(i18nSource, new RegExp(name), name + ' must use the local Dalamud game name');
});
assert.match(mainSource, /data-treasure-close[\s\S]+?OC\.Treasure\.dismiss/, 'the treasure close button must dismiss only the current guide');
assert.match(mainSource, /data-route-close[\s\S]+?OC\.Route\.pause/, 'the patrol close button must pause only its guide');
assert.match(mainSource, /id="guide-stack"[\s\S]+?id="treasure-guide"[\s\S]+?id="route-dock"[\s\S]+?id="route-guide"/,
  'Magic Pot guidance must float while patrol guidance uses a separate bottom dock');
assert.doesNotMatch(index, /js\/ce\.js|\?v=151/);
assert.match(styles, /prefers-reduced-motion: reduce/);
assert.match(styles, /color-chk:has\(input:focus-visible\)/);
assert.match(mainSource, /class="rbtn-icon"[^>]+esc\(l\.icon\)/, 'rail controls must render local icon images');
assert.doesNotMatch(mainSource, /OC\.iconUrl\(l\.icon\)/, 'rail controls must not depend on a remote icon service');
assert.match(mainSource, /l\.key === 'reroll'[^\n]+OC\.i18n\.t\('layer_short_reroll'\)/,
  'the reroll icon must render its localized short marker');
assert.match(mainSource, /if \(l\.key === 'survey'\) treasureTools \+= button;/,
  'the survey control must stay adjacent to the patrol controls');
assert.match(mainSource, /h \+= treasureTools;\s+h \+= '<div class="rail-div"><\/div>';/,
  'the three treasure controls must render as normal rail siblings before settings');
assert.doesNotMatch(mainSource, /data-rail-group="treasure-tools"/,
  'the three controls must not use a shared visual container');
assert.ok(mainSource.indexOf('data-route-toggle') < mainSource.indexOf('data-panel="dcpots"'),
  'the patrol button must appear immediately above the pot overview button');
assert.match(mainSource, /data-route-toggle[\s\S]+?assets\/map-icons\/treasure-patrol\.png/, 'the patrol button must use its generated icon');
assert.doesNotMatch(mainSource, /openPanel\s*===\s*'route'/, 'patrol guidance must not use the full popover lifecycle');
assert.match(mainSource, /data-panel="dcpots"[\s\S]+?assets\/map-icons\/pot-overview\.png/, 'the pot overview button must use its generated icon');
for (const panelIcon of ['treasure-patrol.png', 'pot-overview.png']) {
  const image = fs.readFileSync(require.resolve('../assets/map-icons/' + panelIcon));
  assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', panelIcon + ' must be a bundled PNG');
  assert.equal(image.readUInt32BE(16), 128, panelIcon + ' must retain a high-density square export');
  assert.equal(image.readUInt32BE(20), 128, panelIcon + ' must retain a high-density square export');
}
assert.match(mapSource, /preserveAspectRatio="xMidYMin meet"/,
  'the map must stay horizontally centered and align below the top overlays');
assert.match(mapSource, /OC\.Radar\.mapTargets\(\)/, 'the map must read the persisted discovery target list');
assert.doesNotMatch(mapSource, /slice\(0,\s*3\)/, 'the fixed-panel row limit must not affect map markers');
assert.match(mapSource, /class="treasure-wrap"/, 'the map must include a dedicated dynamic treasure layer');
assert.match(mapSource, /OC\.Treasure\.view\(\)/, 'the dynamic treasure layer must read the live candidate set');
assert.match(mapSource, /treasure-target-ring/, 'the selected treasure target must stand out from other candidates');
assert.match(mapSource, /class="route-wrap"/, 'the map must include a dedicated patrol layer');
assert.match(mapSource, /OC\.Route\.mapView\(\)/, 'the patrol layer must read the current ordered route');

const radarClasses = new Set(['hidden']);
const radarHost = {
  innerHTML: '',
  style: {},
  classList: {
    add(name) { radarClasses.add(name); },
    remove(name) { radarClasses.delete(name); },
    toggle(name, enabled) { if (enabled) radarClasses.add(name); else radarClasses.delete(name); },
    contains(name) { return radarClasses.has(name); },
  },
  getBoundingClientRect() {
    const top = Number.parseFloat(this.style.top || '0') || 0;
    return { top, bottom: top + 80, left: 8, right: 256, width: 248, height: 80 };
  },
};
const statusChips = {
  offsetTop: 8,
  offsetHeight: 30,
  getBoundingClientRect() { return { top: 8, bottom: 38, height: 30 }; },
};
let guideStackHidden = true;
let guideStackHeight = 0;
const guideStackHost = { style: {},
  offsetTop: 52,
  get offsetHeight() { return guideStackHeight; },
  classList: { contains(name) { return name === 'hidden' && guideStackHidden; } },
  getBoundingClientRect() { return { top: 52, bottom: 52 + guideStackHeight, left: 8, right: 256, width: 248, height: guideStackHeight }; },
};
let routeDockHidden = true;
let routeDockHeight = 0;
const routeDockHost = {
  style: {},
  get offsetHeight() { return routeDockHeight; },
  classList: { contains(name) { return name === 'hidden' && routeDockHidden; } },
  getBoundingClientRect() { return { top: 720 - routeDockHeight, bottom: 720, height: routeDockHeight }; },
};
const mapHost = {
  style: {},
  getBoundingClientRect() {
    const top = Number.parseFloat(this.style.top || '0') || 0;
    const bottomInset = Number.parseFloat(this.style.bottom || '0') || 0;
    const left = Number.parseFloat(this.style.left || '0') || 0;
    const right = Number.parseFloat(this.style.right || '56') || 56;
    return { top, bottom: 720 - bottomInset, left, right: appWidth - right, width: appWidth - left - right, height: 720 - top - bottomInset };
  },
};
let appWidth = 1280;
let popoverHidden = true;
const popoverHost = { style: {},
  classList: { contains(name) { return name === 'hidden' && popoverHidden; } },
  getBoundingClientRect() { return { top: 52, bottom: 712, left: appWidth - 348, right: appWidth - 8, width: 340, height: 660 }; },
};
let noMap = false;
const appHost = {
  classList: { contains(name) { return name === 'no-map' && noMap; } },
  getBoundingClientRect() { return { top: 0, left: 0, right: appWidth, width: appWidth, height: 720 }; },
};
const radarTarget = {
  id: '40000001', kind: 'silver', slot: 1, labelKey: 'radar_silver',
  bearing: 73.2, absoluteKey: 'direction_east', distance: 42.44,
};
const originalGetElementById = sandbox.document.getElementById;
const originalRadarTargets = sandbox.OC.Radar.targets;
sandbox.document.getElementById = id => ({
  app: appHost,
  mapLayer: mapHost,
  'radar-panel': radarHost,
  'status-chips': statusChips,
  'guide-stack': guideStackHost,
  'route-dock': routeDockHost,
  popover: popoverHost,
}[id] || originalGetElementById(id));
sandbox.OC.Radar.targets = () => [radarTarget];
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), false);
assert.equal(mapHost.style.left, '264px', 'a visible radar must reserve map space on the left');
assert.equal(mapHost.style.bottom, '0px', 'a wide overlay must keep the full map height');
assert.match(radarHost.innerHTML, /transform:rotate\(73\.2deg\)/, 'radar arrows must use the exact live bearing');
assert.match(radarHost.innerHTML, />East</);
assert.match(radarHost.innerHTML, />42\.4 m</);

const priorityTargets = [
  { id: 'bronze-near', kind: 'bronze', slot: 2, labelKey: 'radar_bronze', bearing: 0, absoluteKey: 'direction_north', distance: 5 },
  { id: 'silver-far', kind: 'silver', slot: 1, labelKey: 'radar_silver', bearing: 0, absoluteKey: 'direction_north', distance: 30 },
  { id: 'carrot-far', kind: 'carrot', slot: 0, labelKey: 'radar_carrot', bearing: 0, absoluteKey: 'direction_north', distance: 50 },
  { id: 'silver-near', kind: 'silver', slot: 3, labelKey: 'radar_silver', bearing: 0, absoluteKey: 'direction_north', distance: 10 },
  { id: 'carrot-near', kind: 'carrot', slot: 0, labelKey: 'radar_carrot', bearing: 0, absoluteKey: 'direction_north', distance: 20 },
];
sandbox.OC.Radar.targets = () => priorityTargets;
sandbox.OC.App.updateRadar();
assert.equal((radarHost.innerHTML.match(/class="radar-row /g) || []).length, 3,
  'the fixed radar must render at most three rows');
assert.match(radarHost.innerHTML, /<b>5<\/b>/, 'the radar header must retain the full detected count');
assert.ok(radarHost.innerHTML.indexOf('20.0 m') < radarHost.innerHTML.indexOf('50.0 m'),
  'nearer carrots must render first');
assert.ok(radarHost.innerHTML.indexOf('50.0 m') < radarHost.innerHTML.indexOf('10.0 m'),
  'carrots must outrank closer silver coffers');
assert.doesNotMatch(radarHost.innerHTML, /5\.0 m/, 'bronze coffers must yield to carrots and silver coffers');

sandbox.OC.Radar.targets = () => [];
radarPinned = true;
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), true, 'pinning must not show an empty radar while the map is expanded');
assert.equal(radarClasses.has('pinned'), true);
assert.equal(radarHost.innerHTML, '');
assert.equal(radarHost.style.top, '', 'pinning must not change radar placement while the map is visible');
assert.equal(radarHost.style.bottom, '');
assert.equal(mapHost.style.top, '46px', 'the map must remain below the top status chips');
assert.equal(mapHost.style.bottom, '0px', 'pinning must not change map placement while the map is visible');
assert.equal(mapHost.style.left, '0px', 'a hidden radar must release its map safe area');
assert.equal(mapHost.style.right, '56px', 'the control rail must retain its map safe area');
sandbox.OC.Radar.targets = () => [radarTarget];
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), false, 'targets must remain visible while the map is expanded');
appWidth = 600;
sandbox.OC.App.updateRadarPlacement();
assert.equal(mapHost.style.left, '0px', 'a narrow overlay must not sacrifice map width for radar');
assert.equal(mapHost.style.bottom, '96px', 'a narrow overlay must dock radar below the map');
assert.equal(radarClasses.has('dock-bottom'), true);
appWidth = 1280;
guideStackHidden = false;
guideStackHeight = 100;
sandbox.OC.App.updateRadarPlacement();
assert.equal(radarHost.style.top, '', 'an active Magic Pot guide must not move the bottom-aligned radar');
assert.equal(mapHost.style.top, '46px', 'an active Magic Pot guide must preserve the map top edge');
assert.equal(mapHost.style.bottom, '0px');
assert.equal(mapHost.style.left, '264px', 'guidance and radar panels must share one left-side map safe area');
assert.equal(radarClasses.has('dock-bottom'), false);
guideStackHeight = 208;
routeDockHidden = false;
routeDockHeight = 208;
sandbox.OC.App.updateRadarPlacement();
assert.equal(mapHost.style.top, '46px', 'the patrol dock must not move the top edge of the map');
assert.equal(mapHost.style.bottom, '0px', 'the patrol guide must not resize the map');
assert.equal(routeDockHost.style.top, '262px', 'landscape patrol must stack below treasure');
assert.equal(guideStackHost.style.top, '46px');
assert.ok(parseFloat(routeDockHost.style.top) + routeDockHeight < 720 - 96);
guideStackHidden = true;
sandbox.OC.Radar.targets = () => [];
sandbox.OC.App.updateRadar();
popoverHidden = false;
sandbox.OC.App.updateMapPlacement();
assert.equal(mapHost.style.left, '264px', 'patrol alone reserves a left column');
assert.equal(mapHost.style.right, '356px', 'an open detail panel must reserve map space on the right');
appWidth = 560;
sandbox.OC.App.updateMapPlacement();
assert.equal(mapHost.style.right, '56px', 'float popover above a narrow map');
assert.equal(routeDockHost.style.top, '46px');
popoverHidden = true;
appWidth = 480;
sandbox.OC.App.updateMapPlacement();
assert.equal(routeDockHost.style.top, '478px', 'portrait patrol can fit below the map');
assert.equal(mapHost.style.left, '0px');
appWidth = 1280;
routeDockHidden = true;
sandbox.document.querySelector = () => ({ getBoundingClientRect: () => ({ left: 1170, width: 94 }) });
let toastBottom;
sandbox.document.documentElement = { style: { setProperty(key, value) { toastBottom = value; } } };
sandbox.OC.App._uiScale = 2;
sandbox.OC.Radar.targets = () => [radarTarget];
sandbox.OC.App.updateRadar();
assert.equal(mapHost.style.right, '118px');
assert.equal(toastBottom, '48px');
assert.equal(guideStackHost.style.top, '23px');
assert.equal(popoverHost.style.top, '23px');
assert.equal(popoverHost.style.right, '61px');
sandbox.OC.App._uiScale = 1;
delete sandbox.document.querySelector;
delete sandbox.document.documentElement;
appWidth = 420;
guideStackHidden = false;
routeDockHidden = false;
popoverHidden = false;
sandbox.OC.App.updateMapPlacement();
assert.ok(parseFloat(guideStackHost.style.top) >= 46 + parseFloat(popoverHost.style.maxHeight));
assert.ok(parseFloat(routeDockHost.style.top) >= parseFloat(guideStackHost.style.top) + parseFloat(guideStackHost.style.maxHeight));
assert.ok(mapHost.getBoundingClientRect().width > 220);
assert.ok(mapHost.getBoundingClientRect().height > 0);
appWidth = 1280;
guideStackHidden = routeDockHidden = popoverHidden = true;
noMap = true;
sandbox.OC.Radar.targets = () => [];
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), true, 'a pinned radar must stay hidden when no target is detected');
assert.equal(radarHost.innerHTML, '');
assert.equal(radarHost.style.top, '46px', 'guide windows must not move the pinned radar');
assert.equal(radarHost.style.bottom, 'auto');
assert.equal(mapHost.style.bottom, '0px', 'a collapsed map must not retain the hidden patrol dock space');
sandbox.OC.Radar.targets = () => [radarTarget];
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), false, 'a pinned radar with targets must remain visible when the map is collapsed');
guideStackHeight = 0;
radarPinned = false;
sandbox.OC.App.updateRadar();
assert.equal(radarClasses.has('hidden'), true, 'an unpinned radar must collapse with the map even when a target exists');
assert.equal(mapHost.style.top, '46px', 'bottom radar panels must not move the map');
assert.equal(mapHost.style.bottom, '0px');

const radarAlerts = [];
const originalFireAlert = sandbox.OC.App.fireAlert;
sandbox.OC.App.fireAlert = (...args) => radarAlerts.push(args);
radarVoice = false;
sandbox.OC.App.alertRadar(radarTarget);
assert.equal(radarAlerts.length, 0, 'disabling radar voice must leave the visible radar silent');
radarVoice = true;
sandbox.OC.App.alertRadar(radarTarget);
assert.deepEqual(radarAlerts, [['radar', 'Silver coffer · East · 42.4 m', 'radar:40000001']]);
sandbox.OC.App.fireAlert = originalFireAlert;
sandbox.OC.Radar.targets = originalRadarTargets;
sandbox.document.getElementById = originalGetElementById;

sandbox.OC.State.highlights = [49, 64, 2074, 2072];
sandbox.OC.App.updateActive();
assert.equal(writes, 1);
assert.match(markup, /Test CE/);
assert.match(markup, /Test FATE/);
assert.match(markup, /Test Pot/);
assert.match(markup, /data-weakness="fire"/, 'CE capsules must include weakness icons');
assert.match(markup, /data-weakness="ice"/, 'FATE capsules must include weakness icons');
assert.doesNotMatch(markup, /data-weakness="lightning"/, 'pot capsules must not gain FATE\/CE weakness icons');
assert.doesNotMatch(markup, /Test Tower/, 'Forked Towers must not appear in the active CE overview');

sandbox.OC.App.updateActive();
assert.equal(writes, 1, 'unchanged capsules must keep their DOM nodes');

sandbox.OC.State.highlights = [49];
sandbox.OC.App.updateActive();
assert.equal(writes, 2, 'a real state change must update the capsules');

showActiveChips = false;
sandbox.OC.App.updateActive();
assert.equal(writes, 3);
assert.equal(markup, '');

sandbox.OC.App.updateActive();
assert.equal(writes, 3, 'the hidden state must not be rewritten every tick');

showActiveChips = true;
alertTower = true;
sandbox.OC.State.highlights = [64];
sandbox.OC.App.updateActive();
assert.match(markup, /Test Tower/, 'the tower option must show active Forked Tower capsules');
alertTower = false;
sandbox.OC.State.highlights = [];
sandbox.OC.App._highlightMissingSince = {};
sandbox.OC.Overlay.memActive = { 2074: true };
const trackerNow = Math.floor(Date.now() / 1000);
sandbox.OC.App._island = {
  lastUpdate: trackerNow,
  ce: [{ fate_id: 49, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
  fate: [{ fate_id: 2074, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
  pot: [{ fate_id: 2072, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [49, 2074],
  'connected North Horn must merge strict-island cloud CE when CEDirector is unavailable',
);
sandbox.OC.State.highlights = [];
sandbox.OC.App._highlightMissingSince = {};
sandbox.OC.Overlay.memActive = {};
sandbox.OC.Overlay.memMeta = {
  49: { active: false, directorSeen: true, directorActive: false, source: 'CEDirector' },
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [],
  'an ended local CEDirector state must suppress a stale active cloud CE',
);
sandbox.OC.State.highlights = [];
sandbox.OC.App._highlightMissingSince = {};
sandbox.OC.Overlay.memActive = {};
sandbox.OC.Overlay.memMeta = {};
sandbox.OC.App._island = {
  lastUpdate: trackerNow,
  ce: [{ fate_id: 64, spawn_time: 0, death_time: 0, last_seen: trackerNow, state: 3 }],
  fate: [],
  pot: [],
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [64],
  'a non-inactive tracker state must mark a Forked Tower active without spawn_time',
);
sandbox.OC.State.highlights = [49, 2074];
sandbox.OC.App._highlightMissingSince = {};
sandbox.OC.Overlay.memActive = {};
sandbox.OC.App._island = { ce: [], fate: [], pot: [] };
sandbox.OC.App.updateActive();
const writesBeforeTransientDrop = writes;
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [49, 2074],
  'one missing director/cloud sample must not remove active capsules',
);
assert.equal(writes, writesBeforeTransientDrop, 'a transient drop must not rebuild active capsules');
sandbox.OC.Overlay.memActive = { 2074: true };
sandbox.OC.App._island = {
  lastUpdate: trackerNow,
  ce: [{ fate_id: 49, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
  fate: [],
  pot: [],
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(Array.from(sandbox.OC.State.highlights), [49, 2074]);
sandbox.OC.Overlay.memActive = {};
sandbox.OC.App._island = { ce: [], fate: [], pot: [] };
sandbox.OC.App._highlightMissingSince = {
  49: Date.now() - 10000,
  2074: Date.now() - 10000,
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [49, 2074],
  'two missed tracker refreshes must not remove active capsules',
);
sandbox.OC.App._highlightMissingSince = {
  49: Date.now() - 15001,
  2074: Date.now() - 15001,
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [],
  'a continuously absent encounter must disappear after the grace period',
);
sandbox.OC.State.highlights = [49];
sandbox.OC.App._highlightMissingSince = { 49: Date.now() - 7001 };
sandbox.OC.Overlay.memMeta = {
  49: { active: false, directorSeen: true, directorActive: false, source: 'CEDirector' },
};
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights),
  [],
  'an authoritative director end must retain the shorter removal grace',
);

sandbox.OC.Overlay.memActive = { 2074: true };
sandbox.OC.App._island = {
  lastUpdate: trackerNow,
  ce: [{ fate_id: 49, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
  fate: [{ fate_id: 2074, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
  pot: [{ fate_id: 2072, spawn_time: 100, death_time: -1, last_seen: trackerNow }],
};
sandbox.OC.App.refreshHighlights();
sandbox.OC.Overlay.connected = false;
sandbox.OC.App.refreshHighlights();
assert.deepEqual(
  Array.from(sandbox.OC.State.highlights).sort((a, b) => a - b),
  [49, 2072, 2074],
  'disconnected mode may use every shared active event',
);

const cloudPot = { fate_id: 2072, spawn_time: 100, death_time: 110, last_seen: 110 };
const originalInstanceEvidence = sandbox.OC.App.instanceEvidence;
const originalTrackerContext = sandbox.OC.App.trackerContext;
const strictFateHistory = [
  { fate_id: 2074, spawn_time: 1000, death_time: 1100, last_seen: 1100 },
  { fate_id: 2075, spawn_time: 1200, death_time: 1300, last_seen: 1300 },
  { fate_id: 2076, spawn_time: 800, death_time: 900, last_seen: 900 },
];
const strictEvidence = {
  fingerprint: 'CURRENT-INSTANCE',
  fingerprints: ['CURRENT-INSTANCE'],
  events: [{ fateId: 2074, spawnEpoch: 1000 }],
  ends: [{ fateId: 2075, deathEpoch: 1300 }, { fateId: 2076, deathEpoch: 900 }],
};
const ceBindingStatus = sandbox.OC.App.islandBindingEvidenceStatus(
  { cePhases: [{ fateId: 49, status: 2, popTime: ceDeadline }], events: [], ends: [] },
  { ce: [{ fate_id: 49, state: 2, pop_time: ceDeadline }], fate: [], pot: [] },
  '',
);
assert.equal(ceBindingStatus.ceMatched, 1);
assert.equal(ceBindingStatus.authorized, false, 'one CE phase signature must remain provisional');
const twoCeBindingStatus = sandbox.OC.App.islandBindingEvidenceStatus(
  {
    cePhases: [
      { fateId: 49, status: 2, popTime: ceDeadline },
      { fateId: 50, status: 1, popTime: ceDeadline + 300 },
    ],
    events: [],
    ends: [],
  },
  {
    ce: [
      { fate_id: 49, state: 2, pop_time: ceDeadline },
      { fate_id: 50, state: 1, pop_time: ceDeadline + 300 },
    ],
    fate: [],
    pot: [],
  },
  '',
);
assert.equal(twoCeBindingStatus.ceMatched, 2);
assert.equal(twoCeBindingStatus.authorized, true, 'two independent CE phase signatures may authorize a binding');
const exactBindingStatus = sandbox.OC.App.islandBindingEvidenceStatus(
  {
    fingerprint: 'EXACT-FATE',
    fingerprintQuality: 'exact',
    events: [{ fateId: 2074, spawnEpoch: 1000, quality: 'exact' }],
    ends: [],
  },
  { ce: [], fate: [{ fate_id: 2074, spawn_time: 1000 }], pot: [] },
  'EXACT-FATE',
);
assert.equal(exactBindingStatus.authorized, true, 'one real StartTimeEpoch fingerprint must authorize a binding');
assert.equal(
  sandbox.OC.App.localEvidenceReadyForCreation({ fingerprintQuality: 'exact', events: [] }),
  true,
  'one real StartTimeEpoch may create a missing tracker after the normal retry',
);
sandbox.OC.FATES[2075] = { name: { en: 'Second Test FATE' }, drops: [] };
const strongBindingStatus = sandbox.OC.App.islandBindingEvidenceStatus(
  {
    events: [
      { fateId: 2074, spawnEpoch: 1000, quality: 'direct' },
      { fateId: 2075, spawnEpoch: 1200, quality: 'direct' },
    ],
    ends: [],
  },
  {
    ce: [],
    fate: [
      { fate_id: 2074, spawn_time: 1000 },
      { fate_id: 2075, spawn_time: 1200 },
    ],
    pot: [],
  },
  '',
);
assert.equal(strongBindingStatus.strongMatched, 2);
assert.equal(strongBindingStatus.preciseMatched, 2);
assert.equal(strongBindingStatus.authorized, true, 'two post-baseline direct FATE Adds must authorize a binding');
assert.equal(
  sandbox.OC.App.localEvidenceReadyForCreation({
    events: [{ fateId: 2074, quality: 'direct' }, { fateId: 2075, quality: 'direct' }],
  }),
  true,
  'two post-baseline direct FATE Adds may create a missing tracker',
);
const mixedPreciseBindingStatus = sandbox.OC.App.islandBindingEvidenceStatus(
  {
    events: [{ fateId: 2074, spawnEpoch: 1000, quality: 'direct' }],
    ends: [{ fateId: 2075, deathEpoch: 1300, quality: 'direct' }],
  },
  {
    ce: [],
    fate: [
      { fate_id: 2074, spawn_time: 1000 },
      { fate_id: 2075, death_time: 1300 },
    ],
    pot: [],
  },
  '',
);
assert.equal(mixedPreciseBindingStatus.strongMatched, 1);
assert.equal(mixedPreciseBindingStatus.preciseMatched, 2);
assert.equal(
  mixedPreciseBindingStatus.authorized,
  true,
  'one direct Add plus one different FATE Remove must authorize a binding',
);
sandbox.OC.App._island = { ce: [], fate: strictFateHistory, pot: [cloudPot] };
sandbox.OC.App._dc = [{ rowId: 1, potHistory: [cloudPot] }];
sandbox.OC.App.myIslandRowId = 1;
sandbox.OC.App.myIslandFingerprint = 'CURRENT-INSTANCE';
sandbox.OC.App.myIslandDatacenter = 103;
sandbox.OC.App.myIslandTerritory = 1346;
sandbox.OC.App.instanceEvidence = () => strictEvidence;
sandbox.OC.App._previewIsland = null;
sandbox.OC.App._localPot = null;
sandbox.OC.Overlay.territoryId = 1346;
sandbox.OC.Overlay.playerDc = 103;
assert.notEqual(sandbox.OC.App.localPotInfo(), null);
assert.equal(sandbox._lastPotMerge.shared.length, 1, 'North Horn accepts strict-island cloud pot history');
assert.equal(sandbox._lastPotMerge.shared[0].death_time, cloudPot.death_time);

sandbox.OC.App.myIslandFingerprint = 'BOUND-WITHIN-WINDOW';
sandbox.OC.App.instanceEvidence = () => ({
  fingerprint: 'LOCAL-EXACT',
  fingerprints: ['LOCAL-EXACT', 'BOUND-WITHIN-WINDOW'],
  events: strictEvidence.events,
  ends: strictEvidence.ends,
});
assert.notEqual(
  sandbox.OC.App.localPotInfo(),
  null,
  'a strictly matched fingerprint within the local Add tolerance window must authorize the countdown',
);
sandbox.OC.App.instanceEvidence = () => strictEvidence;
sandbox.OC.App.myIslandFingerprint = 'CURRENT-INSTANCE';

sandbox.OC.App.instanceEvidence = () => ({
  fingerprint: 'CURRENT-INSTANCE',
  fingerprints: ['CURRENT-INSTANCE'],
  events: [{ fateId: 2074, spawnEpoch: 1000 }, { fateId: 2082, spawnEpoch: 1400 }],
  ends: [],
});
sandbox.OC.App.myIslandRowId = null;
assert.equal(
  sandbox.OC.App.localPotInfo(),
  null,
  'one coincidental FATE match must not authorize an unbound island pot prediction',
);
sandbox.OC.App.myIslandRowId = 1;
sandbox.OC.App.instanceEvidence = () => strictEvidence;

sandbox.OC.App._island = { ce: [], fate: strictFateHistory.slice(0, 2), pot: [cloudPot] };
assert.equal(
  sandbox.OC.App.localPotInfo(),
  null,
  'a bound row with only two accumulated matches must not authorize a cloud prediction',
);
sandbox.OC.App._island = { ce: [], fate: strictFateHistory, pot: [cloudPot] };

sandbox.OC.App._bindingConfirmed = true;
sandbox.OC.App._bindingRolloverUntil = 0;
sandbox.OC.App.instanceEvidence = () => ({
  fingerprint: 'NEXT-FATE',
  fingerprints: ['NEXT-FATE'],
  events: [{ fateId: 2082, spawnEpoch: 1400, quality: 'direct' }],
  ends: [],
  cePhases: [],
});
sandbox.OC.App._island = {
  ce: [],
  fate: [{ fate_id: 2074, spawn_time: 1000, death_time: 1100, last_seen: 1100 }],
  pot: [cloudPot],
};
let stableBoundStatus = sandbox.OC.App.boundIslandEvidenceStatus();
assert.equal(stableBoundStatus.directlyAuthorized, false);
assert.equal(stableBoundStatus.contradicted, false);
assert.equal(
  stableBoundStatus.authorized,
  true,
  'a confirmed binding must survive natural CE/FATE evidence rollover in the same scope',
);
assert.notEqual(
  sandbox.OC.App.localPotInfo(),
  null,
  'a confirmed island countdown must not fall back to unknown when old phase evidence disappears',
);

sandbox.OC.App.instanceEvidence = () => ({
  fingerprint: 'NEXT-FATE',
  fingerprints: ['NEXT-FATE'],
  events: [
    { fateId: 2074, spawnEpoch: 1000 },
    { fateId: 2075, spawnEpoch: 1200 },
    { fateId: 2082, spawnEpoch: 1400 },
  ],
  ends: [],
  cePhases: [],
});
sandbox.OC.App.trackerContext = () => ({ fingerprint: 'NEXT-FATE' });
sandbox.OC.App.adoptTrustedFateContext(2082, 1400);
let rolloverStatus = sandbox.OC.App.boundIslandEvidenceStatus();
assert.equal(rolloverStatus.rolloverGrace, true);
assert.equal(rolloverStatus.authorized, true, 'tracker writeback lag must not hide a confirmed countdown');
sandbox.OC.App._bindingRolloverUntil = Date.now() - 1;
rolloverStatus = sandbox.OC.App.boundIslandEvidenceStatus();
assert.equal(rolloverStatus.contradicted, true);
assert.equal(rolloverStatus.authorized, false, 'three persistent mismatches must still reject stale binding');
sandbox.OC.App.trackerContext = originalTrackerContext;
sandbox.OC.App._bindingConfirmed = false;
sandbox.OC.App._bindingRolloverFingerprint = '';
sandbox.OC.App._bindingRolloverUntil = 0;
sandbox.OC.App.instanceEvidence = () => strictEvidence;
sandbox.OC.App._island = { ce: [], fate: strictFateHistory, pot: [cloudPot] };

sandbox.OC.App._localPot = { 2072: { active: true, lastSeen: 120 } };
const updateOnlyPot = sandbox.OC.App.localPotInfo();
assert.equal(updateOnlyPot.alive, true);
assert.equal(updateOnlyPot.side, 'north');
assert.equal(updateOnlyPot.nextEpoch, 1900);
assert.equal(updateOnlyPot.etaSec, 1800);
assert.equal(updateOnlyPot.local, true, 'a strict-island cloud spawn may anchor a local Update');

sandbox.OC.App._localPot = { 2072: { active: false, spawnEpoch: 100, deathEpoch: 110, lastSeen: 110 } };
assert.equal(sandbox.OC.App.localPotInfo().side, 'north');
assert.equal(sandbox._lastPotMerge.local.length, 1, 'an exact local Add must drive North Horn timing');


sandbox.OC.App._island = {
  ce: [],
  fate: strictFateHistory,
  pot: [{ fate_id: 2072, spawn_time: Math.floor(Date.now() / 1000) - 300, death_time: -1, last_seen: Math.floor(Date.now() / 1000) - 60 }],
};
sandbox.OC.App._localPot = null;
sandbox.OC.Overlay.connected = true;
sandbox.OC.Overlay.inOccult = true;
const staleCloudPot = sandbox.OC.App.localPotInfo();
assert.equal(staleCloudPot.alive, false, 'local director absence must close a stale cloud pot');
assert.ok(
  sandbox._lastPotMerge.shared[0].death_time >= sandbox._lastPotMerge.shared[0].spawn_time,
  'the stale cloud record must be treated as ended without mutating the source',
);
assert.equal(sandbox.OC.App._island.pot[0].death_time, -1);
const closedForUpload = sandbox.OC.App.localTrackerHistory(
  [2072],
  sandbox.OC.App._island.pot,
  true,
);
assert.ok(
  closedForUpload[0].death_time >= closedForUpload[0].spawn_time,
  'a completed local snapshot must close the stale pot before the next upload',
);

sandbox.OC.App._island = null;
sandbox.OC.App._dcRows = [{
  id: 1,
  fate_history: JSON.stringify(strictFateHistory),
  pot_history: JSON.stringify([cloudPot]),
}];
sandbox.OC.App._dc = [{ rowId: 1, potHistory: [cloudPot] }];
sandbox.OC.App._localPot = null;
assert.notEqual(sandbox.OC.App.localPotInfo(), null);
assert.equal(sandbox._lastPotMerge.shared.length, 1);
assert.equal(
  sandbox._lastPotMerge.shared[0].death_time,
  cloudPot.death_time,
  'a strict ID match must expose the cached ETA without waiting for another row fetch',
);

sandbox.OC.App.myIslandFingerprint = 'PREVIOUS-FATE';
sandbox.OC.App.trackerContext = () => ({ fingerprint: 'CURRENT-INSTANCE' });
assert.equal(
  sandbox.OC.App.adoptTrustedFateContext(2074, 123456).fingerprint,
  'CURRENT-INSTANCE',
);
assert.equal(
  sandbox.OC.App.myIslandFingerprint,
  'CURRENT-INSTANCE',
  'a trusted new FATE must advance the fingerprint of an already bound island',
);
assert.notEqual(
  sandbox.OC.App.localPotInfo(),
  null,
  'the newly advanced fingerprint must keep the bound island countdown visible',
);
sandbox.OC.App.trackerContext = originalTrackerContext;

sandbox.OC.App.myIslandFingerprint = 'OTHER-INSTANCE';
assert.notEqual(
  sandbox.OC.App.localPotInfo(),
  null,
  'an already strict-bound island must keep its countdown while tracker fingerprints rotate',
);
sandbox.OC.App.myIslandFingerprint = 'CURRENT-INSTANCE';

sandbox.OC.Overlay.territoryId = 1252;
sandbox.OC.App.myIslandTerritory = 1252;
sandbox.OC.App._island = { ce: [], fate: strictFateHistory, pot: [cloudPot] };
assert.notEqual(sandbox.OC.App.localPotInfo(), null);
assert.equal(sandbox._lastPotMerge.shared.length, 1, 'South Horn keeps strict-island cloud fallback');

sandbox.OC.App._island = null;
sandbox.OC.App._dcRows = [];
sandbox.OC.App.myIslandRowId = null;
sandbox.OC.App.myIslandFingerprint = '';
sandbox.OC.App.myIslandDatacenter = 0;
sandbox.OC.App.myIslandTerritory = 0;
sandbox.OC.App._dc = [];
sandbox.OC.App._localPot = {
  2072: {
    active: false,
    spawnEpoch: Math.floor(Date.now() / 1000) - 60,
    deathEpoch: Math.floor(Date.now() / 1000) - 30,
    lastSeen: Math.floor(Date.now() / 1000) - 30,
  },
};
assert.notEqual(
  sandbox.OC.App.localPotInfo(),
  null,
  'a trusted local Add must provide timing without waiting for an island ID',
);
sandbox.OC.App._localPot = null;
sandbox.OC.App._previewIsland = { id: 'preview', rowId: 2, pot: [cloudPot] };
const previewPot = sandbox.OC.App.localPotInfo();
assert.equal(previewPot, null, 'an unconfirmed island must never provide a pot time');
sandbox.OC.App.instanceEvidence = originalInstanceEvidence;
alertPot = true;
let previewAlerted = false;
sandbox.OC.App.fireAlert = function () { previewAlerted = true; };
sandbox.OC.App.checkPotPreAlert();
assert.equal(previewAlerted, false, 'read-only preview must never emit a pot pre-alert');
sandbox.OC.App._previewIsland = null;

const originalLocalPotInfo = sandbox.OC.App.localPotInfo;
const potPreAlerts = [];
const nextPotEpoch = 2000000000;
potAlertSeconds = [600, 300, 180, 10];
sandbox.OC.App.localPotInfo = function () {
  return { alive: false, nextEpoch: nextPotEpoch, side: 'north' };
};
sandbox.OC.App.fireAlert = function (kind, message, key) {
  potPreAlerts.push({ kind, message, key });
};
sandbox.OC.App._potAlertedFor = null;
sandbox.Date = { now() { return (nextPotEpoch - 600) * 1000; } };
sandbox.OC.App.checkPotPreAlert();
sandbox.OC.App.checkPotPreAlert();
sandbox.Date = { now() { return (nextPotEpoch - 300) * 1000; } };
sandbox.OC.App.checkPotPreAlert();
sandbox.Date = { now() { return (nextPotEpoch - 180) * 1000; } };
sandbox.OC.App.checkPotPreAlert();
sandbox.Date = { now() { return (nextPotEpoch - 10) * 1000; } };
sandbox.OC.App.checkPotPreAlert();
assert.deepEqual(potPreAlerts.map((entry) => entry.message), [
  'Pot spawning soon · 10 min · N',
  'Pot spawning soon · 5 min · N',
  'Pot spawning soon · 3 min · N',
  'Pot spawning soon · 10 sec · N',
]);
assert.deepEqual(potPreAlerts.map((entry) => entry.key), [
  'potpre:6666667:600',
  'potpre:6666667:300',
  'potpre:6666667:180',
  'potpre:6666667:10',
]);

potPreAlerts.length = 0;
sandbox.OC.App._potAlertedFor = null;
sandbox.Date = { now() { return (nextPotEpoch - 5) * 1000; } };
sandbox.OC.App.checkPotPreAlert();
sandbox.OC.App.checkPotPreAlert();
assert.deepEqual(potPreAlerts.map((entry) => entry.message), [
  'Pot spawning soon · 10 sec · N',
], 'a late load must emit only the closest missed reminder without a burst');
sandbox.Date = Date;
sandbox.OC.App.localPotInfo = originalLocalPotInfo;
potAlertSeconds = [180];
alertPot = false;

const alerts = [];
sandbox.OC.App.fireAlert = function (kind, message, key) {
  alerts.push({ kind, message, key });
};

sandbox.OC.App._alerted = {};
sandbox.OC.App.alertEncounter(49);
sandbox.OC.App.alertEncounter(2074);
sandbox.OC.App.alertEncounter(2072);
sandbox.OC.App.alertEncounter(64);
assert.equal(alerts.length, 0, 'default filters must remain unchanged');

alertTower = true;
sandbox.OC.App._alerted = {};
sandbox.OC.App.alertEncounter(64);
assert.deepEqual(alerts, [{ kind: 'ce', message: 'CE · Test Tower', key: 'spawn:64' }]);
alertTower = false;
alerts.length = 0;

alertAllEncounters = true;
sandbox.OC.App._alerted = {};
sandbox.OC.App.alertEncounter(49);
sandbox.OC.App.alertEncounter(2074);
sandbox.OC.App.alertEncounter(2072);
assert.deepEqual(alerts.map((entry) => entry.kind), ['ce', 'fate', 'pot']);
assert.deepEqual(alerts.map((entry) => entry.message), [
  'CE · Test CE',
  'FATE · Test FATE',
  'Pot · Test Pot',
]);
sandbox.OC.App.alertEncounter(49);
assert.equal(alerts.length, 3, 'an active encounter must only be announced once');

sandbox.OC.Overlay.connected = true;
sandbox.OC.Overlay.inOccult = true;
sandbox.OC.App._island = { ce: [], fate: [], pot: [] };
sandbox.OC.App._alerted = {};
sandbox.OC.App.checkIslandAlerts({
  lastUpdate: trackerNow,
  ce: [{ fate_id: 49, spawn_time: 200, death_time: -1, last_seen: trackerNow }],
  fate: [{ fate_id: 2074, spawn_time: 200, death_time: -1, last_seen: trackerNow }],
  pot: [{ fate_id: 2072, spawn_time: 200, death_time: -1, last_seen: trackerNow }],
});
assert.deepEqual(
  alerts.slice(3).map((entry) => entry.kind),
  ['ce'],
  'strict-island cloud fallback must announce CE only while connected in-zone',
);

alertAllEncounters = false;
alertPot = true;
alertColors = { 50974: true };
sandbox.OC.App._alerted = {};
sandbox.OC.App.alertEncounter(49);
sandbox.OC.App.alertEncounter(2074);
sandbox.OC.App.alertEncounter(2072);
assert.deepEqual(alerts.slice(4).map((entry) => entry.message), [
  'Test CE · Test Dispeller',
  'Test FATE · Test Dispeller',
  'Test Pot',
]);
alertPot = false;
potAlertSeconds = [180];

const potAlertGroup = { classList: { toggle(name, enabled) { this[name] = enabled; } } };
const settingsControls = {
  '#test-alert': { addEventListener(type, handler) { this[type] = handler; } },
  '#s-op': { value: '0.9', addEventListener() {} },
  '#s-scale': { value: '1', addEventListener() {} },
  '#a-pot': {
    checked: false,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#a-pot-times': {
    value: '3m',
    disabled: true,
    addEventListener(type, handler) { this[type] = handler; },
  },
  '#s-chips': { checked: true, addEventListener() {} },
  '#s-treasure': {
    checked: true,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#s-radar-coffers': {
    checked: true,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#s-radar-carrots': {
    checked: true,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#s-radar-pinned': {
    checked: false,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#s-radar-voice': {
    checked: true,
    addEventListener(type, handler) { if (type === 'change') this.change = handler; },
  },
  '#s-repo': { addEventListener() {} },
};
const settingsPop = {
  innerHTML: '',
  querySelector(selector) {
    if (selector === '[data-pot-alert-dependent]') return potAlertGroup;
    return settingsControls[selector] || null;
  },
  querySelectorAll() {
    return [];
  },
};
sandbox.OC.Overlay.territoryId = 1346;
sandbox.OC.App.renderSettings(settingsPop);
assert.match(settingsPop.innerHTML, /id="test-alert"/);
const testOutputs = [];
sandbox.OC.UI.toast = (kind, message) => testOutputs.push(message);
sandbox.OC.UI.speak = () => false;
sandbox.OC.UI.beep = kind => testOutputs.push(kind);
settingsControls['#test-alert'].click();
assert.deepEqual(testOutputs, ['test_alert', 'ce']);
assert.match(settingsPop.innerHTML, /id="a-pot-times" type="text" inputmode="text"/);
assert.match(settingsPop.innerHTML, /alert_tower/);
assert.match(settingsPop.innerHTML, /class="settings-nav"/);
assert.match(settingsPop.innerHTML, /data-settings-section="general"[^>]+aria-selected="true"/);
assert.match(settingsPop.innerHTML, /data-settings-section="treasure"[^>]+aria-selected="false"/);
assert.match(settingsPop.innerHTML, /data-settings-page="general" role="tabpanel">/);
assert.match(settingsPop.innerHTML, /data-settings-page="treasure" role="tabpanel" hidden>/);
assert.match(settingsPop.innerHTML, /settings_locale_title/);
assert.match(settingsPop.innerHTML, /data-source-status role="status" aria-live="polite"/);
assert.match(settingsPop.innerHTML, /settings_sources_title/);
assert.ok(settingsPop.innerHTML.includes('</div><div class="source-status-note">settings_sd_log_tip</div></div>'));
assert.match(settingsPop.innerHTML, /source_tracker_name/);
assert.match(settingsPop.innerHTML, /sd_source_name/);
assert.match(settingsPop.innerHTML, /class="repo-link"/);
assert.doesNotMatch(settingsPop.innerHTML, /made-with|made with/i);
assert.match(settingsPop.innerHTML, /settings_display_title/);
assert.match(settingsPop.innerHTML, /settings_alert_rules/);
assert.match(settingsPop.innerHTML, /id="a-pot-times"[^>]+value="3m"[^>]+disabled/);
assert.match(settingsPop.innerHTML, /class="choice-grid lang-choice"/);
assert.match(settingsPop.innerHTML, /data-lang="auto" aria-pressed="false">lang_auto/);
assert.match(settingsPop.innerHTML, /class="choice-btn on" data-lang="en" aria-pressed="true">English/);
assert.match(settingsPop.innerHTML, /data-lang="ja" aria-pressed="false">日本語/);
assert.match(settingsPop.innerHTML, /class="choice-grid region-choice"/);
assert.match(settingsPop.innerHTML, /id="s-treasure" checked/);
assert.match(settingsPop.innerHTML, /set_treasure_guide/);
assert.match(settingsPop.innerHTML, /id="s-radar-coffers" checked/);
assert.match(settingsPop.innerHTML, /set_radar_coffers/);
assert.match(settingsPop.innerHTML, /id="s-radar-carrots" checked/);
assert.match(settingsPop.innerHTML, /set_radar_carrots/);
assert.match(settingsPop.innerHTML, /id="s-radar-pinned"/);
assert.doesNotMatch(settingsPop.innerHTML, /id="s-radar-pinned" checked/);
assert.match(settingsPop.innerHTML, /set_radar_pinned/);
assert.match(settingsPop.innerHTML, /id="s-radar-voice" checked/);
assert.match(settingsPop.innerHTML, /set_radar_voice/);
assert.match(settingsPop.innerHTML, /class="choice-btn on" data-data-region="global" aria-pressed="true">data_region_global/);
assert.doesNotMatch(settingsPop.innerHTML, /<select/);
assert.match(settingsPop.innerHTML, /alert_dispeller/);
assert.match(settingsPop.innerHTML, /Test Dispeller/);
assert.match(settingsPop.innerHTML, /Test Dispeller Beta/);
assert.match(settingsPop.innerHTML, /Test Dispeller Gamma/);
assert.doesNotMatch(settingsPop.innerHTML, /Test Demiatma/);

assert.equal(settingsControls['#a-pot-times'].disabled, true, 'pot reminder times must be disabled with the alert');
settingsControls['#a-pot'].checked = true;
settingsControls['#a-pot'].change();
assert.equal(alertPot, true, 'the pot alert switch must persist');
assert.equal(settingsControls['#a-pot-times'].disabled, false, 'enabling pot alerts must enable the reminder editor');
settingsControls['#a-pot-times'].value = '10m，5m，3m，30s，10s，1s，11m';
settingsControls['#a-pot-times'].blur();
assert.deepEqual(Array.from(potAlertSeconds), [600, 300, 180, 30, 10, 1], 'the reminder editor must accept compact Chinese commas and enforce the ten-minute limit');
assert.equal(settingsControls['#a-pot-times'].value, '10m, 5m, 3m, 30s, 10s, 1s', 'the reminder editor must show the normalized list');

settingsControls['#s-treasure'].checked = false;
settingsControls['#s-treasure'].change();
assert.equal(treasureGuide, false, 'the settings switch must persist the disabled state');
assert.deepEqual(treasureEnabledCalls, [false], 'disabling in settings must stop treasure guidance immediately');
settingsControls['#s-radar-coffers'].checked = false;
settingsControls['#s-radar-coffers'].change();
assert.equal(radarCoffers, false, 'the coffer radar switch must persist independently');
assert.equal(radarCarrots, true, 'disabling coffers must leave the carrot radar enabled');
assert.deepEqual(radarEnabledCalls, [true], 'one active radar scope must keep tracking enabled');
assert.equal(settingsControls['#s-radar-pinned'].disabled, false, 'radar options must remain available with carrots enabled');
settingsControls['#s-radar-carrots'].checked = false;
settingsControls['#s-radar-carrots'].change();
assert.equal(radarCarrots, false, 'the carrot radar switch must persist independently');
assert.deepEqual(radarEnabledCalls, [true, false], 'disabling both scopes must stop radar tracking');
assert.equal(settingsControls['#s-radar-pinned'].disabled, true, 'radar visibility options must be disabled with the radar');
assert.equal(settingsControls['#s-radar-voice'].disabled, true, 'radar voice options must be disabled with the radar');
settingsControls['#s-radar-coffers'].checked = true;
settingsControls['#s-radar-coffers'].change();
assert.equal(radarCoffers, true, 'the coffer radar must work without the carrot radar');
assert.equal(radarCarrots, false, 'enabling coffers must not enable carrots');
assert.deepEqual(radarEnabledCalls, [true, false, true], 'either active scope must restart radar tracking');
assert.equal(settingsControls['#s-radar-pinned'].disabled, false, 'radar options must return when one scope is enabled');
settingsControls['#s-radar-pinned'].checked = true;
settingsControls['#s-radar-pinned'].change();
assert.equal(radarPinned, true, 'the pinned radar switch must persist independently of radar tracking');
settingsControls['#s-radar-voice'].checked = false;
settingsControls['#s-radar-voice'].change();
assert.equal(radarVoice, false, 'the radar voice switch must persist independently of radar visibility');

sandbox.OC.Overlay.territoryId = 1252;
sandbox.OC.App.renderSettings(settingsPop);
assert.match(settingsPop.innerHTML, /alert_demiatma/);
assert.match(settingsPop.innerHTML, /Test Demiatma 1/);
assert.doesNotMatch(settingsPop.innerHTML, /Test Dispeller/);

let shownIsland = null;
sandbox.OC.App.resolveMyIsland = function () { return 'mine'; };
sandbox.OC.App.myIslandRowId = 42;
sandbox.OC.App.showIsland = function (id, rowId) { shownIsland = { id, rowId }; };
sandbox.OC.App.showMyIsland();
assert.deepEqual(shownIsland, { id: 'mine', rowId: 42 });

let renderedLocating = false;
let fetchedForLocation = false;
const popover = {
  classList: { remove() {} },
};
sandbox.document.getElementById = function (id) {
  if (id === 'popover') return popover;
  if (id === 'chips-active') return activeBox;
  return null;
};
sandbox.OC.UI.renderBattlePanel = function (host, hist, id, locating) {
  assert.equal(host, popover);
  assert.equal(hist, null);
  assert.equal(id, null);
  renderedLocating = locating;
};
sandbox.OC.App.resolveMyIsland = function () { return null; };
sandbox.OC.App._previewIsland = { id: 'preview', rowId: 2, pot: [cloudPot] };
sandbox.OC.App.fetchDc = function (throttled) { fetchedForLocation = throttled; };
sandbox.OC.App.showMyIsland();
assert.equal(sandbox.OC.App.openPanel, 'battle');
assert.equal(sandbox.OC.State.detailLocating, true);
assert.equal(renderedLocating, true);
assert.equal(fetchedForLocation, true);
assert.deepEqual(shownIsland, { id: 'mine', rowId: 42 }, 'an unconfirmed preview must not be opened');

console.log('main tests passed');

assert.match(index, /pots\.js\?v=156"><\/script>\s*<script src="js\/silverdasher\.js\?v=156"/);
