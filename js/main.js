/* Reconciles local ACT director state with strictly matched shared tracker data. */
(function (global) {
  'use strict';
  var OC = global.OC = global.OC || {};
  var t = function (k) { return OC.i18n.t(k); };
  function nm(o) { return OC.localName(o, OC.Settings.get('lang')); }
  function now() { return Math.floor(Date.now() / 1000); }
  function potForSide(side, territory) {
    var found = null;
    Object.keys(OC.POTS).some(function (key) {
      var def = OC.POTS[key];
      if (def.side !== side || Number(def.territory) !== Number(territory)) return false;
      found = def;
      return true;
    });
    return found;
  }
  var CN_PRIMARY_DC = OC.CN_PRIMARY_DC || 101;
  var CN_DCS = (OC.CN_LEGACY_DCS || [101, 102, 103, 104]).slice();
  var GLOBAL_DCS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  function isCnDc(dc) {
    return OC.isCnDatacenter ? OC.isCnDatacenter(dc) : CN_DCS.indexOf(Number(dc)) >= 0;
  }
  function normalizeDc(dc) {
    if (OC.normalizeDatacenter) return OC.normalizeDatacenter(dc);
    dc = Number(dc) || 0;
    return isCnDc(dc) ? CN_PRIMARY_DC : dc;
  }
  function sameDcScope(a, b) {
    if (OC.sameDatacenterScope) return OC.sameDatacenterScope(a, b);
    a = normalizeDc(a);
    b = normalizeDc(b);
    return !!a && !!b && a === b;
  }
  function legacyCnDcs(dc) {
    return isCnDc(dc)
      ? CN_DCS.filter(function (id) { return id !== CN_PRIMARY_DC; })
      : [];
  }
  function buildLegacyFingerprintQueries(dc, fateId, spawnEpoch, radius) {
    if (!OC.Pots || !OC.Pots.contextFingerprint || !OC.Pots.contextFingerprints) return [];
    return legacyCnDcs(dc).map(function (legacyDc) {
      return {
        dc: legacyDc,
        exact: OC.Pots.contextFingerprint(legacyDc, fateId, spawnEpoch),
        fingerprints: OC.Pots.contextFingerprints(legacyDc, fateId, spawnEpoch, radius)
      };
    }).filter(function (entry) {
      return entry.fingerprints && entry.fingerprints.length;
    });
  }
  function flattenLegacyFingerprints(queries) {
    var out = [];
    (queries || []).forEach(function (entry) {
      (entry.fingerprints || []).forEach(function (hash) {
        if (hash && out.indexOf(hash) < 0) out.push(hash);
      });
    });
    return out;
  }
  var TRACKER_VERSION = 'OccultOverlay-v73-dev';
  var HIGHLIGHT_REMOVE_GRACE_MS = 15000;
  var DIRECTOR_END_GRACE_MS = 7000;
  var BINDING_ROLLOVER_GRACE_MS = 15000;
  var MIN_ISLAND_EVIDENCE = 3;

  var State = OC.State = { highlights: [], expandedMonsters: {}, battleFilter: 'all', detail: null, detailId: null, detailLocating: false };

  var App = OC.App = {
    openPanel: null,
    settingsSection: 'general',
    collapsed: false,
    _dc: [],        // Deduplicated Magic Pot overview, sorted for display.

    mySdTrackingId: null, mySdNumber: 0, mySdBindMode: '', mySdTerritory: 0,
    _sdStayId: '', _sdLogLocation: null, _sdSnapshotIslands: [], _sdRows: [], _sdIslands: [],
    _sdIsland: null, _sdLoaded: false, _sdLastFetch: 0, _sdLastMode: '', _sdFetching: false,
    _sdLastSnapMode: '', _dcError: false,
    _sdMissingCount: 0, _sdKillsByTracking: {}, _sdLastKillsAt: 0, _sdLastKillsKey: '',
    _sdKillsFetching: false, _sdEnvFetching: false, _sdEnvTerritory: 0, _sdKillTimes: {},

    usesSilverDasher: function () {
      return !!(OC.SilverDasher && this.trackerDatacenters().indexOf(CN_PRIMARY_DC) >= 0);
    },

    activeTerritory: function () {
      var zone = Number(OC.Overlay.territoryId);
      if (zone === 1252 || zone === 1346) return zone;
      return Number(OC.MAP && OC.MAP.territory) === 1346 ? 1346 : 1252;
    },

    shouldPollSilverDasher: function () {
      return this.usesSilverDasher() && !OC.SilverDasher.state.blocked &&
        !(typeof document !== 'undefined' && document && document.hidden) &&
        !(OC.Overlay.connected && !OC.Overlay.inOccult && this.openPanel !== 'dcpots');
    },

    pollSilverDasher: function () {
      var pending = this.openPanel === 'battle' && !State.detailError && State.detailSdTrackingId;
      this.fetchSilverDasher(false, pending && !this.sdRow(pending) ? pending : null);
      this.fetchSilverDasherEnv();
      this.fetchSilverDasherKills();
    },

    fetchSilverDasherEnv: function () {
      var sd = OC.SilverDasher, time = Date.now(), zone = this.activeTerritory();
      if (!this.shouldPollSilverDasher() || this._sdEnvFetching || time < sd.state.nextAllowedAt ||
          (sd.state.lastEnvAt && (!this._sdEnvTerritory || this._sdEnvTerritory === zone) &&
           time - sd.state.lastEnvAt < sd.ENV_POLL_MS)) return;
      this._sdEnvFetching = true;
      return sd.fetchEnvironment(zone).then(function (res) {
        if (res.ok) App._sdEnvTerritory = zone;
        App._sdEnvFetching = false;
      }, function () { App._sdEnvFetching = false; });
    },

    fetchSilverDasherKills: function (force) {
      var detail = State.detail, sd = OC.SilverDasher, time = Date.now();
      if (this.openPanel !== 'battle' || !this.shouldPollSilverDasher() || this._sdKillsFetching ||
          time < sd.state.nextAllowedAt || !detail || !(detail.sdNumber > 0) || !detail.sdTrackingId) return;
      var zone = Number(detail.territory) || this.activeTerritory();
      var key = zone + ':' + detail.sdNumber, tracking = detail.sdTrackingId;
      var delay = force && this._sdLastKillsKey !== key ? 5000 : sd.KILLS_POLL_MS;
      if ((this._sdLastKillsKey && time - this._sdLastKillsAt < delay) ||
          (this._sdKillTimes[key] != null && time - this._sdKillTimes[key] < sd.KILLS_POLL_MS)) return;
      var windows = sd.buildKillWindows(zone, detail.sdNumber, detail.sdRawHistory, sd.state.retainedFromMs, sd.nowMs());
      var generation = this._locateGeneration || 0;
      this._sdLastKillsAt = this._sdKillTimes[key] = time;
      this._sdLastKillsKey = key;
      this._sdKillsFetching = true;
      return sd.fetchKills(zone, windows).then(function (res) {
        App._sdKillsFetching = false;
        if (!res.ok || generation !== (App._locateGeneration || 0) || !App.usesSilverDasher()) return;
        App._sdKillsByTracking[tracking] = res;
        if (App.openPanel === 'battle' && State.detail && State.detail.sdTrackingId === tracking) {
          State.detail.sdKills = res.countsByCe;
          App.renderPanel();
        }
      }, function () { App._sdKillsFetching = false; });
    },

    fetchSilverDasher: function (throttled, detailTracking) {
      var sd = OC.SilverDasher, time = Date.now();
      if (!this.shouldPollSilverDasher() || this._sdFetching || time < sd.state.nextAllowedAt ||
          (this._sdLastFetch && time - this._sdLastFetch < (throttled ? 10000 : sd.MIN_POLL_MS))) return;
      var zone = this.activeTerritory(), generation = this._locateGeneration || 0;
      var tracking = detailTracking || (this.openPanel !== 'dcpots' && this.mySdTrackingId);
      var options = tracking ? { tracking: tracking } : { overview: true };
      this._sdLastFetch = time;
      this._sdFetching = true;
      return sd.fetchExploration(zone, options).then(function (res) {
        App._sdFetching = false;
        if (generation !== (App._locateGeneration || 0) || zone !== App.activeTerritory() ||
            !App.usesSilverDasher() || (tracking && tracking !== App.mySdTrackingId &&
            tracking !== State.detailSdTrackingId)) return;
        var snap = res.ok && sd.normalizeSnapshot(zone, res.data, options);
        if (snap) App._sdLastSnapMode = snap.mode;
        if (!snap || snap.preservePrevious) {
          App.updateSettingsStatus();
          if (!State.detail && State.detailSdTrackingId && App.openPanel === 'battle') {
            State.detailError = true;
            App.renderPanel();
          }
          return;
        }
        App._sdSnapshotIslands = snap.islands;
        if (snap.mode === 'on') {
          App._sdLastMode = tracking ? 'tracking' : 'overview';
          if (!tracking) {
            App._sdMissingCount = 0;
            App._sdRows = snap.rows;
          } else if (!snap.found) {
            if (tracking === App.mySdTrackingId && ++App._sdMissingCount >= 2) {
              App._sdRows = App._sdRows.filter(function (r) { return r.sd_tracking_id !== tracking; });
              App.releaseSdBinding(false);
              App.refreshHighlights();
            }
          } else if (snap.rows.length) {
            if (tracking === App.mySdTrackingId) App._sdMissingCount = 0;
            App._sdRows = App._sdRows.filter(function (r) { return r.sd_tracking_id !== tracking; });
            App._sdRows.push(snap.rows[0]);
          }
          App._sdIslands = OC.Pots.islandList(App._sdRows);
          App.rebuildDcOverview();
          if (!App._dcLoaded) App._trackerLoaded = false;
          App._sdLoaded = App._dcLoaded = true;
          if (!tracking || (tracking === App.mySdTrackingId && snap.found)) App.resolveMySdIsland();
          App.updateChips();
        }
        App.updateSettingsStatus();
        if (App.openPanel === 'dcpots') App.renderPanel();
        if (App.openPanel === 'battle') {
          if (State.detailSdTrackingId && !State.detail && !App.sdRow(State.detailSdTrackingId)) State.detailError = true;
          App.refreshSdDetail();
        }
      }, function () {
        App._sdFetching = false;
        App.updateSettingsStatus();
      });
    },

    rebuildDcOverview: function (timestamp) {
      var rows = this._dcRows || [];
      var overview = OC.Pots.dcOverview(rows, timestamp);
      this._trackerOverview = overview;
      this._dc = this.usesSilverDasher() && this._sdRows.length
        ? OC.SilverDasher.mergeOverviewLists(overview, rows, this._sdRows, timestamp) : overview;
    },

    sdRow: function (tracking) {
      return this._sdRows.filter(function (r) { return r.sd_tracking_id === tracking; })[0];
    },

    hasConfirmedSdBinding: function () {
      return !!(this.mySdTrackingId && this.usesSilverDasher() &&
        (!this.mySdTerritory || this.mySdTerritory === this.activeTerritory()));
    },

    sdLocatingOptions: function () {
      var loc = this._sdLogLocation;
      return {
        identifying: !!(this.usesSilverDasher() && loc && loc.territory === this.activeTerritory() && loc.island === 0),
        islands: this.usesSilverDasher() ? this._sdSnapshotIslands.slice() : []
      };
    },

    releaseSdBinding: function () {
      if (this.mySdTrackingId && State.detailSdTrackingId === this.mySdTrackingId) {
        State.detailSdTrackingId = null;
        State.detailSdNumber = 0;
        State.detail = this._detailTracker || null;
        State.detailLocating = !State.detail && this.openPanel === 'battle';
        if (State.detailLocating) State.detailId = State.detailRowId = null;
      }
      this.mySdTrackingId = null;
      this.mySdNumber = this.mySdTerritory = this._sdMissingCount = 0;
      this.mySdBindMode = '';
      this._sdManualLink = null;
      this._sdAppliedRow = this._sdIsland = null;
    },

    bindSdIsland: function (tracking, number, mode, manualLink) {
      if (this.mySdTrackingId !== tracking) this.releaseSdBinding();
      this.mySdTrackingId = tracking;
      this.mySdNumber = number;
      this.mySdBindMode = mode;
      this._sdManualLink = manualLink;
      this.mySdTerritory = this.activeTerritory();
      var row = this.sdRow(tracking);
      if (row && row.sd_number === number) this.applySdIslandRow(row);
      return tracking;
    },

    resolveMySdIsland: function () {
      if (!this.usesSilverDasher()) return null;
      var loc = this._sdLogLocation, zone = this.activeTerritory(), row;
      var islands = this._sdSnapshotIslands;
      if (loc && loc.territory === zone && loc.island > 0 && !loc.verified) {
        var logged = islands.filter(function (i) { return i.number === loc.island; })[0];
        if (logged && logged.trackingId) {
          loc.verified = true;
          return this.bindSdIsland(logged.trackingId, logged.number, 'log');
        }
      }
      if (this.hasConfirmedSdBinding()) {
        var current = islands.filter(function (i) { return i.trackingId === App.mySdTrackingId; })[0];
        if (current) this.mySdNumber = current.number;
        row = this.sdRow(this.mySdTrackingId);
        if (row && row.sd_number === this.mySdNumber) this.applySdIslandRow(row);
        return this.mySdTrackingId;
      }
      if (!this._sdRows.length) return null;
      if (this.myIslandRowId && this._bindingConfirmed) {
        var tracker = this.boundIslandRecord() || (this._islands || []).filter(function (i) {
          return i.rowId === App.myIslandRowId;
        })[0];
        row = tracker && OC.SilverDasher.findMatchingSdRow(tracker, this._sdRows);
        if (row) return this.bindSdIsland(row.sd_tracking_id, row.sd_number, 'linked');
      }
      var evidence = this.instanceEvidence();
      var match = OC.Pots.matchIsland(this._sdIslands, evidence, CN_PRIMARY_DC, 15);
      row = match && this._sdRows.filter(function (r) { return r.tracker_id === match.id; })[0];
      if (row && this.islandBindingEvidenceStatus(evidence, OC.SilverDasher.rowToHistory(row), row.last_fate).authorized) {
        return this.bindSdIsland(row.sd_tracking_id, row.sd_number, 'evidence');
      }
      return null;
    },

    applySdIslandRow: function (row) {
      if (!this.hasConfirmedSdBinding() || row.sd_tracking_id !== this.mySdTrackingId) return;
      this.mySdNumber = row.sd_number;
      if (this._sdAppliedRow === row && this._sdIsland) return;
      var hist = OC.SilverDasher.rowToHistory(row);
      this.checkSdIslandAlerts(hist);
      this._sdAppliedRow = row;
      this._sdIsland = hist;
      this.refreshHighlights();
    },

    handleSilverDasherLocation: function (loc) {
      var zone = Number(OC.Overlay.territoryId);
      if (!this.usesSilverDasher() || (loc.territory !== 1252 && loc.territory !== 1346) ||
          ((zone === 1252 || zone === 1346) && loc.territory !== zone)) return;
      var sameStay = this.mySdBindMode === 'log' && this.mySdTrackingId &&
        loc.stayId && loc.stayId === this._sdStayId;
      if (this._sdLogLocation && this._sdStayId !== loc.stayId) {
        this.releaseSdBinding(false);
        this.refreshHighlights();
      }
      this._sdStayId = loc.stayId;
      this._sdLogLocation = Object.assign({}, loc);
      // Island numbers can change before the next snapshot arrives.
      if (sameStay) this._sdLogLocation.verified = true;
      this.resolveMySdIsland();
      if (loc.island > 0 && (!this._sdLogLocation.verified || !this._sdIsland)) this.fetchSilverDasher(true);
      this.updateChips();
      this.updateSettingsStatus();
      if (this.openPanel === 'battle') this.refreshSdDetail();
    },

    handleSilverDasherCe: function (msg) {
      if (!this.hasConfirmedSdBinding() || !this._sdIsland || !(this.mySdNumber > 0) ||
          Number(msg.island) !== this.mySdNumber || Number(msg.territory) !== this.activeTerritory()) return;
      this._sdIsland = OC.SilverDasher.applyLiveCeMessage(this._sdIsland, msg);
      this.checkSdIslandAlerts(this._sdIsland);
      this.refreshHighlights();
      if (this.openPanel === 'battle' && State.detailSdTrackingId === this.mySdTrackingId) this.refreshSdDetail();
    },

    selectSdIslandManual: function (tracking) {
      if (!this.usesSilverDasher()) return;
      var item = this._sdSnapshotIslands.filter(function (i) { return i.trackingId === tracking; })[0];
      if (!item) return;
      var selected = this.sdRow(tracking), link;
      if (State.detailSdTrackingId === tracking && State.detailRowId) {
        link = { id: State.detailRowId, tracker_id: State.detailId };
      } else if (selected) {
        var rows = this._dcRows || [];
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (!(row.id > 0) || !OC.SilverDasher.findMatchingSdRow(row, [selected])) continue;
          var mine = Number(row.id) === Number(this.myIslandRowId);
          if (!link || mine) link = { id: row.id, tracker_id: row.tracker_id };
          if (mine) break;
        }
      }
      this.bindSdIsland(tracking, item.number, 'manual', link);
      this.updateChips();
      return this.showSdIsland(tracking, item.number, link && link.id, link && link.tracker_id);
    },

    canMergeBoundTracker: function () {
      return this.mySdBindMode !== 'manual' ||
        !!(this._sdManualLink && Number(this._sdManualLink.id) === Number(this.myIslandRowId));
    },

    clearSdIslandManual: function () {
      if (this.mySdBindMode !== 'manual') return;
      this.releaseSdBinding();
      this.refreshHighlights();
      this.updateChips();
      if (this.openPanel === 'battle') this.renderPanel();
    },

    currentMergedIsland: function () {
      if (!this.hasConfirmedSdBinding() || !this._sdIsland) return this._island;
      return this.mergeSdDetail(this.canMergeBoundTracker() ? this._island : null, this._sdIsland);
    },

    mergeSdDetail: function (tracker, hist) {
      var merged = OC.SilverDasher.mergeIslandHistories(tracker, hist);
      var kills = this._sdKillsByTracking[hist.sdTrackingId];
      if (kills) merged.sdKills = kills.countsByCe;
      return merged;
    },


    trackerCheckDelayMs: function () {
      return 2500 + Math.floor(Math.random() * 1500);
    },

    displayScale: function (width, height, pixelRatio) {
      width = Number(width) || 0;
      height = Number(height) || 0;
      pixelRatio = Number(pixelRatio) || 1;
      if (width <= 1100 || height <= 650) return 0.9;
      if (width <= 1440 || height <= 800) return 0.95;
      if (pixelRatio > 1.1) return 1;
      return width >= 3000 && height >= 1700 ? 1.5 : 1;
    },

    effectiveUiScale: function (manual, width, height, pixelRatio) {
      manual = Number(manual) || 1;
      return Math.max(0.8, Math.min(2, manual * this.displayScale(width, height, pixelRatio)));
    },

    applyUiScale: function () {
      var effective = this.effectiveUiScale(
        OC.Settings.get('uiScale'),
        global.innerWidth,
        global.innerHeight,
        global.devicePixelRatio
      );
      this._uiScale = effective;
      document.documentElement.style.setProperty('--ui-scale', effective);
      return effective;
    },

    showsCnDcOverview: function () {
      return OC.Settings.get('dataRegion') === 'cn';
    },

    trackerDatacenters: function () {
      var playerDc = Number(OC.Overlay.playerDc) || 0;
      if (CN_DCS.indexOf(playerDc) >= 0) return CN_DCS.slice();
      if (GLOBAL_DCS.indexOf(playerDc) >= 0) return GLOBAL_DCS.slice();
      return (this.showsCnDcOverview() ? CN_DCS : GLOBAL_DCS).slice();
    },

    isDatacenterInScope: function (datacenter) {
      return this.trackerDatacenters().indexOf(Number(datacenter)) >= 0;
    },

    applyDocumentLanguage: function () {
      var lang = OC.Settings.get('lang');
      if (document.documentElement) document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
      document.title = t('page_title');
    },

    changeLanguage: function (lang) {
      if (lang !== 'auto' && OC.i18n.langs.indexOf(lang) < 0) return;
      OC.Settings.set('lang', lang);
      this.applyDocumentLanguage();
      this.refreshRail();
      OC.Map.render(document.getElementById('mapLayer'));
      this.updateChips();
      this.updateTreasureGuide();
      this.updateRouteGuide();
      this.updateRadar();
      if (this.openPanel) this.renderPanel();
    },

    syncSystemLanguage: function () {
      if (!OC.Overlay || !OC.Overlay.callHandler || !OC.Settings.setSystemLanguage) return Promise.resolve(false);
      return OC.Overlay.callHandler({ call: 'getLanguage' }).then(function (result) {
        return App.applySystemLanguage(result && result.language);
      }).catch(function () { return false; });
    },

    applySystemLanguage: function (language) {
      var changed = OC.Settings.setSystemLanguage && OC.Settings.setSystemLanguage(language);
      if (!changed || !OC.Settings.getRaw || OC.Settings.getRaw('lang') !== 'auto') return false;
      this.changeLanguage('auto');
      return true;
    },

    changeDataRegion: function (region) {
      if (['cn', 'global'].indexOf(region) < 0 || OC.Settings.get('dataRegion') === region) return;
      OC.Settings.set('dataRegion', region);
      this.resetIsland(true);
      if (this.openPanel === 'dcpots' && !this.showsCnDcOverview()) this.closePanel();
      this.refreshRail();
      this.updateChips();
      if (this.openPanel) this.renderPanel();
      this.fetchDc(true);
      if (region === 'cn') this.pollSilverDasher();
    },

    init: function () {
      this.collapsed = !!OC.Settings.get('collapsed');
      document.documentElement.style.setProperty('--app-opacity', OC.Settings.get('opacity'));
      this.applyUiScale();
      this.applyDocumentLanguage();
      if (global.addEventListener) {
        global.addEventListener('resize', function () {
          App.applyUiScale();
          App.updateRadarPlacement();
        });
        global.addEventListener('languagechange', function () {
          if (OC.Settings.getRaw && OC.Settings.getRaw('lang') === 'auto') App.changeLanguage('auto');
        });
      }
      this.renderShell();
      if (OC.Radar) {
        OC.Radar.onChange(function () {
          OC.Map.updateRadar(document.getElementById('mapLayer'));
          App.updateRadar(true);
        });
        OC.Radar.onAlert(function (target) { App.alertRadar(target); });
        OC.Radar.start(OC.Overlay);
      }
      if (OC.Route) {
        OC.Route.onChange(function (view) {
          OC.Map.updateRoute(document.getElementById('mapLayer'));
          App.updateRouteGuide(view);
          App.syncRouteButton();
        });
      }
      this.wireOverlay();
      if (OC.Treasure) {
        OC.Treasure.onChange(function (view) {
          OC.Map.updateTreasure(document.getElementById('mapLayer'));
          App.updateTreasureGuide(view);
        });
        OC.Treasure.start(OC.Overlay);
      }
      this.updateRadar();
      OC.Overlay.start();
      this.fetchDc();
      if (typeof document !== 'undefined' && document && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden) App.pollSilverDasher();
        });
      }
      this.pollSilverDasher();
      this.startLoops();
    },

    renderShell: function () {
      var app = document.getElementById('app');
      var h = '';
      h += '<div id="mapLayer" class="map-layer"></div>';
      h += '<div id="status-chips" class="chips">';
      h += '<div id="chip-conn" class="chip chip-conn clickable" title="' + t('collapse') + '"></div>';
      h += '<div id="chip-pot" class="chip chip-pot clickable" title="' + t('my_island_hint') + '"></div>';
      h += '<div id="chips-active" class="chips-active"></div>';
      h += '</div>';
      h += '<div id="guide-stack" class="guide-stack hidden">';
      h += '<div id="treasure-guide" class="treasure-guide hidden" role="status" aria-live="polite"></div>';
      h += '</div>';
      h += '<div id="route-dock" class="route-dock hidden">';
      h += '<div id="route-guide" class="treasure-guide route-guide hidden" role="status" aria-live="polite"></div>';
      h += '</div>';
      h += '<div id="radar-panel" class="radar-panel hidden" role="status" aria-live="polite"></div>';
      h += '<div class="rail">' + railHtml() + '</div>';
      h += '<div id="popover" class="popover hidden"></div>';
      app.innerHTML = h;

      OC.Map.render(document.getElementById('mapLayer'));
      this.bindRail();
      this.updateChips();
      this.updateMapVisible();

      document.getElementById('chip-conn').addEventListener('click', function () { App.toggleCollapse(); });
      document.getElementById('chip-pot').addEventListener('click', function (e) {
        e.stopPropagation();
        App.showMyIsland();
      });
      document.getElementById('chips-active').addEventListener('contextmenu', function (e) {
        e.preventDefault();
        OC.Settings.set('showActiveChips', false);
        App.updateActive();
        OC.UI.toast('fate', t('chips_hidden'), '');
      });
      document.getElementById('treasure-guide').addEventListener('click', function (e) {
        if (!e.target.closest('[data-treasure-close]')) return;
        e.stopPropagation();
        if (OC.Treasure && OC.Treasure.dismiss) OC.Treasure.dismiss();
      });
      document.getElementById('route-guide').addEventListener('click', function (e) {
        if (!OC.Route) return;
        if (e.target.closest('[data-route-close]')) {
          e.stopPropagation();
          OC.Route.pause();
          return;
        }
        var routeAction = e.target.closest('[data-route-action]');
        if (!routeAction) return;
        var action = routeAction.getAttribute('data-route-action');
        if (action === 'previous') OC.Route.previous();
        else if (action === 'next') OC.Route.next();
        else if (action === 'restart') OC.Route.restartNearest(OC.Overlay.territoryId || (OC.MAP && OC.MAP.territory), OC.Overlay.playerPos);
      });
      var pop = document.getElementById('popover');
      pop.addEventListener('click', function (e) {
        var filter = e.target.closest('[data-battle-filter]');
        if (filter) {
          State.battleFilter = filter.getAttribute('data-battle-filter');
          App.renderPanel();
          var body = pop.querySelector('.panel-body');
          if (body) body.scrollTop = 0;
          return;
        }
        var pick = e.target.closest('[data-sd-select-tracking]');
        if (pick) return App.selectSdIslandManual(pick.getAttribute('data-sd-select-tracking'));
        if (e.target.closest('[data-sd-unbind]')) return App.clearSdIslandManual();
        if (e.target.closest('[data-retry]')) {
          if (State.detailSdTrackingId) return App.showSdIsland(State.detailSdTrackingId, State.detailSdNumber,
            State.detailRowId, State.detailId);
          return App.showIsland(State.detailId, State.detailRowId);
        }
        var row = e.target.closest('[data-ping]');
        if (row && !e.target.closest('button')) App.pingEncounter(Number(row.getAttribute('data-ping')));
        if (e.target.closest('[data-close]')) App.closePanel();
      });
    },

    bindRail: function () {
      var app = document.getElementById('app');
      app.querySelectorAll('.rbtn[data-layer]').forEach(function (b) {
        b.addEventListener('click', function () {
          OC.Map.toggle(b.getAttribute('data-layer'), document.getElementById('mapLayer'));
          b.classList.toggle('on', OC.Settings.get('mapLayers')[b.getAttribute('data-layer')]);
        });
      });
      app.querySelectorAll('.rbtn[data-panel]').forEach(function (b) {
        b.addEventListener('click', function () { App.togglePanel(b.getAttribute('data-panel')); });
      });
      this.syncPanelButtons();
      var routeButton = app.querySelector('[data-route-toggle]');
      if (routeButton) routeButton.addEventListener('click', function () { App.toggleRouteGuide(); });
    },

    syncPanelButtons: function () {
      if (!document.querySelectorAll) return;
      document.querySelectorAll('.rail [data-panel]').forEach(function (button) {
        var active = button.getAttribute('data-panel') === App.openPanel;
        button.classList.toggle('on', active);
        button.setAttribute('aria-pressed', String(active));
      });
    },

    refreshRail: function () {
      var rail = document.querySelector('.rail');
      if (!rail) return;
      rail.innerHTML = railHtml();
      this.bindRail();
    },

    toggleCollapse: function () {
      this.collapsed = !this.collapsed;
      OC.Settings.set('collapsed', this.collapsed);
      this.updateChips();
      this.updateMapVisible();
    },

    // Build DR-compatible evidence from region and trusted standard-FATE transitions.
    // Replayed Adds cannot identify a spawn; later Removes may match cloud history.
    instanceEvidence: function () {
      var meta = OC.Overlay.memMeta || {};
      var events = [];
      var ends = [];
      var cePhases = [];
      Object.keys(meta).forEach(function (key) {
        var id = Number(key), item = meta[key] || {};
        if (OC.CES[id] && Number(item.ceStatus) > 0 && Number(item.cePopTime) >= 1000000000) {
          cePhases.push({
            fateId: id,
            status: Number(item.ceStatus),
            popTime: Number(item.cePopTime)
          });
        }
        if (item.spawnTrusted && item.spawnEpoch && (OC.FATES[id] || OC.POTS[id])) {
          events.push({
            fateId: id,
            spawnEpoch: Number(item.spawnEpoch),
            quality: String(item.spawnQuality || 'observed')
          });
        }
        if (item.deathEpoch && (OC.FATES[id] || OC.POTS[id])) {
          ends.push({
            fateId: id,
            deathEpoch: Number(item.deathEpoch),
            quality: String(item.deathQuality || 'observed')
          });
        }
      });
      var fateEvents = events.filter(function (item) {
        return !!OC.FATES[item.fateId];
      }).sort(function (a, b) { return b.spawnEpoch - a.spawnEpoch; });
      var latest = fateEvents[0];
      var rawDc = Number(OC.Overlay.playerDc) || 0;
      var dc = this.isDatacenterInScope(rawDc) ? normalizeDc(rawDc) : 0;
      var territory = Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      var key = latest && dc ? dc + ':' + latest.fateId + ':' + latest.spawnEpoch : '';
      if (this._evidenceKey !== key) {
        this._evidenceKey = key;
        this._contextFingerprint = latest && dc
          ? OC.Pots.contextFingerprint(dc, latest.fateId, latest.spawnEpoch)
          : '';
        this._contextFingerprints = latest && dc
          ? OC.Pots.contextFingerprints(dc, latest.fateId, latest.spawnEpoch, 15)
          : [];
        this._contextLegacyQueries = latest && dc
          ? buildLegacyFingerprintQueries(dc, latest.fateId, latest.spawnEpoch, 15)
          : [];
        this._contextLegacyExactFingerprints = this._contextLegacyQueries.map(function (entry) {
          return entry.exact;
        }).filter(Boolean);
        this._contextLegacyFingerprints = flattenLegacyFingerprints(this._contextLegacyQueries);
      }
      return {
        fingerprint: this._contextFingerprint || '',
        fingerprints: this._contextFingerprints || [],
        legacyQueries: this._contextLegacyQueries || [],
        legacyExactFingerprints: this._contextLegacyExactFingerprints || [],
        legacyFingerprints: this._contextLegacyFingerprints || [],
        fingerprintQuality: latest ? String(latest.quality || 'observed') : '',
        events: events,
        ends: ends,
        cePhases: cePhases,
        territory: territory
      };
    },

    snapshotActiveIds: function () {
      return Object.keys(OC.Overlay.memActive || {}).map(Number).filter(function (id) {
        return !!OC.FATES[id] || !!OC.POTS[id];
      }).sort(function (a, b) { return a - b; });
    },

    updatePreviewIsland: function () {
      if (this.myIslandRowId) {
        this._previewIsland = null;
        return null;
      }
      var matched = OC.Pots.matchSnapshotIsland(
        this._islands || [],
        this.snapshotActiveIds(),
        Number(OC.Overlay.playerDc) || 0,
        Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0,
        now()
      );
      if (!matched) {
        this._previewIsland = null;
        return null;
      }
      var record = (this._dcRows || []).filter(function (row) {
        return Number(row.id) === Number(matched.rowId);
      })[0];
      if (!record) {
        this._previewIsland = null;
        return null;
      }
      this._previewIsland = {
        id: matched.id,
        rowId: matched.rowId,
        pot: pj(record.pot_history),
        record: record
      };
      return this._previewIsland;
    },

    trackerContext: function (fateId, spawnEpoch) {
      var rawDc = Number(OC.Overlay.playerDc) || 0;
      var dc = this.isDatacenterInScope(rawDc) ? normalizeDc(rawDc) : 0;
      var territory = Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      fateId = Number(fateId) || 0;
      spawnEpoch = Number(spawnEpoch) || 0;
      if (!dc || !territory || !OC.FATES[fateId] || !spawnEpoch) return null;
      var legacyQueries = buildLegacyFingerprintQueries(dc, fateId, spawnEpoch, 15);
      return {
        fingerprint: OC.Pots.contextFingerprint(dc, fateId, spawnEpoch),
        fingerprints: OC.Pots.contextFingerprints(dc, fateId, spawnEpoch, 15),
        legacyQueries: legacyQueries,
        legacyExactFingerprints: legacyQueries.map(function (entry) { return entry.exact; }).filter(Boolean),
        legacyFingerprints: flattenLegacyFingerprints(legacyQueries),
        events: [{ fateId: fateId, spawnEpoch: spawnEpoch }],
        fateId: fateId,
        spawnEpoch: spawnEpoch,
        territory: territory,
        dc: dc,
        generation: this._locateGeneration || 0
      };
    },

    // Advance a bound island's fingerprint on trusted FATE Adds so Pot timing does not
    // become unknown while shared data catches up.
    adoptTrustedFateContext: function (fateId, spawnEpoch) {
      var context = this.trackerContext(fateId, spawnEpoch);
      if (context && this.myIslandRowId) {
        var boundDc = Number(this.myIslandDatacenter) || context.dc;
        var boundFingerprint = boundDc === context.dc || !OC.Pots || !OC.Pots.contextFingerprint
          ? context.fingerprint
          : OC.Pots.contextFingerprint(boundDc, fateId, spawnEpoch);
        this.myIslandFingerprint = boundFingerprint;
        if (this._bindingConfirmed) {
          this._bindingRolloverFingerprint = boundFingerprint;
          this._bindingRolloverUntil = Date.now() + BINDING_ROLLOVER_GRACE_MS;
        }
      }
      return context;
    },

    bindMatchedIsland: function (matched, record, confirmed) {
      if (!matched) return null;
      var canPromoteCanonical = !!confirmed &&
        !!this.myIslandRowId &&
        Number(this.myIslandRowId) !== Number(matched.rowId) &&
        isCnDc(this.myIslandDatacenter) &&
        Number(this.myIslandDatacenter) !== CN_PRIMARY_DC &&
        Number(matched.dc) === CN_PRIMARY_DC;
      if (this.myIslandRowId && Number(this.myIslandRowId) !== Number(matched.rowId) && !canPromoteCanonical) {
        return null;
      }
      if (!record && this._previewIsland &&
          Number(this._previewIsland.rowId) === Number(matched.rowId)) {
        record = this._previewIsland.record;
      }
      var changed = this.myIslandRowId !== matched.rowId;
      if (changed) {
        this._bindingConfirmed = !!confirmed;
        this._bindingRolloverFingerprint = this._bindingConfirmed ? (matched.fingerprint || '') : '';
        this._bindingRolloverUntil = this._bindingConfirmed
          ? Date.now() + BINDING_ROLLOVER_GRACE_MS : 0;
      } else if (confirmed) {
        this._bindingConfirmed = true;
      }
      this.myIslandRowId = matched.rowId;
      this.myIslandFingerprint = matched.fingerprint || '';
      this.myIslandId = matched.id || ('row:' + matched.rowId);
      this.myIslandDatacenter = Number(matched.dc) || Number(record && record.datacenter) ||
        normalizeDc(OC.Overlay.playerDc) || 0;
      this.myIslandTerritory = Number(matched.territory) || Number(record && record.territory) ||
        Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      this._previewIsland = null;
      if (changed) {
        this._island = null;
        if (!canPromoteCanonical) {
          this._potAlertedFor = null;
        }
      }
      if (record) this.applyIslandRecord(record, this.myIslandId);
      if (confirmed && !this.mySdTrackingId && this.resolveMySdIsland()) this.refreshSdDetail();
      return this.myIslandId;
    },

    bindIslandRows: function (rows, evidence, dc) {
      if (!rows || !rows.length) return null;
      var direct = OC.Pots.islandList(rows);
      var matched = OC.Pots.matchIsland(direct, evidence, normalizeDc(dc), 15);
      if (!matched) return null;
      var directRows = {};
      direct.forEach(function (item) { directRows[item.rowId] = true; });
      this._islands = direct.concat((this._islands || []).filter(function (item) {
        return !directRows[item.rowId];
      }));
      var record = rows.filter(function (row) {
        return Number(row.id) === Number(matched.rowId);
      })[0];
      var promotingCanonical = !!this.myIslandRowId &&
        Number(this.myIslandRowId) !== Number(matched.rowId) &&
        isCnDc(this.myIslandDatacenter) &&
        Number(this.myIslandDatacenter) !== CN_PRIMARY_DC &&
        Number(matched.dc) === CN_PRIMARY_DC;
      var confirmed = !!this._bindingConfirmed;
      if (!this.myIslandRowId || promotingCanonical) {
        var bindingStatus = this.islandBindingEvidenceStatus(
          this.instanceEvidence(),
          record && {
            ce: pj(record.encounter_history),
            fate: pj(record.fate_history),
            pot: pj(record.pot_history)
          },
          record && record.last_fate
        );
        if (!bindingStatus.authorized) return null;
        confirmed = true;
      }
      var id = this.bindMatchedIsland(matched, record, confirmed);
      if (!id) return null;
      return id;
    },

    // Require a DR fingerprint or unique local Add-time match. An active FATE ID alone
    // cannot distinguish concurrent islands or authorize a Pot countdown.
    resolveMyIsland: function () {
      var all = this._islands || [];
      var pdc = normalizeDc(OC.Overlay.playerDc);
      var evidence = this.instanceEvidence();
      if (this.myIslandRowId && !this.boundIslandScopeMatches()) {
        this.releaseIslandBinding();
      } else if (this.myIslandRowId) {
        var boundStatus = this.boundIslandEvidenceStatus(evidence);
        if (boundStatus.available && !boundStatus.authorized &&
            boundStatus.local >= MIN_ISLAND_EVIDENCE &&
            boundStatus.matched < MIN_ISLAND_EVIDENCE) {
          this.releaseIslandBinding();
        }
      }
      var matched = OC.Pots.matchIsland(all, evidence, pdc, 15);
      if (matched) {
        var promotingCanonical = !!this.myIslandRowId &&
          Number(this.myIslandRowId) !== Number(matched.rowId) &&
          isCnDc(this.myIslandDatacenter) &&
          Number(this.myIslandDatacenter) !== CN_PRIMARY_DC &&
          Number(matched.dc) === CN_PRIMARY_DC;
        var confirmed = !!this._bindingConfirmed;
        var record = null;
        if (!this.myIslandRowId || promotingCanonical) {
          record = (this._dcRows || []).filter(function (row) {
            return Number(row.id) === Number(matched.rowId);
          })[0];
          if (!record && this._previewIsland &&
              Number(this._previewIsland.rowId) === Number(matched.rowId)) {
            record = this._previewIsland.record;
          }
          var bindingStatus = this.islandBindingEvidenceStatus(
            evidence,
            record && {
              ce: pj(record.encounter_history),
              fate: pj(record.fate_history),
              pot: pj(record.pot_history)
            },
            record && record.last_fate || matched.fingerprint
          );
          if (!bindingStatus.authorized) return this.myIslandRowId ? this.myIslandId : null;
          confirmed = true;
        }
        var bound = this.bindMatchedIsland(matched, record, confirmed);
        if (bound) return bound;
      }
      // Preserve strong-evidence binding until zone change or disconnect, including cloud outages.
      if (this.myIslandRowId) return this.myIslandId;
      return null;
    },

    // Query canonical DC first; fall back to legacy CN DCs (102-104) only on a miss so
    // un-updated reporters remain discoverable without extra requests on the common path.
    fetchIslandCandidates: function (fingerprints, territory, dc, legacyQueries) {
      if (!OC.Api || !OC.Api.fetchIslandByFingerprints) return Promise.resolve([]);
      return OC.Api.fetchIslandByFingerprints(fingerprints, territory, dc).then(function (rows) {
        if (rows && rows.length) return rows;
        if (!legacyQueries || !legacyQueries.length) return [];
        return Promise.all(legacyQueries.map(function (query) {
          return OC.Api.fetchIslandByFingerprints(query.fingerprints, territory, query.dc)
            .catch(function () { return []; });
        })).then(function (batches) {
          var combined = [];
          batches.forEach(function (batch) {
            (batch || []).forEach(function (row) { combined.push(row); });
          });
          return combined;
        });
      });
    },

    // Follow AutoPopper/DR by querying last_fate directly once an Add fingerprint exists;
    // strict matching still applies to the result.
    locateMyIslandFast: function (force) {
      if (this.resolveMyIsland()) return Promise.resolve(true);
      var evidence = this.instanceEvidence();
      var rawDc = Number(OC.Overlay.playerDc) || 0;
      var dc = this.isDatacenterInScope(rawDc) ? normalizeDc(rawDc) : 0;
      var territory = Number(evidence.territory) || 0;
      if (!evidence.fingerprints.length || !dc || !territory ||
          !OC.Api || !OC.Api.fetchIslandByFingerprints) {
        return Promise.resolve(false);
      }

      var key = territory + ':' + dc + ':' + evidence.fingerprints.join(',');
      var tn = Date.now();
      if (!force && this._lastLocateKey === key && tn - (this._lastLocateAt || 0) < 2000) {
        return this._locatePromise || Promise.resolve(false);
      }
      this._lastLocateKey = key;
      this._lastLocateAt = tn;
      var generation = this._locateGeneration || 0;
      var request = this.fetchIslandCandidates(
        evidence.fingerprints, territory, dc, evidence.legacyQueries
      )
        .then(function (rows) {
          if (generation !== (App._locateGeneration || 0) || !rows || !rows.length) return false;
          if (!App.bindIslandRows(rows, evidence, dc)) return false;
          App._missingTrackerChecks = {};
          App.queueIslandUpload();
          App.updateChips();
          return true;
        })
        .catch(function () { return false; });
      this._locatePromise = request;
      request.then(function () {
        if (App._locatePromise === request) App._locatePromise = null;
      });
      return request;
    },

    localTrackerHistory: function (ids, shared, closeMissingDirectors) {
      var byId = {};
      (shared || []).forEach(function (entry) {
        if (!entry || !entry.fate_id) return;
        byId[Number(entry.fate_id)] = JSON.parse(JSON.stringify(entry));
      });
      var meta = OC.Overlay.memMeta || {};
      var snapshotComplete = !!closeMissingDirectors &&
        OC.Overlay.connected && OC.Overlay.inOccult &&
        now() > Number(OC.Overlay.fateSnapshotUntil || 0);
      var observedNow = now();
      return (ids || []).map(function (id) {
        id = Number(id);
        var entry = byId[id] || OC.Api.blankEntry(id);
        var local = meta[id];
        if (!Array.isArray(entry.respawn_times)) entry.respawn_times = [];
        if (!isFinite(Number(entry.killed_fates))) entry.killed_fates = 0;
        if (!isFinite(Number(entry.killed_ces))) entry.killed_ces = 0;
        var pending = App._pendingTowerProgress;
        if (pending && id === Number(pending.towerId) &&
            Number(pending.territory) === Number(OC.Overlay.territoryId)) {
          if (pending.reset) {
            entry.killed_fates = pending.killedFates;
            entry.killed_ces = pending.killedCes;
          } else {
            entry.killed_fates = Math.max(Number(entry.killed_fates) || 0, pending.killedFates);
            entry.killed_ces = Math.max(Number(entry.killed_ces) || 0, pending.killedCes);
          }
        }
        if (!local) {
          if (snapshotComplete && isActiveCandidate(entry)) {
            entry.death_time = observedNow;
            entry.last_seen = Math.max(Number(entry.last_seen) || -1, observedNow);
          }
          return entry;
        }
        var spawn = Number(local.spawnEpoch) || -1;
        var death = Number(local.deathEpoch) || -1;
        var seen = Number(local.lastSeen) || -1;
        if (local.spawnTrusted && spawn > 0 && spawn >= Number(entry.spawn_time || -1)) {
          entry.spawn_time = spawn;
          entry.death_time = local.active ? -1 : (death > 0 ? death : -1);
        } else if (local.active && Number(entry.spawn_time) > 0) {
          entry.death_time = -1;
        } else if (!local.active && death > 0 && Number(entry.spawn_time) > 0) {
          entry.death_time = death;
        }
        if (OC.CES[id]) {
          if (local.ceStatus != null) {
            entry.state = Math.max(0, Number(local.ceStatus) || 0);
            entry.pop_time = entry.state > 0 && Number(local.cePopTime) >= 1000000000
              ? Number(local.cePopTime) : -1;
          } else {
            entry.state = local.active ? Math.max(1, Number(entry.state) || 0) : 0;
          }
        }
        if (seen > Number(entry.last_seen || -1)) entry.last_seen = seen;
        return entry;
      });
    },

    // Tower reduction is zone-local: each CE removes five minutes, each FATE or Pot
    // removes one, and a completed normal tower resets the cycle.
    recordTowerCompletion: function (id) {
      id = Number(id) || 0;
      var territory = Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      var zone = OC.TERRITORIES && OC.TERRITORIES[territory];
      var encounters = this._island && this._island.ce;
      if (!id || !zone || !zone.towerId || !Array.isArray(encounters)) return false;

      var towerId = Number(zone.towerId);
      var tower = encounters.filter(function (entry) {
        return Number(entry && entry.fate_id) === towerId;
      })[0];
      if (!tower) return false;

      var currentPending = this._pendingTowerProgress;
      var pending;
      if (!currentPending || Number(currentPending.territory) !== territory ||
          Number(currentPending.towerId) !== towerId) {
        pending = {
          territory: territory,
          towerId: towerId,
          killedFates: Math.max(0, Number(tower.killed_fates) || 0),
          killedCes: Math.max(0, Number(tower.killed_ces) || 0),
          reset: false
        };
      } else {
        pending = {
          territory: territory,
          towerId: towerId,
          killedFates: currentPending.killedFates,
          killedCes: currentPending.killedCes,
          reset: currentPending.reset
        };
      }
      if (!pending.reset) {
        pending.killedFates = Math.max(pending.killedFates, Number(tower.killed_fates) || 0);
        pending.killedCes = Math.max(pending.killedCes, Number(tower.killed_ces) || 0);
      }

      if (id === towerId) {
        pending.killedFates = 0;
        pending.killedCes = 0;
        pending.reset = true;
        this._pendingTowerProgress = pending;
        return true;
      }

      if ((OC.Overlay.memActive || {})[towerId] ||
          (!pending.reset && isAlive(tower, this._island && this._island.lastUpdate))) return false;
      var field = OC.CES[id] ? 'killed_ces' :
        (OC.FATES[id] || OC.POTS[id]) ? 'killed_fates' : '';
      if (!field) return false;
      if (field === 'killed_ces') pending.killedCes += 1;
      else pending.killedFates += 1;
      this._pendingTowerProgress = pending;
      return true;
    },

    buildLocalTrackerRecord: function (fingerprint, context, targetDc) {
      var territory = Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      var rawDc = targetDc != null ? Number(targetDc) : Number(OC.Overlay.playerDc) || 0;
      var dc = targetDc != null ? rawDc : normalizeDc(rawDc);
      var def = OC.TERRITORIES && OC.TERRITORIES[territory];
      if (!def || !dc || !this.isDatacenterInScope(dc) || !/^[0-9A-F]{64}$/i.test(String(fingerprint || ''))) return null;
      var shared = this._island || {};
      var record = {
        version: TRACKER_VERSION,
        territory: territory,
        tracker_type: 1,
        datacenter: dc,
        last_fate: String(fingerprint).toUpperCase(),
        last_update: now(),
        encounter_history: JSON.stringify(this.localTrackerHistory(def.ceIds, shared.ce)),
        fate_history: JSON.stringify(this.localTrackerHistory(def.fateIds, shared.fate)),
        pot_history: JSON.stringify(this.localTrackerHistory(def.potIds, shared.pot, true))
      };
      var server = Number(OC.Overlay.playerWorld) || 0;
      if (server) record.server = server;
      if (context && OC.FATES[Number(context.fateId)] && Number(context.spawnEpoch) > 0) {
        var expectedFp = (!context.dc || dc === Number(context.dc))
          ? context.fingerprint
          : (OC.Pots && OC.Pots.contextFingerprint
            ? OC.Pots.contextFingerprint(dc, Number(context.fateId), Number(context.spawnEpoch))
            : '');
        if (String(expectedFp || '').toUpperCase() === record.last_fate) {
          record.fate = Number(context.fateId);
          record.fate_timestamp = Number(context.spawnEpoch);
        }
      }
      return record;
    },

    // Match AutoPopper's missing-instance state machine: only scheduled FATE Add checks
    // increment the counter; position polling never creates rows.
    checkOrCreateIsland: function (context) {
      if (!context || !OC.Overlay.connected || !OC.Overlay.inOccult ||
          context.generation !== (this._locateGeneration || 0)) {
        return Promise.resolve(false);
      }
      var checkKey = String(context.fingerprint || '');
      this._missingTrackerChecks = this._missingTrackerChecks || {};
      return this.fetchIslandCandidates(
        context.fingerprints, context.territory, context.dc, context.legacyQueries
      )
        .then(function (rows) {
          if (context.generation !== (App._locateGeneration || 0)) return false;
          if (rows && rows.length) {
            var found = App.bindIslandRows(rows, context, context.dc);
            if (found) {
              App._missingTrackerChecks[checkKey] = 0;
              App.queueIslandUpload(null, true, context);
              App.updateChips();
              return true;
            }
            if (App.myIslandRowId) {
              App._missingTrackerChecks[checkKey] = 0;
              App.queueIslandUpload(null, true, context);
              return true;
            }
            context.stopRetry = true;
            return false;
          }
          if (App.myIslandRowId) {
            App._missingTrackerChecks[checkKey] = 0;
            App.queueIslandUpload(null, true, context);
            return true;
          }

          if (!App.localEvidenceReadyForCreation(App.instanceEvidence())) {
            context.stopRetry = true;
            return false;
          }

          App._missingTrackerChecks[checkKey] =
            Number(App._missingTrackerChecks[checkKey] || 0) + 1;
          if (App._missingTrackerChecks[checkKey] < 2) return false;
          var record = App.buildLocalTrackerRecord(context.fingerprint, context);
          if (!record) return false;
          return OC.Api.createIslandTracker(record).then(function (created) {
            if (context.generation !== (App._locateGeneration || 0)) return false;
            if (created && App.bindIslandRows([created], context, context.dc)) {
              App._missingTrackerChecks[checkKey] = 0;
              App.updateChips();
              return true;
            }
            return OC.Api.fetchIslandByFingerprints(
              [context.fingerprint], context.territory, context.dc
            ).then(function (createdRows) {
              var found = App.bindIslandRows(createdRows, context, context.dc);
              if (found) {
                App._missingTrackerChecks[checkKey] = 0;
                App.updateChips();
              }
              return !!found;
            });
          });
        })
        .catch(function () { return false; });
    },

    scheduleTrackerCheck: function (fateId, spawnEpoch) {
      var context = this.trackerContext(fateId, spawnEpoch);
      if (!context) return;
      var key = context.fingerprint;
      this._scheduledTrackerChecks = this._scheduledTrackerChecks || {};
      this._checkedTrackerKeys = this._checkedTrackerKeys || {};
      if (this._scheduledTrackerChecks[key] || this._checkedTrackerKeys[key]) return;
      function runCheck() {
        delete App._scheduledTrackerChecks[key];
        if (context.generation !== (App._locateGeneration || 0)) return;
        App._trackerCheckChain = (App._trackerCheckChain || Promise.resolve())
          .catch(function () {})
          .then(function () { return App.checkOrCreateIsland(context); })
          .then(function (found) {
            if (found || context.stopRetry ||
                context.generation !== (App._locateGeneration || 0)) {
              App._checkedTrackerKeys[key] = true;
              return;
            }
            var count = Number((App._missingTrackerChecks || {})[key] || 0);
            if (count < 2) {
              App._scheduledTrackerChecks[key] = setTimeout(runCheck, App.trackerCheckDelayMs());
            } else {
              App._checkedTrackerKeys[key] = true;
            }
          });
      }
      this._scheduledTrackerChecks[key] = setTimeout(runCheck, this.trackerCheckDelayMs());
    },

    scheduleKnownTrackerChecks: function () {
      var meta = OC.Overlay.memMeta || {};
      Object.keys(meta).map(function (key) {
        return { id: Number(key), meta: meta[key] || {} };
      }).filter(function (item) {
        return !!OC.FATES[item.id] && !!item.meta.spawnTrusted && !!item.meta.spawnEpoch;
      }).sort(function (a, b) {
        return Number(a.meta.spawnEpoch) - Number(b.meta.spawnEpoch);
      }).forEach(function (item) {
        App.scheduleTrackerCheck(item.id, item.meta.spawnEpoch);
      });
    },

    queueIslandUpload: function (fingerprint, immediate, context) {
      if (!this.myIslandRowId || !OC.Overlay.connected || !OC.Overlay.inOccult) return;
      this._pendingUploadFingerprint = fingerprint || '';
      if (context) this._pendingTrackerContext = context;
      if (this._uploadTimer) clearTimeout(this._uploadTimer);
      this._uploadTimer = setTimeout(function () {
        App._uploadTimer = null;
        App.flushIslandUpload();
      }, immediate ? 0 : 400);
    },

    flushIslandUpload: function () {
      var rowId = this.myIslandRowId;
      var generation = this._locateGeneration || 0;
      if (!rowId) return Promise.resolve(false);
      this._uploadChain = (this._uploadChain || Promise.resolve())
        .catch(function () {})
        .then(function () {
          if (generation !== (App._locateGeneration || 0) ||
              Number(rowId) !== Number(App.myIslandRowId) ||
              !OC.Overlay.connected || !OC.Overlay.inOccult) return false;
          if (!App.boundIslandScopeMatches()) {
            App.releaseIslandBinding();
            return false;
          }
          var boundStatus = App.boundIslandEvidenceStatus();
          if (!boundStatus.authorized) {
            if (boundStatus.available && boundStatus.local >= MIN_ISLAND_EVIDENCE) {
              App.releaseIslandBinding();
            }
            return false;
          }
          var targetDc = Number(App.myIslandDatacenter) || normalizeDc(OC.Overlay.playerDc);
          var fingerprint = App._pendingUploadFingerprint;
          App._pendingUploadFingerprint = '';
          var trackerContext = App._pendingTrackerContext;
          App._pendingTrackerContext = null;
          if (trackerContext && OC.FATES[Number(trackerContext.fateId)] && Number(trackerContext.spawnEpoch) > 0) {
            fingerprint = targetDc === Number(trackerContext.dc)
              ? trackerContext.fingerprint
              : OC.Pots.contextFingerprint(targetDc, Number(trackerContext.fateId), Number(trackerContext.spawnEpoch));
          } else {
            var ev = App.instanceEvidence();
            if (targetDc && isCnDc(targetDc) && targetDc !== CN_PRIMARY_DC) {
              var legacyMatch = (ev.legacyQueries || []).find(function (entry) {
                return Number(entry.dc) === targetDc;
              });
              var bound = App.myIslandFingerprint;
              if (bound === ev.fingerprint || (ev.fingerprints || []).indexOf(bound) >= 0) bound = '';
              fingerprint = (legacyMatch && legacyMatch.exact) || bound;
            } else {
              fingerprint = fingerprint || ev.fingerprint || App.myIslandFingerprint;
            }
          }
          var pendingTowerProgress = App._pendingTowerProgress;
          var record = App.buildLocalTrackerRecord(fingerprint, trackerContext, targetDc);
          if (!record) return false;
          return OC.Api.updateIslandTracker(rowId, record).then(function (updated) {
            if (generation !== (App._locateGeneration || 0) ||
                Number(rowId) !== Number(App.myIslandRowId)) return false;
            if (updated) {
              if (pendingTowerProgress && App._pendingTowerProgress === pendingTowerProgress) {
                App._pendingTowerProgress = null;
              }
              var evidence = {
                fingerprint: record.last_fate,
                fingerprints: [record.last_fate],
                events: [],
                territory: record.territory
              };
              App.bindIslandRows([updated], evidence, record.datacenter);
              App.myIslandFingerprint = record.last_fate;
              App.updateChips();
            }
            return !!updated;
          });
        });
      function refreshStatus() { App.updateSettingsStatus(); }
      this._uploadChain.then(refreshStatus, refreshStatus);
      return this._uploadChain;
    },

    // Re-identify after every zone, instance, or connection change, even within one territory.
    resetIsland: function (preserveLocal) {
      this.releaseSdBinding();
      this._sdRows = []; this._sdIslands = []; this._sdSnapshotIslands = [];
      this._sdLoaded = false; this._sdLastFetch = 0; this._sdLastMode = '';
      this._sdLastSnapMode = ''; this._trackerLoaded = false; this._dcError = false;
      this._sdKillsByTracking = {}; this._sdLastKillsAt = 0; this._sdLastKillsKey = '';
      this._sdAppliedRow = this._detailTracker = this._trackerOverview = null;
      State.detailSdTrackingId = null; State.detailSdNumber = 0; State.detailRowId = null;
      if (!preserveLocal) { this._sdStayId = ''; this._sdLogLocation = null; }
      else if (this._sdLogLocation) this._sdLogLocation.verified = false;
      this.myIslandId = null; this.myIslandRowId = null; this.myIslandFingerprint = '';
      this.myIslandDatacenter = 0; this.myIslandTerritory = 0;
      this._evidenceKey = ''; this._contextFingerprint = ''; this._contextFingerprints = [];
      this._contextLegacyQueries = []; this._contextLegacyExactFingerprints = []; this._contextLegacyFingerprints = [];
      this._locateGeneration = (this._locateGeneration || 0) + 1;
      this._lastLocateKey = ''; this._lastLocateAt = 0; this._locatePromise = null;
      Object.keys(this._scheduledTrackerChecks || {}).forEach(function (key) {
        clearTimeout(App._scheduledTrackerChecks[key]);
      });
      if (this._uploadTimer) clearTimeout(this._uploadTimer);
      this._scheduledTrackerChecks = {}; this._checkedTrackerKeys = {};
      this._missingTrackerChecks = {}; this._trackerCheckChain = Promise.resolve();
      this._uploadTimer = null; this._uploadChain = Promise.resolve();
      this._pendingUploadFingerprint = '';
      this._pendingTrackerContext = null;
      this._pendingTowerProgress = null;
      this._bindingConfirmed = false;
      this._bindingRolloverFingerprint = '';
      this._bindingRolloverUntil = 0;
      this._previewIsland = null; this._dcRows = []; this._dc = []; this._islands = []; this._dcLoaded = false;
      this._island = null; this._potAlertedFor = null; this._alerted = {};
      releaseSpawnClaims(this._claimedAlerts);
      this._claimedAlerts = {};
      this._alertLast = {};
      this._alertQueue = [];
      State.ping = null;
      State.detailError = false;
      this._highlightMissingSince = {};
      this._lastIslandFetch = 0; this._lastDcFetch = 0;
      if (!preserveLocal) this._localPot = null; // Local Pot observations are instance-scoped.
      State.detail = null; State.detailId = null;
      State.detailLocating = this.openPanel === 'battle';
      if (!preserveLocal) {
        State.expandedMonsters = {};
        if (OC.Overlay.resetMemory) OC.Overlay.resetMemory();
        else OC.Overlay.memActive = {};
        OC.State.highlights = [];
        OC.Map.updateHighlights(document.getElementById('mapLayer'));
      } else {
        this.refreshHighlights();
      }
      if (State.detailLocating) this.renderPanel();
    },

    // Off-island hides the overlay; on-island map visibility follows the collapsed state.
    updateMapVisible: function () {
      var app = document.getElementById('app'); if (!app) return;
      // Disconnected standalone mode remains visible for debugging.
      var outside = OC.Overlay.connected && !OC.Overlay.inOccult;
      var hideOutside = outside && Number(OC.Overlay.territoryId) > 0;
      document.documentElement.classList.toggle('outside-hidden', hideOutside);
      if (document.body) document.body.classList.toggle('outside-hidden', hideOutside);
      var display = hideOutside ? 'none' : '';
      var toasts = document.getElementById('toasts');
      var anchors = document.querySelector('.resize-anchors');
      app.style.display = display;
      if (toasts) toasts.style.display = display;
      if (anchors) anchors.style.display = display;
      var api = global.OverlayPluginApi;
      if (api && typeof api.setAcceptFocus === 'function' &&
          (this._focusApi !== api || this._acceptFocus !== !hideOutside)) {
        try {
          api.setAcceptFocus(!hideOutside);
          this._focusApi = api;
          this._acceptFocus = !hideOutside;
        } catch (e) { /* Retry unavailable host calls on the next visibility update. */ }
      }
      app.classList.toggle('no-map', this.collapsed);
      this.updateRadar();
    },

    pingEncounter: function (id) {
      if (!OC.MAP || !OC.MAP.encounters || !OC.MAP.encounters[id]) return;
      State.ping = id;
      OC.Map.updateHighlights(document.getElementById('mapLayer'));
      clearTimeout(this._pingTimer);
      this._pingTimer = setTimeout(function () {
        State.ping = null;
        OC.Map.updateHighlights(document.getElementById('mapLayer'));
      }, 3500);
    },

    togglePanel: function (which) {
      if (which === 'dcpots' && !this.showsCnDcOverview()) return;
      if (this.openPanel === which) return this.closePanel();
      this.openPanel = which;
      document.getElementById('popover').classList.remove('hidden');
      if (which === 'dcpots') {
        this.fetchDc();
        this.pollSilverDasher();
      }
      this.renderPanel();
    },
    closePanel: function () {
      this.openPanel = null;
      this._detailTracker = null;
      State.detailSdTrackingId = null; State.detailSdNumber = 0;
      State.detailId = null; State.detail = null; State.detailLocating = false;
      document.getElementById('popover').classList.add('hidden');
      this.syncPanelButtons();
      this.updateMapPlacement();
    },

    renderPanel: function () {
      var pop = document.getElementById('popover');
      if (this.openPanel === 'dcpots' && !this.showsCnDcOverview()) return this.closePanel();
      // Preserve scroll while the panel redraws each second.
      var oldBody = pop.querySelector('.panel-body');
      var scroll = oldBody ? oldBody.scrollTop : 0;
      if (this.openPanel === 'dcpots') OC.UI.renderDcPots(pop, this._dc, !this._dcLoaded);
      else if (this.openPanel === 'battle') OC.UI.renderBattlePanel(pop, State.detail, State.detailId, State.detailLocating);
      else if (this.openPanel === 'settings') this.renderSettings(pop);
      pop.classList.toggle('compact', this.openPanel === 'dcpots');
      var newBody = pop.querySelector('.panel-body');
      if (newBody && scroll) newBody.scrollTop = scroll;
      this.syncPanelButtons();
      this.updateMapPlacement();
    },

    // The top Pot timer opens local-island details. Until strict identification succeeds,
    // retain the locator instead of duplicating the regional overview.
    showMyIsland: function () {
      var id = this.resolveMyIsland();
      this.resolveMySdIsland();
      if (this.hasConfirmedSdBinding()) {
        if (this.mySdBindMode === 'manual') {
          var link = this._sdManualLink;
          return this.showSdIsland(this.mySdTrackingId, this.mySdNumber, link && link.id, link && link.tracker_id);
        }
        return this.showSdIsland(this.mySdTrackingId, this.mySdNumber, this.myIslandRowId, id);
      }
      if (id) return this.showIsland(id, this.myIslandRowId);
      this._detailTracker = this._detailRequest = null;
      State.detailSdTrackingId = State.detailRowId = null; State.detailSdNumber = 0;
      State.detail = null; State.detailId = null; State.detailLocating = true;
      this.openPanel = 'battle';
      var pop = document.getElementById('popover');
      pop.classList.remove('hidden');
      OC.UI.renderBattlePanel(pop, null, null, true);
      this.syncPanelButtons();
      this.updateMapPlacement();
      this.locateMyIslandFast(true);
      this.fetchDc(true);
      this.fetchSilverDasher(true);
    },

    refreshSdDetail: function () {
      if (!this.usesSilverDasher() || this.openPanel !== 'battle') return;
      if (this.hasConfirmedSdBinding() && this.canMergeBoundTracker() && (State.detailLocating ||
          (!State.detailSdTrackingId && State.detailRowId && State.detailRowId === this.myIslandRowId))) {
        State.detailSdTrackingId = this.mySdTrackingId;
        this._detailTracker = this._island;
      }
      var tracking = State.detailSdTrackingId;
      if (tracking) {
        var row = this.sdRow(tracking);
        var hist = tracking === this.mySdTrackingId && this._sdIsland ||
          (row && OC.SilverDasher.rowToHistory(row));
        if (hist) {
          State.detailSdNumber = hist.sdNumber;
          State.detail = this.mergeSdDetail(this._detailTracker, hist);
          State.detailError = State.detailLocating = false;
        }
      }
      this.renderPanel();
      this.fetchSilverDasherKills(true);
    },

    showSdIsland: function (trackingId, sdNumber, linkedRowId, linkedTrackerId) {
      if (!this.usesSilverDasher() || !trackingId) return;
      return this.openIslandDetail(linkedTrackerId, linkedRowId, trackingId, sdNumber);
    },

    showIsland: function (id, rowId) {
      var tracker = rowId && (this._dcRows || []).filter(function (r) { return Number(r.id) === Number(rowId); })[0];
      var row = tracker && this.usesSilverDasher() && OC.SilverDasher.findMatchingSdRow(tracker, this._sdRows);
      return this.openIslandDetail(id, rowId, row && row.sd_tracking_id, row && row.sd_number);
    },

    openIslandDetail: function (id, rowId, tracking, number) {
      this._detailRequest = null;
      this._detailTracker = rowId && rowId === this.myIslandRowId ? this._island : null;
      State.detailSdTrackingId = tracking || null;
      State.detailSdNumber = number || 0;
      State.detailError = false;
      State.detailRowId = rowId;
      var generation = this._locateGeneration || 0;
      State.detail = null; State.detailId = id; State.detailLocating = false;
      this.openPanel = 'battle';
      document.getElementById('popover').classList.remove('hidden');
      if (tracking) {
        State.detail = this._detailTracker;
        this.refreshSdDetail();
        var detailFetch = !this.sdRow(tracking) && this.fetchSilverDasher(true, tracking);
        if (!rowId) return detailFetch;
      } else {
        State.detail = this._detailTracker || null;
        OC.UI.renderBattlePanel(document.getElementById('popover'), State.detail, id);
      }
      this.syncPanelButtons();
      this.updateMapPlacement();
      var initialTracker = this._detailTracker;
      var request = rowId ? OC.Api.fetchTrackerRow(rowId) : OC.Api.fetchTracker(id);
      this._detailRequest = request;
      return request.catch(function () { return null; }).then(function (rec) {
        if (App.openPanel !== 'battle' || State.detailId !== id || App._detailRequest !== request ||
            generation !== (App._locateGeneration || 0) || App._detailTracker !== initialTracker) return;
        if (!rec) {
          if (!State.detail) State.detailError = true;
          App.renderPanel();
          return;
        }
        var territory = Number(rec.territory) || Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
        App._detailTracker = State.detail = {
          territory: territory,
          lastUpdate: Number(rec.last_update) || 0,
          ce: pj(rec.encounter_history),
          fate: pj(rec.fate_history),
          pot: pj(rec.pot_history)
        };
        var linked = !tracking && App.usesSilverDasher() && OC.SilverDasher.findMatchingSdRow(rec, App._sdRows);
        if (linked) State.detailSdTrackingId = linked.sd_tracking_id;
        if (State.detailSdTrackingId) App.refreshSdDetail();
        else App.renderPanel();
      });
    },

    updateChips: function () {
      var timestamp = now();
      var expired = this._dc.some(function (item) {
        if (item.lastUpdate != null && isFinite(item.lastUpdate)) item.ago = timestamp - item.lastUpdate;
        item.etaSec = item.nextEpoch - timestamp;
        return item.etaSec <= 0;
      });
      if (expired && this._dcRows) this.rebuildDcOverview(timestamp);
      var conn = document.getElementById('chip-conn');
      if (conn) {
        conn.title = t(this.collapsed ? 'expand' : 'collapse');
        var c = OC.Overlay.connected;
        var zone = c ? (OC.Overlay.inOccult ? t('in_occult') : (OC.Overlay.zoneName || t('not_in_occult'))) : t('disconnected');
        var connection = '<span class="dot ' + (c ? 'ok' : 'off') + '"></span>' + OC.UI.esc(zone) +
          '<span class="chevron">' + (this.collapsed ? '▸' : '▾') + '</span>';
        if (conn._ocHtml !== connection) conn.innerHTML = conn._ocHtml = connection;
      }
      var pot = document.getElementById('chip-pot');
      if (pot) {
        pot.title = t('my_island_hint');
        var mine = this.localPotInfo();
        var body = '<span class="chip-k">' + t('pot') + '</span>';
        var ready = false;
        if (!mine && !this._dcLoaded) {
          body += '<span class="s">' + t('loading') + '</span>';
        } else if (mine) {
          var side = mine.side ? '<span class="side-' + mine.side + '">' + (mine.side === 'north' ? t('pot_north') : t('pot_south')) + '</span>' : '';
          var pdef = potForSide(mine.side, OC.Overlay.territoryId || (OC.MAP && OC.MAP.territory));
          if (pdef) side += OC.UI.rewardSuffixIfWanted(pdef.drops);
          if (mine.alive) { body += '<span class="s a">' + t('alive') + '</span> ' + side; ready = true; }
          else { body += '<b>' + OC.UI.fmtDur(Math.max(0, mine.etaSec)) + '</b> ' + side; ready = mine.etaSec <= 60; }
        } else {
          body += '<span class="s">' + t('island_unknown') + '</span>';
        }
        pot.classList.toggle('ready', ready);
        if (pot._ocHtml !== body) pot.innerHTML = pot._ocHtml = body;
      }
      this.updateActive();
      this.schedulePlacement();
    },

    localInstanceSignalCount: function (evidence) {
      var ids = {};
      (evidence && evidence.events || []).forEach(function (signal) {
        if (Number(signal.fateId)) ids[Number(signal.fateId)] = true;
      });
      (evidence && evidence.ends || []).forEach(function (signal) {
        if (Number(signal.fateId)) ids[Number(signal.fateId)] = true;
      });
      return Object.keys(ids).length;
    },

    localStrongFateSignalCount: function (evidence) {
      var ids = {};
      (evidence && evidence.events || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var quality = String(signal.quality || '');
        if (OC.FATES[id] && (quality === 'direct' || quality === 'exact')) ids[id] = true;
      });
      return Object.keys(ids).length;
    },

    localPreciseFateSignalCount: function (evidence) {
      var ids = {};
      (evidence && evidence.events || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var quality = String(signal.quality || '');
        if (OC.FATES[id] && (quality === 'direct' || quality === 'exact')) ids[id] = true;
      });
      (evidence && evidence.ends || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var quality = String(signal.quality || '');
        if (OC.FATES[id] && Number(signal.deathEpoch) > 0 &&
            (quality === 'direct' || quality === 'exact')) ids[id] = true;
      });
      return Object.keys(ids).length;
    },

    localEvidenceReadyForCreation: function (evidence) {
      evidence = evidence || {};
      return String(evidence.fingerprintQuality || '') === 'exact' ||
        this.localPreciseFateSignalCount(evidence) >= 2 ||
        this.localInstanceSignalCount(evidence) >= MIN_ISLAND_EVIDENCE;
    },

    cloudIslandEvidenceCount: function (evidence, history) {
      evidence = evidence || {};
      history = history || this._island;
      if (!history && this._dcRows && this.myIslandRowId) {
        var row = this._dcRows.filter(function (item) {
          return Number(item.id) === Number(App.myIslandRowId);
        })[0];
        if (row) {
          history = {
            ce: pj(row.encounter_history),
            fate: pj(row.fate_history),
            pot: pj(row.pot_history)
          };
        }
      }
      if (!history) return 0;
      var remote = (history.fate || []).concat(history.pot || []);
      var matchedIds = {};
      (evidence.events || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var epoch = Number(signal.spawnEpoch) || 0;
        if (!id || !epoch) return;
        if (remote.some(function (entry) {
          return Number(entry.fate_id) === id && Number(entry.spawn_time) > 0 &&
            Math.abs(Number(entry.spawn_time) - epoch) <= 15;
        })) matchedIds[id] = true;
      });
      (evidence.ends || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var epoch = Number(signal.deathEpoch) || 0;
        if (!id || !epoch) return;
        if (remote.some(function (entry) {
          return Number(entry.fate_id) === id && Number(entry.death_time) > 0 &&
            Math.abs(Number(entry.death_time) - epoch) <= 15;
        })) matchedIds[id] = true;
      });
      return Object.keys(matchedIds).length;
    },

    cloudStrongFateEvidenceCount: function (evidence, history) {
      evidence = evidence || {};
      history = history || this._island;
      if (!history) return 0;
      var remote = history.fate || [];
      var matchedIds = {};
      (evidence.events || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var epoch = Number(signal.spawnEpoch) || 0;
        var quality = String(signal.quality || '');
        if (!OC.FATES[id] || !epoch || (quality !== 'direct' && quality !== 'exact')) return;
        if (remote.some(function (entry) {
          return Number(entry.fate_id) === id && Number(entry.spawn_time) > 0 &&
            Math.abs(Number(entry.spawn_time) - epoch) <= 15;
        })) matchedIds[id] = true;
      });
      return Object.keys(matchedIds).length;
    },

    cloudPreciseFateEvidenceCount: function (evidence, history) {
      evidence = evidence || {};
      history = history || this._island;
      if (!history) return 0;
      var remote = history.fate || [];
      var matchedIds = {};
      (evidence.events || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var epoch = Number(signal.spawnEpoch) || 0;
        var quality = String(signal.quality || '');
        if (!OC.FATES[id] || !epoch || (quality !== 'direct' && quality !== 'exact')) return;
        if (remote.some(function (entry) {
          return Number(entry.fate_id) === id && Number(entry.spawn_time) > 0 &&
            Math.abs(Number(entry.spawn_time) - epoch) <= 15;
        })) matchedIds[id] = true;
      });
      (evidence.ends || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var epoch = Number(signal.deathEpoch) || 0;
        var quality = String(signal.quality || '');
        if (!OC.FATES[id] || !epoch || (quality !== 'direct' && quality !== 'exact')) return;
        if (remote.some(function (entry) {
          return Number(entry.fate_id) === id && Number(entry.death_time) > 0 &&
            Math.abs(Number(entry.death_time) - epoch) <= 15;
        })) matchedIds[id] = true;
      });
      return Object.keys(matchedIds).length;
    },

    cloudCePhaseEvidenceCount: function (evidence, history) {
      evidence = evidence || {};
      history = history || this._island;
      if (!history) return 0;
      var remote = history.ce || [];
      var matchedIds = {};
      (evidence.cePhases || []).forEach(function (signal) {
        var id = Number(signal.fateId) || 0;
        var status = Number(signal.status) || 0;
        var popTime = Number(signal.popTime) || 0;
        if (!id || !status || popTime < 1000000000) return;
        if (remote.some(function (entry) {
          var remoteStatus = Number(entry && (entry.state != null ? entry.state : entry.status)) || 0;
          return Number(entry && entry.fate_id) === id && remoteStatus === status &&
            Number(entry && entry.pop_time) === popTime;
        })) matchedIds[id] = true;
      });
      return Object.keys(matchedIds).length;
    },

    islandBindingEvidenceStatus: function (evidence, history, fingerprint) {
      evidence = evidence || {};
      var local = this.localInstanceSignalCount(evidence);
      var strongLocal = this.localStrongFateSignalCount(evidence);
      var matched = history ? this.cloudIslandEvidenceCount(evidence, history) : 0;
      var strongMatched = history ? this.cloudStrongFateEvidenceCount(evidence, history) : 0;
      var preciseMatched = history ? this.cloudPreciseFateEvidenceCount(evidence, history) : 0;
      var ceMatched = history ? this.cloudCePhaseEvidenceCount(evidence, history) : 0;
      var targetFp = String(fingerprint || '').toUpperCase();
      var exactFingerprint = String(evidence.fingerprintQuality || '') === 'exact' &&
        !!targetFp && (
          (!!evidence.fingerprint && String(evidence.fingerprint).toUpperCase() === targetFp) ||
          (evidence.legacyExactFingerprints || []).some(function (value) {
            return String(value || '').toUpperCase() === targetFp;
          })
        );
      return {
        available: !!history,
        local: local,
        strongLocal: strongLocal,
        matched: matched,
        strongMatched: strongMatched,
        preciseMatched: preciseMatched,
        ceMatched: ceMatched,
        exactFingerprint: exactFingerprint,
        authorized: !!history && (exactFingerprint || preciseMatched >= 2 ||
          ceMatched >= 2 || (ceMatched >= 1 && preciseMatched >= 1) ||
          (local >= MIN_ISLAND_EVIDENCE && matched >= MIN_ISLAND_EVIDENCE))
      };
    },

    boundIslandRecord: function () {
      if (!this.myIslandRowId) return null;
      return (this._dcRows || []).filter(function (row) {
        return Number(row.id) === Number(App.myIslandRowId);
      })[0] || null;
    },

    boundIslandScopeMatches: function () {
      if (!this.myIslandRowId) return false;
      var record = this.boundIslandRecord();
      var currentDc = Number(OC.Overlay.playerDc) || 0;
      var currentTerritory = Number(OC.Overlay.territoryId) ||
        Number(OC.MAP && OC.MAP.territory) || 0;
      var boundDc = Number(this.myIslandDatacenter) || Number(record && record.datacenter) || 0;
      var boundTerritory = Number(this.myIslandTerritory) || Number(record && record.territory) || 0;
      return !!currentDc && !!currentTerritory && sameDcScope(boundDc, currentDc) &&
        boundTerritory === currentTerritory;
    },

    boundIslandEvidenceStatus: function (evidence) {
      evidence = evidence || this.instanceEvidence();
      var history = this._island;
      var record = this.boundIslandRecord();
      if (!history && record) {
        history = {
          ce: pj(record.encounter_history),
          fate: pj(record.fate_history),
          pot: pj(record.pot_history)
        };
      }
      var status = this.islandBindingEvidenceStatus(
        evidence,
        history,
        record && record.last_fate || this.myIslandFingerprint
      );
      var scopeMatches = this.boundIslandScopeMatches();
      var directlyAuthorized = scopeMatches && status.authorized;
      var rolloverFingerprint = String(this._bindingRolloverFingerprint || '').toUpperCase();
      var allFingerprints = (evidence.fingerprints || []).concat(evidence.legacyFingerprints || []);
      var rolloverMatches = rolloverFingerprint && allFingerprints.some(function (value) {
        return String(value || '').toUpperCase() === rolloverFingerprint;
      });
      var rolloverGrace = scopeMatches && this._bindingConfirmed && rolloverMatches &&
        Date.now() <= Number(this._bindingRolloverUntil || 0);
      var contradicted = scopeMatches && status.available && !directlyAuthorized &&
        status.local >= MIN_ISLAND_EVIDENCE && status.matched < MIN_ISLAND_EVIDENCE &&
        !rolloverGrace;
      status.directlyAuthorized = directlyAuthorized;
      status.rolloverGrace = !!rolloverGrace;
      status.contradicted = !!contradicted;
      status.authorized = scopeMatches && !contradicted &&
        (directlyAuthorized || !!this._bindingConfirmed);
      return status;
    },

    releaseIslandBinding: function () {
      this.myIslandId = null; this.myIslandRowId = null; this.myIslandFingerprint = '';
      this.myIslandDatacenter = 0; this.myIslandTerritory = 0;
      this._locateGeneration = (this._locateGeneration || 0) + 1;
      this._lastLocateKey = ''; this._lastLocateAt = 0; this._locatePromise = null;
      if (this._uploadTimer) clearTimeout(this._uploadTimer);
      this._uploadTimer = null; this._uploadChain = Promise.resolve();
      this._pendingUploadFingerprint = '';
      this._pendingTrackerContext = null;
      this._pendingTowerProgress = null;
      this._bindingConfirmed = false;
      this._bindingRolloverFingerprint = '';
      this._bindingRolloverUntil = 0;
      this._previewIsland = null; this._island = null;
      this._potAlertedFor = null;
      if (!this.hasConfirmedSdBinding()) this._alerted = {};
      this._detailTracker = null;
      State.detail = null; State.detailId = State.detailRowId = null;
      State.detailLocating = this.openPanel === 'battle';
      if (this.hasConfirmedSdBinding()) this.refreshSdDetail();
    },

    // Trusted local transitions bypass instance matching; cloud timestamps require strict confirmation.
    localPotInfo: function () {
      // FATE rotation changes the current fingerprint. Revalidate a confirmed island with
      // accumulated transitions while locking territory and data center; local directors
      // remain authoritative for Pot liveness.
      var cloudTimingAuthorized = this.canMergeBoundTracker() && this.boundIslandEvidenceStatus().authorized;
      var cloud = cloudTimingAuthorized && this._island && this._island.pot;
      if ((!cloud || !cloud.length) && cloudTimingAuthorized) {
        var overview = (this._trackerOverview || this._dc || []).filter(function (item) {
          return item.rowId === App.myIslandRowId;
        })[0];
        if (overview) cloud = overview.potHistory;
      }

      var sdPot = this.hasConfirmedSdBinding() && this._sdIsland && this._sdIsland.pot;
      if (sdPot && sdPot.length) cloud = OC.Pots.merge(cloud || [], sdPot);
      var local = this._localPot || {};
      var localDirectorsAreAuthoritative = OC.Overlay.connected && OC.Overlay.inOccult;
      var observedNow = now();
      cloud = (cloud || []).map(function (entry) {
        var copy = Object.assign({}, entry);
        var observation = local[Number(copy.fate_id)];
        if (localDirectorsAreAuthoritative && isActiveCandidate(copy) &&
            !(observation && observation.active)) {
          copy.death_time = observedNow;
          copy.last_seen = Math.max(Number(copy.last_seen) || -1, observedNow);
        }
        return copy;
      });
      var localHistory = [];
      var activeId = 0, activeSeen = -1;
      var cloudById = {};
      (cloud || []).forEach(function (entry) {
        cloudById[Number(entry.fate_id)] = entry;
      });
      Object.keys(local).forEach(function (key) {
        var id = Number(key), observation = local[key];
        if (observation.active && observation.lastSeen > activeSeen) {
          activeId = id;
          activeSeen = observation.lastSeen;
        }
        var shared = cloudById[id];
        var spawnEpoch = observation.spawnEpoch ||
          (shared && Number(shared.spawn_time) > 0 ? Number(shared.spawn_time) : 0);
        if (!spawnEpoch) return;
        var lastSeen = observation.active ? now() :
          (observation.deathEpoch || observation.lastSeen || spawnEpoch);
        localHistory.push({
          fate_id: id,
          spawn_time: spawnEpoch,
          death_time: observation.active ? -1 : (observation.deathEpoch || lastSeen),
          last_seen: lastSeen
        });
      });

      var merged = OC.Pots.merge(cloud || [], localHistory);
      // A trusted local director transition is newer than delayed cloud data.
      // Keep its anchor/death state so polling cannot change the side or countdown.
      Object.keys(local).forEach(function (key) {
        var id = Number(key), observation = local[key];
        if (!observation.spawnTrusted || !observation.spawnEpoch) return;
        var localEntry = {
          fate_id: id,
          spawn_time: Number(observation.spawnEpoch),
          death_time: observation.active ? -1 : Number(observation.deathEpoch || observation.lastSeen || now()),
          last_seen: Number(observation.lastSeen || now())
        };
        var replaced = false;
        merged = merged.map(function (entry) {
          if (Number(entry.fate_id) !== id) return entry;
          replaced = true;
          return localEntry;
        });
        if (!replaced) merged.push(localEntry);
      });
      var useSdClock = sdPot && sdPot.length && OC.SilverDasher.state.clockOffsetMs && sdPot.some(function (s) {
        return merged.some(function (e) { return e.fate_id === s.fate_id && e.spawn_time === s.spawn_time; });
      });
      var status = OC.Pots.status(merged, useSdClock ? OC.SilverDasher.nowSec() : now());

      // A post-reload Update proves liveness and side, not spawn time; never derive a cycle anchor from it.
      if (activeId) {
        var side = (OC.POTS[activeId] || {}).side || null;
        if (!status) return {
          alive: true, nextEpoch: null, etaSec: null, side: side, local: true
        };
        status.alive = true;
        status.side = side;
        status.local = true;
      }
      return status;
    },

    // Active encounter chips share UI scaling and optional reward suffixes.
    updateActive: function () {
      var box = document.getElementById('chips-active');
      if (!box) return;
      var chips = [];
      if (OC.Settings.get('showActiveChips')) {
        var ids = OC.State.highlights || [];
        chips = ids.map(function (id) {
          var isCe = !!OC.CES[id], isPot = !!OC.POTS[id];
          var def = isCe ? OC.CES[id] : isPot ? OC.POTS[id] : OC.FATES[id];
          if (!def) return null;
          if (isCe && def.type === 'tower' && !OC.Settings.get('alertTower')) return null;
          var cls = isCe ? 'ce' : isPot ? 'pot' : 'fate';
          var weakness = isPot ? '' : OC.UI.weaknessIcons(def.weakness);
          var content = '<span class="chip-act-name">' + weakness + OC.UI.esc(nm(def.name)) + '</span>' + rewardSuffix(def.drops);
          return {
            id: Number(id),
            cls: cls,
            content: content,
            html: '<div class="chip chip-act ' + cls + '" data-encounter-id="' + Number(id) + '">' + content + '</div>'
          };
        }).filter(function (chip) { return !!chip; });
      }
      var html = chips.map(function (chip) { return chip.html; }).join('');
      // Preserve unchanged nodes; replacing the container makes ACT Chromium flash every chip.
      if (box._ocActiveHtml === html) return;
      box._ocActiveHtml = html;
      if (!box.querySelectorAll || !box.insertBefore || !box.removeChild ||
          !document.createElement) {
        box.innerHTML = html;
        this.schedulePlacement();
        return;
      }
      var existing = {};
      Array.prototype.forEach.call(box.querySelectorAll('[data-encounter-id]'), function (node) {
        existing[Number(node.getAttribute('data-encounter-id'))] = node;
      });
      chips.forEach(function (chip, index) {
        var node = existing[chip.id];
        if (!node) {
          node = document.createElement('div');
          node.setAttribute('data-encounter-id', String(chip.id));
        }
        var nodeMarkup = chip.cls + '\n' + chip.content;
        if (node._ocActiveMarkup !== nodeMarkup) {
          node.className = 'chip chip-act ' + chip.cls;
          node.innerHTML = chip.content;
          node._ocActiveMarkup = nodeMarkup;
        }
        delete existing[chip.id];
        if (box.children[index] !== node) box.insertBefore(node, box.children[index] || null);
      });
      Object.keys(existing).forEach(function (id) {
        box.removeChild(existing[id]);
      });
      this.schedulePlacement();
    },

    updateTreasureGuide: function (view) {
      var host = document.getElementById('treasure-guide');
      if (!host || !OC.UI.renderTreasureGuide) return;
      OC.UI.renderTreasureGuide(host, view || (OC.Treasure && OC.Treasure.view()));
      this.updateGuideStack();
    },

    toggleRouteGuide: function () {
      if (!OC.Route) return;
      if (OC.Route.isActive && OC.Route.isActive()) OC.Route.pause();
      else OC.Route.open(OC.Overlay.territoryId || (OC.MAP && OC.MAP.territory), OC.Overlay.playerPos);
    },

    updateRouteGuide: function (view) {
      var host = document.getElementById('route-guide');
      if (!host || !OC.UI.renderRouteGuide) return;
      OC.UI.renderRouteGuide(host, view || (OC.Route && OC.Route.view(OC.Overlay.playerPos)));
      this.updateGuideStack();
    },

    syncRouteButton: function () {
      var button = document.querySelector('[data-route-toggle]');
      if (!button) return;
      var active = !!(OC.Route && OC.Route.isActive && OC.Route.isActive());
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    },

    updateGuideStack: function () {
      var stack = document.getElementById('guide-stack');
      var treasure = document.getElementById('treasure-guide');
      var treasureVisible = !!(treasure && treasure.classList && !treasure.classList.contains('hidden'));
      if (stack && stack.classList) stack.classList.toggle('hidden', !treasureVisible);
      var dock = document.getElementById('route-dock');
      var route = document.getElementById('route-guide');
      var routeVisible = !!(route && route.classList && !route.classList.contains('hidden'));
      if (dock && dock.classList) dock.classList.toggle('hidden', !routeVisible);
      this.schedulePlacement();
    },

    schedulePlacement: function () {
      if (!global.requestAnimationFrame) return this.updateRadarPlacement();
      if (this._placementPending) return;
      this._placementPending = true;
      global.requestAnimationFrame(function () {
        App._placementPending = false;
        App.updateRadarPlacement();
      });
    },

    updateRadarPlacement: function () {
      return this.updateMapPlacement();
    },

    updateMapPlacement: function () {
      var layer = document.getElementById('mapLayer');
      if (!layer || !layer.style) return 0;
      function visible(el) {
        return el && !(el.classList && el.classList.contains('hidden'));
      }
      function rect(el) {
        return el && el.getBoundingClientRect ? el.getBoundingClientRect() : {};
      }
      var app = document.getElementById('app');
      var bounds = rect(app);
      var width = bounds.width || global.innerWidth || 0;
      var height = bounds.height || global.innerHeight || 0;
      var scale = this._uiScale || 1;
      var noMap = !!(app && app.classList && app.classList.contains('no-map'));
      var rail = !noMap && document.querySelector && document.querySelector('.rail');
      var railRect = rect(rail);
      var railInset = isFinite(railRect.left) ? Math.max(56, (bounds.right || width) - railRect.left + 8) : 56;
      var chips = document.getElementById('status-chips');
      var top = chips ? Math.ceil((rect(chips).bottom || 0) - (bounds.top || 0) + 8) : 0;
      var stack = document.getElementById('guide-stack');
      var dock = document.getElementById('route-dock');
      var route = document.getElementById('route-guide');
      var radar = document.getElementById('radar-panel');
      var pop = document.getElementById('popover');
      var guideRect = visible(stack) && rect(stack);
      var radarRect = visible(radar) && rect(radar);
      var routeRect = !noMap && visible(dock) && rect(route || dock);
      var popRect = visible(pop) && rect(pop);
      var popRight = rail && width - railInset >= 280 ? railInset + 4 : 8;
      var popWidth = Math.max(0, width - popRight - 8);
      var popInset = popRect ? popRight + popRect.width + 8 : 0;
      var available = Math.max(0, height - top);
      var naturalRadar = radarRect ? Math.max(radarRect.height, (radar.scrollHeight || 0) * scale) : 0;
      var radarHeight = Math.min(naturalRadar, available * 0.4);
      var radarSpace = radarHeight ? Math.ceil(radarHeight + 16) : 0;
      var guideWidth = guideRect ? guideRect.right - (bounds.left || 0) + 8 : 0;
      var routeWidth = routeRect ? (routeRect.width || 248 * scale) + 16 : 0;
      var routeHeight = routeRect ? Math.max(routeRect.height, (route && route.scrollHeight || 0) * scale) : 0;
      var radarWidth = radarRect ? radarRect.right - (bounds.left || 0) + 8 : 0;
      var controlsWidth = Math.max(guideWidth, routeWidth, radarWidth);
      var alongside = width - controlsWidth - popRight;
      if (controlsWidth && alongside >= 210 * scale) popWidth = alongside;
      var stackPopover = popRect && controlsWidth && alongside < 210 * scale;
      var leftEdge, rightInset, radarDockBottom, renderedMapSize;

      function fitMap(left) {
        leftEdge = left;
        rightInset = width - left - popInset >= 220 ? Math.max(railInset, popInset) : railInset;
        var sideLeft = Math.max(left, radarWidth);
        var sideMapSize = Math.min(width - rightInset - sideLeft, available);
        var bottomMapSize = Math.min(width - rightInset - left, available - radarSpace);
        radarDockBottom = !!radarRect && bottomMapSize > sideMapSize;
        if (!radarDockBottom) leftEdge = sideLeft;
        renderedMapSize = Math.max(0, radarDockBottom ? bottomMapSize : sideMapSize);
      }
      fitMap(guideWidth);
      var mapBottom = top + renderedMapSize;
      var naturalGuide = guideRect ? Math.max(guideRect.height, (stack.scrollHeight || 0) * scale) : 0;
      var below = routeRect && !radarDockBottom && renderedMapSize >= naturalGuide &&
        height - mapBottom - 8 - radarSpace >= Math.max(176, routeHeight);
      if (routeRect && !below) fitMap(Math.max(guideWidth, routeWidth));

      // Stack vertically if the scaled controls leave no useful map column.
      var narrow = !noMap && (stackPopover || (leftEdge && width - leftEdge - railInset < 220));
      var mapTop = top;
      if (narrow) {
        below = false;
        leftEdge = 0;
        rightInset = railInset;
        radarDockBottom = !!radarRect;
      }
      var popHeight = stackPopover ? Math.min(available * 0.4, (available - radarSpace) * 0.55) : available - 8;
      var pinned = noMap && OC.Settings.get('radarPinned');
      var controlsTop = top + (stackPopover ? popHeight + 8 : 0);
      var guideTop = controlsTop + (pinned ? radarSpace : 0);
      var free = Math.max(0, available - radarSpace - 8);
      if (stackPopover) free = Math.max(0, free - popHeight - 8);
      else if (narrow) free = Math.max(0, free - Math.min(width - railInset, available * 0.32) - 8);
      var guideLimit = routeRect && !below ? Math.max((free - 8) / 2, free - routeHeight - 8) : free;
      var guideHeight = Math.max(0, Math.min(naturalGuide, guideLimit));
      var routeTop = below ? mapBottom + 8 : guideTop + (guideHeight ? guideHeight + 8 : 0);
      var routeLimit = Math.max(0, free - (routeTop - guideTop));
      if (narrow) mapTop = stackPopover ? top : routeTop + (routeRect ? Math.min(routeHeight, routeLimit) + 8 : 0);
      function constrain(el, natural, limit) {
        if (!el || !el.style) return;
        el.style.maxHeight = Math.max(0, limit) / scale + 'px';
        if (el.classList && el.classList.toggle) el.classList.toggle('scrollable', natural > limit);
      }
      if (stack && stack.style) stack.style.top = guideTop / scale + 'px';
      constrain(stack, naturalGuide, guideLimit);
      if (pop && pop.style) {
        pop.style.top = top / scale + 'px';
        pop.style.maxHeight = Math.max(0, popHeight) / scale + 'px';
        pop.style.right = popRight / scale + 'px';
        pop.style.maxWidth = popWidth / scale + 'px';
      }
      if (dock && dock.style) dock.style.top = Math.ceil(routeTop) + 'px';
      constrain(route, routeHeight, routeLimit);
      if (radar && radar.style) {
        radar.classList.toggle('dock-bottom', !noMap && radarDockBottom);
        radar.style.top = pinned ? controlsTop / scale + 'px' : '';
        radar.style.bottom = pinned ? 'auto' : '';
        constrain(radar, naturalRadar, available * 0.4);
      }
      if (document.documentElement && document.documentElement.style) {
        document.documentElement.style.setProperty('--toast-bottom', (!noMap && radarSpace ? radarSpace / scale : 10) + 'px');
      }
      if (pinned && radarRect) mapTop += radarHeight + 8;
      layer.style.top = Math.ceil(mapTop) + 'px';
      var bottom = radarDockBottom ? radarSpace : 0;
      if (stackPopover) bottom += free + 8;
      layer.style.bottom = (noMap ? 0 : bottom) + 'px';
      layer.style.left = (noMap ? 0 : Math.ceil(leftEdge)) + 'px';
      layer.style.right = (noMap ? 56 : Math.ceil(rightInset)) + 'px';
      return mapTop;
    },

    updateRadar: function (defer) {
      var host = document.getElementById('radar-panel');
      if (!host) return;
      var allTargets = OC.Radar && OC.Radar.targets ? OC.Radar.targets() : [];
      var priorities = { carrot: 0, silver: 1, bronze: 2 };
      var list = allTargets.slice().sort(function (a, b) {
        var priority = (priorities[a.kind] == null ? 3 : priorities[a.kind]) -
          (priorities[b.kind] == null ? 3 : priorities[b.kind]);
        if (priority) return priority;
        var aDistance = isFinite(a.distance) ? Number(a.distance) : Infinity;
        var bDistance = isFinite(b.distance) ? Number(b.distance) : Infinity;
        if (aDistance !== bDistance) return aDistance - bDistance;
        return String(a.id || '').localeCompare(String(b.id || ''));
      }).slice(0, 3);
      var radarEnabled = !!(OC.Settings.get('radarCoffers') || OC.Settings.get('radarCarrots'));
      var pinned = !!OC.Settings.get('radarPinned');
      var app = document.getElementById('app');
      var noMap = !!(app && app.classList && app.classList.contains && app.classList.contains('no-map'));
      if (pinned) host.classList.add('pinned'); else host.classList.remove('pinned');
      if (!radarEnabled || !allTargets.length || (noMap && !pinned)) {
        host.classList.add('hidden');
        if (host._ocHtml !== '') host.innerHTML = host._ocHtml = '';
        if (defer) this.schedulePlacement(); else this.updateRadarPlacement();
        return;
      }
      var h = '<div class="radar-head"><span>' + esc(t('radar_title')) + '</span><b>' + allTargets.length + '</b></div>';
      list.forEach(function (target) {
        var slot = target.kind === 'carrot' ? 'C' : target.slot;
        var bearing = Number(target.bearing);
        var hasBearing = target.bearing != null && isFinite(bearing);
        var arrowStyle = hasBearing ? ' style="transform:rotate(' + bearing.toFixed(1) + 'deg)"' : '';
        var distance = isFinite(target.distance) ? Number(target.distance).toFixed(1) + ' m' : t('unknown');
        h += '<div class="radar-row radar-row-' + target.kind + '">' +
          '<span class="radar-slot">' + slot + '</span>' +
          '<span class="radar-arrow" aria-hidden="true"' + arrowStyle + '>' + (hasBearing ? '↑' : '●') + '</span>' +
          '<strong>' + esc(t(target.labelKey)) + '</strong>' +
          '<span class="radar-bearing"><span>' + esc(t(target.absoluteKey)) + '</span><b>' + esc(distance) + '</b></span>' +
          '</div>';
      });
      if (host._ocHtml !== h) host.innerHTML = host._ocHtml = h;
      host.classList.remove('hidden');
      if (defer) this.schedulePlacement(); else this.updateRadarPlacement();
    },

    alertRadar: function (target) {
      if (!target || !OC.Settings.get('radarVoice')) return;
      var distance = isFinite(target.distance) ? Number(target.distance).toFixed(1) + ' m' : t('unknown');
      var message = t(target.labelKey) + ' · ' + t(target.absoluteKey) + ' · ' + distance;
      this.fireAlert('radar', message, 'radar:' + target.id);
    },

    wireOverlay: function () {
      OC.Overlay.on('silverDasherLocation', function (loc) { App.handleSilverDasherLocation(loc); });
      OC.Overlay.on('silverDasherCe', function (msg) { App.handleSilverDasherCe(msg); });
      OC.Overlay.on('connected', function () {
        App.syncSystemLanguage();
        App.updateChips();
        App.updateMapVisible();
      });
      OC.Overlay.on('disconnected', function () {
        App.resetIsland();
        App.updateChips();
        App.updateMapVisible();
      });
      OC.Overlay.on('zone', function (territoryId) {
        if (OC.Route) OC.Route.handleZone(territoryId);
        if (OC.selectMap && OC.selectMap(territoryId)) {
          OC.Map.render(document.getElementById('mapLayer'));
          App.refreshRail();
        }
        App.resetIsland();
        App.updateChips(); App.updateMapVisible();
        if (OC.Overlay.inOccult) { App.fetchDc(); App.pollSilverDasher(); }
      });
      OC.Overlay.on('position', function () {
        if (OC.selectMap && OC.selectMap(OC.Overlay.territoryId, OC.Overlay.playerPos)) {
          OC.Map.render(document.getElementById('mapLayer'));
          App.refreshRail();
        }
        OC.Map.updatePlayer(document.getElementById('mapLayer'));
        if (OC.Route) OC.Route.updatePosition(OC.Overlay.playerPos, OC.Overlay.territoryId);
        App.refreshHighlights();
        if (App.resolveMyIsland()) {
          if (!App._lastIslandFetch || Date.now() - App._lastIslandFetch >= 6000) App.pollMyIsland(true);
        } else App.locateMyIslandFast();
      });
      OC.Overlay.on('playerContext', function () {
        App.pollSilverDasher();
        App.scheduleKnownTrackerChecks();
        if (App.resolveMyIsland()) App.pollMyIsland(true);
        else App.locateMyIslandFast(true).then(function (found) {
          if (!found) App.fetchDc(true);
        });
      });
      OC.Overlay.on('memActive', function (id, active, detail) {
        detail = detail || {};
        var observedAt = Number(detail.observedAt) || now();
        if (!active) {
          App._alerted = App._alerted || {};
          delete App._alerted['ce:' + id];
          delete App._alerted['fate:' + id];
          delete App._alerted['pot:' + id];
        }
        if (OC.POTS[id]) {
          App._localPot = App._localPot || {};
          var observation = App._localPot[id] = App._localPot[id] || {};
          observation.active = active;
          observation.lastSeen = observedAt;
          if (active) {
            observation.deathEpoch = null;
            if (detail.startTrusted && detail.startEpoch) {
              observation.spawnEpoch = Number(detail.startEpoch);
              observation.spawnTrusted = true;
            }
          } else {
            observation.deathEpoch = observedAt;
          }
        }
        if (!active && detail.eventType === 'remove') App.recordTowerCompletion(id);
        if (!App.mySdTrackingId && App.resolveMySdIsland()) App.refreshSdDetail();
        App.refreshHighlights();
        if (!App.myIslandRowId) App.updatePreviewIsland();
        if (active) App.alertEncounter(id);
        var trustedFateContext = null;
        if (active && detail.startTrusted && detail.startEpoch && OC.FATES[id]) {
          trustedFateContext = App.adoptTrustedFateContext(id, Number(detail.startEpoch));
          App.scheduleTrackerCheck(id, Number(detail.startEpoch));
        }
        if (!App.resolveMyIsland()) App.locateMyIslandFast(true).then(function (found) {
          if (!found) App.fetchDc(true);
        });
        else {
          App.queueIslandUpload(trustedFateContext && trustedFateContext.fingerprint,
            detail.eventType === 'add', trustedFateContext);
          App.pollMyIsland(true);
        }
        if (!active && (OC.FATES[id] || OC.POTS[id])) {
          setTimeout(function () { App.fetchDc(true); }, 3200);
        }
      });
    },

    fetchDc: function (throttled) {
      if (OC.Overlay.connected && !OC.Overlay.inOccult && this.openPanel !== 'dcpots') return;
      var generation = this._locateGeneration || 0;
      var tn = Date.now();
      if (throttled && this._lastDcFetch && tn - this._lastDcFetch < 3000) return;
      this._lastDcFetch = tn;
      // A 30-minute window keeps slowly reporting current islands discoverable.
      var territory = Number(OC.Overlay.territoryId);
      if (!OC.TERRITORIES || !OC.TERRITORIES[territory]) territory = Number(OC.MAP && OC.MAP.territory) || 1252;
      return OC.Api.fetchDcPots(this.trackerDatacenters(), 1800, territory).then(function (rows) {
        if (generation !== (App._locateGeneration || 0)) return;
        App._dcRows = rows;
        App.rebuildDcOverview();
        var misses = {};
        (App._islands || []).forEach(function (item) {
          if (item.fingerprintMiss) misses[item.rowId] = item.fingerprintMiss;
        });
        App._islands = OC.Pots.islandList(rows);
        App._islands.forEach(function (item) {
          if (misses[item.rowId]) item.fingerprintMiss = misses[item.rowId];
        });
        App._trackerLoaded = App._dcLoaded = true;
        App._dcError = false;
        var boundBefore = App.myIslandRowId;
        var resolved = App.resolveMyIsland();
        if (resolved && !boundBefore) App.queueIslandUpload();
        else App.updatePreviewIsland();
        var mine = App.myIslandRowId && rows.find(function (row) {
          return Number(row.id) === Number(App.myIslandRowId);
        });
        if (!mine) App.pollMyIsland();
        else {
          App._lastIslandFetch = Date.now();
          // New bindings apply the matching row in resolveMyIsland.
          if (boundBefore === App.myIslandRowId) App.applyIslandRecord(mine, App.myIslandId);
        }
        if (!App.mySdTrackingId && App.resolveMySdIsland()) App.refreshSdDetail();
        App.updateChips();
        App.updateSettingsStatus();
        if (App.openPanel === 'dcpots') App.renderPanel();
      }).catch(function () {
        if (generation !== (App._locateGeneration || 0)) return;
        App._dcLoaded = App._dcError = true;
        App.updateSettingsStatus();
      });
    },

    applyIslandRecord: function (rec, id) {
      if (!rec) return;
      var territory = Number(rec.territory) || Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 0;
      var h = {
        territory: territory,
        lastUpdate: Number(rec.last_update) || 0,
        ce: pj(rec.encounter_history),
        fate: pj(rec.fate_history),
        pot: pj(rec.pot_history)
      };
      this.checkIslandAlerts(h);
      this._island = h;
      this.refreshHighlights();
      if (State.detailSdTrackingId && !this.canMergeBoundTracker()) return;
      if (this.openPanel === 'battle' && (State.detailLocating || State.detailId === id ||
          (this.mySdTrackingId && State.detailSdTrackingId === this.mySdTrackingId))) {
        this._detailTracker = h;
        State.detailRowId = this.myIslandRowId;
        if (this.hasConfirmedSdBinding() && this.canMergeBoundTracker() && !State.detailSdTrackingId) {
          State.detailSdTrackingId = this.mySdTrackingId;
        }
        State.detailId = id;
        State.detailLocating = false;
        State.detail = h;
        if (State.detailSdTrackingId) this.refreshSdDetail();
        else this.renderPanel();
      }
    },

    pollMyIsland: function (throttled) {
      // Off-island polling is disabled because stale rows could trigger alerts.
      if (OC.Overlay.connected && !OC.Overlay.inOccult) {
        this._island = null;
        this.refreshHighlights();
        return;
      }
      var id = this.myIslandId;
      // Local 258/259 liveness does not require tracker binding. A DC refresh may clear
      // unbound cloud state but never active local chips.
      if (!id) {
        this._island = null;
        this.refreshHighlights();
        return;
      }
      var tn = Date.now();
      if (throttled && this._lastIslandFetch && tn - this._lastIslandFetch < 3000) return;
      this._lastIslandFetch = tn;
      var generation = this._locateGeneration || 0;
      var rowId = this.myIslandRowId;
      var request = rowId ? OC.Api.fetchTrackerRow(rowId) : OC.Api.fetchTracker(id);
      request.then(function (rec) {
        if (!rec || generation !== (App._locateGeneration || 0)) return;
        if ((rowId && App.myIslandRowId !== rowId) || (!rowId && App.myIslandId !== id)) return;
        App.applyIslandRecord(rec, id);
      }).catch(function () {});
    },

    // Map highlights merge local memory with cloud state strictly bound to this island.
    refreshHighlights: function () {
      // FateDirector 258 is authoritative for local FATEs and Pots. If North Horn lacks
      // CEDirector 259, supplement CEs only from the strictly bound tracker row.
      var ids = [];
      Object.keys(OC.Overlay.memActive || {}).forEach(function (k) {
        var id = Number(k); if (ids.indexOf(id) < 0) ids.push(id);
      });
      var trustLocalOnly = OC.Overlay.connected && OC.Overlay.inOccult;
      var isl = this.currentMergedIsland();
      if (isl) {
        var shared = trustLocalOnly ? isl.ce : isl.ce.concat(isl.fate).concat(isl.pot);
        shared.forEach(function (e) {
          var id = Number(e.fate_id);
          var localMeta = (OC.Overlay.memMeta || {})[id];
          // Local 259 evidence overrides shared CE state; use shared data only when absent locally.
          if (trustLocalOnly && OC.CES[id] && localMeta && localMeta.directorSeen) return;
          var active = OC.POTS[id] ? isActiveCandidate(e) : isAlive(e, isl.lastUpdate);
          if (active && id && ids.indexOf(id) < 0) ids.push(id);
        });
      }
      // Show new encounters immediately, but tolerate three missed five-second samples
      // before removal because either source can have transient gaps.
      var activeNow = {};
      ids.forEach(function (id) { activeNow[id] = true; });
      var missingSince = this._highlightMissingSince = this._highlightMissingSince || {};
      var timestamp = Date.now();
      (OC.State.highlights || []).forEach(function (id) {
        id = Number(id);
        if (activeNow[id]) {
          delete missingSince[id];
          return;
        }
        if (!missingSince[id]) missingSince[id] = timestamp;
        var meta = (OC.Overlay.memMeta || {})[id];
        var grace = meta && meta.directorSeen && meta.directorActive === false
          ? DIRECTOR_END_GRACE_MS : HIGHLIGHT_REMOVE_GRACE_MS;
        if (timestamp - missingSince[id] < grace) ids.push(id);
        else delete missingSince[id];
      });
      ids.forEach(function (id) {
        if (activeNow[id]) delete missingSince[id];
      });
      ids.sort(function (a, b) { return a - b; });
      OC.State.highlights = ids;
      OC.Map.updateHighlights(document.getElementById('mapLayer'));
      this.updateActive();
    },

    alertEncounter: function (id) {
      var isCe = !!OC.CES[id], isPot = !!OC.POTS[id];
      var def = isCe ? OC.CES[id] : isPot ? OC.POTS[id] : OC.FATES[id];
      if (!def) return;
      var kind = isCe ? 'ce' : isPot ? 'pot' : 'fate';
      var key = kind + ':' + id;
      this._alerted = this._alerted || {};
      if (this._alerted[key]) return;
      this._alerted[key] = 1;
      this.notifyEncounter(kind, id, def);
    },

    // Global encounter alerts override the narrower Pot and reward filters.
    notifyEncounter: function (kind, id, def) {
      if (OC.Settings.get('alertAllEncounters')) {
        this.fireAlert(kind, t('notify_' + kind) + ' · ' + nm(def.name), 'spawn:' + id);
        return;
      }
      if (kind === 'ce' && def.type === 'tower') {
        if (OC.Settings.get('alertTower')) this.fireAlert('ce', t('notify_ce') + ' · ' + nm(def.name), 'spawn:' + id);
        return;
      }
      if (kind === 'pot') {
        if (OC.Settings.get('alertPot')) this.fireAlert('pot', nm(def.name), 'spawn:' + id);
        return;
      }
      var colors = OC.Settings.get('alertColors') || {};
      var hit = (def.drops || []).filter(function (d) { return colors[d]; })[0];
      if (hit) this.fireAlert(kind, nm(def.name) + ' · ' + OC.localName(OC.ITEMS[hit].name, OC.Settings.get('lang')), 'spawn:' + id);
    },

    // Alert once per active lifetime; reporter-written spawn_time is too unstable to define one.
    checkSdIslandAlerts: function (h) {
      this.checkIslandAlerts(h, true);
    },

    checkIslandAlerts: function (h, silver) {
      // Use local 258 state for FATEs and Pots; a strictly bound tracker may supplement
      // North Horn CE alerts when local 259 data is unavailable.
      var ceFallbackOnly = OC.Overlay.connected && OC.Overlay.inOccult;
      var other = silver ? this._island : this.hasConfirmedSdBinding() && this._sdIsland;
      var first = silver ? !this._sdIsland : !this._island;
      var alerted = this._alerted = this._alerted || {};
      ['ce', 'fate', 'pot'].forEach(function (tp) {
        if (ceFallbackOnly && tp !== 'ce') return;
        h[tp].forEach(function (e) {
          var key = tp + ':' + e.fate_id;
          var meta = (OC.Overlay.memMeta || {})[e.fate_id];
          if (ceFallbackOnly && meta && meta.directorSeen && App.hasConfirmedSdBinding()) return;
          var active = tp === 'pot' ? isActiveCandidate(e) : isAlive(e, h.lastUpdate);
          if (!active) {
            // Hold the lock while memory remains active; cloud lag must not retrigger it.
            var sharedActive = other && (other[tp] || []).some(function (item) {
              return item.fate_id === e.fate_id && (tp === 'pot' ? isActiveCandidate(item) : isAlive(item, other.lastUpdate));
            });
            if (!sharedActive && !(OC.Overlay.memActive || {})[e.fate_id]) delete alerted[key];
            return;
          }
          if (alerted[key]) return;                            // Already alerted for this active lifetime.
          alerted[key] = 1;
          if (first) return;                                   // Baseline state is not a new encounter.
          var def = tp === 'ce' ? OC.CES[e.fate_id] : tp === 'pot' ? OC.POTS[e.fate_id] : OC.FATES[e.fate_id];
          if (!def) return;
          App.notifyEncounter(tp, e.fate_id, def);
        });
      });
    },

    // Emit each configured pre-spawn Pot reminder once.
    checkPotPreAlert: function () {
      if (!OC.Settings.get('alertPot')) return;
      var mine = this.localPotInfo();
      if (!mine || mine.alive || !mine.nextEpoch) return;
      var eta = mine.nextEpoch - Math.floor(Date.now() / 1000);
      if (eta <= 0) return;
      var seconds = normalizePotAlertSeconds(OC.Settings.get('potAlertSeconds'));
      // Group jittered reporter epochs into one spawn cycle while tracking each reminder separately.
      var slot = Math.round(mine.nextEpoch / 300);
      var state = this._potAlertedFor;
      if (!state || state.slot !== slot) state = this._potAlertedFor = { slot: slot, seconds: {} };
      var due = seconds.filter(function (second) {
        return eta <= second && !state.seconds[second];
      });
      if (!due.length) return;
      // Late loads emit only the nearest missed reminder, never a backlog burst.
      due.forEach(function (second) { state.seconds[second] = true; });
      var reminder = Math.min.apply(Math, due);
      var side = mine.side === 'north' ? t('pot_north') : mine.side === 'south' ? t('pot_south') : '';
      var message = t('pot_pre_alert') + ' · ' + formatPotAlertDuration(reminder);
      if (side) message += ' · ' + side;
      App.fireAlert('pot', message, 'potpre:' + slot + ':' + reminder);
    },

    fireAlert: function (kind, msg, dedupKey) {
      // Suppress alerts off-island to exclude unrelated instances.
      if (OC.Overlay.connected && !OC.Overlay.inOccult) return;
      var now = Date.now();
      var key = dedupKey || msg;
      // _alerted tracks the active lifetime. Share only a short cross-tab lock.
      var spawn = /^spawn:/.test(key);
      if (spawn) key += ':' + (this.myIslandRowId || 'zone-' + (OC.Overlay.territoryId || 0));
      var ttl = spawn ? 10000 : 60000;
      this._alertLast = this._alertLast || {};
      if (this._alertLast[key] && now - this._alertLast[key] < ttl) return;
      // Only the first overlay instance announces a shared alert key.
      if (!claimAlert(key, ttl, now, spawn)) { this._alertLast[key] = now; return; }
      this._alertLast[key] = now;
      OC.UI.toast(kind, msg, '');
      // Serialize simultaneous alerts to prevent overlapping TTS.
      this._alertQueue = this._alertQueue || [];
      this._alertQueue.push({ kind: kind, msg: msg });
      this._drainAlerts();
    },

    _drainAlerts: function () {
      if (this._alertPlaying || !this._alertQueue || !this._alertQueue.length) return;
      var item = this._alertQueue.shift();
      this._alertPlaying = true;
      if (!OC.UI.speak(item.msg)) OC.UI.beep(item.kind);
      setTimeout(function () {
        App._alertPlaying = false;
        App._drainAlerts();
      }, 3500);
    },

    startLoops: function () {
      setInterval(function () { App.fetchDc(); App.pollSilverDasher(); }, 5000);
      // The one-second tick updates chips, timer text, and Pot reminders without full redraws.
      setInterval(function () {
        App.updateChips();
        App.checkPotPreAlert();
        if (App.openPanel === 'settings') App.updateSettingsStatus();
        if (App.openPanel === 'dcpots' || App.openPanel === 'battle') {
          if (OC.UI.tickPanel()) App.renderPanel();
        }
      }, 1000);
    },

    sourceConnectionStates: function () {
      var paused = OC.Overlay.connected && !OC.Overlay.inOccult && this.openPanel !== 'dcpots';
      var tracker = OC.Api && OC.Api.state || {};
      var app = this;
      function status(tone, key, detail) {
        return { tone: tone, badge: t('status_' + key), detail: detail || '' };
      }
      function count(islands) {
        return (islands || []).length + ' ' + t('status_islands_count');
      }
      function trackerStatus() {
        var code = tracker.lastStatus;
        if (app._dcError || tracker.lastErrorAt > tracker.lastOkAt ||
            (tracker.lastErrorAt && tracker.lastErrorAt === tracker.lastOkAt && (!code || code >= 400))) {
          return status('err', 'error', code > 0 ? 'HTTP ' + code : '');
        }
        if (paused) return status('idle', 'paused');
        if (!app._dcLoaded || app._trackerLoaded === false) return status('idle', 'connecting');
        var detail;
        if (app.myIslandRowId && app._bindingConfirmed) {
          detail = t('status_bound_upload') + ' · #' + String(app.myIslandRowId).slice(-4);
          if (tracker.lastUploadOk === false) detail += ' · ' + t('status_upload_fail');
          if (tracker.lastUploadOk === true) detail += ' · ' + t('status_upload_ok');
        } else {
          detail = count(app._islands);
          if (OC.Overlay.connected && OC.Overlay.inOccult) detail += ' · ' + t('locating');
        }
        return status('ok', 'connected', detail);
      }
      function silverStatus() {
        if (!app.usesSilverDasher()) return status('idle', 'cn_only');
        var state = OC.SilverDasher.state;
        if (state.blocked) return status('err', 'blocked');
        if (paused) return status('idle', 'paused');
        var delay = state.nextAllowedAt - Date.now();
        if (delay > 0) {
          var retry = Math.max(1, Math.ceil(delay / 1000)) + 's ' + t('status_retry_in');
          // A concurrent successful GET can finish during another endpoint's backoff.
          var code = state.lastStatus === 200 ? state.retryStatus : state.lastStatus;
          if (code === 429) return status('warn', 'rate_limited', '429 · ' + retry);
          return status('err', 'error', (code > 0 ? 'HTTP ' + code + ' · ' : '') + retry);
        }
        if (app._sdLastSnapMode === 'unavailable' || app._sdLastSnapMode === 'shadow') {
          return status('warn', app._sdLastSnapMode);
        }
        if (!app._sdLoaded) return status('idle', 'connecting');
        var islands = app._sdSnapshotIslands, loc = app._sdLogLocation;
        var detail = count(islands);
        if (app.hasConfirmedSdBinding()) {
          detail = t('sd_island_prefix') + app.mySdNumber + ' · ' + t('status_bound_' + app.mySdBindMode) +
            (islands.length ? ' · ' + detail : '');
        } else if (loc && loc.territory === app.activeTerritory() && loc.island === 0) {
          detail = t('sd_identifying') + ' · ' + detail;
        } else if (OC.Overlay.inOccult) detail += ' · ' + t('locating');
        return status('ok', 'connected', detail);
      }
      return { tracker: trackerStatus(), silverDasher: silverStatus() };
    },

    renderSourceStatusHtml: function () {
      var states = this.sourceConnectionStates();
      function row(name, role, domain, state) {
        return '<div class="source-status-row"><div class="source-status-head">' +
          '<span class="source-status-name" title="' + domain + '">' + esc(t(name)) + '</span>' +
          '<span class="source-status-role">' + esc(t(role)) + '</span>' +
          '<span class="source-status-badge ' + state.tone + '"><span class="dot ' +
          (state.tone === 'err' ? 'off' : state.tone) + '"></span>' + esc(state.badge) + '</span></div>' +
          (state.detail ? '<div class="source-status-detail">' + esc(state.detail) + '</div>' : '') + '</div>';
      }
      return row('source_tracker_name', 'source_tracker_role', 'infi.ovh', states.tracker) +
        row('sd_source_name', 'source_sd_role', 'nest.garlandtools.cn', states.silverDasher);
    },

    updateSettingsStatus: function () {
      if (this.openPanel !== 'settings') return;
      var pop = document.getElementById('popover');
      var host = pop && pop.querySelector('[data-source-status]');
      if (!host) return;
      var html = this.renderSourceStatusHtml();
      if (host._ocHtml !== html) host.innerHTML = host._ocHtml = html;
    },

    renderSettings: function (pop) {
      var g = OC.Settings.get.bind(OC.Settings);
      var colors = g('alertColors') || {};
      var activeSection = ['general', 'treasure', 'alerts'].indexOf(this.settingsSection) >= 0
        ? this.settingsSection
        : 'general';
      this.settingsSection = activeSection;
      var swatch = {
        47744: '#4aa3ff', 47745: '#2ec4b6', 47746: '#3ddb63',
        47747: '#ff8a3c', 47748: '#b061ff', 47749: '#ffce4d',
        50974: '#5cb9ff', 50975: '#d58cff', 50976: '#ff83b6'
      };
      var territory = Number(OC.Overlay.territoryId) || Number(OC.MAP && OC.MAP.territory) || 1252;
      var rewardIds = territory === 1346
        ? [50974, 50975, 50976]
        : [47744, 47745, 47746, 47747, 47748, 47749];
      var h = '<div class="panel-head">' + t('panel_settings') + '<button class="pclose" data-close>' + t('close') + '</button></div>';
      h += '<div class="panel-body settings">';
      h += '<div class="settings-nav" role="tablist" aria-label="' + esc(t('panel_settings')) + '">';
      h += settingsNavButton('general', t('settings_tab_general'), activeSection);
      h += settingsNavButton('treasure', t('settings_tab_treasure'), activeSection);
      h += settingsNavButton('alerts', t('settings_tab_alerts'), activeSection);
      h += '</div>';

      h += settingsPageStart('general', activeSection);
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_locale_title') + '</div>';
      var languageMode = OC.Settings.getRaw ? OC.Settings.getRaw('lang') : g('lang');
      h += choiceRow(t('set_lang'), t('set_lang_help'), '<div class="choice-grid lang-choice" role="group" aria-label="' + esc(t('set_lang')) + '">' + languageButtons(languageMode) + '</div>');
      h += choiceRow(t('set_data_region'), t('set_data_region_help'), '<div class="choice-grid region-choice" role="group" aria-label="' + esc(t('set_data_region')) + '">' + dataRegionButtons(g('dataRegion')) + '</div>');
      h += '</div>';
      var sourceHtml = this.renderSourceStatusHtml();
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_sources_title') + '</div>' +
        '<div class="source-status-list" data-source-status role="status" aria-live="polite">' + sourceHtml + '</div>' +
        '<div class="source-status-note">' + esc(t('settings_sd_log_tip')) + '</div></div>';
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_display_title') + '</div>';
      h += rowChk('s-chips', t('set_show_chips'), g('showActiveChips'), t('set_show_chips_help'));
      h += sliderRow('s-op', 's-op-value', t('set_opacity'), g('opacity'), 0.3, 1, 0.05, Math.round(g('opacity') * 100) + '%');
      h += sliderRow('s-scale', 's-scale-value', t('set_scale'), g('uiScale') || 1, 0.8, 2, 0.1, Math.round((g('uiScale') || 1) * 100) + '%');
      h += '</div></section>';

      h += settingsPageStart('treasure', activeSection);
      h += '<div class="settings-card"><div class="settings-card-title">' + t('treasure_title') + '</div>';
      h += rowChk('s-treasure', t('set_treasure_guide'), g('treasureGuide'), t('set_treasure_guide_help'));
      h += '</div>';
      h += '<div class="settings-card"><div class="settings-card-title">' + t('radar_title') + '</div>';
      var radarEnabled = !!(g('radarCoffers') || g('radarCarrots'));
      h += rowChk('s-radar-coffers', t('set_radar_coffers'), g('radarCoffers'), t('set_radar_coffers_help'));
      h += rowChk('s-radar-carrots', t('set_radar_carrots'), g('radarCarrots'), t('set_radar_carrots_help'));
      h += '<div class="settings-dependent' + (radarEnabled ? '' : ' is-disabled') + '" data-radar-dependent>';
      h += rowChk('s-radar-pinned', t('set_radar_pinned'), g('radarPinned'), t('set_radar_pinned_help'), !radarEnabled);
      h += rowChk('s-radar-voice', t('set_radar_voice'), g('radarVoice'), t('set_radar_voice_help'), !radarEnabled);
      h += '</div></div></section>';

      h += settingsPageStart('alerts', activeSection);
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_alert_rules') + '</div>';
      h += rowChk('a-all', t('alert_all'), g('alertAllEncounters'));
      h += rowChk('a-tower', t('alert_tower'), g('alertTower'));
      h += rowChk('a-pot', t('alert_pot_opt'), g('alertPot'));
      h += '<div class="settings-dependent' + (g('alertPot') ? '' : ' is-disabled') + '" data-pot-alert-dependent>';
      h += textSettingRow('a-pot-times', t('alert_pot_times'), t('alert_pot_times_help'), formatPotAlertInput(g('potAlertSeconds')), !g('alertPot'));
      h += '</div>';
      h += '</div>';
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_drop_alerts') + '</div>';
      h += '<div class="settings-card-help">' + t(territory === 1346 ? 'alert_dispeller' : 'alert_demiatma') + '</div><div class="color-grid">';
      rewardIds.forEach(function (id) {
        var it = OC.ITEMS[id], on = !!colors[id];
        h += '<label class="color-chk' + (on ? ' on' : '') + '" data-cid="' + id + '" style="--sc:' + swatch[id] + '">' +
          '<input type="checkbox" data-color="' + id + '"' + (on ? ' checked' : '') + '>' +
          '<span class="sw"></span>' + esc(OC.localName(it.name, g('lang'))) + '</label>';
      });
      h += '</div></div>';
      h += '<div class="settings-card"><div class="settings-card-title">' + t('settings_alert_output') + '</div>';
      h += rowChk('a-tts', t('alert_tts'), g('useTts'), t('alert_tts_help'));
      h += '<button type="button" class="hud-action" id="test-alert">' + t('test_alert') + '</button>';
      h += '</div></section>';

      h += '<div class="repo-link"><a id="s-repo" href="#">github.com/zhui-zi/OccultOverlay</a></div>';
      h += '</div>';
      pop.innerHTML = h;
      var sourceHost = pop.querySelector('[data-source-status]');
      if (sourceHost) sourceHost._ocHtml = sourceHtml;

      var testAlert = pop.querySelector('#test-alert');
      if (testAlert) testAlert.addEventListener('click', function () {
        var msg = t('test_alert');
        OC.UI.toast('ce', msg, '');
        if (!OC.UI.speak(msg)) OC.UI.beep('ce');
      });
      var op = pop.querySelector('#s-op');
      op.addEventListener('input', function () {
        OC.Settings.set('opacity', Number(op.value));
        document.documentElement.style.setProperty('--app-opacity', op.value);
        var output = pop.querySelector('#s-op-value');
        if (output) output.textContent = Math.round(Number(op.value) * 100) + '%';
      });
      var sc = pop.querySelector('#s-scale');
      sc.addEventListener('input', function () {
        OC.Settings.set('uiScale', Number(sc.value));
        App.applyUiScale();
        App.updateRadar();
        var output = pop.querySelector('#s-scale-value');
        if (output) output.textContent = Math.round(Number(sc.value) * 100) + '%';
      });
      pop.querySelectorAll('button[data-settings-section]').forEach(function (button) {
        button.addEventListener('click', function () {
          selectSettingsSection(pop, button.getAttribute('data-settings-section'));
        });
      });
      pop.querySelectorAll('button[data-lang]').forEach(function (button) {
        button.addEventListener('click', function () { App.changeLanguage(button.getAttribute('data-lang')); });
      });
      pop.querySelectorAll('button[data-data-region]').forEach(function (button) {
        button.addEventListener('click', function () { App.changeDataRegion(button.getAttribute('data-data-region')); });
      });
      bindChk(pop, 'a-pot', 'alertPot', function (enabled) { syncPotAlertSettings(pop, enabled); });
      var potTimes = pop.querySelector('#a-pot-times');
      if (potTimes) {
        var savePotTimes = function () {
          var value = normalizePotAlertSeconds(potTimes.value);
          OC.Settings.set('potAlertSeconds', value);
          potTimes.value = formatPotAlertInput(value);
        };
        potTimes.addEventListener('change', savePotTimes);
        potTimes.addEventListener('blur', savePotTimes);
      }
      syncPotAlertSettings(pop, !!g('alertPot'));
      bindChk(pop, 'a-all', 'alertAllEncounters');
      bindChk(pop, 'a-tower', 'alertTower', function () { App.updateActive(); });
      bindChk(pop, 'a-tts', 'useTts');
      var chipsChk = pop.querySelector('#s-chips');
      if (chipsChk) chipsChk.addEventListener('change', function () {
        OC.Settings.set('showActiveChips', chipsChk.checked);
        App.updateActive();
      });
      bindChk(pop, 's-treasure', 'treasureGuide', function (enabled) {
        if (OC.Treasure && OC.Treasure.setEnabled) OC.Treasure.setEnabled(enabled);
        App.updateTreasureGuide();
      });
      function refreshRadarSettings() {
        var enabled = !!(g('radarCoffers') || g('radarCarrots'));
        if (OC.Radar && OC.Radar.setEnabled) OC.Radar.setEnabled(enabled);
        App.updateRadar();
        syncRadarSettings(pop, enabled);
      }
      bindChk(pop, 's-radar-coffers', 'radarCoffers', refreshRadarSettings);
      bindChk(pop, 's-radar-carrots', 'radarCarrots', refreshRadarSettings);
      bindChk(pop, 's-radar-pinned', 'radarPinned', function () { App.updateRadar(); });
      bindChk(pop, 's-radar-voice', 'radarVoice');
      syncRadarSettings(pop, radarEnabled);
      var repo = pop.querySelector('#s-repo');
      if (repo) repo.addEventListener('click', function (e) {
        e.preventDefault();
        var url = 'https://github.com/zhui-zi/OccultOverlay';
        if (!OC.Overlay.openUrl(url)) window.open(url, '_blank');
      });
      pop.querySelectorAll('input[data-color]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          var c = OC.Settings.get('alertColors') || {};
          c[cb.getAttribute('data-color')] = cb.checked;
          OC.Settings.set('alertColors', c);
          cb.closest('.color-chk').classList.toggle('on', cb.checked);
          if (cb.checked) OC.UI.speak(OC.localName(OC.ITEMS[cb.getAttribute('data-color')].name, g('lang')));
        });
      });
    }
  };

  // Origin-shared localStorage keys suppress duplicate alerts across overlays and tabs.
  var ALERT_LS = 'occultOverlay.alerts';
  function releaseSpawnClaims(claims) {
    if (!claims) return;
    try {
      var map = JSON.parse(localStorage.getItem(ALERT_LS) || '{}');
      var changed = false;
      Object.keys(claims).forEach(function (key) {
        // A newer claim may belong to another tab.
        if (map[key] !== claims[key]) return;
        delete map[key];
        changed = true;
      });
      if (changed) localStorage.setItem(ALERT_LS, JSON.stringify(map));
    } catch (e) { /* Storage may be disabled. */ }
  }

  function claimAlert(key, ttl, now, spawn) {
    try {
      var map = JSON.parse(localStorage.getItem(ALERT_LS) || '{}');
      if (map[key] && now - map[key] < ttl) return false; // Already announced by another instance.
      map[key] = now;
      // Prune expired keys to bound storage growth.
      Object.keys(map).forEach(function (k) { if (now - map[k] > 1800000) delete map[k]; });
      localStorage.setItem(ALERT_LS, JSON.stringify(map));
      if (spawn) {
        App._claimedAlerts = App._claimedAlerts || {};
        App._claimedAlerts[key] = now;
      }
      return true;
    } catch (e) { return true; } // Storage failure must not suppress alerts.
  }

  function pj(s) { try { return JSON.parse(s || '[]'); } catch (e) { return []; } }
  function normalizePotAlertSeconds(value) {
    var isSeconds = Array.isArray(value);
    var values = isSeconds ? value : String(value == null ? '' : value).split(/[,;，；、]+/);
    var seen = {};
    var seconds = [];
    values.forEach(function (item) {
      var number;
      if (isSeconds) {
        number = Number(item);
      } else {
        var token = String(item).trim();
        var match = token.match(/^(\d+)\s*(s|sec|secs|second|seconds|秒)$/i);
        if (match) number = Number(match[1]);
        if (!match) {
          match = token.match(/^(\d+)\s*(m|min|mins|minute|minutes|分|分钟)$/i);
          if (match) number = Number(match[1]) * 60;
        }
        if (!match && /^\d+$/.test(token)) number = Number(token) * 60;
      }
      if (number !== Math.floor(number) || number < 1 || number > 600 || seen[number]) return;
      seen[number] = true;
      seconds.push(number);
    });
    return (seconds.length ? seconds : [180]).sort(function (a, b) { return b - a; });
  }
  function formatPotAlertInput(value) {
    return normalizePotAlertSeconds(value).map(function (seconds) {
      return seconds % 60 === 0 ? (seconds / 60) + 'm' : seconds + 's';
    }).join(', ');
  }
  function formatPotAlertDuration(seconds) {
    return seconds % 60 === 0
      ? (seconds / 60) + ' ' + t('minute_short')
      : seconds + ' ' + t('second_short');
  }
  function isActiveCandidate(e) {
    return !!(e && (Number(e.state) > 0 ||
      (e.spawn_time > 0 && (e.death_time <= 0 || e.death_time < e.spawn_time))));
  }
  function isAlive(e, recordLastUpdate) {
    return OC.historyAlive(e, recordLastUpdate, now());
  }

  function rewardSuffix(drops) { return OC.UI.rewardSuffix(drops); }
  function choiceRow(l, help, c) {
    return '<div class="settings-choice"><div class="setting-name">' + l + '</div>' +
      '<div class="setting-help">' + help + '</div>' + c + '</div>';
  }
  function settingsNavButton(section, label, active) {
    var selected = section === active;
    return '<button type="button" class="settings-nav-btn' + (selected ? ' on' : '') + '" data-settings-section="' + section + '" role="tab" aria-selected="' + selected + '" aria-controls="settings-page-' + section + '">' + label + '</button>';
  }
  function settingsPageStart(section, active) {
    return '<section id="settings-page-' + section + '" class="settings-page" data-settings-page="' + section + '" role="tabpanel"' + (section === active ? '' : ' hidden') + '>';
  }
  function selectSettingsSection(pop, section) {
    if (['general', 'treasure', 'alerts'].indexOf(section) < 0) return;
    App.settingsSection = section;
    pop.querySelectorAll('button[data-settings-section]').forEach(function (button) {
      var active = button.getAttribute('data-settings-section') === section;
      button.classList.toggle('on', active);
      button.setAttribute('aria-selected', active);
    });
    pop.querySelectorAll('[data-settings-page]').forEach(function (page) {
      page.hidden = page.getAttribute('data-settings-page') !== section;
    });
  }
  function syncRadarSettings(pop, enabled) {
    var group = pop.querySelector('[data-radar-dependent]');
    if (group) group.classList.toggle('is-disabled', !enabled);
    ['#s-radar-pinned', '#s-radar-voice'].forEach(function (selector) {
      var input = pop.querySelector(selector);
      if (input) input.disabled = !enabled;
    });
  }
  function syncPotAlertSettings(pop, enabled) {
    var group = pop.querySelector('[data-pot-alert-dependent]');
    if (group) group.classList.toggle('is-disabled', !enabled);
    var input = pop.querySelector('#a-pot-times');
    if (input) input.disabled = !enabled;
  }
  function sliderRow(id, outputId, label, value, min, max, step, displayValue) {
    return '<label class="slider-setting" for="' + id + '"><span class="slider-label"><span class="setting-name">' + label + '</span><output id="' + outputId + '">' + displayValue + '</output></span>' +
      '<input id="' + id + '" type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '"></label>';
  }
  function textSettingRow(id, label, help, value, disabled) {
    return '<label class="text-setting" for="' + id + '"><span class="setting-name">' + label + '</span>' +
      '<span class="setting-help">' + help + '</span><input id="' + id + '" type="text" inputmode="text" value="' + esc(value) + '"' + (disabled ? ' disabled' : '') + '></label>';
  }
  function choiceButtons(items, selected, attribute) {
    return items.map(function (item) {
      var active = selected === item[0];
      return '<button type="button" class="choice-btn' + (active ? ' on' : '') + '" data-' + attribute + '="' + item[0] + '" aria-pressed="' + active + '">' + esc(item[1]) + '</button>';
    }).join('');
  }
  function languageButtons(selected) {
    return choiceButtons([
      ['auto', t('lang_auto')],
      ['zh', '简体中文'],
      ['en', 'English'],
      ['ja', '日本語']
    ], selected, 'lang');
  }
  function dataRegionButtons(selected) {
    return choiceButtons([
      ['cn', t('data_region_cn')],
      ['global', t('data_region_global')]
    ], selected, 'data-region');
  }
  function rowChk(id, l, on, help, disabled) {
    return '<label class="setting-toggle">' +
      '<span class="setting-copy"><span class="setting-name">' + l + '</span>' + (help ? '<span class="setting-help">' + help + '</span>' : '') + '</span>' +
      '<input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '><span class="switch-track" aria-hidden="true"></span></label>';
  }
  function bindChk(pop, id, key, onChange) {
    var el = pop.querySelector('#' + id);
    if (el) el.addEventListener('change', function () {
      OC.Settings.set(key, el.checked);
      if (onChange) onChange(el.checked);
    });
  }
  function esc(s) { return OC.UI.esc(s); }

  function railHtml() {
    var L = OC.MAP_LAYERS, layers = OC.Settings.get('mapLayers');
    var h = '';
    var treasureTools = '';
    L.forEach(function (l) {
      if (!OC.MAP.points[l.src] || !OC.MAP.points[l.src].length) return;
      var label = OC.i18n.t('layer_' + l.key);
      var marker = l.key === 'reroll' ? ' data-layer-label="' + esc(OC.i18n.t('layer_short_reroll')) + '"' : '';
      var button = '<button class="rbtn' + (layers[l.key] ? ' on' : '') + '" data-layer="' + l.key + '"' + marker + ' title="' + esc(label) + '" aria-label="' + esc(label) + '" style="--rc:' + l.color + '">' +
        '<img class="rbtn-icon" src="' + esc(l.icon) + '" alt="" aria-hidden="true"></button>';
      if (l.key === 'survey') treasureTools += button;
      else h += button;
    });
    h += '<div class="rail-div"></div>';
    var routeActive = !!(OC.Route && OC.Route.isActive && OC.Route.isActive());
    treasureTools += '<button class="rbtn panel route' + (routeActive ? ' on' : '') + '" data-route-toggle title="' + esc(OC.i18n.t('panel_route')) + '" aria-label="' + esc(OC.i18n.t('panel_route')) + '" aria-pressed="' + (routeActive ? 'true' : 'false') + '" style="--rc:#70e7d2">' +
      '<img class="rbtn-icon" src="assets/map-icons/treasure-patrol.png" alt="" aria-hidden="true"></button>';
    if (App.showsCnDcOverview()) treasureTools += '<button class="rbtn panel dc" data-panel="dcpots" title="' + esc(OC.i18n.t('panel_dcpots')) + '" aria-label="' + esc(OC.i18n.t('panel_dcpots')) + '">' +
      '<img class="rbtn-icon" src="assets/map-icons/pot-overview.png" alt="" aria-hidden="true"></button>';
    h += treasureTools;
    h += '<div class="rail-div"></div>';
    h += '<button class="rbtn panel" data-panel="settings" title="' + OC.i18n.t('panel_settings') + '">⚙</button>';
    return h;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { App.init(); });
  else App.init();
})(typeof window !== 'undefined' ? window : this);
