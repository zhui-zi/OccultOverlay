/* Magic Pot prediction and strict instance matching aligned with OccultPotNotifier. */
(function (global) {
  'use strict';
  var OC = global.OC = global.OC || {};
  var RESPAWN = 1800;
  var POT_IDS = [1976, 1977, 2072, 2073];
  var CN_PRIMARY_DC = 101;
  var CN_LEGACY_DCS = [101, 102, 103, 104];

  function isCnDc(dc) {
    return OC.isCnDatacenter
      ? OC.isCnDatacenter(dc)
      : CN_LEGACY_DCS.indexOf(number(dc, 0)) >= 0;
  }

  function normalizeDc(dc) {
    if (OC.normalizeDatacenter) return OC.normalizeDatacenter(dc);
    dc = number(dc, 0);
    return isCnDc(dc) ? CN_PRIMARY_DC : dc;
  }

  function sameDcScope(a, b) {
    if (OC.sameDatacenterScope) return OC.sameDatacenterScope(a, b);
    a = normalizeDc(a);
    b = normalizeDc(b);
    return !!a && !!b && a === b;
  }

  function isContextFate(id) {
    return (id >= 1962 && id <= 1972) || (id >= 2074 && id <= 2084);
  }

  function parse(s) {
    if (Array.isArray(s)) return s;
    try { return JSON.parse(s || '[]'); } catch (e) { return []; }
  }

  function number(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function sideOf(id) {
    return (OC.POTS[number(id, 0)] || {}).side || null;
  }

  function otherSide(side) {
    return side === 'north' ? 'south' : side === 'south' ? 'north' : null;
  }

  function seenAt(entry) {
    return Math.max(number(entry && entry.last_seen, -1), number(entry && entry.spawn_time, -1));
  }

  function spawnedEntries(arr) {
    return parse(arr).filter(function (entry) {
      return POT_IDS.indexOf(number(entry && entry.fate_id, 0)) >= 0 &&
        number(entry && entry.spawn_time, -1) > 0;
    });
  }

  function latestSpawn(arr) {
    var latest = null;
    spawnedEntries(arr).forEach(function (entry) {
      if (!latest ||
          number(entry.spawn_time, -1) > number(latest.spawn_time, -1) ||
          (number(entry.spawn_time, -1) === number(latest.spawn_time, -1) &&
            seenAt(entry) > seenAt(latest))) {
        latest = entry;
      }
    });
    return latest;
  }

  function isOpen(entry, now) {
    var spawn = number(entry && entry.spawn_time, -1);
    var death = number(entry && entry.death_time, -1);
    if (spawn <= 0 || (death > 0 && death >= spawn)) return false;

    // Expire stale live rows because the cloud may miss an end packet.
    return now - spawn < RESPAWN;
  }

  function latestAlive(arr, now) {
    var alive = null;
    spawnedEntries(arr).forEach(function (entry) {
      if (!isOpen(entry, now)) return;
      if (!alive || seenAt(entry) > seenAt(alive)) alive = entry;
    });
    return alive;
  }

  function prediction(anchor, now) {
    if (!anchor) return null;
    var spawn = number(anchor.spawn_time, -1);
    if (spawn <= 0 || now < spawn) return null;

    // Predict one cycle from an observed anchor; after it passes, require a new Add.
    var nextEpoch = spawn + RESPAWN;
    if (now >= nextEpoch) return null;
    var anchorSide = sideOf(anchor.fate_id);
    return {
      alive: false,
      nextEpoch: nextEpoch,
      etaSec: nextEpoch - now,
      side: otherSide(anchorSide),
      anchorEpoch: spawn,
      anchorId: number(anchor.fate_id, 0),
      cycles: 1
    };
  }

  function copyEntry(entry) {
    var out = {};
    for (var key in entry) out[key] = entry[key];
    return out;
  }

  function rotr(value, bits) {
    return (value >>> bits) | (value << (32 - bits));
  }

  // Synchronous SHA-256 for the 12-byte DR context avoids WebCrypto dependency in
  // older ACT embedded browsers.
  function sha256Hex(bytes) {
    var k = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var padded = bytes.slice();
    padded.push(0x80);
    while (padded.length % 64 !== 56) padded.push(0);
    var bitLength = bytes.length * 8;
    for (var p = 7; p >= 0; p--) padded.push(p < 4 ? (bitLength >>> (p * 8)) & 0xff : 0);

    for (var offset = 0; offset < padded.length; offset += 64) {
      var w = new Array(64);
      var i;
      for (i = 0; i < 16; i++) {
        var j = offset + i * 4;
        w[i] = ((padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3]) | 0;
      }
      for (i = 16; i < 64; i++) {
        var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3];
      var e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var big1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + big1 + ch + k[i] + w[i]) | 0;
        var big0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (big0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0;
      h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0;
      h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    return h.map(function (value) {
      return ('00000000' + (value >>> 0).toString(16)).slice(-8);
    }).join('').toUpperCase();
  }

  function writeLe32(bytes, offset, value) {
    value = Number(value) >>> 0;
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >>> 8) & 0xff;
    bytes[offset + 2] = (value >>> 16) & 0xff;
    bytes[offset + 3] = (value >>> 24) & 0xff;
  }

  function contextFingerprint(dc, fateId, epoch) {
    var bytes = new Array(12);
    writeLe32(bytes, 0, dc);
    writeLe32(bytes, 4, fateId);
    writeLe32(bytes, 8, epoch);
    return sha256Hex(bytes);
  }

  function sortedIds(values) {
    var seen = {};
    return (values || []).map(function (value) { return number(value, 0); })
      .filter(function (value) {
        if (!value || seen[value]) return false;
        seen[value] = true;
        return true;
      }).sort(function (a, b) { return a - b; });
  }

  function newestIsland(items) {
    return (items || []).slice().sort(function (a, b) {
      return number(b.lastUpdate, 0) - number(a.lastUpdate, 0) ||
        number(b.rowId, 0) - number(a.rowId, 0);
    })[0] || null;
  }

  // Prefer the canonical CN datacenter (101) when duplicate rows describe one merged island.
  function preferredIsland(items, dc) {
    var preferCnPrimary = isCnDc(dc);
    return (items || []).slice().sort(function (a, b) {
      if (preferCnPrimary) {
        var aPrimary = number(a.dc, 0) === CN_PRIMARY_DC ? 1 : 0;
        var bPrimary = number(b.dc, 0) === CN_PRIMARY_DC ? 1 : 0;
        if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      }
      return number(b.lastUpdate, 0) - number(a.lastUpdate, 0) ||
        number(b.rowId, 0) - number(a.rowId, 0);
    })[0] || null;
  }

  function extractFateSpawns(tracker, fates) {
    var spawns = [];
    var seen = {};
    function add(fateId, spawnEpoch) {
      fateId = number(fateId, 0);
      spawnEpoch = number(spawnEpoch, 0);
      if (!isContextFate(fateId) || spawnEpoch <= 0) return;
      var key = fateId + ':' + spawnEpoch;
      if (seen[key]) return;
      seen[key] = true;
      spawns.push({ fateId: fateId, spawnEpoch: spawnEpoch });
    }
    add(tracker && tracker.fate, tracker && tracker.fate_timestamp);
    (fates || []).forEach(function (entry) {
      add(entry && entry.fate_id, entry && entry.spawn_time);
    });
    return spawns;
  }

  function canonicalizeFingerprint(tracker, fateSpawns) {
    var raw = String(tracker && tracker.last_fate || '').toUpperCase();
    var dc = number(tracker && tracker.datacenter, 0);
    if (!raw || !dc) {
      return { valid: false, canonicalFingerprint: raw, fateId: 0, spawnEpoch: 0 };
    }
    var canonicalDc = normalizeDc(dc);
    for (var i = 0; i < (fateSpawns || []).length; i++) {
      var spawn = fateSpawns[i];
      if (contextFingerprint(dc, spawn.fateId, spawn.spawnEpoch) !== raw) continue;
      return {
        valid: true,
        canonicalFingerprint: canonicalDc === dc
          ? raw
          : contextFingerprint(canonicalDc, spawn.fateId, spawn.spawnEpoch),
        fateId: spawn.fateId,
        spawnEpoch: spawn.spawnEpoch
      };
    }
    return { valid: false, canonicalFingerprint: raw, fateId: 0, spawnEpoch: 0 };
  }

  function sharesCorroboratedFate(left, right, tolerance) {
    tolerance = Math.max(0, number(tolerance, 15));
    var leftSpawns = left && left.fateSpawns || [];
    var rightSpawns = right && right.fateSpawns || [];
    if (!leftSpawns.length || !rightSpawns.length) return false;
    return leftSpawns.some(function (a) {
      return rightSpawns.some(function (b) {
        return a.fateId === b.fateId && Math.abs(a.spawnEpoch - b.spawnEpoch) <= tolerance;
      });
    });
  }

  function preferOverviewRow(candidate, current) {
    if (!current) return true;
    var candPrimary = isCnDc(candidate.dc) && number(candidate.dc, 0) === CN_PRIMARY_DC;
    var currPrimary = isCnDc(current.dc) && number(current.dc, 0) === CN_PRIMARY_DC;
    if (candPrimary !== currPrimary) {
      var diff = number(candidate.lastUpdate, 0) - number(current.lastUpdate, 0);
      if (candPrimary && diff >= -60) return true;
      if (currPrimary && diff <= 60) return false;
    }
    return number(candidate.lastUpdate, 0) > number(current.lastUpdate, 0) ||
      (number(candidate.lastUpdate, 0) === number(current.lastUpdate, 0) &&
        number(candidate.rowId, 0) > number(current.rowId, 0));
  }

  function sameIds(left, right) {
    left = sortedIds(left);
    right = sortedIds(right);
    if (left.length !== right.length) return false;
    for (var i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return false;
    }
    return true;
  }

  function fingerprintMatchesWindow(item, fateIds, now, lookbackSec) {
    if (item.fingerprintValid) return true;
    var target = String(item.fingerprint || '').toUpperCase();
    var dc = number(item.dc, 0);
    if (!/^[0-9A-F]{64}$/.test(target) || !dc) return false;
    fateIds = sortedIds(fateIds).filter(isContextFate);
    if (!fateIds.length) return false;
    now = number(now, Math.floor(Date.now() / 1000));
    lookbackSec = Math.max(0, number(lookbackSec, 3600));
    var missKey = [dc, target, fateIds.join(','), Math.floor(now / 60), lookbackSec].join(':');
    if (item.fingerprintMiss === missKey) return false;
    for (var i = 0; i < fateIds.length; i++) {
      for (var epoch = now + 15; epoch >= now - lookbackSec; epoch--) {
        if (contextFingerprint(dc, fateIds[i], epoch) !== target) continue;
        item.fingerprintValid = true;
        item.fingerprintFateId = fateIds[i];
        item.fingerprintSpawnEpoch = epoch;
        return true;
      }
    }
    item.fingerprintMiss = missKey;
    return false;
  }

  var Pots = OC.Pots = {
    respawnSec: RESPAWN,

    // SHA-256(dcID, fateID, StartTimeEpoch), compatible with OccultPotNotifier.
    contextFingerprint: contextFingerprint,

    contextFingerprints: function (dc, fateId, observedEpoch, radius) {
      dc = number(dc, 0);
      fateId = number(fateId, 0);
      observedEpoch = number(observedEpoch, 0);
      radius = Math.max(0, number(radius, 0));
      if (!dc || !isContextFate(fateId) || !observedEpoch) return [];
      var hashes = [];
      for (var delta = -radius; delta <= radius; delta++) {
        hashes.push(contextFingerprint(dc, fateId, observedEpoch + delta));
      }
      return hashes;
    },

    /**
     * Return the live Pot or the next observed-anchor cycle; expired anchors yield null.
     * Result: { alive, etaSec, nextEpoch, side, anchorEpoch, anchorId, cycles }.
     */
    status: function (potArr, now) {
      now = number(now, Math.floor(Date.now() / 1000));
      var arr = spawnedEntries(potArr);
      if (!arr.length) return null;

      var alive = latestAlive(arr, now);
      if (alive) {
        var spawn = number(alive.spawn_time, -1);
        return {
          alive: true,
          nextEpoch: spawn + RESPAWN,
          etaSec: spawn + RESPAWN - now,
          side: sideOf(alive.fate_id),
          anchorEpoch: spawn,
          anchorId: number(alive.fate_id, 0),
          cycles: 0
        };
      }

      return prediction(latestSpawn(arr), now);
    },

    /** Merge cloud and local history by newest observation, then newest death time. */
    merge: function (shared, local) {
      var byId = {};
      parse(shared).concat(parse(local)).forEach(function (entry) {
        var id = number(entry && entry.fate_id, 0);
        if (POT_IDS.indexOf(id) < 0) return;
        var current = byId[id];
        var incomingSeen = seenAt(entry);
        var currentSeen = seenAt(current);
        var incomingDeath = number(entry.death_time, -1);
        var currentDeath = number(current && current.death_time, -1);
        if (!current || incomingSeen > currentSeen ||
            (incomingSeen === currentSeen && incomingDeath > currentDeath)) {
          byId[id] = copyEntry(entry);
        }
      });
      return POT_IDS.map(function (id) { return byId[id]; }).filter(Boolean);
    },

    // Select the target with the latest observation or spawn.
    currentId: function (arr) {
      var best = 0, id = null;
      (arr || []).forEach(function (entry) {
        var seen = seenAt(entry);
        if (seen > best) { best = seen; id = entry.fate_id; }
      });
      return id;
    },

    /**
     * List active islands independently of Pot data for player-instance matching.
     * Result items include IDs, fingerprint, data center, freshness, and live events.
     */
    islandList: function (rows, now) {
      now = number(now, Math.floor(Date.now() / 1000));
      var groups = {};
      (rows || []).forEach(function (tracker) {
        var lastUpdate = number(tracker.last_update, 0);
        function alive(entry) {
          return OC.historyAlive(entry, lastUpdate, now);
        }
        var ces = parse(tracker.encounter_history);
        var fates = parse(tracker.fate_history);
        var pots = parse(tracker.pot_history);
        var ids = [], activeEvents = [], cePhases = [];
        ces.forEach(function (entry) {
          var fateId = number(entry && entry.fate_id, 0);
          var status = number(entry && (entry.state != null ? entry.state : entry.status), 0);
          var popTime = number(entry && entry.pop_time, 0);
          if (fateId && status > 0 && popTime >= 1000000000 && alive(entry)) {
            cePhases.push({ fateId: fateId, status: status, popTime: popTime });
          }
        });
        ces.concat(fates).forEach(function (entry) {
          if (!alive(entry)) return;
          var fateId = number(entry.fate_id, 0);
          var spawnEpoch = number(entry.spawn_time, 0);
          ids.push(fateId);
          activeEvents.push({
            fateId: fateId,
            spawnEpoch: spawnEpoch,
            lastSeen: seenAt(entry)
          });
        });
        var activeDirectorIds = [];
        fates.concat(pots).forEach(function (entry) {
          var fateId = number(entry.fate_id, 0);
          var entryAlive = POT_IDS.indexOf(fateId) >= 0 ? isOpen(entry, now) : alive(entry);
          if (entryAlive) activeDirectorIds.push(fateId);
        });
        var endEvents = [];
        fates.concat(pots).forEach(function (entry) {
          var deathEpoch = number(entry && entry.death_time, -1);
          if (deathEpoch <= 0) return;
          endEvents.push({
            fateId: number(entry.fate_id, 0),
            deathEpoch: deathEpoch
          });
        });
        var fingerprint = tracker.last_fate || '';
        var fateSpawns = extractFateSpawns(tracker, fates);
        var fpInfo = canonicalizeFingerprint(tracker, fateSpawns);
        var item = {
          id: tracker.tracker_id,
          rowId: number(tracker.id, 0),
          fingerprint: fingerprint,
          canonicalFingerprint: fpInfo.canonicalFingerprint,
          fingerprintValid: fpInfo.valid,
          territory: number(tracker.territory, 0),
          dc: tracker.datacenter,
          canonicalDc: normalizeDc(tracker.datacenter),
          lastUpdate: lastUpdate,
          ago: now - lastUpdate,
          aliveIds: ids,
          activeEvents: activeEvents,
          cePhases: cePhases,
          activeDirectorIds: sortedIds(activeDirectorIds),
          endEvents: endEvents,
          fateSpawns: fateSpawns,
          ceId: Pots.currentId(ces),
          fateId: Pots.currentId(fates)
        };
        var identity = item.fingerprint ? 'f:' + item.fingerprint : 't:' + item.id;
        var key = item.territory + ':' + item.dc + ':' + identity;
        var current = groups[key];
        if (!current || item.lastUpdate > current.lastUpdate ||
            (item.lastUpdate === current.lastUpdate && item.rowId > current.rowId)) {
          groups[key] = item;
        }
      });
      return Object.keys(groups).map(function (key) { return groups[key]; });
    },

    /**
     * Bind only by DR fingerprint or unambiguous local Add time; a FATE ID alone
     * cannot distinguish concurrent islands.
     */
    matchIsland: function (islands, evidence, dc, tolerance) {
      islands = islands || [];
      evidence = evidence || {};
      tolerance = Math.max(0, number(tolerance, 15));
      var scoped = dc ? islands.filter(function (item) {
        return sameDcScope(item.dc, dc);
      }) : islands.slice();
      var territory = number(evidence.territory, 0);
      if (territory) scoped = scoped.filter(function (item) {
        return number(item.territory, 0) === territory;
      });

      // FATE-start fingerprints outrank CE snapshots, whose deadlines may coincide.
      var hashes = (evidence.fingerprints || []).map(function (value) {
        return String(value || '').toUpperCase();
      });
      if (hashes.length) {
        var exact = String(evidence.fingerprint || '').toUpperCase();
        if (exact) {
          var exactMatches = scoped.filter(function (item) {
            return String(item.fingerprint || '').toUpperCase() === exact ||
              String(item.canonicalFingerprint || '').toUpperCase() === exact;
          });
          if (exactMatches.length === 1) return exactMatches[0];
          // Exact-fingerprint duplicates describe one logical instance.
          if (exactMatches.length > 1) return preferredIsland(exactMatches, dc);
        }
        var fingerprintMatches = scoped.filter(function (item) {
          var rawFp = String(item.fingerprint || '').toUpperCase();
          var canonicalFp = String(item.canonicalFingerprint || '').toUpperCase();
          return (rawFp && hashes.indexOf(rawFp) >= 0) ||
            (canonicalFp && hashes.indexOf(canonicalFp) >= 0);
        });
        if (fingerprintMatches.length === 1) return fingerprintMatches[0];
        if (fingerprintMatches.length > 1) {
          var sharedCanonical = String(fingerprintMatches[0].canonicalFingerprint || '').toUpperCase();
          if (sharedCanonical && fingerprintMatches.every(function (item) {
            return String(item.canonicalFingerprint || '').toUpperCase() === sharedCanonical;
          })) {
            return preferredIsland(fingerprintMatches, dc);
          }
          return null;
        }
      }

      // Match legacy CN fingerprints (102-104) only when no canonical row matched.
      var legacyExact = (evidence.legacyExactFingerprints || []).map(function (value) {
        return String(value || '').toUpperCase();
      }).filter(Boolean);
      if (legacyExact.length) {
        var legacyExactMatches = scoped.filter(function (item) {
          var rawFp = String(item.fingerprint || '').toUpperCase();
          return rawFp && legacyExact.indexOf(rawFp) >= 0;
        });
        if (legacyExactMatches.length === 1) return legacyExactMatches[0];
        if (legacyExactMatches.length > 1) return preferredIsland(legacyExactMatches, dc);
      }
      var legacyHashes = (evidence.legacyFingerprints || []).map(function (value) {
        return String(value || '').toUpperCase();
      }).filter(Boolean);
      if (legacyHashes.length) {
        var legacyMatches = scoped.filter(function (item) {
          var rawFp = String(item.fingerprint || '').toUpperCase();
          return rawFp && legacyHashes.indexOf(rawFp) >= 0;
        });
        if (legacyMatches.length === 1) return legacyMatches[0];
        if (legacyMatches.length > 1) return null;
      }

      // CE popTime is supporting evidence only and never overrides a FATE fingerprint.
      var ceSignals = evidence.cePhases || [];
      if (ceSignals.length) {
        var bestCeScore = 0;
        var ceMatches = [];
        scoped.forEach(function (item) {
          var score = ceSignals.filter(function (signal) {
            return (item.cePhases || []).some(function (remote) {
              return number(remote.fateId, 0) === number(signal.fateId, 0) &&
                number(remote.status, 0) === number(signal.status, 0) &&
                number(remote.popTime, 0) === number(signal.popTime, 0);
            });
          }).length;
          if (!score || score < bestCeScore) return;
          if (score > bestCeScore) {
            bestCeScore = score;
            ceMatches = [];
          }
          ceMatches.push(item);
        });
        if (ceMatches.length === 1) return ceMatches[0];
      }

      var ends = evidence.ends || [];
      if (ends.length) {
        var bestEndScore = 0;
        var endMatches = [];
        scoped.forEach(function (item) {
          var score = ends.filter(function (signal) {
            return (item.endEvents || []).some(function (remote) {
              return number(remote.fateId, 0) === number(signal.fateId, 0) &&
                Math.abs(number(remote.deathEpoch, 0) - number(signal.deathEpoch, 0)) <= tolerance;
            });
          }).length;
          if (!score || score < bestEndScore) return;
          if (score > bestEndScore) {
            bestEndScore = score;
            endMatches = [];
          }
          endMatches.push(item);
        });
        if (endMatches.length === 1) return endMatches[0];
        // Two independent Removes identify one instance despite duplicate reporter rows.
        if (endMatches.length > 1) {
          return bestEndScore >= 2 ? preferredIsland(endMatches, dc) : null;
        }
      }

      var signals = evidence.events || [];
      var bestEventScore = 0;
      var candidates = [];
      scoped.forEach(function (item) {
        var score = signals.filter(function (signal) {
          return (item.activeEvents || []).some(function (remote) {
            return number(remote.fateId, 0) === number(signal.fateId, 0) &&
              Math.abs(number(remote.spawnEpoch, 0) - number(signal.spawnEpoch, 0)) <= tolerance;
          });
        }).length;
        if (!score || score < bestEventScore) return;
        if (score > bestEventScore) {
          bestEventScore = score;
          candidates = [];
        }
        candidates.push(item);
      });
      if (candidates.length === 1) return candidates[0];
      return candidates.length > 1 && bestEventScore >= 2 ? preferredIsland(candidates, dc) : null;
    },

    /**
     * Find a read-only initial-replay candidate with a valid fingerprint and exact
     * director-258 FATE/Pot set. Never use this result for writes.
     */
    matchSnapshotIsland: function (islands, activeIds, dc, territory, timestamp) {
      activeIds = sortedIds(activeIds);
      if (!activeIds.length) return null;
      var stateMatches = (islands || []).filter(function (item) {
        return (!dc || sameDcScope(item.dc, dc)) &&
          (!territory || number(item.territory, 0) === number(territory, 0)) &&
          sameIds(item.activeDirectorIds, activeIds);
      });
      if (stateMatches.length !== 1) return null;
      var matches = stateMatches.filter(function (item) {
        return fingerprintMatchesWindow(item, activeIds, timestamp, 3600);
      });
      return matches.length === 1 ? matches[0] : null;
    },

    /**
     * Build the region overview, merging duplicates across canonical and legacy CN DCs
     * by canonicalized fingerprint, corroborated pot/FATE timings, or Pot sequences.
     */
    dcOverview: function (rows, now) {
      now = number(now, Math.floor(Date.now() / 1000));
      var items = (rows || []).map(function (tracker) {
        var potHistory = parse(tracker.pot_history);
        var status = Pots.status(potHistory, now);
        if (!status) return null;
        var ces = parse(tracker.encounter_history), fates = parse(tracker.fate_history);
        var spawns = spawnedEntries(potHistory).map(function (entry) {
          return number(entry.spawn_time, -1);
        }).sort(function (a, b) { return a - b; });
        var fateSpawns = extractFateSpawns(tracker, fates);
        var fpInfo = canonicalizeFingerprint(tracker, fateSpawns);
        return {
          id: tracker.tracker_id,
          rowId: number(tracker.id, 0),
          fingerprint: tracker.last_fate || '',
          canonicalFingerprint: fpInfo.canonicalFingerprint,
          territory: number(tracker.territory, 0),
          dc: tracker.datacenter,
          canonicalDc: normalizeDc(tracker.datacenter),
          lastUpdate: tracker.last_update,
          ago: now - tracker.last_update,
          alive: status.alive,
          etaSec: status.etaSec,
          nextEpoch: status.nextEpoch,
          side: status.side,
          anchorEpoch: status.anchorEpoch,
          anchorId: status.anchorId,
          spawns: spawns,
          fateSpawns: fateSpawns,
          potHistory: potHistory,
          ceId: Pots.currentId(ces),
          fateId: Pots.currentId(fates)
        };
      }).filter(Boolean);

      var groups = {}, counts = {};
      items.forEach(function (item) {
        var fallback = item.spawns.map(function (spawn) {
          return Math.round(spawn / 60);
        }).join(',');
        var signature = item.canonicalFingerprint ? 'f:' + item.canonicalFingerprint : 'p:' + fallback;
        var key = item.territory + ':' + item.canonicalDc + ':' + signature;
        counts[key] = (counts[key] || 0) + 1;
        var current = groups[key];
        if (preferOverviewRow(item, current)) {
          groups[key] = item;
        }
      });

      var grouped = Object.keys(groups).map(function (key) {
        var item = groups[key];
        item.sources = counts[key];
        return item;
      });

      var list = [];
      grouped.forEach(function (item) {
        if (isCnDc(item.canonicalDc) && item.anchorId && item.anchorEpoch > 0) {
          var matchIndex = -1;
          for (var i = 0; i < list.length; i++) {
            var other = list[i];
            if (other.territory !== item.territory || !isCnDc(other.canonicalDc)) continue;
            if (other.anchorId !== item.anchorId ||
                Math.abs(other.anchorEpoch - item.anchorEpoch) > 15) continue;
            if (!sharesCorroboratedFate(other, item, 15)) continue;
            matchIndex = i;
            break;
          }
          if (matchIndex >= 0) {
            var existing = list[matchIndex];
            var winner = preferOverviewRow(item, existing) ? item : existing;
            winner.sources = (existing.sources || 1) + (item.sources || 1);
            list[matchIndex] = winner;
            return;
          }
        }
        list.push(item);
      });

      list.sort(function (a, b) {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (a.etaSec !== b.etaSec) return a.etaSec - b.etaSec;
        return b.lastUpdate - a.lastUpdate;
      });
      return list;
    }
  };
})(typeof window !== 'undefined' ? window : this);
