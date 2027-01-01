(function (global) {
  'use strict';

  var OC = global.OC = global.OC || {};
  var BASE_URL = (OC.SILVERDASHER && OC.SILVERDASHER.baseUrl) || 'https://nest.garlandtools.cn';
  var TERRITORIES = [1252, 1346];
  var BACKOFF_INITIAL_MS = 30000, BACKOFF_MAX_MS = 300000;
  var state = {};

  function resetState() {
    state.blocked = false;
    state.lastStatus = state.lastOkAt = state.lastErrorAt = state.retryStatus = 0;
    state.backoffMs = state.nextAllowedAt = state.clockOffsetMs = 0;
    state.lastEnvAt = state.retainedFromMs = 0;
  }
  resetState();

  function nowMs() { return Date.now() + state.clockOffsetMs; }
  function nowSec() { return Math.floor(nowMs() / 1000); }

  function failure(status) {
    return { ok: false, status: status, data: null };
  }

  function retry(status, header) {
    var result = failure(status);
    var now = Date.now();
    var delay = -1;
    header = header == null ? '' : String(header).trim();
    if (header) {
      delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
    }
    if (!(delay >= 0)) {
      delay = state.backoffMs >= 120000 ? BACKOFF_MAX_MS : state.backoffMs * 2 || BACKOFF_INITIAL_MS;
    }
    state.backoffMs = delay;
    state.retryStatus = status;
    state.nextAllowedAt = now + delay;
    if (status === 429) result.retryAfterMs = delay;
    else result.preservePrevious = true;
    return result;
  }

  function blocked() {
    return { ok: false, status: 403, blocked: true, data: null };
  }

  function requestJson(path) {
    if (state.blocked) return Promise.resolve(blocked());
    var previousDeadline = state.nextAllowedAt;
    return global.fetch(BASE_URL + path, { credentials: 'omit' }).then(function (response) {
      var status = response.status;
      if (status === 403) {
        state.blocked = true;
        return blocked();
      }
      if (status === 429) {
        var headers = response.headers;
        return retry(status, headers && headers.get ? headers.get('Retry-After') : null);
      }
      if (status >= 500) return retry(status);
      if (status === 400 || status === 404) {
        state.retryStatus = status;
        state.nextAllowedAt = Date.now() + 60000;
      }
      if (status !== 200) return failure(status);
      return Promise.resolve().then(function () {
        return response.json();
      }).then(function (data) {
        // Another endpoint may have requested backoff while this GET was in flight.
        if (state.nextAllowedAt === previousDeadline) state.backoffMs = state.nextAllowedAt = state.retryStatus = 0;
        return { ok: true, status: status, data: data };
      }, function () { return retry(status); });
    }, function () { return retry(0); }).then(function (result) {
      state.lastStatus = result.status;
      if (result.ok) state.lastOkAt = Date.now();
      else state.lastErrorAt = Date.now();
      return result;
    });
  }

  function fetchExploration(territory, options) {
    territory = Number(territory);
    if (TERRITORIES.indexOf(territory) < 0) return Promise.resolve(failure(400));
    options = options || {};
    var island = Number(options.island);
    var query = '';
    if (options.tracking) query = '?tracking=' + encodeURIComponent(options.tracking);
    else if (island > 0 && island % 1 === 0) query = '?island=' + island;
    else if (options.overview) query = '?overview=1';
    return requestJson('/api/hunts/exploration/' + territory + query);
  }

  function fetchEnvironment(territory) {
    return requestJson('/api/environment' + (territory ? '?territory=' + Number(territory) : ''))
      .then(function (result) {
        if (result.data && isFinite(Number(result.data.now))) {
          state.lastEnvAt = Date.now();
          state.clockOffsetMs = Number(result.data.now) - state.lastEnvAt;
        }
        return result;
      });
  }

  function fetchKills(territory, windows) {
    if (TERRITORIES.indexOf(Number(territory)) < 0) return Promise.resolve(failure(400));
    windows = (windows || []).slice(0, 120);
    var counts = {};
    if (!windows.length) return Promise.resolve({ ok: true, status: 200, countsByCe: counts, retainedFrom: 0 });
    var query = windows.map(function (w) {
      return [w.island, w.startMs, w.endMs || '', w.mobId].join(':');
    }).join(',');
    return requestJson('/api/hunts/exploration/' + Number(territory) + '/kills?w=' + query)
      .then(function (result) {
        if (!result.ok) return result;
        var data = result.data;
        if (!data || !Array.isArray(data.counts) || data.counts.length !== windows.length) return retry(200);
        var retained = state.retainedFromMs = Number(data.retainedFrom) || 0;
        windows.forEach(function (w, i) {
          counts[w.ceId] = {
            count: Number(data.counts[i]), mobId: w.mobId, startMs: w.startMs,
            isLowerBound: !!(w.isLowerBound || (retained > 0 && w.startMs < retained))
          };
        });
        return { ok: true, status: 200, countsByCe: counts, retainedFrom: retained };
      });
  }

  function buildKillWindows(territory, sdNumber, history, retained, now) {
    var zone = OC.TERRITORIES[territory];
    var ends = {};
    (history || []).forEach(function (item) {
      var id = Number(item.id);
      if (item.type === 'ce' && Number(item.endedAt) > (ends[id] || 0)) ends[id] = Number(item.endedAt);
    });
    var fallback = retained > 0 ? retained : (now == null ? nowMs() : now) - 21600000;
    return (zone ? zone.ceIds : []).filter(function (id) {
      return OC.CES[id].spawn_type && OC.CES[id].prepMobId;
    }).map(function (id) {
      var start = ends[id] ? Math.floor(ends[id]) : Math.floor(fallback / 600000) * 600000;
      return {
        ceId: id, mobId: OC.CES[id].prepMobId, island: sdNumber, startMs: start, endMs: '',
        isLowerBound: !ends[id] || (retained > 0 && start < retained)
      };
    });
  }

  function sec(ms) { return ms > 0 ? Math.floor(ms / 1000) : -1; }
  function optional(value) { return value == null ? null : Number(value); }

  function ceEntry(id, stage, pop, spawn, seen, event) {
    var def = OC.CES[id];
    var entry = {
      fate_id: id, state: stage, spawn_time: stage ? spawn : -1, last_seen: seen,
      death_time: stage ? -1 : seen, sd_cooldown_sec: def.spawn_type ? 3600 : def.type === 'tower' ? 0 : 7200
    };
    if (stage) {
      entry.pop_time = pop > 0 ? pop : -1;
      entry.sd_stage = stage;
      entry.sd_stage_ends_at = pop > 0 ? pop : 0;
      entry.sd_progress = optional(event.progress);
      entry.sd_participants = optional(event.participants);
    } else entry.sd_ended_at = seen;
    return entry;
  }

  function normalizeRow(territory, island, detail) {
    var zone = OC.TERRITORIES[territory];
    var history = detail.history || [];
    var latest = null, pairs = [];
    var groups = { ce: {}, fate: {}, pot: {} };
    var updated = Math.max(0, sec(island.lastSeenAt));

    function kind(ev) {
      var id = Number(ev.id);
      if (ev.type === 'ce' && zone.ceIds.indexOf(id) >= 0) return 'ce';
      if (ev.type !== 'fate') return null;
      if (zone.potIds.indexOf(id) >= 0) return 'pot';
      return zone.fateIds.indexOf(id) >= 0 ? 'fate' : null;
    }

    var active = (detail.events || []).filter(function (ev) {
      if (!kind(ev)) return false;
      // A delayed live report can arrive after the matching completion.
      return !(ev.startedAt > 0 && history.some(function (h) {
        return h.type === ev.type && Number(h.id) === Number(ev.id) && h.endedAt > 0 &&
          h.startedAt > 0 && Math.abs(h.startedAt - ev.startedAt) <= 2000;
      }));
    });
    active.forEach(function (ev) { updated = Math.max(updated, sec(ev.lastSeenAt)); });

    function record(ev, live) {
      var type = kind(ev);
      if (!type) return;
      var id = Number(ev.id);
      var death = live ? -1 : sec(ev.endedAt);
      var seen = ev.lastSeenAt > 0 ? sec(ev.lastSeenAt) : updated;
      var entry;
      if (type === 'ce') {
        entry = ceEntry(id, live ? Number(ev.stage) || 1 : 0, sec(ev.stageEndsAt),
          sec(ev.firstSeenAt), live ? seen : death, ev);
      } else {
        var spawn = sec(ev.startedAt);
        if (type === 'fate' && !(ev.startedAt > 0)) spawn = sec(ev.firstSeenAt);
        entry = {
          fate_id: id, spawn_time: spawn, death_time: death,
          last_seen: live ? seen : death > 0 ? death : spawn
        };
        if (live && type === 'fate') entry.sd_progress = optional(ev.progress);
        var pair = { id: id, spawnSec: spawn, deathSec: death };
        if (!live) pairs.push(pair);
        if (type === 'fate' && ev.startedAt > 0 && (!latest || spawn > latest.spawnSec)) latest = pair;
      }
      // A missing Pot anchor must never replace a known countdown.
      if (type === 'pot' && !(ev.startedAt > 0)) return;
      var previous = groups[type][id];
      if (live || !previous || death > previous.death_time) groups[type][id] = entry;
    }

    history.forEach(function (ev) { record(ev, false); });
    active.forEach(function (ev) { record(ev, true); });
    function entries(group) { return Object.keys(group).map(function (id) { return group[id]; }); }
    return {
      id: 0, source: 'silverdasher', tracker_id: 'sd:' + territory + ':' + island.trackingId,
      datacenter: 101, territory: territory, last_update: updated,
      last_fate: latest && OC.Pots && OC.Pots.contextFingerprint
        ? OC.Pots.contextFingerprint(101, latest.id, latest.spawnSec) : '',
      sd_number: island.number, sd_tracking_id: island.trackingId, sd_island_id: island.islandId,
      sd_active_clients: island.activeClients, sd_last_seen_ms: island.lastSeenAt,
      sd_raw_history: history, sd_fate_events: pairs,
      encounter_history: entries(groups.ce), fate_history: entries(groups.fate), pot_history: entries(groups.pot)
    };
  }

  function normalizeSnapshot(territory, data, options) {
    if (!data || data.mode === 'unavailable') {
      return { mode: 'unavailable', preservePrevious: true, islands: [], rows: [], found: false };
    }
    territory = Number(territory);
    options = options || {};
    var islands = (data.islands || []).map(function (item) {
      return {
        number: Number(item.number), trackingId: String(item.trackingId || ''),
        lastSeenAt: Number(item.lastSeenAt) || 0, activeClients: Number(item.activeClients) || 0,
        islandId: optional(item.islandId)
      };
    });
    var single = options.tracking || options.island;
    var targets = islands.filter(function (island) {
      return !single || (options.tracking ? island.trackingId === String(options.tracking)
        : island.number === Number(options.island));
    });
    var rows = [];
    if (data.mode === 'on' && OC.TERRITORIES[territory]) {
      var details = {};
      (data.details || []).forEach(function (d) { details[Number(d.number)] = d; });
      targets.forEach(function (island) {
        var detail = details[island.number];
        if (!detail && single && (data.events || data.history)) detail = data;
        if (detail) rows.push(normalizeRow(territory, island, detail));
      });
    }
    return { mode: data.mode, preservePrevious: false, islands: islands, rows: rows, found: targets.length > 0 };
  }

  function list(value) {
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (e) { return []; }
    }
    return Array.isArray(value) ? value : [];
  }

  function rowToHistory(row) {
    return {
      territory: Number(row.territory), lastUpdate: Number(row.last_update) || 0, source: 'silverdasher',
      sdNumber: row.sd_number, sdTrackingId: row.sd_tracking_id, sdActiveClients: row.sd_active_clients,
      sdRawHistory: list(row.sd_raw_history), sdKills: row.sd_kills,
      ce: list(row.encounter_history), fate: list(row.fate_history), pot: list(row.pot_history)
    };
  }

  function evidence(item) {
    var events = {};
    function add(id, spawn, death, stage, pop) {
      id = Number(id);
      if (!id) return;
      if (!events[id]) events[id] = [];
      events[id].push({ spawn: Number(spawn), death: Number(death), stage: Number(stage), pop: Number(pop) });
    }
    list(item.fate_history).concat(list(item.pot_history), list(item.potHistory)).forEach(function (e) {
      add(e.fate_id, e.spawn_time, e.death_time);
    });
    list(item.sd_fate_events).forEach(function (e) { add(e.id, e.spawnSec, e.deathSec); });
    list(item.fateSpawns).concat(list(item.activeEvents)).forEach(function (e) { add(e.fateId, e.spawnEpoch); });
    list(item.endEvents).forEach(function (e) { add(e.fateId, null, e.deathEpoch); });
    add(item.anchorId, item.anchorEpoch);
    add(item.fate, item.fate_timestamp);
    list(item.encounter_history).forEach(function (e) {
      add(e.fate_id, null, null, e.state == null ? e.status : e.state, e.pop_time);
    });
    list(item.cePhases).forEach(function (e) {
      add(e.fateId, null, null, e.status == null ? e.stage : e.status, e.popTime);
    });
    return events;
  }

  function corroborationScore(tracker, sd, tolerance) {
    var result = { score: 0, potAnchorMatched: false, distinctIds: [] };
    var zone = OC.TERRITORIES[tracker.territory];
    if (!zone || Number(tracker.territory) !== Number(sd.territory) ||
        !OC.isCnDatacenter(tracker.datacenter || tracker.dc) ||
        !OC.isCnDatacenter(sd.datacenter || sd.dc || 101)) return result;
    tolerance = tolerance == null ? 15 : Math.max(0, Number(tolerance));
    var left = evidence(tracker), right = evidence(sd);
    function near(a, b, limit) { return a > 0 && b > 0 && Math.abs(a - b) <= limit; }
    // Count each ID once, even if both endpoints and multiple reports agree.
    Object.keys(left).forEach(function (key) {
      var id = Number(key);
      var pot = zone.potIds.indexOf(id) >= 0;
      var fate = zone.fateIds.indexOf(id) >= 0;
      if (!right[id] || (!pot && !fate && zone.ceIds.indexOf(id) < 0)) return;
      var match = left[id].some(function (a) {
        return right[id].some(function (b) {
          if (pot || fate) return near(a.spawn, b.spawn, tolerance) || (fate && near(a.death, b.death, tolerance));
          return a.stage > 0 && a.stage === b.stage && near(a.pop, b.pop, 2);
        });
      });
      if (match) {
        result.distinctIds.push(id);
        result.score++;
        if (pot) result.potAnchorMatched = true;
      }
    });
    return result;
  }

  function bestMatch(tracker, rows, tolerance) {
    var best = null, score = 1, tied = false;
    function identity(row) {
      return row.sd_tracking_id || row.sdTrackingId || row.sd_number || row.sdNumber || row.tracker_id || row;
    }
    (rows || []).forEach(function (row) {
      var value = corroborationScore(tracker, row, tolerance).score;
      if (value > score) {
        best = row;
        score = value;
        tied = false;
      } else if (best && value === score && identity(row) !== identity(best)) tied = true;
    });
    return best && !tied ? { row: best, score: score } : null;
  }

  function findMatchingSdRow(tracker, rows, tolerance) {
    var match = bestMatch(tracker, rows, tolerance);
    return match && match.row;
  }

  function copy(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function seen(entry) {
    return Math.max(Number(entry.last_seen) || 0, Number(entry.spawn_time) || 0, Number(entry.death_time) || 0);
  }

  function ended(entry) {
    return !(entry.state > 0) && entry.death_time > 0 && Number(entry.death_time) >= (Number(entry.spawn_time) || 0);
  }

  function mergeEntries(tracker, sd) {
    var byId = {};
    (tracker || []).forEach(function (entry) { byId[entry.fate_id] = entry; });
    (sd || []).forEach(function (entry) {
      var id = entry.fate_id, old = byId[id];
      if (!old) {
        byId[id] = entry;
        return;
      }
      var newer = seen(entry) > seen(old) ||
        (seen(entry) === seen(old) && (!ended(old) || ended(entry)));
      var winner = newer ? entry : old;
      if (entry.sd_cooldown_sec != null) winner.sd_cooldown_sec = entry.sd_cooldown_sec;
      if (entry.sd_ended_at > 0) winner.sd_ended_at = entry.sd_ended_at;
      if (!newer && !ended(entry) && !ended(old) && !(old.spawn_time > seen(entry))) {
        if (!entry.state || !(Number(old.state) > 0) || entry.state === Number(old.state)) {
          ['sd_stage', 'sd_stage_ends_at', 'sd_progress', 'sd_participants'].forEach(function (key) {
            if (key in entry) winner[key] = entry[key];
          });
        }
      }
      ['killed_ces', 'killed_fates', 'respawn_times'].forEach(function (key) {
        if (key in old) winner[key] = old[key];
      });
      byId[id] = winner;
    });
    return Object.keys(byId).map(function (id) { return byId[id]; });
  }

  function mergeIslandHistories(tracker, sd) {
    if (!tracker && !sd) return null;
    var out = copy(tracker || sd);
    if (!tracker || !sd) {
      out.source = tracker ? 'tracker' : 'silverdasher';
      return out;
    }
    sd = copy(sd);
    out.source = 'both';
    out.territory = tracker.territory || sd.territory;
    out.lastUpdate = Math.max(tracker.lastUpdate || 0, sd.lastUpdate || 0);
    ['sdNumber', 'sdTrackingId', 'sdActiveClients', 'sdRawHistory', 'sdKills'].forEach(function (key) {
      out[key] = sd[key];
    });
    out.pot = OC.Pots.merge(out.pot, sd.pot);
    out.fate = mergeEntries(out.fate, sd.fate);
    out.ce = mergeEntries(out.ce, sd.ce);
    return out;
  }

  function mergeOverviewLists(overview, trackerRows, sdRows, now) {
    if (now == null) now = nowSec();
    overview = overview || OC.Pots.dcOverview(trackerRows, now);
    sdRows = sdRows || [];
    var raw = {}, claims = [], links = [], result = [];
    (trackerRows || []).forEach(function (row) { raw[row.id] = row; });
    overview.forEach(function (item, i) {
      var match = bestMatch(raw[item.rowId] || item, sdRows);
      if (!match) return;
      var index = sdRows.indexOf(match.row);
      var claim = claims[index];
      if (!claim || match.score > claim.score) claims[index] = { score: match.score, owner: i };
      else if (match.score === claim.score) claim.owner = -1;
    });
    claims.forEach(function (claim, index) {
      if (claim.owner >= 0) links[claim.owner] = sdRows[index];
    });

    function include(item, row) {
      var pot = OC.Pots.merge(item && item.potHistory, row.pot_history);
      var status = OC.Pots.status(pot, now);
      if (!status) return;
      var merged = item ? copy(item) : { id: row.tracker_id, rowId: 0, dc: 101, territory: row.territory };
      Object.keys(status).forEach(function (key) { merged[key] = status[key]; });
      merged.potHistory = pot;
      merged.source = item ? 'both' : 'silverdasher';
      merged.sources = item ? (item.sources || 1) + 1 : 1;
      merged.sdNumber = row.sd_number;
      merged.sdTrackingId = row.sd_tracking_id;
      merged.sdActiveClients = row.sd_active_clients;
      merged.lastUpdate = Math.max(merged.lastUpdate || 0, row.last_update || 0);
      merged.ago = now - merged.lastUpdate;
      result.push(merged);
    }

    overview.forEach(function (item, i) {
      if (links[i]) include(item, links[i]);
      else {
        var tracker = copy(item);
        tracker.source = 'tracker';
        result.push(tracker);
      }
    });
    sdRows.forEach(function (row, i) {
      if (!claims[i] || claims[i].owner < 0) include(null, row);
    });
    return result.sort(function (a, b) {
      return Number(b.alive) - Number(a.alive) || a.etaSec - b.etaSec || b.lastUpdate - a.lastUpdate;
    });
  }

  function applyLiveCeMessage(history, msg) {
    var out = copy(history);
    if (!out || !msg) return out;
    var zone = OC.TERRITORIES[out.territory];
    var id = Number(msg.ceId), stage = Number(msg.stage), time = sec(msg.observedAt);
    if (!zone || zone.ceIds.indexOf(id) < 0 || [0, 1, 2, 3].indexOf(stage) < 0 || time < 0 ||
        (msg.territory && Number(msg.territory) !== Number(out.territory)) ||
        (msg.island && out.sdNumber && Number(msg.island) !== Number(out.sdNumber))) return out;
    var entries = out.ce = out.ce || [];
    var i = 0;
    while (i < entries.length && Number(entries[i].fate_id) !== id) i++;
    var old = entries[i];
    if (old && seen(old) > time) return out;
    var spawn = old && old.state > 0 && old.spawn_time > 0 ? old.spawn_time : time;
    entries[i] = ceEntry(id, stage, Number(msg.stageEndsAtSec), spawn, time, msg);
    out.lastUpdate = Math.max(out.lastUpdate || 0, time);
    return out;
  }

  OC.SilverDasher = {
    BASE_URL: BASE_URL, TERRITORIES: TERRITORIES,
    MIN_POLL_MS: 15000, KILLS_POLL_MS: 20000, ENV_POLL_MS: 600000,
    BACKOFF_INITIAL_MS: BACKOFF_INITIAL_MS, BACKOFF_MAX_MS: BACKOFF_MAX_MS,
    state: state, resetState: resetState, nowMs: nowMs, nowSec: nowSec,
    requestJson: requestJson, fetchExploration: fetchExploration, fetchEnvironment: fetchEnvironment,
    fetchKills: fetchKills, buildKillWindows: buildKillWindows, normalizeSnapshot: normalizeSnapshot,
    rowToHistory: rowToHistory, corroborationScore: corroborationScore, findMatchingSdRow: findMatchingSdRow,
    mergeIslandHistories: mergeIslandHistories, mergeOverviewLists: mergeOverviewLists,
    applyLiveCeMessage: applyLiveCeMessage
  };
})(typeof window !== 'undefined' ? window : this);
