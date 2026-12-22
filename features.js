/* =========================================================
   PUB GOLF — Etappe 2 Hilfsmodule
   Hybrid-Karte (Golfplatz-SVG + Leaflet/OSM), 5-Schritte-Leiste,
   12-Felder-Glücksrad-SVG & FIFO-Zufallslogik
========================================================= */
import {
  FIFO_RULES,
  FIFO_CATEGORY_LABELS,
  TABU_PRESETS,
  WHEEL_SLICES,
  cryptoPick,
  cryptoRandInt,
  getDrinkMeta,
  escapeHtml
} from "./data.js";

/* =========================================================
   5-SCHRITTE-FLOW LEISTE
========================================================= */
export function renderStepBar({ checkedIn, ruleDone, fifoEnabled, cardsEnabled, locked, evaluated }) {
  const steps = [
    { key: "checkin", label: "Check-in", done: checkedIn },
    { key: "rule", label: fifoEnabled ? "Regel" : "Regel (aus)", done: !fifoEnabled || ruleDone },
    { key: "cards", label: cardsEnabled ? "Karten*" : "Karten (aus)", done: !cardsEnabled },
    { key: "drink", label: "Trinken", done: locked },
    { key: "eval", label: "Auswerten", done: evaluated }
  ];

  // Erster offener Schritt gilt als aktiv
  let activeAssigned = false;
  const html = steps
    .map((s) => {
      let cls = "step-pill";
      if (s.done) {
        cls += " is-done";
      } else if (!activeAssigned && (s.key !== "cards" || !cardsEnabled)) {
        cls += " is-active";
        activeAssigned = true;
      }
      return `<div class="${cls}">${escapeHtml(s.label)}</div>`;
    })
    .join("");

  return `<div class="step-bar" aria-label="Ablauf am Loch">${html}</div>`;
}

/* =========================================================
   STILISIERTE GOLFPLATZ-ROUTE (SVG)
========================================================= */
export function buildCourseSvg(holes, expandedHoleId, myPid) {
  if (!holes || holes.length === 0) {
    return `<div class="empty-state" style="padding:18px;">Lege Löcher an, um deinen Kurs zu sehen.</div>`;
  }

  const width = 600;
  const padX = 54;
  const count = holes.length;
  const rowHeight = count > 6 ? 110 : 120;
  const rows = Math.ceil(count / 4);
  const height = Math.max(155, rows * rowHeight + 36);

  // Serpentinen-Layout: bis zu 4 Löcher pro Reihe
  const points = holes.map((h, i) => {
    const row = Math.floor(i / 4);
    const colRaw = i % 4;
    const colsInRow = Math.min(4, count - row * 4);
    const usableW = width - padX * 2;
    const stepX = colsInRow > 1 ? usableW / (colsInRow - 1) : 0;
    const col = row % 2 === 0 ? colRaw : (colsInRow - 1 - colRaw);
    const x = colsInRow === 1 ? width / 2 : padX + col * stepX;
    const wave = row % 2 === 0 ? (colRaw % 2 === 0 ? -10 : 12) : (colRaw % 2 === 0 ? 12 : -10);
    const y = 66 + row * rowHeight + wave;
    return { x, y, hole: h };
  });

  // Geschwungener Fairway-Pfad
  let pathD = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    pathD += ` Q ${cx} ${prev.y - 18}, ${curr.x} ${curr.y}`;
  }

  const nodesSvg = points
    .map(({ x, y, hole }) => {
      const isSelected = hole.id === expandedHoleId;
      const myLocked = Boolean(hole.scores?.[myPid]?.locked);
      const hasPin = typeof hole.lat === "number" && typeof hole.lng === "number";
      const fill = hole.evaluated
        ? "#1f7a52"
        : isSelected
          ? "#eac95c"
          : myLocked
            ? "#34a874"
            : "#162921";
      const stroke = isSelected ? "#fff" : hole.evaluated ? "#7ce0af" : "#d4af37";
      const textFill = isSelected ? "#0b120e" : "#f3f6f4";
      const shortName = hole.name.length > 13 ? `${hole.name.slice(0, 12)}…` : hole.name;

      return `
        <g class="course-node" data-action="select-map-hole" data-hole-id="${escapeHtml(hole.id)}">
          ${isSelected ? `<circle cx="${x}" cy="${y}" r="26" fill="rgba(234,201,92,0.16)" />` : ""}
          <circle cx="${x}" cy="${y}" r="18" fill="${fill}" stroke="${stroke}" stroke-width="${isSelected ? 3 : 2}" />
          <text x="${x}" y="${y + 5}" text-anchor="middle" fill="${textFill}" font-size="13" font-weight="800">${hole.order}</text>
          ${hasPin ? `<circle cx="${x + 14}" cy="${y - 14}" r="4.5" fill="#48a9ff" stroke="#08110c" stroke-width="1.5" />` : ""}
          <text x="${x}" y="${y + 34}" text-anchor="middle" fill="#dce7e1" font-size="11" font-weight="600">${escapeHtml(shortName)}</text>
          <text x="${x}" y="${y + 47}" text-anchor="middle" fill="#7c9186" font-size="10">${escapeHtml(getDrinkMeta(hole.drinkCategory).label)} · P${hole.par}</text>
        </g>
      `;
    })
    .join("");

  return `
    <div class="course-svg-wrap">
      <svg class="course-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Golfplatz-Route">
        <path d="${pathD}" fill="none" stroke="rgba(52,168,116,0.22)" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${pathD}" fill="none" stroke="rgba(212,175,55,0.55)" stroke-width="2.5" stroke-dasharray="6 7" stroke-linecap="round" />
        ${nodesSvg}
      </svg>
    </div>
  `;
}

