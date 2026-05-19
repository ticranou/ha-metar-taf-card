/**
 * metar-taf-card — custom Lovelace card recreating the metar-taf.com layout.
 *
 * @version 0.1.0
 *
 * Configuration:
 *   type: custom:metar-taf-card
 *   entity: sensor.metar_lfrk_raw
 *   runways:
 *     - { name: "13/31", heading: 130 }
 *     - { name: "13L/31R", heading: 130 }
 *   default_runway: 0
 *   show_taf: true
 *   show_history: true
 *   theme: auto             # "dark" | "light" | "auto" (follow Home Assistant theme)
 *   combined_dial: true     # true = compass + anemometer in a single dial (default)
 */

const LitImport = window.litElementVersions
  ? Promise.resolve(window)
  : import("https://unpkg.com/lit@3?module").then((m) => ({
      LitElement: m.LitElement,
      html: m.html,
      css: m.css,
    }));

class MetarTafCard extends HTMLElement {
  static getConfigElement() { return null; }
  static getStubConfig() {
    return {
      entity: "sensor.metar_lfrk_raw",
      runways: [{ name: "13/31", heading: 130 }],
      default_runway: 0,
      show_taf: true,
      show_history: true,
    };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._runwayIdx = 0;
    this._ready = this._init();
  }

  async _init() {
    // Try Home Assistant's bundled lit first (window.litElementVersions). Fall back to the CDN copy.
    if (window.litElementVersions) {
      const helpers = await window.loadCardHelpers?.();
      // Lit is exposed via custom-elements registration; we'll use plain DOM for simplicity.
    }
    this._renderShell();
  }

