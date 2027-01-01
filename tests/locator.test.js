const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const fingerprint = 'A'.repeat(64);
let requested = null;
let applied = null;
let fingerprintFetchCalls = 0;
const sandbox = {
  console,
  Promise,
  Date,
  setTimeout,
  setInterval() {},
  document: {
    readyState: 'loading',
    addEventListener() {},
    getElementById() { return null; },
  },
  OC: {
    TERRITORIES: {
      1346: { fateIds: [2074, 2075, 2076], potIds: [2072], ceIds: [49] },
    },
    CES: {},
    FATES: {
      2074: { name: { en: 'Test FATE' } },
      2075: { name: { en: 'Earlier Test FATE' } },
      2076: { name: { en: 'Oldest Test FATE' } },
    },
    POTS: {},
    MAP: { territory: 1346 },
    Overlay: {
      playerDc: 101,
      territoryId: 1346,
      connected: true,
      inOccult: true,
      memMeta: {
        2074: { active: false, spawnEpoch: 123456, spawnTrusted: true, deathEpoch: 123500 },
        2075: { active: false, spawnEpoch: 123000, spawnTrusted: true, deathEpoch: 123100 },
        2076: { active: false, spawnEpoch: 122500, spawnTrusted: true, deathEpoch: 122600 },
      },
      memActive: {},
    },
    Pots: {
      contextFingerprint(dc, fateId, epoch) {
        assert.deepEqual([fateId, epoch], [2074, 123456]);
        if (dc === 101) return fingerprint;
        if (dc === 102) return 'E'.repeat(64);
        if (dc === 103) return 'F'.repeat(64);
        if (dc === 104) return '9'.repeat(64);
        return 'D'.repeat(64);
      },
      contextFingerprints(dc, fateId, epoch) {
        assert.deepEqual([fateId, epoch], [2074, 123456]);
        return [this.contextFingerprint(dc, fateId, epoch)];
      },
      islandList(rows) {
        return rows.map(row => ({
          id: row.tracker_id,
          rowId: row.id,
          fingerprint: row.last_fate,
          territory: row.territory,
          dc: row.datacenter,
        }));
      },
      matchIsland(islands, evidence, dc) {
        const cn = [101, 102, 103, 104];
        const sameScope = (a, b) => (cn.includes(a) && cn.includes(b)) || a === b;
        const primary = islands.find(item =>
          sameScope(item.dc, dc) &&
          item.territory === evidence.territory &&
          (evidence.fingerprints || []).includes(item.fingerprint)
        );
        if (primary) return primary;
        return islands.find(item =>
          sameScope(item.dc, dc) &&
          item.territory === evidence.territory &&
          (evidence.legacyFingerprints || []).includes(item.fingerprint)
        ) || null;
      },
      matchSnapshotIsland() {
        return sandbox._previewMatch || null;
      },
    },
    Api: {
      blankEntry(id) {
        return {
          fate_id: id,
          spawn_time: -1,
          death_time: -1,
          last_seen: -1,
          respawn_times: [],
          killed_fates: 0,
          killed_ces: 0,
        };
      },
      fetchIslandByFingerprints(fingerprints, territory, dc) {
        fingerprintFetchCalls += 1;
        requested = { fingerprints: Array.from(fingerprints), territory, dc };
        return Promise.resolve([{
          id: 42,
          tracker_id: 'mine',
          territory: 1346,
          datacenter: 101,
          last_fate: fingerprint,
          last_update: 123500,
          encounter_history: '[]',
          fate_history: JSON.stringify([
            { fate_id: 2074, spawn_time: 123456, death_time: 123500, last_seen: 123500 },
            { fate_id: 2075, spawn_time: 123000, death_time: 123100, last_seen: 123100 },
            { fate_id: 2076, spawn_time: 122500, death_time: 122600, last_seen: 122600 },
          ]),
          pot_history: '[]',
        }]);
      },
      updateIslandTracker() {
        return Promise.resolve(null);
      },
    },
    Settings: {
      get(key) {
        if (key === 'lang') return 'zh';
        if (key === 'dataRegion') return 'cn';
        return key === 'autoReport' ? false : null;
      },
    },
    i18n: { t(key) { return key; } },
    localName(value) { return value.en; },
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const file of ['js/history.js', 'js/main.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
}

(async function () {
  sandbox.OC.App.applyIslandRecord = function (record, id) {
    applied = { record, id };
  };
  sandbox.OC.App.updateChips = function () {};

  const corroboratingMeta = sandbox.OC.Overlay.memMeta[2075];
  const thirdMeta = sandbox.OC.Overlay.memMeta[2076];
  delete sandbox.OC.Overlay.memMeta[2075];
  delete sandbox.OC.Overlay.memMeta[2076];
  const oneSignalEvidence = sandbox.OC.App.instanceEvidence();
  assert.equal(
    sandbox.OC.App.bindIslandRows([{
      id: 41,
      tracker_id: 'single-signal-collision',
      territory: 1346,
      datacenter: 103,
      last_fate: fingerprint,
      last_update: 123500,
      encounter_history: '[]',
      fate_history: JSON.stringify([
        { fate_id: 2074, spawn_time: 123456, death_time: 123500, last_seen: 123500 },
      ]),
      pot_history: '[{"fate_id":2072,"spawn_time":122000,"death_time":122100}]',
    }], oneSignalEvidence, 103),
    null,
    'one matching FATE must remain a candidate and must not bind a writable island row',
  );
  sandbox.OC.Overlay.memMeta[2075] = corroboratingMeta;

  const twoSignalEvidence = sandbox.OC.App.instanceEvidence();
  assert.equal(
    sandbox.OC.App.bindIslandRows([{
      id: 41,
      tracker_id: 'two-signal-collision',
      territory: 1346,
      datacenter: 103,
      last_fate: fingerprint,
      last_update: 123500,
      encounter_history: '[]',
      fate_history: JSON.stringify([
        { fate_id: 2074, spawn_time: 123456, death_time: 123500, last_seen: 123500 },
        { fate_id: 2075, spawn_time: 123000, death_time: 123100, last_seen: 123100 },
      ]),
      pot_history: '[]',
    }], twoSignalEvidence, 103),
    null,
    'two coincidental signals must not bind a writable island row',
  );
  sandbox.OC.Overlay.memMeta[2076] = thirdMeta;

  const evidence = sandbox.OC.App.instanceEvidence();
  assert.deepEqual(Array.from(evidence.events, event => event.fateId), [2074, 2075, 2076],
    'completed Add evidence must survive until an instance reset');
  assert.deepEqual(
    Array.from(evidence.ends, event => [event.fateId, event.deathEpoch]),
    [[2074, 123500], [2075, 123100], [2076, 122600]],
  );

  const found = await sandbox.OC.App.locateMyIslandFast(true);
  assert.equal(found, true);
  assert.deepEqual(requested, {
    fingerprints: [fingerprint],
    territory: 1346,
    dc: 101,
  });
  assert.equal(sandbox.OC.App.myIslandRowId, 42);
  assert.equal(sandbox.OC.App.myIslandId, 'mine');
  assert.equal(applied.id, 'mine');
  assert.equal(applied.record.id, 42);
  assert.equal(sandbox.OC.App.myIslandDatacenter, 101);
  assert.equal(sandbox.OC.App.myIslandTerritory, 1346);
  assert.equal(sandbox.OC.App._bindingConfirmed, true, 'strict matching must latch confirmed binding state');
  assert.equal(fingerprintFetchCalls, 1, 'canonical 101 match must succeed in one request without legacy fallback');
  clearTimeout(sandbox.OC.App._uploadTimer);
  sandbox.OC.App._uploadTimer = null;
  sandbox.OC.App._pendingUploadFingerprint = '';

  const secondFingerprint = 'B'.repeat(64);
  const appliedBeforeMismatch = applied;
  const mismatched = sandbox.OC.App.bindIslandRows([{
    id: 99,
    tracker_id: 'other-island',
    territory: 1346,
    datacenter: 101,
    last_fate: secondFingerprint,
    last_update: 123501,
    encounter_history: '[]',
    fate_history: '[]',
    pot_history: '[]',
  }], {
    fingerprint: secondFingerprint,
    fingerprints: [secondFingerprint],
    events: [],
    territory: 1346,
  }, 101);
  assert.equal(mismatched, null, 'a bound instance must reject a different row');
  assert.equal(applied, appliedBeforeMismatch);
  assert.equal(sandbox.OC.App.myIslandRowId, 42);

  sandbox.OC.Overlay.playerDc = 3;
  assert.equal(sandbox.OC.App.resolveMyIsland(), null, 'switching to another region/DC must release the old binding');
  assert.equal(sandbox.OC.App.myIslandRowId, null);
  sandbox.OC.Overlay.playerDc = 101;

  sandbox.OC.App.myIslandId = null;
  sandbox.OC.App.myIslandRowId = null;
  sandbox.OC.App.myIslandFingerprint = '';
  sandbox.OC.Overlay.memActive = { 2074: true };
  sandbox.OC.App._dcRows = [{
    id: 55,
    tracker_id: 'preview-only',
    pot_history: '[{"fate_id":2072,"spawn_time":100,"death_time":110}]',
  }];
  sandbox._previewMatch = { id: 'preview-only', rowId: 55 };
  const preview = sandbox.OC.App.updatePreviewIsland();
  assert.equal(preview.id, 'preview-only');
  assert.equal(sandbox.OC.App.myIslandRowId, null, 'snapshot preview must never authorize writes');
  applied = null;
  assert.equal(
    sandbox.OC.App.bindMatchedIsland({
      id: 'preview-only',
      rowId: 55,
      fingerprint,
    }),
    'preview-only',
  );
  assert.equal(applied.record.id, 55, 'a later strict match must reuse the prefetched row immediately');
  sandbox._previewMatch = null;
  sandbox.OC.Overlay.memActive = {};

  sandbox.OC.App._island = {
    ce: [],
    fate: [{ fate_id: 2074, spawn_time: 123456, death_time: -1, last_seen: 123500 }],
    pot: [],
  };
  sandbox.OC.Overlay.memMeta[2074] = {
    active: true,
    spawnEpoch: 999999,
    spawnTrusted: false,
    lastSeen: 1000000,
  };
  const snapshotRecord = sandbox.OC.App.buildLocalTrackerRecord(secondFingerprint);
  assert.equal(
    JSON.parse(snapshotRecord.fate_history)[0].spawn_time,
    123456,
    'initial Add replay must not overwrite a shared StartTimeEpoch',
  );
  sandbox.OC.Overlay.memMeta[2074] = {
    active: false,
    spawnEpoch: 123456,
    spawnTrusted: true,
    deathEpoch: 123500,
  };

  let createCalls = 0;
  sandbox.OC.App.myIslandId = null;
  sandbox.OC.App.myIslandRowId = null;
  sandbox.OC.App.myIslandFingerprint = '';
  sandbox.OC.App._island = null;
  sandbox.OC.App._islands = [];
  sandbox.OC.App._missingTrackerChecks = {};
  sandbox.OC.Api.fetchIslandByFingerprints = function () {
    return Promise.resolve([]);
  };
  sandbox.OC.Api.createIslandTracker = function (record) {
    createCalls += 1;
    assert.equal(record.last_fate, secondFingerprint);
    assert.equal(record.territory, 1346);
    assert.equal(record.datacenter, 101);
    assert.equal(record.tracker_type, 1);
    const fates = JSON.parse(record.fate_history);
    assert.equal(fates[0].spawn_time, 123456);
    return Promise.resolve({
      id: 77,
      tracker_id: 'new-island',
      territory: 1346,
      datacenter: 101,
      last_fate: secondFingerprint,
      last_update: 123501,
      encounter_history: record.encounter_history,
      fate_history: record.fate_history,
      pot_history: record.pot_history,
    });
  };
  const unrelatedMissing = {
    fingerprint: 'C'.repeat(64),
    fingerprints: ['C'.repeat(64)],
    events: [],
    territory: 1346,
    dc: 101,
    generation: sandbox.OC.App._locateGeneration || 0,
  };
  const firstMissing = {
    fingerprint: secondFingerprint,
    fingerprints: [secondFingerprint],
    events: [],
    territory: 1346,
    dc: 101,
    generation: sandbox.OC.App._locateGeneration || 0,
  };
  const secondMissing = {
    fingerprint: secondFingerprint,
    fingerprints: [secondFingerprint],
    events: [],
    territory: 1346,
    dc: 101,
    generation: sandbox.OC.App._locateGeneration || 0,
  };
  assert.equal(await sandbox.OC.App.checkOrCreateIsland(unrelatedMissing), false);
  assert.equal(await sandbox.OC.App.checkOrCreateIsland(firstMissing), false);
  assert.equal(createCalls, 0, 'one missing check must not create a duplicate island');
  assert.equal(await sandbox.OC.App.checkOrCreateIsland(secondMissing), true);
  assert.equal(createCalls, 1);
  assert.equal(sandbox.OC.App.myIslandRowId, 77);
  assert.equal(sandbox.OC.App.myIslandId, 'new-island');
  sandbox.OC.App._island = {
    ce: JSON.parse(applied.record.encounter_history),
    fate: JSON.parse(applied.record.fate_history),
    pot: JSON.parse(applied.record.pot_history),
  };

  let updatedRowId = 0;
  sandbox.OC.Api.updateIslandTracker = function (rowId, record) {
    updatedRowId = rowId;
    assert.equal(record.last_fate, secondFingerprint);
    return Promise.resolve({
      id: rowId,
      tracker_id: 'new-island',
      territory: 1346,
      datacenter: 101,
      last_fate: record.last_fate,
      last_update: 123502,
      encounter_history: record.encounter_history,
      fate_history: record.fate_history,
      pot_history: record.pot_history,
    });
  };
  sandbox.OC.App._pendingUploadFingerprint = secondFingerprint;
  assert.equal(await sandbox.OC.App.flushIslandUpload(), true);
  assert.equal(updatedRowId, 77, 'updates must target the bound database row');

  // Legacy CN fallback: when canonical 101 misses, locate falls back to legacy 102-104,
  // preserves the legacy row's datacenter on PATCH, and promotes once a canonical 101 row appears.
  sandbox.OC.App.releaseIslandBinding();
  sandbox.OC.App._islands = [];
  sandbox.OC.App._dcRows = [];
  const legacyQueriedDcs = [];
  const legacyFp103 = 'F'.repeat(64);
  const legacyRow = {
    id: 88,
    tracker_id: 'legacy-103',
    territory: 1346,
    datacenter: 103,
    last_fate: legacyFp103,
    last_update: 123505,
    encounter_history: '[]',
    fate_history: JSON.stringify([
      { fate_id: 2074, spawn_time: 123456, death_time: 123500, last_seen: 123500 },
      { fate_id: 2075, spawn_time: 123000, death_time: 123100, last_seen: 123100 },
      { fate_id: 2076, spawn_time: 122500, death_time: 122600, last_seen: 122600 },
    ]),
    pot_history: '[]',
  };
  sandbox.OC.Api.fetchIslandByFingerprints = function (_fps, _territory, dc) {
    legacyQueriedDcs.push(dc);
    return Promise.resolve(dc === 103 ? [legacyRow] : []);
  };
  assert.equal(await sandbox.OC.App.locateMyIslandFast(true), true);
  assert.deepEqual(legacyQueriedDcs, [101, 102, 103, 104],
    'canonical miss must fall back to legacy CN datacenters 102-104');
  assert.equal(sandbox.OC.App.myIslandRowId, 88);
  assert.equal(sandbox.OC.App.myIslandDatacenter, 103);
  clearTimeout(sandbox.OC.App._uploadTimer);
  sandbox.OC.App._uploadTimer = null;
  sandbox.OC.App._island = {
    ce: [],
    fate: JSON.parse(legacyRow.fate_history),
    pot: [],
  };
  let legacyPatchRecord = null;
  sandbox.OC.Api.updateIslandTracker = function (rowId, record) {
    legacyPatchRecord = { rowId, record };
    return Promise.resolve({
      ...legacyRow,
      last_fate: record.last_fate,
      datacenter: record.datacenter,
    });
  };
  sandbox.OC.App.queueIslandUpload();
  clearTimeout(sandbox.OC.App._uploadTimer);
  assert.equal(await sandbox.OC.App.flushIslandUpload(), true);
  assert.equal(legacyPatchRecord.record.datacenter, 103);
  assert.equal(legacyPatchRecord.record.last_fate, legacyFp103);
  assert.notEqual(legacyPatchRecord.record.last_fate, sandbox.OC.App.instanceEvidence().fingerprint);
  sandbox.OC.App._pendingTrackerContext = sandbox.OC.App.trackerContext(2074, 123456);
  assert.equal(await sandbox.OC.App.flushIslandUpload(), true);
  assert.equal(legacyPatchRecord.rowId, 88);
  assert.equal(legacyPatchRecord.record.datacenter, 103, 'patching a legacy row must preserve its datacenter');
  assert.equal(legacyPatchRecord.record.last_fate, legacyFp103, 'patching a legacy row must hash with its datacenter');

  // When a canonical 101 row appears for the exact same island, binding promotes cleanly to 101.
  const canonicalRow = {
    ...legacyRow,
    id: 89,
    tracker_id: 'canonical-101',
    datacenter: 101,
    last_fate: fingerprint,
  };
  assert.equal(
    sandbox.OC.App.bindIslandRows([canonicalRow], sandbox.OC.App.instanceEvidence(), 101),
    'canonical-101',
    'a verified canonical 101 row must promote a legacy CN binding',
  );
  assert.equal(sandbox.OC.App.myIslandRowId, 89);
  assert.equal(sandbox.OC.App.myIslandDatacenter, 101);
  console.log('locator tests passed');
})().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
