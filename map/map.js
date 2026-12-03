/* Domain map of the Hansei Ichiran site. Written by _tools/build_map.py from
   _tools/map_template.js; reads data/domains.geojson and data/domains_map.json.
   Leaflet 1.9.4 is loaded by the page. No tile layer: the outlines are drawn on a plain background. */
(function () {
  "use strict";

  /* One blue in five steps, light to dark. The lightest step has a contrast of 2.04 to 1 with the
     page colour #F8F4ED, so a domain in the lowest group is still visible on the map. */
  var COLORS = ["#8db1d6", "#6992c0", "#4875a9", "#2a598f", "#11396a"];
  var NO_FIGURE = "#d9d9d9";

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmt(v, decimals) {
    return Number(v).toLocaleString("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
  }

  /* The name as the domain pages give it: roman letters first, then the characters. */
  function nameOf(d) {
    return d.names.romanized ? d.names.romanized + " (" + d.names.modern + ")" : d.names.modern;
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
      /* The line between two domains has the page colour, so that neighbours of the same group stay
         apart. A domain with no figure is grey and close to the page colour, so its line is darker. */
      return { color: c < 0 ? "#8f8b82" : "#F8F4ED", weight: 0.8, fillOpacity: 1,
               fillColor: c < 0 ? NO_FIGURE : COLORS[c] };
    }

    function popup(feature) {
      var slug = feature.properties.slug;
      var d = data.domains[slug];
      var ly = layers[current];
      var h = "<div class=\"map-popup\"><strong>" + esc(nameOf(d)) + "</strong>";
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
        if (d) { layer.bindTooltip(esc(nameOf(d)), { sticky: true }); }
        layer.on("mouseover", function () {
          layer.setStyle({ weight: 2, color: "#1A1F2C" });
          layer.bringToFront();
        });
        layer.on("mouseout", function () { geoLayer.resetStyle(layer); });
      }
    }).addTo(map);
    map.fitBounds(geoLayer.getBounds(), { padding: [10, 10] });

    /* The key to the colours is written into the element #map-legend, which the page puts above the
       map. It is not a control on the map, so it never covers a domain. */
    var legendEl = document.getElementById("map-legend");
    function swatch(colour) {
      return "<span class=\"map-legend-swatch\" style=\"background:" + colour + "\"></span>";
    }
    function updateLegend() {
      if (!legendEl) { return; }
      var ly = layers[current];
      var h = "<div class=\"map-legend-items\">";
      var lo = ly.min;
      for (var i = 0; i <= ly.breaks.length; i++) {
        var hi = i < ly.breaks.length ? ly.breaks[i] : ly.max;
        if (i > 0 && hi <= ly.breaks[i - 1]) { continue; }
        h += "<span class=\"map-legend-item\">" + swatch(COLORS[i]) + esc(fmt(lo, ly.decimals)) + " to " +
          esc(fmt(hi, ly.decimals)) + "</span>";
        lo = hi;
      }
      h += "<span class=\"map-legend-item\">" + swatch(NO_FIGURE) + "No figure in this source (" +
        esc(ly.n_missing) + " drawn domains)</span></div>";
      h += "<div class=\"map-legend-count\">" + esc(ly.n_filled) + " of " + esc(data.n_drawn) +
        " drawn domains have a figure. The five colours divide them into five groups of about equal size.</div>";
      legendEl.innerHTML = h;
    }
    updateLegend();

    select.addEventListener("change", function () {
      current = parseInt(select.value, 10);
      geoLayer.setStyle(style);
      geoLayer.eachLayer(function (l) { if (l.isPopupOpen()) { l.closePopup(); } });
      updateLegend();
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