  setConfig(config) {
    if (!config?.entity) throw new Error("metar-taf-card: 'entity' is required");
    this._config = {
      runways: [],
      default_runway: 0,
      show_taf: true,
      show_history: true,
      theme: "auto",
      combined_dial: true,
      ...config,
    };
    this._runwayIdx = this._config.default_runway || 0;
    if (this._rendered) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._rendered) this._update();
  }

  getCardSize() { return 8; }

  _renderShell() {
    const style = document.createElement("style");
    style.textContent = CSS;
    this.shadowRoot.appendChild(style);
    const root = document.createElement("ha-card");
    root.className = "mt-root";
    root.innerHTML = SHELL_HTML;
    this.shadowRoot.appendChild(root);
    this._rendered = true;
    this._root = root;
    // wire runway buttons via event delegation
    root.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-runway-idx]");
      if (btn) {
        this._runwayIdx = Number(btn.dataset.runwayIdx);
        this._update();
      }
    });
    this._update();
  }

  _update() {
    if (!this._hass || !this._config) return;
    this._applyTheme();
    const st = this._hass.states[this._config.entity];
    if (!st) {
      this._root.querySelector(".mt-title").textContent = `Entité introuvable : ${this._config.entity}`;
      return;
    }
    const a = st.attributes || {};
    const cat = a.flight_category || "—";
    const wind = a.wind || {};
    const clouds = a.clouds || [];
    const history = a.history || [];

    // Title
    const cleanName = (a.station_name || "")
      .split(",")[0]
      .replace(/\s+(Arpt|Airport|Aerodrome|Aérodrome|AB|AAF|AFB|Intl|International)\.?$/i, "")
      .trim();
    this._root.querySelector(".mt-title").textContent =
      a.icao && cleanName ? `${a.icao} · ${cleanName}` : (cleanName || a.icao || "—");
    this._root.querySelector(".mt-time").textContent = a.observed_at
      ? new Date(a.observed_at).toLocaleString("fr-FR", {
          day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
        })
      : "—";

    // Top strip
    this._fillBadge("cat", cat, "No warnings", catColor(cat));
    this._fillBadge("temp", a.temperature_c != null ? `${a.temperature_c} °C` : "—",
      describeWeather(a.weather, clouds), "neutral");
    const windText = wind.speed_kt != null
      ? `${wind.speed_kt} kt`
      : "—";
    const windSub = wind.direction != null
      ? (wind.variable_from != null
          ? `${wind.direction}° (${wind.variable_from} - ${wind.variable_to})`
          : `${wind.direction}°`)
      : "VRB";
    this._fillBadge("wind", windText, windSub, catColor(cat));
    this._fillBadge("visi",
      a.visibility_p6sm ? "10 km+" : (a.visibility_m != null ? `${(a.visibility_m / 1000).toFixed(1)} km` : "—"),
      "Visibility", catColor(cat));
    this._fillBadge("ceil",
      a.ceiling_ft != null ? `${a.ceiling_ft.toLocaleString("fr-FR")} ft` : "—",
      "Ceiling", catColor(cat));
    this._fillBadge("qnh", a.qnh_hpa != null ? `${a.qnh_hpa} hPa` : "—", "QNH", "neutral");

    // SVG widgets
    if (this._config.combined_dial) {
      this._root.querySelector(".mt-dial-combined").innerHTML = renderCombinedDial(wind, this._currentRunway());
      this._root.querySelector(".mt-dial-combined").style.display = "";
      this._root.querySelector(".mt-dial-split").style.display = "none";
    } else {
      this._root.querySelector(".mt-compass").innerHTML = renderCompass(wind, this._currentRunway());
      this._root.querySelector(".mt-anemo").innerHTML = renderAnemometer(wind);
      this._root.querySelector(".mt-dial-combined").style.display = "none";
      this._root.querySelector(".mt-dial-split").style.display = "";
    }
    this._root.querySelector(".mt-clouds").innerHTML = renderClouds(clouds, a.ceiling_ft);
    this._root.classList.toggle("mt-mode-combined", !!this._config.combined_dial);

    // Runway buttons
    const rwHost = this._root.querySelector(".mt-runways");
    rwHost.innerHTML = (this._config.runways || [])
      .map((r, i) => `<button class="mt-rw ${i === this._runwayIdx ? "active" : ""}" data-runway-idx="${i}">${r.name}</button>`)
      .join("");

    // METAR raw
    this._root.querySelector(".mt-raw").textContent = st.state || "(pas de METAR)";

    // TAF
    const tafSection = this._root.querySelector(".mt-taf-section");
    const tafBox = this._root.querySelector(".mt-taf");
    if (this._config.show_taf && a.taf_periods?.length) {
      tafSection.style.display = "";
      tafBox.innerHTML = a.taf_periods.map((p) => `<div>${escapeHtml(p)}</div>`).join("");
    } else {
      tafSection.style.display = "none";
    }

    // Sparklines
    const sparkRow = this._root.querySelector(".mt-sparks");
    if (this._config.show_history && history.length > 1) {
      sparkRow.style.display = "";
      sparkRow.querySelector("[data-spark=temp]").innerHTML =
        renderSparkline(history.map((h) => h.temp), "Temperature (°C)");
      sparkRow.querySelector("[data-spark=visi]").innerHTML =
        renderSparkline(history.map((h) => h.visi != null ? Math.min(h.visi / 1000, 10) : null), "Visibility (km)");
      sparkRow.querySelector("[data-spark=wind]").innerHTML =
        renderSparkline(history.map((h) => h.wind), "Wind speed (kt)");
      sparkRow.querySelector("[data-spark=qnh]").innerHTML =
        renderSparkline(history.map((h) => h.qnh), "QNH (hPa)");
    } else {
      sparkRow.style.display = "none";
    }
  }

  _fillBadge(id, value, sub, kind) {
    const el = this._root.querySelector(`[data-badge=${id}]`);
    if (!el) return;
    el.querySelector(".v").textContent = value;
    el.querySelector(".s").textContent = sub;
    el.dataset.kind = kind;
  }

  _currentRunway() {
    const list = this._config.runways || [];
    if (!list.length) return null;
    return list[Math.min(this._runwayIdx, list.length - 1)];
  }

  _applyTheme() {
    let theme = this._config.theme || "auto";
    if (theme === "auto") {
      // Follow Home Assistant: it sets a `dark` body attribute / CSS var.
      const haDark =
        this._hass?.themes?.darkMode ??
        document.documentElement.classList.contains("dark") ??
        window.matchMedia?.("(prefers-color-scheme: dark)").matches;
      theme = haDark ? "dark" : "light";
    }
    if (this._root) this._root.dataset.theme = theme;
    // Re-render SVGs that read CSS vars at build time so the new palette sticks
    // even where we baked colors into the SVG strings.
    this._theme = theme;
  }
}

// ---------- helpers ----------

function catColor(cat) {
  return ({ VFR: "vfr", MVFR: "mvfr", IFR: "ifr", LIFR: "lifr" }[cat]) || "neutral";
}

