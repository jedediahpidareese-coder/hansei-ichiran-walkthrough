/* Domain map of the Hansei Ichiran site. Written by _tools/build_map.py from
   _tools/map_template.js; reads data/domains.geojson and data/domains_map.json.
   Leaflet 1.9.4 is loaded by the page. No tile layer: the outlines are drawn on a plain background. */
(function () {
  "use strict";

  var COLORS = ["#f1eef6", "#bdc9e1", "#74a9cf", "#2b8cbe", "#045a8d"];
  var NO_FIGURE = "#d9d9d9";

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmt(v, decimals) {
    return Number(v).toLocaleString("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
  }

  function classOf(v, breaks) {
    if (v === null || v === undefined) { return -1; }
    for (var i = 0; i < breaks.length; i++) {
      if (v <= breaks[i]) { return i; }
    }
    return breaks.length;
  }

  function init(geo, data) {
    var el = document.getElementById("domain-map");
    if (!el || typeof L === "undefined") { return; }
    var layers = data.layers;
    var select = document.getElementById("map-layer");
    layers.forEach(function (ly, i) {
      var opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = ly.label + ", " + ly.unit;
      select.appendChild(opt);
    });

    var map = L.map(el, { zoomSnap: 0.25, attributionControl: true });
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution(esc(data.attribution));
    var current = 0;

    function style(feature) {
      var d = data.domains[feature.properties.slug];
      var ly = layers[current];
      var v = d && d.v ? d.v[ly.id] : null;
      var c = classOf(v, ly.breaks);
      return { color: "#555555", weight: 0.6, fillOpacity: 0.85,
               fillColor: c < 0 ? NO_FIGURE : COLORS[c] };
    }

    function popup(feature) {
      var slug = feature.properties.slug;
      var d = data.domains[slug];
      var ly = layers[current];
      var h = "<div class=\"map-popup\"><strong>" + esc(d.names.modern) + "</strong>";
      if (d.names.romanized) { h += " (" + esc(d.names.romanized) + ")"; }
      var printed = [];
      if (d.names.vol1 && d.names.vol1 !== d.names.modern) { printed.push(d.names.vol1); }
      if (d.names.vol2 && d.names.vol2 !== d.names.modern && d.names.vol2 !== d.names.vol1) { printed.push(d.names.vol2); }
      if (printed.length) { h += "<br>Name as the survey prints it: " + esc(printed.join(", ")); }
      if (d.seat_1869) { h += "<br>Province and seat, sixth month of Meiji 2 (1869): " + esc(d.seat_1869); }
      if (d.lord_1869) { h += "<br>Lord appointed governor, June 1869: " + esc(d.lord_1869); }
      var v = d.v ? d.v[ly.id] : null;
      h += "<br><br>" + esc(ly.label) + ": ";
      if (v === null || v === undefined) {
        h += "no figure in this source";
      } else {
        h += esc(fmt(v, ly.decimals)) + " " + esc(ly.unit);
      }
      h += "<br><span class=\"map-popup-source\">" + esc(ly.year) + ". Source: <a href=\"../sources/" +
        esc(ly.source_page) + ".html\">" + esc(ly.source_title) + "</a></span>";
      h += "<br><br><a href=\"../domains/" + esc(slug) + ".html\">Domain page</a>";
      if (d.viewer) {
        h += " &middot; <a href=\"../viewer/index.html#d=" + esc(slug) + "\">Survey pages in the viewer</a>";
      }
      h += "</div>";
      return h;
    }

    var geoLayer = L.geoJSON(geo, {
      style: style,
      onEachFeature: function (feature, layer) {
        layer.bindPopup(function () { return popup(feature); }, { maxWidth: 320 });
        var d = data.domains[feature.properties.slug];
        if (d) { layer.bindTooltip(esc(d.names.modern), { sticky: true }); }
      }
    }).addTo(map);
    map.fitBounds(geoLayer.getBounds(), { padding: [10, 10] });

    var legend = L.control({ position: "bottomright" });
    legend.onAdd = function () {
      this._div = L.DomUtil.create("div", "map-legend");
      return this._div;
    };
    legend.update = function () {
      var ly = layers[current];
      var h = "<div class=\"map-legend-title\">" + esc(ly.label) + ", " + esc(ly.unit) + "</div>";
      var lo = ly.min;
      for (var i = 0; i <= ly.breaks.length; i++) {
        var hi = i < ly.breaks.length ? ly.breaks[i] : ly.max;
        if (i > 0 && hi <= ly.breaks[i - 1]) { continue; }
        h += "<div><span class=\"map-legend-swatch\" style=\"display:inline-block;width:14px;height:12px;margin-right:6px;background:" +
          COLORS[i] + "\"></span>" + esc(fmt(lo, ly.decimals)) + " to " + esc(fmt(hi, ly.decimals)) + "</div>";
        lo = hi;
      }
      h += "<div><span class=\"map-legend-swatch\" style=\"display:inline-block;width:14px;height:12px;margin-right:6px;background:" +
        NO_FIGURE + "\"></span>No figure in this source (" + esc(ly.n_missing) + " drawn domains)</div>";
      h += "<div class=\"map-legend-count\">" + esc(ly.n_filled) + " of " + esc(data.n_drawn) +
        " drawn domains have a figure. The five colours divide them into five groups of about equal size.</div>";
      this._div.innerHTML = h;
    };
    legend.addTo(map);
    legend.update();

    select.addEventListener("change", function () {
      current = parseInt(select.value, 10);
      geoLayer.setStyle(style);
      geoLayer.eachLayer(function (l) { if (l.isPopupOpen()) { l.closePopup(); } });
      legend.update();
    });
  }

  function load() {
    Promise.all([
      fetch("data/domains.geojson").then(function (r) { return r.json(); }),
      fetch("data/domains_map.json").then(function (r) { return r.json(); })
    ]).then(function (res) { init(res[0], res[1]); }).catch(function (err) {
      var el = document.getElementById("domain-map");
      if (el) { el.textContent = "The map data could not be loaded (" + err + ")."; }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", load);
  } else {
    load();
  }
}());