/* =========================================================
   LEAFLET / OPENSTREETMAP CONTROLLER (FLACKERFREI)
========================================================= */
let leafletMap = null;
let leafletContainer = null;
let markersLayer = null;
let gpsMarker = null;
let currentPinHandler = null;
let hasAutoFitted = false;

export function isLeafletAvailable() {
  return typeof window !== "undefined" && typeof window.L !== "undefined";
}

export function ensureLeafletMap(slotEl, { holes, expandedHoleId, onHoleClick, onMapClick }) {
  if (!isLeafletAvailable() || !slotEl) return false;
  const L = window.L;
  currentPinHandler = onMapClick;

  if (!leafletContainer) {
    leafletContainer = document.createElement("div");
    leafletContainer.className = "leaflet-map-box";
  }

  if (leafletContainer.parentNode !== slotEl) {
    slotEl.innerHTML = "";
    slotEl.appendChild(leafletContainer);
  }

  if (!leafletMap) {
    const firstPin = holes.find((h) => typeof h.lat === "number" && typeof h.lng === "number");
    const center = firstPin ? [firstPin.lat, firstPin.lng] : [48.1351, 11.5820];
    leafletMap = L.map(leafletContainer, {
      center,
      zoom: firstPin ? 15 : 13,
      zoomControl: true
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap"
    }).addTo(leafletMap);

    markersLayer = L.layerGroup().addTo(leafletMap);
    leafletMap.on("click", (ev) => {
      if (typeof currentPinHandler === "function") {
        currentPinHandler(ev.latlng.lat, ev.latlng.lng);
      }
    });
    hasAutoFitted = Boolean(firstPin);
  }

  // Layer neu aufbauen (ohne Karte neu zu erstellen)
  markersLayer.clearLayers();
  const coords = [];

  holes.forEach((h) => {
    if (typeof h.lat !== "number" || typeof h.lng !== "number") return;
    coords.push([h.lat, h.lng]);
    const cls = h.id === expandedHoleId ? "is-active" : h.evaluated ? "is-done" : "";
    const icon = L.divIcon({
      className: "",
      html: `<div class="pg-marker ${cls}">${h.order}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });
    const m = L.marker([h.lat, h.lng], { icon });
    m.bindTooltip(`Loch ${h.order}: ${h.name}`, { direction: "top", offset: [0, -14] });
    m.on("click", () => {
      if (typeof onHoleClick === "function") onHoleClick(h.id);
    });
    m.addTo(markersLayer);
  });

  if (coords.length >= 2) {
    L.polyline(coords, {
      color: "#d4af37",
      weight: 3,
      opacity: 0.78,
      dashArray: "7 8"
    }).addTo(markersLayer);
  }

  if (!hasAutoFitted && coords.length > 0) {
    hasAutoFitted = true;
    if (coords.length === 1) leafletMap.setView(coords[0], 16);
    else leafletMap.fitBounds(coords, { padding: [36, 36] });
  }

  setTimeout(() => {
    if (leafletMap) leafletMap.invalidateSize();
  }, 60);

  return true;
}

export function setLeafletPinningClass(active) {
  if (leafletContainer) leafletContainer.classList.toggle("is-pinning", Boolean(active));
}

export function fitLeafletToHoles(holes) {
  if (!leafletMap || !isLeafletAvailable()) return false;
  const coords = holes
    .filter((h) => typeof h.lat === "number" && typeof h.lng === "number")
    .map((h) => [h.lat, h.lng]);
  if (coords.length === 0) return false;
  if (coords.length === 1) leafletMap.setView(coords[0], 16);
  else leafletMap.fitBounds(coords, { padding: [36, 36] });
  return true;
}

export function locateUserOnMap(onResult, onError) {
  if (!navigator.geolocation) {
    onError?.("Standort wird auf diesem Gerät nicht unterstützt.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      if (leafletMap && isLeafletAvailable()) {
        const L = window.L;
        if (gpsMarker) gpsMarker.remove();
        gpsMarker = L.marker([latitude, longitude], {
          icon: L.divIcon({
            className: "",
            html: `<div class="pg-gps-dot"></div>`,
            iconSize: [14, 14],
            iconAnchor: [7, 7]
          })
        }).addTo(leafletMap);
        leafletMap.setView([latitude, longitude], 16);
      }
      onResult?.(latitude, longitude);
    },
    () => onError?.("Standortfreigabe abgelehnt oder nicht verfügbar."),
    { enableHighAccuracy: true, timeout: 9000 }
  );
}

/* =========================================================
   FIFO-REGEL-AUSWAHLLOGIK (SPRACHREGEL-LIMIT = MAX. 1)
========================================================= */
export function pickNextFifoRule(activeRules = [], maxSlots = 2) {
  if (maxSlots <= 0) return { error: "FIFO-Regeln sind im Setup auf 0 (Aus) gestellt." };

  const current = Array.isArray(activeRules) ? activeRules : [];
  // Welche Regeln bleiben erhalten, falls der älteste Slot rausfliegt?
  const remaining = current.length >= maxSlots ? current.slice(current.length - maxSlots + 1) : current;
  const remainingIds = new Set(remaining.map((r) => r.ruleId));
  const currentIds = new Set(current.map((r) => r.ruleId));

  const languageStillActive = remaining.some((entry) => {
    const def = FIFO_RULES.find((r) => r.id === entry.ruleId);
    return Boolean(def?.isLanguage);
  });

  const candidates = FIFO_RULES.filter((r) => {
    if (currentIds.has(r.id) || remainingIds.has(r.id)) return false;
    if (languageStillActive && r.isLanguage) return false;
    return true;
  });

  const chosen = cryptoPick(candidates);
  if (!chosen) return { error: "Keine freie Zusatzregel mehr verfügbar." };
  return { rule: chosen };
}

export function canAddManualFifoRule(ruleId, activeRules = [], maxSlots = 2) {
  if (maxSlots <= 0) return { ok: false, reason: "FIFO-Regeln sind im Setup auf 0 (Aus) gestellt." };
  const def = FIFO_RULES.find((r) => r.id === ruleId);
  if (!def) return { ok: false, reason: "Regel nicht gefunden." };

  const current = Array.isArray(activeRules) ? activeRules : [];
  if (current.some((r) => r.ruleId === ruleId)) {
    return { ok: false, reason: "Diese Regel ist bereits aktiv." };
  }

  const remaining = current.length >= maxSlots ? current.slice(current.length - maxSlots + 1) : current;
  const languageStillActive = remaining.some((entry) => {
    const d = FIFO_RULES.find((r) => r.id === entry.ruleId);
    return Boolean(d?.isLanguage);
  });

  if (def.isLanguage && languageStillActive) {
    return { ok: false, reason: "Max. 1 Sprachregel gleichzeitig aktiv (erst entfernen oder warten)." };
  }

  return { ok: true, rule: def };
}

export function pickRandomTabuWords() {
  return [...cryptoPick(TABU_PRESETS)];
}

export function getFifoCategoryLabel(cat) {
  return FIFO_CATEGORY_LABELS[cat] || cat;
}

/* =========================================================
   12-FELDER-GLÜCKSRAD (SVG + EXAKTE ZIELWINKEL-MATHEMATIK)
   Slice i liegt bei [i*30° - 90°, (i+1)*30° - 90°] (ab 12 Uhr im Uhrzeigersinn)
========================================================= */
export function buildWheelSvg() {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const r = 136;
  const n = WHEEL_SLICES.length;
  const step = 360 / n;

  const slicesHtml = WHEEL_SLICES.map((s, i) => {
    const startDeg = i * step - 90;
    const endDeg = (i + 1) * step - 90;
    const startRad = (startDeg * Math.PI) / 180;
    const endRad = (endDeg * Math.PI) / 180;

    const x1 = cx + r * Math.cos(startRad);
    const y1 = cy + r * Math.sin(startRad);
    const x2 = cx + r * Math.cos(endRad);
    const y2 = cy + r * Math.sin(endRad);

    const midClockDeg = i * step + step / 2; // 0° = 12 Uhr, im Uhrzeigersinn
    const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    return `
      <g>
        <path d="${d}" fill="${s.color}" stroke="rgba(10,16,14,0.85)" stroke-width="2" />
        <g transform="rotate(${midClockDeg}, ${cx}, ${cy})">
          <text x="${cx}" y="${cy - 98}" text-anchor="middle" font-size="18">${s.emoji}</text>
          <text x="${cx}" y="${cy - 76}" text-anchor="middle" fill="#f7faf8" font-size="10.5" font-weight="800" letter-spacing="0.02em">${escapeHtml(s.short)}</text>
        </g>
      </g>
    `;
  }).join("");

  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="12-Felder-Glücksrad">${slicesHtml}</svg>`;
}

export function computeWheelSpinTarget() {
  const targetSliceIdx = cryptoRandInt(0, WHEEL_SLICES.length - 1);
  const step = 360 / WHEEL_SLICES.length; // 30°
  const jitter = cryptoRandInt(-9, 9);     // sicher innerhalb des Keils bleiben
  const centerClock = targetSliceIdx * step + step / 2;
  const landingOffset = (360 - centerClock + jitter + 360) % 360;
  const fullTurns = 360 * cryptoRandInt(5, 7);
  return {
    targetSliceIdx,
    slice: WHEEL_SLICES[targetSliceIdx],
    targetRotation: fullTurns + landingOffset
  };
}