function describeWeather(weather, clouds) {
  if (weather && weather.length) return weather.join(" ");
  if (!clouds || !clouds.length) return "Clear";
  const top = clouds[clouds.length - 1];
  if (["BKN", "OVC"].includes(top.cover)) return "Overcast";
  if (top.cover === "SCT") return "Scattered";
  return "Few clouds";
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- SVG renderers ----------

function renderCombinedDial(wind, runway) {
  // Outer ring = anemometer (0..MAX kt over 270° arc, gap at the bottom).
  // Inner disc = compass with optional runway and wind direction needle.
  // A triangular "wind speed" arrow sits on the outer ring at the position
  // matching wind speed, rotated to point inward toward the compass.
  const SIZE = 320, cx = SIZE / 2, cy = SIZE / 2;
  const rOuter = 130;          // outer ring radius (anemometer ticks live here)
  const rOuterIn = 110;        // inner edge of the anemometer ring
  const rInner = 96;           // compass radius
  const MAX = 45;

  // ---- Anemometer ring ----
  // Sweep: -135° to +135° (270° total), gap at the bottom (-90°/270° in math terms).
  function angleForSpeed(v) {
    const clamped = Math.max(0, Math.min(MAX, v));
    return -135 + (270 * clamped) / MAX;  // SVG degrees from 12 o'clock convention? we use math: 0° = 3 o'clock
  }
  // We'll use the math convention here: 0° = right, 90° = down. To go around the
  // ring with the gap at the bottom, we span from 135° (bottom-left) up over the
  // top down to 45° (bottom-right). Easier: build ticks via parametric angle a in [-135°, 135°]
  // measured from 12 o'clock clockwise. Convert to math: theta = -90° + a.
  const ringTicks = [];
  for (let v = 0; v <= MAX; v++) {
    const major = v % 5 === 0;
    const a = -135 + (270 * v) / MAX;             // 12 o'clock-clockwise degrees
    const th = (a - 90) * Math.PI / 180;          // math radians, 12 o'clock = -90°
    const ri = rOuterIn + (major ? 0 : 4);
    const ro = rOuter - (major ? 0 : 4);
    const x1 = cx + ri * Math.cos(th), y1 = cy + ri * Math.sin(th);
    const x2 = cx + ro * Math.cos(th), y2 = cy + ro * Math.sin(th);
    ringTicks.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="mt-tick${major ? " major" : ""}"/>`);
    if (major) {
      const lr = rOuter + 12;
      const lx = cx + lr * Math.cos(th), ly = cy + lr * Math.sin(th) + 4;
      ringTicks.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="12" class="mt-cardinal">${v}</text>`);
    }
  }
  // "kt" label next to the "45" tick (bottom-right end of the gauge sweep)
  {
    const a = -135 + 270;          // angle for v=MAX (= 135° clockwise from 12 o'clock)
    const th = (a - 90) * Math.PI / 180;
    const lr = rOuter + 12;
    const lx = cx + lr * Math.cos(th) + 22;   // a bit further right than the "45" label
    const ly = cy + lr * Math.sin(th) + 4;
    ringTicks.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="13" class="mt-cardinal">kt</text>`);
  }

  // Wind speed arrow on the outer ring, pointing inward.
  // Arrow position is determined by wind speed; arrow direction is fixed (points to center).
  let speedArrow = "";
  if (wind && typeof wind.speed_kt === "number" && wind.speed_kt > 0) {
    const a = angleForSpeed(wind.speed_kt);
    const th = (a - 90) * Math.PI / 180;
    // Tip of triangle sits just inside the inner edge of the ring, base just outside the outer edge.
    const tipR = rOuterIn - 2;
    const baseR = rOuter + 8;
    const halfW = 10;  // half base width in degrees? use linear: perpendicular offset in pixels
    // Compute three points: tip + two base corners perpendicular to radius.
    const tx = cx + tipR * Math.cos(th), ty = cy + tipR * Math.sin(th);
    const bxC = cx + baseR * Math.cos(th), byC = cy + baseR * Math.sin(th);
    const px = -Math.sin(th), py = Math.cos(th); // perpendicular unit vector
    const b1x = bxC + halfW * px, b1y = byC + halfW * py;
    const b2x = bxC - halfW * px, b2y = byC - halfW * py;
    speedArrow = `<polygon points="${tx.toFixed(1)},${ty.toFixed(1)} ${b1x.toFixed(1)},${b1y.toFixed(1)} ${b2x.toFixed(1)},${b2y.toFixed(1)}" class="mt-speed-arrow"/>`;
  }

  // Optional gust arrow (faded, narrower)
  let gustArrow = "";
  if (wind && typeof wind.gust_kt === "number" && wind.gust_kt > 0) {
    const a = angleForSpeed(wind.gust_kt);
    const th = (a - 90) * Math.PI / 180;
    const tipR = rOuterIn - 2, baseR = rOuter + 8, halfW = 7;
    const tx = cx + tipR * Math.cos(th), ty = cy + tipR * Math.sin(th);
    const bxC = cx + baseR * Math.cos(th), byC = cy + baseR * Math.sin(th);
    const px = -Math.sin(th), py = Math.cos(th);
    const b1x = bxC + halfW * px, b1y = byC + halfW * py;
    const b2x = bxC - halfW * px, b2y = byC - halfW * py;
    gustArrow = `<polygon points="${tx.toFixed(1)},${ty.toFixed(1)} ${b1x.toFixed(1)},${b1y.toFixed(1)} ${b2x.toFixed(1)},${b2y.toFixed(1)}" class="mt-speed-arrow gust"/>`;
  }

  // ---- Inner compass (smaller version of renderCompass) ----
  const compassTicks = [];
  for (let a = 0; a < 360; a += 10) {
    const major = a % 30 === 0;
    const x1 = cx + (rInner - (major ? 12 : 6)) * Math.sin((a * Math.PI) / 180);
    const y1 = cy - (rInner - (major ? 12 : 6)) * Math.cos((a * Math.PI) / 180);
    const x2 = cx + rInner * Math.sin((a * Math.PI) / 180);
    const y2 = cy - rInner * Math.cos((a * Math.PI) / 180);
    compassTicks.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="mt-tick${major ? " major" : ""}"/>`);
  }
  const compassLabels = [
    [0, "N"], [90, "E"], [180, "S"], [270, "W"],
    [30, "3"], [60, "6"], [120, "12"], [150, "15"], [210, "21"], [240, "24"], [300, "30"], [330, "33"],
  ].map(([deg, t]) => {
    const lr = rInner - 22;
    const x = cx + lr * Math.sin((deg * Math.PI) / 180);
    const y = cy - lr * Math.cos((deg * Math.PI) / 180) + 4;
    const cardinal = ["N", "E", "S", "W"].includes(t);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" class="mt-cardinal${cardinal ? " main" : ""}" font-size="${cardinal ? 15 : 11}" font-weight="${cardinal ? 700 : 400}">${t}</text>`;
  }).join("");

  let runwayShape = "";
  if (runway) {
    runwayShape = `
      <g transform="rotate(${runway.heading} ${cx} ${cy})">
        <rect x="${cx - 8}" y="${cy - 78}" width="16" height="156" class="mt-runway-rect" rx="2"/>
        <line x1="${cx}" y1="${cy - 68}" x2="${cx}" y2="${cy + 68}" class="mt-runway-dash" stroke-dasharray="6 6"/>
      </g>`;
  }

  let dirNeedle = "";
  if (wind && wind.direction != null && wind.speed_kt) {
    // Wind blows from `direction`, so we draw a needle pointing FROM that direction
    // toward the center (same convention as the original compass arrow).
    const dir = wind.direction;
    dirNeedle = `
      <g transform="rotate(${dir} ${cx} ${cy})">
        <line x1="${cx}" y1="${cy - rInner + 4}" x2="${cx}" y2="${cy + rInner - 12}" class="mt-arrow-line"/>
        <polygon points="${cx},${cy + rInner - 4} ${cx - 7},${cy + rInner - 18} ${cx + 7},${cy + rInner - 18}" class="mt-arrow"/>
      </g>`;
  }

  let variableArc = "";
  if (wind?.variable_from != null && wind?.variable_to != null) {
    const a1 = ((wind.variable_from - 90) * Math.PI) / 180;
    const a2 = ((wind.variable_to - 90) * Math.PI) / 180;
    const large = ((wind.variable_to - wind.variable_from + 360) % 360) > 180 ? 1 : 0;
    const x1 = cx + rInner * Math.cos(a1), y1 = cy + rInner * Math.sin(a1);
    const x2 = cx + rInner * Math.cos(a2), y2 = cy + rInner * Math.sin(a2);
    variableArc = `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rInner} ${rInner} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" class="mt-var-arc" stroke-dasharray="4 4"/>`;
  }

  return `
    <svg viewBox="0 0 ${SIZE} ${SIZE}" width="100%" height="100%">
      ${ringTicks.join("")}
      ${gustArrow}
      ${speedArrow}
      <circle cx="${cx}" cy="${cy}" r="${rInner}" class="mt-compass-ring"/>
      ${compassTicks.join("")}
      ${compassLabels}
      ${variableArc}
      ${runwayShape}
      ${dirNeedle}
    </svg>`;
}

