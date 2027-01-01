(function (global) {
  'use strict';
  var OC = global.OC = global.OC || {};
  var LAYERS = [
    { key: 'bronze', src: 'bronze', color: '#e0912f', r: 15, icon: 'assets/map-icons/bronze-treasure.png' },
    { key: 'silver', src: 'silver', color: '#e8eef5', r: 17, icon: 'assets/map-icons/silver-treasure.png' },
    { key: 'potN', src: 'potNorth', color: '#4a90ff', r: 16, ring: true, icon: 'assets/map-icons/magic-pot.png' },
    { key: 'potS', src: 'potSouth', color: '#ff8a3c', r: 16, ring: true, icon: 'assets/map-icons/magic-pot.png' },
    { key: 'reroll', src: 'reroll', color: '#c56bff', r: 15, diamond: true, icon: 'assets/map-icons/reroll.png' },
    { key: 'bunny', src: 'bunny', color: '#3ddb63', r: 15, tri: true, icon: 'assets/map-icons/carrot.png' },
    { key: 'survey', src: 'survey', color: '#55e6d4', r: 15, square: true, icon: 'assets/map-icons/survey-point.png' }
  ];
  OC.MAP_LAYERS = LAYERS;

  var Map = OC.Map = {
    layerDefs: LAYERS,

    handleBackgroundError: function (image) {
      if (!image) return;
      var href = image.getAttribute('href');
      var fallback = image.getAttribute('data-fallback');
      var finalFallback = image.getAttribute('data-final-fallback');
      if (fallback && href !== fallback && href !== finalFallback) {
        image.setAttribute('href', fallback);
      } else if (finalFallback && href !== finalFallback) {
        image.setAttribute('href', finalFallback);
      } else {
        image.remove();
      }
    },

    render: function (container) {
      if (!container) return;
      var layers = OC.Settings.get('mapLayers');
      var map = OC.MAP;
      var tex = map.texSize || 2048;
      var center = map.center || tex / 2;
      var pts = map.points;
      var background = map.background || 'assets/map.png';
      var fallbackBackground = map.fallbackBackground || '';
      var finalFallbackBackground = map.finalFallbackBackground || '';
      var s = '<svg viewBox="0 0 ' + tex + ' ' + tex + '" class="map-svg" preserveAspectRatio="xMidYMin meet">';
      s += '<g class="map-bg">';
      s += '<image href="' + esc(background) + '"' +
        (fallbackBackground ? ' data-fallback="' + esc(fallbackBackground) + '"' : '') +
        (finalFallbackBackground ? ' data-final-fallback="' + esc(finalFallbackBackground) + '"' : '') +
        ' x="0" y="0" width="' + tex + '" height="' + tex +
        '" onerror="OC.Map.handleBackgroundError(this)"/>';
      s += '<rect x="0" y="0" width="' + tex + '" height="' + tex + '" fill="#0a1018" opacity="0.15"/>';
      s += '</g>';

      s += '<g class="map-marks">';
      LAYERS.forEach(function (L) {
        if (!layers[L.key]) return;
        (pts[L.src] || []).forEach(function (p) { s += marker(p[0] + center, p[1] + center, L); });
      });
      s += '</g>';

      var dynamic = {
        treasure: treasureSvg(), route: routeSvg(), radar: radarSvg(), hi: highlightsSvg(), you: youMarker()
      };
      s += '<g class="treasure-wrap">' + dynamic.treasure + '</g>';
      s += '<g class="route-wrap">' + dynamic.route + '</g>';
      s += '<g class="radar-wrap">' + dynamic.radar + '</g>';
      s += '<g class="hi-wrap">' + dynamic.hi + '</g>';
      s += '<g class="you-wrap">' + dynamic.you + '</g>';

      s += '</svg>';
      container.innerHTML = s;
      if (container.querySelector) Object.keys(dynamic).forEach(function (key) {
        var wrap = container.querySelector('.' + key + '-wrap');
        if (wrap) wrap._ocSvg = dynamic[key];
      });
    },

    updatePlayer: function (container) {
      container = container || document.getElementById('mapLayer');
      if (!container) return;
      var wrap = container.querySelector('.you-wrap');
      if (!wrap) return this.render(container);
      var pp = OC.Overlay && OC.Overlay.playerPos, prev = wrap._ocPosition;
      if (pp && prev && Math.abs(pp.x - prev.x) < 0.1 && Math.abs(pp.z - prev.z) < 0.1 &&
          ((pp.h != null && prev.h != null && Math.abs(pp.h - prev.h) < 0.02) || (!isFinite(pp.h) && !isFinite(prev.h)))) return;
      wrap._ocPosition = pp && { x: pp.x, z: pp.z, h: pp.h };
      setSvg(wrap, youMarker());
    },

    updateHighlights: function (container) {
      container = container || document.getElementById('mapLayer');
      if (!container) return;
      var wrap = container.querySelector('.hi-wrap');
      if (!wrap) return this.render(container);
      setSvg(wrap, highlightsSvg());
    },

    updateTreasure: function (container) {
      container = container || document.getElementById('mapLayer');
      if (!container) return;
      var wrap = container.querySelector('.treasure-wrap');
      if (!wrap) return this.render(container);
      setSvg(wrap, treasureSvg());
    },

    updateRoute: function (container) {
      container = container || document.getElementById('mapLayer');
      if (!container) return;
      var wrap = container.querySelector('.route-wrap');
      if (!wrap) return this.render(container);
      setSvg(wrap, routeSvg());
    },

    updateRadar: function (container) {
      container = container || document.getElementById('mapLayer');
      if (!container) return;
      var wrap = container.querySelector('.radar-wrap');
      if (!wrap) return this.render(container);
      setSvg(wrap, radarSvg());
    },

    toggle: function (key, container) {
      OC.Settings.toggleLayer(key);
      this.render(container);
    }
  };

  function setSvg(wrap, markup) {
    if (wrap._ocSvg === markup) return;
    wrap.innerHTML = markup;
    wrap._ocSvg = markup;
  }

  function treasureSvg() {
    if (OC.MAP && OC.MAP.variant === 'subterrane') return '';
    var view = OC.Treasure && OC.Treasure.view ? OC.Treasure.view() : null;
    var map = OC.MAP || {};
    if (!view || !view.active || Number(view.territory) !== Number(map.territory)) return '';
    var center = map.center || 1024;
    var color = view.mode === 'reroll' ? '#c56bff' : view.side === 'south' ? '#ff8a3c' : '#4a90ff';
    var target = view.target;
    var s = '';
    (view.candidates || []).forEach(function (candidate) {
      if (!isFinite(candidate.x) || !isFinite(candidate.z)) return;
      var x = Number(candidate.x) + center;
      var y = Number(candidate.z) + center;
      var isTarget = target && Math.abs(Number(target.x) - Number(candidate.x)) < 0.001 &&
        Math.abs(Number(target.z) - Number(candidate.z)) < 0.001;
      var stroke = candidate.dangerous ? '#ff5c5c' : color;
      s += '<g class="treasure-candidate' + (candidate.dangerous ? ' dangerous' : '') +
        (isTarget ? ' target' : '') + '">' +
        '<circle cx="' + x + '" cy="' + y + '" r="18" fill="' + color +
        '" fill-opacity="0.32" stroke="#071019" stroke-width="7"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="14" fill="none" stroke="' + stroke +
        '" stroke-width="5"' + (candidate.dangerous ? ' stroke-dasharray="6 5"' : '') + '/>' +
        (isTarget ? '<circle class="treasure-target-ring" cx="' + x + '" cy="' + y +
          '" r="29" fill="none" stroke="#fff" stroke-width="6"/>' : '') +
        '</g>';
    });
    return s;
  }

  function radarSvg() {
    var list = OC.Radar && OC.Radar.mapTargets ? OC.Radar.mapTargets() :
      OC.Radar && OC.Radar.targets ? OC.Radar.targets() : [];
    var center = (OC.MAP && OC.MAP.center) || 1024;
    var colors = { bronze: '#e0912f', silver: '#e8eef5', carrot: '#3ddb63' };
    var s = '';
    list.forEach(function (target) {
      if (!isFinite(target.x) || !isFinite(target.z)) return;
      if (OC.MAP && Number(OC.MAP.territory) === 1346) {
        var underground = isFinite(target.y) && target.y < -70;
        if ((OC.MAP.variant === 'subterrane' && !underground) ||
            (OC.MAP.variant === 'surface' && underground)) return;
      }
      var x = Number(target.x) + center;
      var y = Number(target.z) + center;
      var color = colors[target.kind] || '#fff';
      var label = target.kind === 'carrot' ? 'C' : String(target.slot || '');
      s += '<g class="radar-mark radar-' + esc(target.kind) + '">' +
        '<circle class="radar-pulse" cx="' + x + '" cy="' + y + '" r="34" fill="none" stroke="' + color + '" stroke-width="7"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="22" fill="' + color + '" stroke="#071019" stroke-width="6"/>' +
        '<text x="' + x + '" y="' + (y + 10) + '" text-anchor="middle" class="radar-label">' + esc(label) + '</text>' +
        '</g>';
    });
    return s;
  }

  function routeSvg() {
    var view = OC.Route && OC.Route.mapView ? OC.Route.mapView() : null;
    var map = OC.MAP || {};
    if (!view || !view.active || Number(view.territory) !== Number(map.territory) || !view.points.length) return '';
    var center = map.center || 1024;
    var currentMapId = Number(map.mapId) || 0;
    var targetMapId = Number(view.points[0].mapId) || 0;
    var sameLayer = !currentMapId || !targetMapId || currentMapId === targetMapId;
    // Never connect floors; show only the next target until the map layer changes.
    var points = sameLayer
      ? view.points.filter(function (target) { return !targetMapId || Number(target.mapId) === targetMapId; })
      : [view.points[0]];
    var s = '';
    if (sameLayer && points.length > 1) {
      s += '<polyline points="' + points.map(function (target) {
        return (Number(target.x) + center) + ',' + (Number(target.z) + center);
      }).join(' ') + '" fill="none" stroke="#70e7d2" stroke-opacity="0.72" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="10 9"/>';
    }
    points.forEach(function (target, index) {
      if (!isFinite(target.x) || !isFinite(target.z)) return;
      var x = Number(target.x) + center;
      var y = Number(target.z) + center;
      var current = index === 0;
      var color = current ? '#70e7d2' : '#b7fff2';
      var opacity = current ? '1' : String(Math.max(0.32, 0.72 - index * 0.08));
      s += '<g class="route-mark' + (current ? ' current' : '') + (sameLayer ? '' : ' other-layer') + '">' +
        (current ? '<circle class="route-pulse" cx="' + x + '" cy="' + y + '" r="31" fill="none" stroke="' + color + '" stroke-width="7"' + (sameLayer ? '' : ' stroke-dasharray="7 6"') + '/>' : '') +
        '<circle cx="' + x + '" cy="' + y + '" r="' + (current ? 20 : 15) + '" fill="' + color + '" fill-opacity="' + opacity + '" stroke="#071019" stroke-width="5"/>' +
        '<text x="' + x + '" y="' + (y + (current ? 7 : 5)) + '" text-anchor="middle" class="route-label' + (current ? ' current' : '') + '">' + esc(target.routeNumber) + '</text>' +
        '</g>';
    });
    return s;
  }

  function highlightsSvg() {
    var ids = (OC.State && OC.State.highlights) || [];
    var ping = OC.State && OC.State.ping;
    if (ping && ids.indexOf(ping) < 0) ids = ids.concat(ping);
    var center = (OC.MAP && OC.MAP.center) || 1024;
    var s = '';
    ids.forEach(function (id) {
      var loc = OC.MAP.encounters[id]; if (!loc) return;
      var isCe = !!OC.CES[id];
      var col = isCe ? '#ff4d4d' : (OC.POTS[id] ? '#b061ff' : '#ffd24d');
      var x = loc[0] + center, y = loc[1] + center;
      var label = OC.localName((OC.CES[id] || OC.FATES[id] || OC.POTS[id] || {}).name, OC.Settings.get('lang')) || '';
      var anchor = x < 260 ? 'start' : x > 1788 ? 'end' : 'middle';
      var labelX = Math.max(10, Math.min(2038, x));
      s += '<g class="hi-mark' + (id === ping ? ' ping' : '') + '">' +
        '<circle cx="' + x + '" cy="' + y + '" r="42" fill="none" stroke="' + col + '" stroke-width="8"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="14" fill="' + col + '" stroke="#000" stroke-width="3"/>' +
        '<text x="' + labelX + '" y="' + (y < 140 ? y + 92 : y - 62) + '" text-anchor="' + anchor + '" class="hi-label">' + esc(label) + '</text></g>';
    });
    return s;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function youMarker() {
    var pp = OC.Overlay && OC.Overlay.playerPos;
    if (!pp) return '';
    var center = (OC.MAP && OC.MAP.center) || 1024;
    var x = pp.x + center, y = pp.z + center;
    var g = '<g class="you">';
    // Heading is radians; zero faces south/down on the SVG map.
    if (pp.h != null && isFinite(pp.h)) {
      var d = { x: Math.sin(pp.h), y: Math.cos(pp.h) };
      var pr = { x: Math.cos(pp.h), y: -Math.sin(pp.h) };
      var tip = [x + d.x * 46, y + d.y * 46];
      var bl = [x + d.x * 10 + pr.x * 15, y + d.y * 10 + pr.y * 15];
      var br = [x + d.x * 10 - pr.x * 15, y + d.y * 10 - pr.y * 15];
      g += '<path d="M' + bl[0].toFixed(1) + ' ' + bl[1].toFixed(1) + ' L' + tip[0].toFixed(1) + ' ' + tip[1].toFixed(1) +
        ' L' + br[0].toFixed(1) + ' ' + br[1].toFixed(1) + ' Z" fill="rgba(255,255,255,0.55)"/>';
    }
    g += '<circle cx="' + x + '" cy="' + y + '" r="22" fill="rgba(225,29,72,0.2)"/>';
    g += '<circle cx="' + x + '" cy="' + y + '" r="11" fill="#fff" stroke="#e11d48" stroke-width="5"/>';
    g += '</g>';
    return g;
  }

  function marker(x, y, L) {
    var c = L.color, r = L.r;
    // A dark halo keeps markers legible on bright map regions.
    var halo = 'stroke="#0a0f16" stroke-width="4"';
    if (L.diamond) {
      return '<path d="M' + x + ' ' + (y - r) + ' L' + (x + r) + ' ' + y + ' L' + x + ' ' + (y + r) + ' L' + (x - r) + ' ' + y + ' Z" fill="' + c + '" ' + halo + '/>';
    }
    if (L.tri) {
      return '<path d="M' + x + ' ' + (y - r) + ' L' + (x + r) + ' ' + (y + r) + ' L' + (x - r) + ' ' + (y + r) + ' Z" fill="' + c + '" ' + halo + '/>';
    }
    if (L.square) {
      return '<rect x="' + (x - r) + '" y="' + (y - r) + '" width="' + (r * 2) + '" height="' + (r * 2) + '" rx="4" fill="' + c + '" ' + halo + '/>' +
        '<path d="M' + (x - 8) + ' ' + y + ' H' + (x + 8) + ' M' + x + ' ' + (y - 8) + ' V' + (y + 8) + '" stroke="#0a0f16" stroke-width="4"/>';
    }
    var out = '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '" ' + halo + '/>';
    if (L.ring) out += '<circle cx="' + x + '" cy="' + y + '" r="' + (r + 7) + '" fill="none" stroke="' + c + '" stroke-width="3"/>';
    return out;
  }
})(typeof window !== 'undefined' ? window : this);
