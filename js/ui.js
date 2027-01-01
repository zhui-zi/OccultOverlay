(function (global) {
  'use strict';
  var OC = global.OC = global.OC || {};
  var t = function (k) { return OC.i18n.t(k); };
  function nm(o) { return OC.localName(o, OC.Settings.get('lang')); }
  function now() { return Math.floor(Date.now() / 1000); }

  var UI = OC.UI = {};

  UI.fmtDur = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
  };
  UI.fmtClock = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + p(m) + ':' + p(s) : m + ':' + p(s);
  };
  function ago(sec) {
    if (!isFinite(sec)) return '';
    sec = Math.max(0, Math.round(sec));
    return sec < 60 ? sec + 's' : Math.floor(sec / 60) + 'm';
  }

  UI.dropIcons = function (ids) {
    if (!ids || !ids.length) return '';
    var h = '<span class="drops">';
    ids.forEach(function (id) {
      var it = OC.ITEMS[id]; if (!it) return;
      var cat = OC.DROP_CAT[it.cat] || {};
      h += '<img class="drop-ic" src="' + OC.iconUrl(it.img) + '" title="' + esc(nm(it.name)) + '" onerror="this.classList.add(\'noimg\')" style="--c:' + (cat.color || '#888') + '">';
    });
    return h + '</span>';
  };
  // Compact reward suffixes cover South Horn Demiatma and North Horn Dispellers.
  var REWARD_BADGES = {
    47744: ['青', '#4aa3ff'], 47745: ['碧', '#2ec4b6'], 47746: ['绿', '#3ddb63'],
    47747: ['橙', '#ff8a3c'], 47748: ['紫', '#b061ff'], 47749: ['黄', '#ffce4d'],
    50974: ['α', '#79c8ff'], 50975: ['β', '#bb9cff'], 50976: ['γ', '#ffb86b']
  };
  UI.rewardSuffix = function (drops) {
    var out = '';
    (drops || []).forEach(function (id) {
      var badge = REWARD_BADGES[id];
      if (!badge) return;
      var lang = OC.Settings.get('lang');
      var label = badge[0];
      if (lang === 'en') label = ['Az', 'Ve', 'Ma', 'Re', 'CM', 'Or'][id - 47744] || label;
      if (lang === 'ja' && label === '绿') label = '緑';
      out += '<span class="dm-c" style="color:' + badge[1] + '">' +
        (lang === 'zh' ? '（' + label + '）' : '(' + label + ')') + '</span>';
    });
    return out;
  };
  // Show suffixes only for rewards enabled in alert settings.
  UI.rewardSuffixIfWanted = function (drops) {
    var want = OC.Settings.get('alertColors') || {};
    return UI.rewardSuffix((drops || []).filter(function (id) { return want[id]; }));
  };
  UI.demiatmaSuffix = UI.rewardSuffix;
  UI.demiatmaSuffixIfWanted = UI.rewardSuffixIfWanted;

  UI.dropTags = function (ids) {
    var cats = {};
    (ids || []).forEach(function (id) { var it = OC.ITEMS[id]; if (it) cats[it.cat] = true; });
    return ['demiatma', 'dispeller', 'notes', 'soulshard', 'accessory', 'misc'].filter(function (c) { return cats[c]; })
      .map(function (c) { return '<span class="cat-tag" style="--c:' + OC.DROP_CAT[c].color + '">' + t(c) + '</span>'; }).join('');
  };

  UI.weaknessIcons = function (weaknesses) {
    if (!weaknesses || !weaknesses.length) return '';
    var names = weaknesses.map(function (key) {
      return OC.WEAKNESS[key] ? nm(OC.WEAKNESS[key].name) : key;
    });
    var h = '<span class="weaknesses" title="' + esc(t('weakness') + ': ' + names.join(' / ')) + '">';
    weaknesses.forEach(function (key) {
      var weakness = OC.WEAKNESS[key];
      if (!weakness) return;
      h += '<img class="weakness-ic" src="' + OC.iconUrl(weakness.img) + '" alt="' + esc(nm(weakness.name)) + '" onerror="this.classList.add(\'noimg\')">';
    });
    return h + '</span>';
  };

  // Magic Pot overview for the merged CN region.
  UI.renderDcPots = function (host, list, loading) {
    var current = now();
    var visible = (list || []).filter(function (item) {
      if (item.alive) {
        return !item.anchorEpoch || current < item.anchorEpoch + OC.Pots.respawnSec;
      }
      return item.nextEpoch > current;
    });
    var h = '<div class="panel-head">' + t('dc_pots_title') + '<button class="pclose" data-close>' + t('close') + '</button></div>';
    h += '<div class="panel-body">';
    if (loading && !visible.length) h += '<div class="dc-empty">' + t('loading') + '</div>';
    else if (!visible.length) h += '<div class="dc-empty">' + t('no_active_island') + '</div>';
    else {
      h += '<div class="dc-list">';
      visible.forEach(function (it) {
        var dc = OC.isCnDatacenter && OC.isCnDatacenter(it.dc)
          ? t('data_region_cn')
          : (OC.DATACENTERS[it.dc] || { name: it.dc }).name;
        var sd = it.side ? '<span class="dc-side side-' + it.side + '">' + (it.side === 'north' ? t('pot_north') : t('pot_south')) + '</span>' : '';
        var status = (it.alive ? '<span class="dc-alive">' + t('alive') + '</span>' : '<span class="dc-eta" data-tk="eta" data-tv="' + it.nextEpoch + '">' + UI.fmtDur(Math.max(0, it.etaSec)) + '</span>') + sd;
        var here = it.rowId && OC.App && Number(it.rowId) === Number(OC.App.myIslandRowId);
        var hint = it.sources > 1 ? '×' + it.sources : '#' + String(it.rowId || it.id).slice(-4);
        var attrs = '', title = '';
        if (it.sdNumber > 0) {
          here = here || (OC.App && it.sdTrackingId && it.sdTrackingId === OC.App.mySdTrackingId);
          hint = t('sd_island_prefix') + it.sdNumber;
          attrs = ' data-sd-tracking="' + esc(it.sdTrackingId) + '" data-sd-number="' + Number(it.sdNumber) + '"';
          title = ' title="' + esc(t('sd_source_name') + ' · ' + (it.sdActiveClients || 0) + ' ' +
            t('sd_clients') + (it.source === 'both' ? ' + infi.ovh' : '')) + '"';
        }
        h += '<div class="dc-row' + (here ? ' here' : '') + (it.alive ? ' alive' : '') + '" data-tid="' + esc(it.id) + '" data-row-id="' + esc(it.rowId || '') + '"' + attrs + '>';
        h += '<span class="dc-name">' + esc(dc) + '</span>' + '<small' + title + '>' + esc(hint) + '</small>' +
          (here ? '<span class="dc-here">' + t('island_here') + '</span>' : '') + status +
          '<span class="dc-ago">' + ago(it.ago) + '</span>';
        h += '</div>';
      });
      h += '</div>';
    }
    h += '</div>';
    host.innerHTML = h;
    host.querySelectorAll('.dc-row').forEach(function (r) {
      r.addEventListener('click', function () {
        var rowId = Number(r.getAttribute('data-row-id')) || 0;
        var tracking = r.getAttribute('data-sd-tracking'), id = r.getAttribute('data-tid');
        if (tracking && OC.App.showSdIsland) {
          OC.App.showSdIsland(tracking, Number(r.getAttribute('data-sd-number')), rowId || undefined, id || undefined);
        } else OC.App.showIsland(id, rowId || undefined);
      });
    });
  };

  function sdButton(tracking, number, label, cls) {
    return '<button type="button" class="' + cls + '" data-sd-select-tracking="' + esc(tracking) +
      '" data-sd-select-number="' + Number(number) + '">' + esc(label) + '</button>';
  }

  function sdPicker() {
    if (!OC.App || !OC.App.sdLocatingOptions) return '';
    var options = OC.App.sdLocatingOptions();
    var html = options.identifying ? '<div class="sd-hint">' + esc(t('sd_identifying')) + '</div>' : '';
    if (!options.islands.length) return html;
    html += '<div class="sd-picker"><div class="sd-picker-title">' + esc(t('sd_manual_pick')) +
      '</div><div class="sd-picker-list">';
    options.islands.forEach(function (item) {
      html += sdButton(item.trackingId, item.number, t('sd_island_prefix') + item.number + ' · ' +
        item.activeClients + ' ' + t('sd_clients'), 'sd-island-btn');
    });
    return html + '</div></div>';
  }

  function sdClock(n) { return OC.SilverDasher ? OC.SilverDasher.nowSec() : n; }

  // Island details: CE, FATE, and Magic Pot.
  UI.renderBattlePanel = function (host, hist, id, locating) {
    var n = now();
    UI.nextCooldown = Infinity;
    if (hist && hist.sdNumber > 0) id = t('sd_island_prefix') + hist.sdNumber;
    var h = '<div class="panel-head">' + t('panel_battle') + (id ? ' · ' + esc(id) : '') +
      '<button class="pclose" data-close>' + t('close') + '</button></div>';
    h += '<div class="panel-body">';
    if (!hist && !locating && OC.State && OC.State.detailError) {
      h += '<div class="dc-empty">' + t('island_unavailable') +
        ' <button class="hud-action" data-retry>' + t('retry') + '</button></div>';
    } else if (!hist) {
      h += '<div class="dc-empty">' + t(locating ? 'locating' : 'loading') + '</div>';
      if (locating) h += sdPicker();
    } else {
      if (hist.sdTrackingId && OC.App) {
        var bound = OC.App.mySdTrackingId === hist.sdTrackingId;
        if (!bound || OC.App.mySdBindMode === 'manual') {
          h += '<div class="sd-bind-bar">' + (bound
            ? esc(t('sd_manual_here')) + ' <button type="button" class="hud-action sd-bind-btn" data-sd-unbind>' +
              esc(t('sd_unbind')) + '</button>'
            : sdButton(hist.sdTrackingId, hist.sdNumber, t('sd_bind_here'), 'hud-action sd-bind-btn')) + '</div>';
        }
      }
      var territory = Number(hist.territory) ||
        Number(OC.Overlay && OC.Overlay.territoryId) ||
        Number(OC.MAP && OC.MAP.territory) || 0;
      var filter = OC.State && OC.State.battleFilter || 'all';
      var counts = { all: 0, active: 0, ready: 0 };
      var sections = ['ce', 'fate', 'pot'].map(function (type) {
        var pot = type === 'pot' && OC.Pots.status(hist.pot, hist.source === 'silverdasher' ? sdClock(n) : n);
        return section(t(type), hist[type], type, n, pot, territory, hist, filter, counts);
      });
      h += '<div class="battle-filters">';
      Object.keys(counts).forEach(function (key) {
        h += '<button data-battle-filter="' + key + '" aria-pressed="' + (filter === key) + '">' +
          esc(t('battle_' + key)) + ' <b>' + counts[key] + '</b></button>';
      });
      h += '</div>' + sections.join('');
    }
    h += '</div>';
    host.innerHTML = h;
    bindMonsterImages(host);
  };

  UI.renderTreasureGuide = function (host, view) {
    if (!host) return;
    if (!view || !view.active || view.dismissed) {
      host.classList.add('hidden');
      host.innerHTML = host._ocHtml = '';
      return;
    }

    var stage = view.mode === 'reroll' ? t('treasure_reroll') : t('treasure_initial');
    var closeLabel = esc(t('close'));
    var h = '<div class="tg-head"><span>' + esc(t('treasure_title')) + '</span><span class="tg-head-actions">' +
      '<span class="tg-stage">' + esc(stage) + '</span>' +
      '<button type="button" class="tg-close" data-treasure-close title="' + closeLabel + '" aria-label="' + closeLabel + '">×</button></span></div>';
    if (view.status === 'waiting-position') {
      h += '<div class="tg-wait">' + esc(t('treasure_wait_position')) + '</div>';
    } else if (view.status === 'mismatch') {
      h += '<div class="tg-mismatch">' + esc(t('treasure_mismatch')) + '</div>';
    } else if (!view.target) {
      h += '<div class="tg-wait">' + esc(t('treasure_wait_direction')) + '</div>';
    } else {
      var bearing = Number(view.target.bearing);
      var hasBearing = view.target.bearing != null && isFinite(bearing);
      var arrowStyle = hasBearing ? ' style="transform:rotate(' + bearing.toFixed(1) + 'deg)"' : '';
      var distance = Number(view.target.distance);
      var distanceText = isFinite(distance) ? distance.toFixed(1) : '?';
      h += '<div class="tg-route"><span class="tg-arrow" aria-hidden="true"' + arrowStyle + '>' + (hasBearing ? '↑' : '●') + '</span>' +
        '<div class="tg-destination"><strong>' + esc(t('direction_' + view.target.directionKey)) + '</strong>' +
        '<span>' + distanceText + ' m</span></div></div>';
    }
    h += '<div class="tg-meta">' + esc(t('treasure_candidates')) + ' ' + view.candidateCount +
      ' · ' + esc(t('treasure_safe')) + ' ' + view.safeCount;
    if (view.lastDirection) h += ' · ' + esc(t('treasure_reported')) + ' ' + esc(view.lastDirectionKey ? t('direction_' + view.lastDirectionKey) : view.lastDirection);
    h += '</div>';
    if (view.target && view.target.dangerous) h += '<div class="tg-danger">⚠ ' + esc(t('treasure_danger')) + '</div>';
    if (host._ocHtml !== h) host.innerHTML = host._ocHtml = h;
    host.classList.remove('hidden');
    host.classList.toggle('danger', !!(view.target && view.target.dangerous));
  };

  UI.renderRouteGuide = function (host, view) {
    if (!host) return;
    if (!view || !view.active) {
      host.classList.add('hidden');
      host.innerHTML = host._ocHtml = '';
      return;
    }

    var closeLabel = esc(t('close'));
    var stage = view.supported && view.total
      ? Number(view.complete ? view.total : view.progress) + ' / ' + Number(view.total)
      : '';
    var h = '<div class="tg-head"><span>' + esc(t('route_title')) + '</span><span class="tg-head-actions">' +
      '<span class="tg-stage">' + stage + '</span>' +
      '<button type="button" class="tg-close" data-route-close title="' + closeLabel + '" aria-label="' + closeLabel + '">×</button></span></div>';
    if (!view || !view.supported) {
      h += '<div class="route-empty">' + esc(t('route_unsupported')) + '</div>';
    } else if (view.complete) {
      h += '<div class="route-complete"><strong>✓ ' + esc(t('route_complete')) + '</strong>' +
        '<span>' + esc(t('route_complete_help')) + '</span></div>';
    } else if (view.transition) {
      var transition = view.transition;
      var nextFloorKey = transition.nextLayerKey === 'subterrane' ? 'route_layer_subterrane' : 'route_layer_surface';
      h += '<div class="route-transition"><div class="route-transition-step"><b>1</b><span><strong>' +
        esc(t('route_transition_return')) + '</strong></span></div>';
      if (transition.aetheryteKey) {
        h += '<div class="route-transition-step"><b>2</b><span><strong>' + esc(t('route_transition_teleport')) +
          '</strong><small>' + esc(t('route_aetheryte_' + transition.aetheryteKey)) + '</small></span></div>';
      }
      h += '</div><div class="tg-meta">' + esc(t('route_next_point')) + ' ' + Number(transition.nextRouteNumber) +
        ' · ' + esc(t(nextFloorKey)) + '</div>' +
        '<div class="route-transition-hint">' + esc(t('route_transition_help')) + '</div>';
    } else if (!view.target || view.status === 'waiting-position') {
      h += '<div class="route-empty">' + esc(t('route_wait_position')) + '</div>';
    } else {
      var bearing = Number(view.target.bearing);
      var hasBearing = view.target.bearing != null && isFinite(bearing);
      var arrowStyle = hasBearing ? ' style="transform:rotate(' + bearing.toFixed(1) + 'deg)"' : '';
      var distance = Number(view.target.distance);
      var distanceText = isFinite(distance) ? distance.toFixed(1) : '?';
      var routeNumber = Number(view.target.displayNumber) || Number(view.target.routeNumber) || Number(view.progress) || 1;
      var floorKey = view.target.layerKey === 'subterrane' ? 'route_layer_subterrane' : 'route_layer_surface';
      h += '<div class="tg-route"><span class="tg-arrow" aria-hidden="true"' + arrowStyle + '>' + (hasBearing ? '↑' : '●') + '</span>' +
        '<div class="tg-destination"><strong>' + esc(t(hasBearing ? 'direction_' + view.target.directionKey : 'route_arrived')) + '</strong>' +
        '<span>' + distanceText + ' m</span></div></div>';
      h += '<div class="tg-meta">' + esc(t('route_point')) + ' ' + routeNumber +
        ' · ' + esc(t(floorKey)) + '</div>';
      if (OC.MAP && Number(OC.MAP.mapId) && Number(OC.MAP.mapId) !== Number(view.target.mapId)) {
        h += '<div class="route-layer-hint">' + esc(t('route_change_layer')) + ' ' + esc(t(floorKey)) + '</div>';
      }
    }
    h += '<div class="route-actions">' +
      '<button type="button" data-route-action="previous"' + (!view || (!view.complete && !view.visited) ? ' disabled' : '') + '>' + esc(t('route_previous')) + '</button>' +
      '<button type="button" data-route-action="restart">' + esc(t('route_restart')) + '</button>' +
      '<button type="button" data-route-action="next"' + (!view || view.complete || (!view.target && !view.transition) ? ' disabled' : '') + '>' + esc(t(view && view.transition ? 'route_continue' : 'route_next')) + '</button>' +
      '</div>';
    if (host._ocHtml !== h) host.innerHTML = host._ocHtml = h;
    host.classList.remove('hidden');
  };

  function bindMonsterImages(host) {
    if (!host.querySelectorAll) return;
    host.querySelectorAll('[data-monster-image]').forEach(function (button) {
      button.addEventListener('click', function () {
        var row = button.closest('.p-row');
        var map = row && row.querySelector('.monster-map');
        var image = map && map.querySelector('img');
        if (!map || !image) return;
        if (!image.getAttribute('src')) image.setAttribute('src', button.getAttribute('data-monster-image'));
        map.classList.toggle('hidden');
        button.textContent = button.textContent.replace(/^[▸▾]/, map.classList.contains('hidden') ? '▸' : '▾');
        if (OC.State) {
          OC.State.expandedMonsters = OC.State.expandedMonsters || {};
          OC.State.expandedMonsters[button.getAttribute('data-ce')] = !map.classList.contains('hidden');
        }
        button.setAttribute('aria-expanded', map.classList.contains('hidden') ? 'false' : 'true');
      });
    });
  }

  function completeHistory(arr, type, territory) {
    var zone = OC.TERRITORIES && OC.TERRITORIES[territory];
    var key = type === 'ce' ? 'ceIds' : type === 'pot' ? 'potIds' : 'fateIds';
    if (!zone || !zone[key]) return arr || [];
    var byId = {};
    (arr || []).forEach(function (entry) {
      if (entry && entry.fate_id != null) byId[Number(entry.fate_id)] = entry;
    });
    var ids = zone[key].slice();
    if (type === 'ce' && zone.towerId != null) {
      ids = ids.filter(function (id) { return Number(id) !== Number(zone.towerId); });
      ids.unshift(zone.towerId);
    }
    return ids.map(function (id) {
      return byId[id] || {
        fate_id: id,
        spawn_time: -1,
        death_time: -1,
        last_seen: -1,
        respawn_times: []
      };
    });
  }

  function section(title, arr, type, n, potStatus, territory, hist, filter, counts) {
    var h = '';
    completeHistory(arr, type, territory).forEach(function (e) {
      var def = type === 'ce' ? OC.CES[e.fate_id] : type === 'pot' ? OC.POTS[e.fate_id] : OC.FATES[e.fate_id];
      if (!def) return;
      var alive = type === 'pot'
        ? !!(potStatus && potStatus.alive && potStatus.side === def.side)
        : historyAlive(e, hist);
      var regularCe = type === 'ce' && def.type !== 'tower';
      var estimated = regularCe && (hist.source === 'silverdasher' ||
        (e.sd_ended_at > 0 && !(e.respawn_times && e.respawn_times.length)));
      var clock = estimated ? sdClock(n) : n;
      var cooldown = regularCe ? cooldownEnd(e) : 0;
      if (estimated) {
        var base = Number(e.sd_ended_at > 0 ? e.sd_ended_at : e.death_time > 0 ? e.death_time : e.last_seen);
        cooldown = base > 0 ? base + (e.sd_cooldown_sec || (def.spawn_type ? 3600 : 7200)) : 0;
      }
      var ready = !alive && regularCe && (!estimated || cooldown > 0) && clock >= cooldown;
      if (!alive && cooldown > clock) UI.nextCooldown = Math.min(UI.nextCooldown, cooldown - clock + n);
      counts.all++;
      if (alive) counts.active++;
      if (ready) counts.ready++;
      if (filter === 'active' && !alive || filter === 'ready' && !ready) return;
      h += rowHtml(e, def, type, n, potStatus, territory, hist, alive, cooldown, estimated);
    });
    return h ? '<div class="p-sec"><div class="p-sec-h">' + title + '</div>' + h + '</div>' : '';
  }
  function cooldownEnd(e) {
    var base = e.last_seen > 0 ? e.last_seen : e.death_time;
    return base > 0 ? Number(base) + avgInterval(e) : 0;
  }
  function rowHtml(e, def, type, n, potStatus, territory, hist, alive, cooldown, estimated) {
    var cls = 'p-row ' + type + (alive ? ' alive' : '') + (def.type === 'tower' ? ' tower' : '');
    var ping = OC.MAP && OC.MAP.encounters && OC.MAP.encounters[e.fate_id] ? ' data-ping="' + Number(e.fate_id) + '"' : '';
    var h = '<div class="' + cls + '"' + ping + '><div class="p-row-top"><span class="p-name">' +
      UI.weaknessIcons(def.weakness) + esc(nm(def.name)) + '</span>' +
      badge(e, def, n, alive, type, potStatus, territory, cooldown, estimated) + '</div>';
    var tags = '';
    if (alive && e.sd_stage > 0 && e.sd_stage < 3 && e.sd_participants > 0) {
      tags += '<span class="tag sd-meta">' + Number(e.sd_participants) + esc(t('sd_participants')) + '</span>';
    }
    if (alive && type === 'fate' && e.sd_progress != null) {
      tags += '<span class="tag sd-meta">' + Number(e.sd_progress) + '%</span>';
    }
    var kills = def.spawn_type && hist.sdKills && hist.sdKills[e.fate_id];
    if (kills) tags += '<span class="tag sd-kills">' + esc(t('sd_kills')) + ' ' +
      Number(kills.count) + (kills.isLowerBound ? '+' : '') + '</span>';
    if (def.type === 'tower') {
      tags += '<span class="tag tw">' + t('tower') + '</span>';
      tags += towerTags(e, hist, n);
    }
    var monsterMap = '';
    if (def.spawn_type && def.monster) {
      if (def.monster_image) {
        var expanded = !!(OC.State && OC.State.expandedMonsters && OC.State.expandedMonsters[e.fate_id]);
        var src = esc(def.monster_image);
        tags += '<button type="button" class="tag mob mob-loc" data-monster-image="' + src +
          '" data-ce="' + Number(e.fate_id) + '" aria-expanded="' + expanded + '" title="' + esc(t('loc')) +
          '">' + (expanded ? '▾ ' : '▸ ') + esc(nm(def.monster)) + '</button>';
        monsterMap = '<div class="monster-map' + (expanded ? '' : ' hidden') + '"><img' +
          (expanded ? ' src="' + src + '"' : '') + ' alt="' + esc(nm(def.monster)) + ' ' + esc(t('loc')) + '"></div>';
      } else {
        tags += '<span class="tag mob">▸ ' + esc(nm(def.monster)) + '</span>';
      }
    }
    if (def.side) tags += '<span class="tag side-' + def.side + '">' + (def.side === 'north' ? t('pot_north') : t('pot_south')) + '</span>';
    tags += UI.dropTags(def.drops);
    h += '<div class="p-row-mid">' + tags + '</div>' + monsterMap +
      '<div class="p-row-bot">' + UI.dropIcons(def.drops) + '</div></div>';
    return h;
  }
  function avgInterval(e) {
    var r = e.respawn_times;
    if (r && r.length) { var s = 0; r.forEach(function (x) { s += x; }); return Math.round(s / r.length); }
    return 1800; // Default cooldown: 30 minutes.
  }
  function span(cls, kind, val) {
    return '<span class="' + cls + '" data-tk="' + kind + '" data-tv="' + val + '">' + UI.timerText(kind, val) + '</span>';
  }
  function towerPrediction(e, territory) {
    var zone = OC.TERRITORIES && OC.TERRITORIES[territory];
    var base = e.last_seen > 0 ? Number(e.last_seen) : (e.death_time > 0 ? Number(e.death_time) : 0);
    if (!zone || Number(zone.towerId) !== Number(e.fate_id) || !base) return 0;
    var killedCes = Math.max(0, Number(e.killed_ces) || 0);
    var killedFates = Math.max(0, Number(e.killed_fates) || 0);
    var timer = Math.max(0, Number(zone.towerSpawnTimer) - 300 * killedCes - 60 * killedFates);
    return base + timer;
  }
  function historyAlive(entry, hist) {
    return OC.historyAlive(entry, hist && hist.lastUpdate, now());
  }
  function towerTags(e, hist, n) {
    hist = hist || {};
    var tags = '';
    var last = e.last_seen > 0 ? Number(e.last_seen) : (e.death_time > 0 ? Number(e.death_time) : 0);
    if (last > 0) tags += span('tag tower-stat', 'last', last);
    var killedCes = Math.max(0, Number(e.killed_ces) || 0);
    var killedFates = Math.max(0, Number(e.killed_fates) || 0);
    var reduced = killedCes * 300 + killedFates * 60;
    if (reduced > 0) {
      tags += '<span class="tag tower-stat">' + t('tower_reduced') + ' ' + UI.fmtClock(reduced) +
        ' · CE×' + killedCes + ' / FATE×' + killedFates + '</span>';
    }
    if (!historyAlive(e, hist)) {
      var activeCe = (hist.ce || []).some(function (entry) {
        var def = OC.CES[entry.fate_id];
        return def && def.type !== 'tower' && historyAlive(entry, hist);
      });
      var activeFate = (hist.fate || []).some(function (entry) {
        return historyAlive(entry, hist);
      }) || (hist.pot || []).some(function (entry) {
        return historyAlive(entry, hist);
      });
      if (activeCe || activeFate) {
        var upcoming = [];
        if (activeCe) upcoming.push('CE -5:00');
        if (activeFate) upcoming.push('FATE -1:00');
        tags += '<span class="tag tower-next">' + t('tower_upcoming') + ' ' + upcoming.join(' / ') + '</span>';
      }
    }
    var intervals = Array.isArray(e.respawn_times) ? e.respawn_times.slice(-3) : [];
    if (intervals.length) {
      tags += '<span class="tag tower-stat">' + t('tower_history') + ' ' + intervals.map(UI.fmtClock).join(' / ') + '</span>';
    }
    return tags;
  }
  function badge(e, def, n, alive, type, potStatus, territory, cooldown, estimated) {
    if (alive) {
      if (type === 'ce' && e.sd_stage > 0) {
        var end = Number(e.sd_stage_ends_at) || 0;
        return '<span class="bdg alive" data-tk="sd_stage" data-stage="' + Number(e.sd_stage) +
          '" data-tv="' + end + '" data-progress="' + esc(e.sd_progress) + '">' +
          UI.timerText('sd_stage', end, n, e.sd_stage, e.sd_progress) + '</span>';
      }
      if (e.spawn_time > 0) return span('bdg alive', 'alive', e.spawn_time);
      return '<span class="bdg alive">● ' + t(type === 'pot' ? 'pot_active' : 'ce_active') + '</span>';
    }
    if (type === 'ce') {
      if (def.type === 'tower') {
        var predicted = towerPrediction(e, territory);
        return predicted ? span('bdg tower-eta', 'tower_eta', predicted) : '<span class="bdg unk">' + t('unknown') + '</span>';
      }
      if (estimated) {
        if (!cooldown) return '<span class="bdg unk">—</span>';
        return '<span class="bdg ' + (sdClock(n) >= cooldown ? 'canpop' : 'gone') +
          '" data-tk="sd_cd" data-tv="' + cooldown + '" title="' + esc(t('sd_est_cooldown_tip')) +
          '">' + UI.timerText('sd_cd', cooldown, n) + '</span>';
      }
      if (cooldown) return span('bdg ' + (n >= cooldown ? 'canpop' : 'gone'), 'cd', cooldown);
      return span('bdg canpop', 'canpop', 0); // Never-seen encounters are triggerable.
    }
    if (type === 'pot') {
      if (potStatus && !potStatus.alive && potStatus.side === def.side)
        return span('bdg gone', 'eta', potStatus.nextEpoch);
      var last = e.last_seen > 0 ? e.last_seen : (e.death_time > 0 ? e.death_time : 0);
      if (last > 0) return span('bdg gone', 'last', last);
      return '<span class="bdg unk">' + t('unknown') + '</span>';
    }
    var seen = e.last_seen > 0 ? e.last_seen : (e.death_time > 0 ? e.death_time : 0);
    if (seen > 0) return span('bdg gone', 'last', seen);
    return '<span class="bdg unk">' + t('unknown') + '</span>';
  }

  // Shared timer formatting for initial render and one-second ticks.
  UI.timerText = function (kind, val, now, stage, progress) {
    now = now || Math.floor(Date.now() / 1000);
    switch (kind) {
      case 'sd_stage':
        now = sdClock(now);
        return t('sd_stage_' + Number(stage)) + (val > 0 ? ' ' + UI.fmtClock(val - now) : '') +
          (Number(stage) === 3 && progress != null && progress !== '' ? ' · ' + Number(progress) + '%' : '');
      case 'sd_cd':
        now = sdClock(now);
        return now >= val ? t('ce_can_trigger') : t('sd_est_cooldown') + ' ' + UI.fmtClock(val - now);
      case 'alive': return '● ' + t('alive') + ' ' + UI.fmtClock(now - val);
      case 'last': return t('last_seen') + ' ' + UI.fmtClock(now - val);
      case 'cd': return now >= val ? t('ce_can_trigger') : t('ce_cooldown') + ' ' + UI.fmtClock(val - now);
      case 'canpop': return t('ce_can_trigger');
      case 'eta': return now >= val ? t('pot_soon') : UI.fmtDur(val - now);
      case 'tower_eta': return now >= val ? t('tower_window') : t('tower_predicted') + ' ' + UI.fmtClock(val - now);
    }
    return '';
  };
  // Update timer text in place to preserve scroll and prevent flicker.
  UI.tickPanel = function () {
    var now = Math.floor(Date.now() / 1000);
    var expired = now >= UI.nextCooldown;
    if (expired) UI.nextCooldown = Infinity;
    document.querySelectorAll('#popover [data-tk]').forEach(function (el) {
      var kind = el.getAttribute('data-tk');
      var target = Number(el.getAttribute('data-tv')) || 0;
      el.textContent = UI.timerText(kind, target, now, el.getAttribute('data-stage'), el.getAttribute('data-progress'));
      if (kind === 'sd_cd' && sdClock(now) >= target && el.className !== 'bdg canpop') {
        el.className = 'bdg canpop';
        expired = true;
      }
      if (kind === 'cd') el.className = 'bdg ' + (now >= target ? 'canpop' : 'gone');
      if (kind === 'eta' && now >= target) expired = true;
    });
    return expired;
  };

  // Notifications.
  var last = {};
  UI.notify = function (kind, title, body, key) {
    var k = key || (kind + ':' + title), tn = Date.now();
    if (last[k] && tn - last[k] < 30000) return; last[k] = tn;
    if (OC.Settings.get('notifyOnlyInZone') && OC.Overlay && OC.Overlay.connected && !OC.Overlay.inOccult) return;
    UI.toast(kind, title, body);
    if (OC.Settings.get('notifySound')) beep(kind);
  };
  UI.toast = function (kind, title, body) {
    var w = document.getElementById('toasts'); if (!w) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.innerHTML = '<div class="toast-title">' + esc(title) + '</div>' + (body ? '<div class="toast-body">' + esc(body) + '</div>' : '');
    w.appendChild(el);
    while (w.childElementCount > 3) w.firstElementChild.remove();
    setTimeout(function () { el.classList.add('show'); }, 20);
    setTimeout(function () { el.classList.remove('show'); setTimeout(function () { el.remove(); }, 400); }, 8000);
  };
  var actx = null;
  function beep(kind) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var o = actx.createOscillator(), g = actx.createGain();
      o.connect(g); g.connect(actx.destination); o.type = 'sine';
      o.frequency.value = kind === 'ce' ? 880 : kind === 'pot' ? 660 : 520;
      var tt = actx.currentTime; g.gain.value = 0.001;
      g.gain.exponentialRampToValueAtTime(0.25, tt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 0.5);
      o.start(tt); o.stop(tt + 0.5);
    } catch (e) {}
  }
  UI.beep = beep;
  // Prefer OverlayPlugin TTS; return false for tone fallback when disconnected.
  UI.speak = function (text) {
    if (!OC.Settings.get('useTts')) return false;
    if (OC.Overlay && OC.Overlay.connected && OC.Overlay.say(text)) return true;
    return false;
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  UI.esc = esc;
  UI.historyAlive = historyAlive;
})(typeof window !== 'undefined' ? window : this);