function renderCompass(wind, runway) {
  const cx = 130, cy = 130, r = 110;
  const ticks = [];
  for (let a = 0; a < 360; a += 10) {
    const major = a % 30 === 0;
    const x1 = cx + (r - (major ? 14 : 7)) * Math.sin((a * Math.PI) / 180);
    const y1 = cy - (r - (major ? 14 : 7)) * Math.cos((a * Math.PI) / 180);
    const x2 = cx + r * Math.sin((a * Math.PI) / 180);
    const y2 = cy - r * Math.cos((a * Math.PI) / 180);
    ticks.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="mt-tick${major ? " major" : ""}"/>`);
  }
  const labels = [
    [0, "N"], [90, "E"], [180, "S"], [270, "W"],
    [30, "3"], [60, "6"], [120, "12"], [150, "15"], [210, "21"], [240, "24"], [300, "30"], [330, "33"],
  ].map(([deg, t]) => {
    const lr = r - 26;
    const x = cx + lr * Math.sin((deg * Math.PI) / 180);
    const y = cy - lr * Math.cos((deg * Math.PI) / 180) + 5;
    const cardinal = ["N", "E", "S", "W"].includes(t);
    return `<text x="${x}" y="${y}" text-anchor="middle" class="mt-cardinal${cardinal ? " main" : ""}" font-size="${cardinal ? 18 : 13}" font-weight="${cardinal ? 700 : 400}">${t}</text>`;
  }).join("");

  let runwayShape = "";
  if (runway) {
    runwayShape = `
      <g transform="rotate(${runway.heading} ${cx} ${cy})">
        <rect x="${cx - 10}" y="${cy - 90}" width="20" height="180" class="mt-runway-rect" rx="2"/>
        <line x1="${cx}" y1="${cy - 78}" x2="${cx}" y2="${cy + 78}" class="mt-runway-dash" stroke-dasharray="6 6"/>
      </g>`;
  }

  let arrow = "";
  if (wind && wind.direction != null && wind.speed_kt) {
    const dir = wind.direction;
    arrow = `
      <g transform="rotate(${dir} ${cx} ${cy})">
        <polygon points="${cx},${cy - r + 2} ${cx - 10},${cy - r + 22} ${cx + 10},${cy - r + 22}" class="mt-arrow"/>
        <line x1="${cx}" y1="${cy - r + 18}" x2="${cx}" y2="${cy + r - 30}" class="mt-arrow-line"/>
      </g>`;
  }

  let variableArc = "";
  if (wind?.variable_from != null && wind?.variable_to != null) {
    const a1 = ((wind.variable_from - 90) * Math.PI) / 180;
    const a2 = ((wind.variable_to - 90) * Math.PI) / 180;
    const large = ((wind.variable_to - wind.variable_from + 360) % 360) > 180 ? 1 : 0;
    const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
    variableArc = `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}" class="mt-var-arc" stroke-dasharray="4 4"/>`;
  }

  return `
    <svg viewBox="0 0 260 260" width="100%" height="100%">
      <circle cx="${cx}" cy="${cy}" r="${r}" class="mt-compass-ring"/>
      ${ticks.join("")}
      ${labels}
      ${variableArc}
      ${runwayShape}
      ${arrow}
    </svg>`;
}

function renderAnemometer(wind) {
  const cx = 110, cy = 120, r = 95;
  const max = 45;
  const speed = wind?.speed_kt ?? 0;
  const gust = wind?.gust_kt;
  const ticks = [];
  for (let v = 0; v <= max; v += 1) {
    const major = v % 5 === 0;
    const ang = -135 + (270 * v) / max;
    const rad = (ang * Math.PI) / 180;
    const ri = r - (major ? 14 : 6);
    const x1 = cx + ri * Math.cos(rad), y1 = cy + ri * Math.sin(rad);
    const x2 = cx + r * Math.cos(rad), y2 = cy + r * Math.sin(rad);
    ticks.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="mt-tick${major ? " major" : ""}"/>`);
    if (major) {
      const lx = cx + (r - 28) * Math.cos(rad), ly = cy + (r - 28) * Math.sin(rad) + 4;
      ticks.push(`<text x="${lx}" y="${ly}" text-anchor="middle" font-size="13" class="mt-cardinal">${v}</text>`);
    }
  }
  function needle(value, cls, width) {
    const ang = -135 + (270 * Math.min(value, max)) / max;
    const rad = (ang * Math.PI) / 180;
    const tx = cx + (r - 18) * Math.cos(rad);
    const ty = cy + (r - 18) * Math.sin(rad);
    return `<line x1="${cx}" y1="${cy}" x2="${tx}" y2="${ty}" class="${cls}" stroke-width="${width}" stroke-linecap="round"/>`;
  }
  const gustNeedle = gust ? needle(gust, "mt-needle-gust", 6) : "";
  return `
    <svg viewBox="0 0 220 220" width="100%" height="100%">
      ${ticks.join("")}
      ${gustNeedle}
      ${needle(speed, "mt-needle", 4)}
      <circle cx="${cx}" cy="${cy}" r="7" class="mt-needle-hub"/>
      <text x="${cx + 70}" y="35" font-size="14" class="mt-cardinal">kt</text>
    </svg>`;
}

function renderClouds(clouds, ceiling) {
  const W = 600, H = 240, top = 12000;
  const yOf = (ft) => H - 20 - ((ft / top) * (H - 30));
  const yTicks = [0, 2000, 4000, 6000, 8000, 10000].map((v) =>
    `<line x1="0" y1="${yOf(v)}" x2="${W}" y2="${yOf(v)}" class="mt-grid"/>
     <text x="6" y="${yOf(v) - 4}" font-size="11" class="mt-axis">${v.toLocaleString("en-US")} ft</text>`
  ).join("");
  const cloudIcon = (cx, cy) => `
    <g transform="translate(${cx - 22} ${cy - 12})" class="mt-cloud">
      <ellipse cx="14" cy="14" rx="14" ry="9"/>
      <ellipse cx="28" cy="11" rx="11" ry="7"/>
      <ellipse cx="38" cy="16" rx="10" ry="7"/>
    </g>`;
  let layers = "";
  let badges = "";
  (clouds || []).forEach((layer, i) => {
    if (layer.base_ft == null) return;
    const y = yOf(layer.base_ft);
    const isCeil = ceiling != null && layer.base_ft === ceiling;
    const count = layer.cover === "FEW" ? 2 : layer.cover === "SCT" ? 4 : layer.cover === "BKN" ? 6 : 8;
    for (let n = 0; n < count; n++) {
      const x = 60 + (n + 0.5) * ((W - 120) / count) + (i % 2 === 0 ? 0 : 12);
      layers += cloudIcon(x, y);
    }
    badges += `<g><rect x="${W - 92}" y="${y - 11}" width="80" height="22" rx="4"
                class="${isCeil ? "mt-badge-ceil" : "mt-badge-layer"}"/>
              <text x="${W - 52}" y="${y + 4}" text-anchor="middle" font-size="12" font-weight="700" class="mt-badge-text">${layer.cover} ${layer.base_ft.toLocaleString("en-US")}</text></g>`;
  });
  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none">
      ${yTicks}
      ${layers}
      ${badges}
    </svg>`;
}

function renderSparkline(values, label) {
  const W = 220, H = 90, pad = 4;
  const clean = values.map((v) => (typeof v === "number" && isFinite(v) ? v : null));
  const nums = clean.filter((v) => v != null);
  if (nums.length < 2) {
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%"><text x="${W / 2}" y="${H - 6}" text-anchor="middle" font-size="11" class="mt-axis">${label}</text></svg>`;
  }
  const min = Math.min(...nums), max = Math.max(...nums);
  const range = max - min || 1;
  const step = (W - 2 * pad) / Math.max(clean.length - 1, 1);
  let d = "";
  clean.forEach((v, i) => {
    if (v == null) return;
    const x = pad + i * step;
    const y = H - 20 - ((v - min) / range) * (H - 30);
    d += (d ? "L" : "M") + `${x.toFixed(1)},${y.toFixed(1)} `;
  });
  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="100%">
      <path d="${d}" class="mt-spark-line" fill="none"/>
      ${chip(6, 4, Math.round(max))}
      ${chip(6, H - 30, Math.round(min))}
      <text x="${W / 2}" y="${H - 4}" text-anchor="middle" font-size="11" class="mt-axis">${label}</text>
    </svg>`;
}

function chip(x, y, value) {
  const text = String(value);
  const w = 10 + text.length * 6.5;
  const h = 14;
  return `<g>
    <rect x="${x}" y="${y}" width="${w.toFixed(1)}" height="${h}" rx="4" ry="4" class="mt-spark-chip"/>
    <text x="${(x + w / 2).toFixed(1)}" y="${y + 10}" text-anchor="middle" font-size="11" class="mt-cardinal main">${text}</text>
  </g>`;
}

// ---------- shell HTML + CSS ----------

const SHELL_HTML = `
  <div class="mt-head">
    <div class="mt-title">METAR</div>
    <div class="mt-time">—</div>
  </div>
  <div class="mt-section-title">METAR</div>
  <pre class="mt-raw">—</pre>
  <div class="mt-strip">
    <div class="mt-badge" data-badge="cat"><div class="v">—</div><div class="s">—</div></div>
    <div class="mt-badge" data-badge="temp"><div class="v">—</div><div class="s">—</div></div>
    <div class="mt-badge" data-badge="wind"><div class="v">—</div><div class="s">—</div></div>
    <div class="mt-badge" data-badge="visi"><div class="v">—</div><div class="s">—</div></div>
    <div class="mt-badge" data-badge="ceil"><div class="v">—</div><div class="s">—</div></div>
    <div class="mt-badge" data-badge="qnh"><div class="v">—</div><div class="s">—</div></div>
  </div>
  <div class="mt-row">
    <div class="mt-cell mt-dial-cell">
      <div class="mt-dial-combined"></div>
      <div class="mt-dial-split">
        <div class="mt-compass"></div>
        <div class="mt-anemo"></div>
      </div>
      <div class="mt-runways"></div>
    </div>
    <div class="mt-cell mt-clouds-cell">
      <div class="mt-clouds"></div>
    </div>
  </div>
  <div class="mt-taf-section">
    <div class="mt-section-title">TAF</div>
    <div class="mt-taf"></div>
  </div>
  <div class="mt-sparks">
    <div data-spark="temp"></div>
    <div data-spark="visi"></div>
    <div data-spark="wind"></div>
    <div data-spark="qnh"></div>
  </div>
`;

const CSS = `
  :host { display: block; }

  ha-card.mt-root {
    --mt-bg: #0a1628;
    --mt-cell-bg: rgba(255,255,255,0.02);
    --mt-text: #ffffff;
    --mt-text-muted: rgba(255,255,255,0.7);
    --mt-text-faint: rgba(255,255,255,0.6);
    --mt-tile-bg: #11253c;
    --mt-divider: rgba(255,255,255,0.18);
    --mt-grid-line: rgba(255,255,255,0.08);
    --mt-tick: rgba(255,255,255,0.45);
    --mt-tick-major: rgba(255,255,255,0.7);
    --mt-ring: rgba(255,255,255,0.15);
    --mt-arrow: #ffffff;
    --mt-needle: #ffffff;
    --mt-needle-gust: rgba(255,255,255,0.4);
    --mt-needle-hub-fill: #0a1628;
    --mt-needle-hub-stroke: #ffffff;
    --mt-runway-fill: #0e1a25;
    --mt-runway-stroke: #ffffff;
    --mt-cloud-fill: rgba(255,255,255,0.95);
    --mt-badge-layer-bg: rgba(255,255,255,0.18);
    --mt-badge-text: #ffffff;
    --mt-raw-bg: rgba(0,0,0,0.25);
    --mt-taf-bg: rgba(0,0,0,0.18);
    --mt-spark-bg: rgba(255,255,255,0.03);
    --mt-rw-bg: rgba(255,255,255,0.08);
    --mt-rw-bg-active: rgba(255,255,255,0.25);
    --mt-rw-border: rgba(255,255,255,0.2);
    --mt-speed-arrow: #475569;
    --mt-speed-arrow-gust: #fca5a5;
    --mt-spark-chip-bg: rgba(10,22,40,0.85);
    --mt-spark-chip-border: rgba(255,255,255,0.18);

    background: var(--mt-bg);
    color: var(--mt-text);
    padding: 14px 16px 10px;
    border-radius: 10px;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }

  ha-card.mt-root[data-theme="light"] {
    --mt-bg: #f5f7fa;
    --mt-cell-bg: transparent;
    --mt-text: #0f172a;
    --mt-text-muted: #475569;
    --mt-text-faint: #64748b;
    --mt-tile-bg: #ffffff;
    --mt-divider: rgba(15,23,42,0.12);
    --mt-grid-line: rgba(15,23,42,0.08);
    --mt-tick: rgba(15,23,42,0.55);
    --mt-tick-major: rgba(15,23,42,0.85);
    --mt-ring: rgba(15,23,42,0.18);
    --mt-arrow: #0f172a;
    --mt-needle: #0f172a;
    --mt-needle-gust: rgba(15,23,42,0.35);
    --mt-needle-hub-fill: #ffffff;
    --mt-needle-hub-stroke: #0f172a;
    --mt-runway-fill: #1f2937;
    --mt-runway-stroke: #f8fafc;
    --mt-cloud-fill: #cbd5e1;
    --mt-badge-layer-bg: rgba(15,23,42,0.15);
    --mt-badge-text: #ffffff;
    --mt-raw-bg: rgba(15,23,42,0.06);
    --mt-taf-bg: rgba(15,23,42,0.04);
    --mt-spark-bg: transparent;
    --mt-rw-bg: rgba(15,23,42,0.06);
    --mt-rw-bg-active: rgba(15,23,42,0.18);
    --mt-rw-border: rgba(15,23,42,0.18);
    --mt-speed-arrow: #334155;
    --mt-speed-arrow-gust: #f87171;
    --mt-spark-chip-bg: rgba(255,255,255,0.92);
    --mt-spark-chip-border: rgba(15,23,42,0.18);
  }

  .mt-head {
    display: flex; justify-content: space-between; align-items: center;
    margin-bottom: 10px;
  }
  .mt-title { font-size: 24px; font-weight: 700; }
  .mt-time { font-size: 13px; color: var(--mt-text-muted); }

  .mt-strip {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 12px;
  }
  .mt-badge {
    background: var(--mt-tile-bg);
    border-radius: 8px; padding: 10px;
    text-align: center;
    color: var(--mt-text);
    min-width: 0;
  }
  /* Flight category colors stay constant across themes (text always white for contrast) */
  .mt-badge[data-kind=vfr]  { background: #4ade80; color: #052e16; }
  .mt-badge[data-kind=mvfr] { background: #2563eb; color: #fff; }
  .mt-badge[data-kind=ifr]  { background: #dc2626; color: #fff; }
  .mt-badge[data-kind=lifr] { background: #7e22ce; color: #fff; }
  .mt-badge .v { font-size: 20px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mt-badge .s { font-size: 12px; opacity: 0.85; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .mt-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .mt-cell { background: var(--mt-cell-bg); border-radius: 8px; padding: 8px; min-width: 0; }
  .mt-clouds-cell { padding: 6px; min-height: 220px; display: flex; }
  .mt-clouds { flex: 1 1 auto; min-height: 0; display: flex; }
  .mt-clouds > svg { flex: 1 1 auto; width: 100%; height: 100%; }
  .mt-dial-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 6px;
  }
  ha-card.mt-root.mt-mode-combined .mt-dial-split { display: none; }
  ha-card.mt-root:not(.mt-mode-combined) .mt-dial-combined { display: none !important; }

  .mt-runways { display: flex; gap: 8px; flex-wrap: wrap; margin-top: -24px; justify-content: center; }
  .mt-rw {
    background: var(--mt-rw-bg);
    color: var(--mt-text);
    border: 1px solid var(--mt-rw-border);
    border-radius: 16px; padding: 4px 14px; cursor: pointer;
    font-size: 13px; font-weight: 600; min-width: 56px; text-align: center;
  }
  .mt-rw.active { background: var(--mt-rw-bg-active); border-color: var(--mt-text); }

  .mt-raw {
    background: var(--mt-raw-bg);
    color: var(--mt-text);
    border-radius: 6px; padding: 8px 10px;
    font-family: ui-monospace, "Cascadia Code", Consolas, "Courier New", monospace;
    font-size: 14.5px; line-height: 1.55; white-space: pre-wrap; margin: 0 0 10px;
  }
  .mt-taf {
    background: var(--mt-taf-bg);
    color: var(--mt-text);
    border-radius: 6px; padding: 8px 10px;
    font-family: ui-monospace, "Cascadia Code", Consolas, "Courier New", monospace;
    font-size: 14.5px; line-height: 1.55;
    margin-bottom: 10px;
  }
  .mt-taf-section { margin-top: 4px; margin-bottom: 12px; }
  .mt-section-title { font-size: 18px; font-weight: 700; margin-bottom: 6px; color: var(--mt-text); }
  .mt-sparks {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
  }
  .mt-sparks > div { background: var(--mt-spark-bg); border-radius: 6px; padding: 4px; min-width: 0; }

  /* SVG class hooks */
  .mt-tick        { stroke: var(--mt-tick); stroke-width: 1; }
  .mt-tick.major  { stroke: var(--mt-tick-major); stroke-width: 2; }
  .mt-cardinal    { fill: var(--mt-text-muted); }
  .mt-cardinal.main { fill: var(--mt-text); }
  .mt-compass-ring { fill: none; stroke: var(--mt-ring); stroke-width: 1; }
  .mt-runway-rect  { fill: var(--mt-runway-fill); stroke: var(--mt-runway-stroke); stroke-width: 1.5; }
  .mt-runway-dash  { stroke: var(--mt-runway-stroke); stroke-width: 1.5; }
  .mt-arrow        { fill: var(--mt-arrow); }
  .mt-arrow-line   { stroke: var(--mt-arrow); stroke-width: 3; }
  .mt-var-arc      { stroke: var(--mt-tick-major); stroke-width: 2; fill: none; }
  .mt-needle       { stroke: var(--mt-needle); }
  .mt-needle-gust  { stroke: var(--mt-needle-gust); }
  .mt-needle-hub   { fill: var(--mt-needle-hub-fill); stroke: var(--mt-needle-hub-stroke); stroke-width: 2; }
  .mt-grid         { stroke: var(--mt-grid-line); }
  .mt-axis         { fill: var(--mt-text-faint); }
  .mt-cloud ellipse { fill: var(--mt-cloud-fill); }
  .mt-badge-layer  { fill: var(--mt-badge-layer-bg); }
  .mt-badge-ceil   { fill: #22c55e; }
  .mt-badge-text   { fill: var(--mt-badge-text); }
  .mt-spark-line   { stroke: var(--mt-text); stroke-width: 1.5; }
  .mt-spark-chip   { fill: var(--mt-spark-chip-bg); stroke: var(--mt-spark-chip-border); stroke-width: 1; }
  .mt-speed-arrow  { fill: var(--mt-speed-arrow); }
  .mt-speed-arrow.gust { fill: var(--mt-speed-arrow-gust); }
`;

customElements.define("metar-taf-card", MetarTafCard);
console.info(
  "%c metar-taf-card %c v0.1.0 ",
  "color: white; background: #2563eb; font-weight: 700;",
  "color: #2563eb; background: #0a1628; font-weight: 700;",
);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "metar-taf-card",
  name: "METAR/TAF Card",
  description: "Reproduces the metar-taf.com display for a configured ICAO station",
});
console.info("%c METAR-TAF-CARD %c v0.1.0 ", "background:#0a1628;color:#fff", "background:#22c55e;color:#000");
