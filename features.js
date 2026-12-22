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
  WHEEL_VIOLATION_PRESETS,
  FIXED_PENALTIES,
  cryptoPick,
  cryptoRandInt,
  getDrinkMeta,
  escapeHtml
} from "./data.js";

let activeConfirmResolve = null;

function closeConfirmOverlay(result = false) {
  const el = document.getElementById("confirm-overlay");
  if (el) el.remove();
  document.removeEventListener("keydown", onConfirmKeydown);
  if (activeConfirmResolve) {
    const resolve = activeConfirmResolve;
    activeConfirmResolve = null;
    resolve(Boolean(result));
  }
}

function onConfirmKeydown(e) {
  if (e.key === "Escape") closeConfirmOverlay(false);
}

export function confirmAction({
  title = "Bitte bestätigen",
  message = "Möchtest du diese Aktion wirklich ausführen?",
  confirmText = "Bestätigen",
  cancelText = "Abbrechen",
  danger = false
} = {}) {
  if (activeConfirmResolve) closeConfirmOverlay(false);

  return new Promise((resolve) => {
    activeConfirmResolve = resolve;

    const overlay = document.createElement("div");
    overlay.id = "confirm-overlay";
    overlay.className = "confirm-overlay";
    overlay.innerHTML = `
      <div class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h3 id="confirm-title" class="confirm-title">${escapeHtml(title)}</h3>
        <p class="confirm-message">${escapeHtml(message)}</p>
        <div class="confirm-actions">
          <button type="button" class="btn btn-secondary" data-confirm="no">${escapeHtml(cancelText)}</button>
          <button type="button" class="btn ${danger ? "btn-danger-solid" : "btn-gold"}" data-confirm="yes">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    overlay.addEventListener("click", (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target === overlay || target.closest('[data-confirm="no"]')) {
        closeConfirmOverlay(false);
      } else if (target.closest('[data-confirm="yes"]')) {
        closeConfirmOverlay(true);
      }
    });

    document.addEventListener("keydown", onConfirmKeydown);
    document.body.appendChild(overlay);
    const focusTarget = overlay.querySelector(danger ? '[data-confirm="no"]' : '[data-confirm="yes"]');
    if (focusTarget) focusTarget.focus();
  });
}

function getPlayerInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getRoomPlayersArray(room) {
  const raw = room?.players || {};
  return Object.entries(raw).map(([id, player]) => ({ id, ...(player || {}) }));
}

export function openPlayerPickerModal({
  title = "Spieler auswählen",
  subtitle = "Wähle die Person aus:",
  excludeIds = [],
  confirmText = "Weitergeben",
  itemLabel = "dieses Element",
  onConfirmed
} = {}, { room, openModal, closeModal } = {}) {
  if (typeof openModal !== "function" || typeof closeModal !== "function") {
    throw new TypeError("openPlayerPickerModal benötigt openModal und closeModal.");
  }

  const candidates = getRoomPlayersArray(room).filter((player) => !excludeIds.includes(player.id));
  if (!candidates.length) {
    openModal({
      title,
      bodyHtml: `<div class="empty-state">Kein anderer Spieler verfügbar.</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
    });
    return;
  }

  let selectedId = null;

  openModal({
    title,
    bodyHtml: `
      <div class="text-xs dim">${escapeHtml(subtitle)}</div>
      <div id="player-pick-list" class="player-pick-list">
        ${candidates.map((player) => `
          <button type="button" class="player-pick-btn" data-pick-player-id="${escapeHtml(player.id)}">
            <span style="display:flex;align-items:center;gap:10px;">
              <span class="player-pick-avatar">${escapeHtml(getPlayerInitials(player.name))}</span>
              <span><strong>${escapeHtml(player.name)}</strong></span>
            </span>
            <span class="text-xs dim" data-pick-indicator>Auswählen</span>
          </button>
        `).join("")}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="player-pick-submit" class="btn btn-gold" disabled>${escapeHtml(confirmText)}</button>
    `
  });

  const listEl = document.getElementById("player-pick-list");
  const submitBtn = document.getElementById("player-pick-submit");

  listEl?.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest("[data-pick-player-id]");
    if (!btn) return;
    selectedId = btn.dataset.pickPlayerId;
    listEl.querySelectorAll("[data-pick-player-id]").forEach((el) => {
      const isSelected = el.dataset.pickPlayerId === selectedId;
      el.classList.toggle("is-selected", isSelected);
      const indicator = el.querySelector("[data-pick-indicator]");
      if (indicator) indicator.textContent = isSelected ? "Gewählt" : "Auswählen";
    });
    if (submitBtn) submitBtn.disabled = false;
  });

  submitBtn?.addEventListener("click", async () => {
    const target = candidates.find((player) => player.id === selectedId);
    if (!target) return;
    const ok = await confirmAction({
      title: "Übergabe bestätigen",
      message: `Willst du ${itemLabel} an ${target.name} geben?`,
      confirmText: `Ja, an ${target.name} geben`,
      cancelText: "Abbrechen"
    });
    if (!ok) return;
    closeModal();
    if (typeof onConfirmed === "function") {
      await onConfirmed(target);
    }
  });
}

function getWheelViolationOptions(state) {
  const activeRulesRaw = state.room?.fifo?.active || state.room?.activeRules || state.room?.fifoRules || [];
  const activeRules = Array.isArray(activeRulesRaw) ? activeRules : Object.values(activeRulesRaw);

  const activeItems = activeRules
    .filter(Boolean)
    .map((rule) => {
      const definition = FIFO_RULES.find((item) => item.id === (rule.ruleId || rule.id)) || rule;
      if (!definition.title) return null;
      const id = rule.id || rule.ruleId || definition.id || definition.title;
      return {
        value: `active:${id}`,
        label: definition.title,
        kind: "wheel",
        requiresNote: false
      };
    })
    .filter(Boolean);

  const presetItems = WHEEL_VIOLATION_PRESETS.map((violation) => ({
    value: `preset:${violation.id}`,
    label: violation.label,
    kind: "wheel",
    requiresNote: Boolean(violation.requiresNote)
  }));

  return { activeItems, presetItems };
}

export function openReportViolationModal({
  state,
  getRoomPlayersArray,
  openModal,
  closeModal,
  hasActiveYellowCard,
  bookCourtHistoryEntry,
  triggerWheelCourtCase
} = {}) {
  if (
    !state ||
    typeof getRoomPlayersArray !== "function" ||
    typeof openModal !== "function" ||
    typeof closeModal !== "function" ||
    typeof hasActiveYellowCard !== "function" ||
    typeof bookCourtHistoryEntry !== "function" ||
    typeof triggerWheelCourtCase !== "function"
  ) {
    throw new TypeError("openReportViolationModal benötigt die App-Abhängigkeiten.");
  }

  const players = getRoomPlayersArray();
  const { activeItems, presetItems } = getWheelViolationOptions(state);
  const playerOptions = players
    .map((player) => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`)
    .join("");

  const activeGroup = activeItems.length
    ? `<optgroup label="Aktive Zusatzregeln (Glücksrad)">
         ${activeItems.map((item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`).join("")}
       </optgroup>`
    : "";
  const presetGroup = `
    <optgroup label="Allgemeine Verstöße (Glücksrad)">
      ${presetItems.map((item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`).join("")}
    </optgroup>
  `;

  openModal({
    title: "Verstoß melden (Glücksrad)",
    bodyHtml: `
      <div class="text-xs dim" style="margin-bottom:12px;">
        Hier stehen nur Verstöße für das Glücksrad. Bei aktiver Gelber Karte gibt es statt Rad direkt +2 Punkte.
        Fix-Strafen (z. B. Verschütten) und Boni (z. B. Dresscode) liegen im separaten Admin-Menü.
      </div>
      <label class="field-label" for="report-player">Wen hat's erwischt?</label>
      <select id="report-player" class="input">${playerOptions}</select>

      <label class="field-label" for="report-reason" style="margin-top:10px;">Welcher Verstoß?</label>
      <select id="report-reason" class="input">${activeGroup}${presetGroup}</select>

      <div id="report-note-wrap" style="display:none;margin-top:10px;">
        <label class="field-label" for="report-note">Kurze Beschreibung</label>
        <input id="report-note" type="text" class="input" maxlength="80" placeholder="z. B. Glas nicht abgestellt" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="report-submit-btn" class="btn btn-danger-solid">Alarm auslösen</button>
    `
  });

  const reasonEl = document.getElementById("report-reason");
  const noteWrap = document.getElementById("report-note-wrap");
  const submitBtn = document.getElementById("report-submit-btn");
  const syncNoteVisibility = () => {
    const selected = [...activeItems, ...presetItems].find((item) => item.value === reasonEl?.value);
    if (noteWrap) noteWrap.style.display = selected?.requiresNote ? "block" : "none";
  };
  reasonEl?.addEventListener("change", syncNoteVisibility);
  syncNoteVisibility();

  submitBtn?.addEventListener("click", async () => {
    const targetId = document.getElementById("report-player")?.value;
    const rawValue = reasonEl?.value || "";
    const note = document.getElementById("report-note")?.value?.trim() || "";
    const target = players.find((player) => player.id === targetId);
    if (!target || !rawValue) return;

    const picked = [...activeItems, ...presetItems].find((item) => item.value === rawValue);
    if (!picked) return;

    const label = picked.requiresNote && note ? note : picked.label;
    const yellowActive = hasActiveYellowCard(target.id);
    const confirmed = await confirmAction({
      title: yellowActive ? "Gelbe Karte aktiv" : "Gerichts-Alarm starten?",
      message: yellowActive
        ? `${target.name} hat eine Gelbe Karte — statt Glücksrad gibt es sofort +2 Punkte für „${label}“. Einloggen?`
        : `Willst du „${label}“ gegen ${target.name} melden und das Gericht/Glücksrad auslösen?`,
      confirmText: yellowActive ? "+2 einloggen" : "Alarm auslösen",
      cancelText: "Abbrechen",
      danger: true
    });
    if (!confirmed) return;

    closeModal();
    if (yellowActive) {
      await bookCourtHistoryEntry({
        playerId: target.id,
        playerName: target.name,
        reason: `${label} (Gelbe Karte)`,
        kind: "yellow_card_hit",
        points: 2,
        handicap: 0,
        clearsYellowCard: true
      });
      return;
    }

    await triggerWheelCourtCase({
      targetId: target.id,
      targetName: target.name,
      reason: label,
      kind: "wheel"
    });
  });
}

export function openFixedPenaltyModal({
  getRoomPlayersArray,
  openModal,
  closeModal,
  bookCourtHistoryEntry
} = {}) {
  if (
    typeof getRoomPlayersArray !== "function" ||
    typeof openModal !== "function" ||
    typeof closeModal !== "function" ||
    typeof bookCourtHistoryEntry !== "function"
  ) {
    throw new TypeError("openFixedPenaltyModal benötigt die App-Abhängigkeiten.");
  }

  const players = getRoomPlayersArray();
  openModal({
    title: "Fix-Strafe buchen (kein Rad)",
    bodyHtml: `
      <div class="text-xs dim" style="margin-bottom:12px;">
        Wird direkt ohne Alarm und ohne Glücksrad in der Gerichts-Historie verbucht.
      </div>
      <label class="field-label" for="fixed-player">Spieler</label>
      <select id="fixed-player" class="input">
        ${players.map((player) => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`).join("")}
      </select>

      <label class="field-label" for="fixed-type" style="margin-top:10px;">Fix-Strafe</label>
      <select id="fixed-type" class="input">
        ${FIXED_PENALTIES.map((penalty) => `
          <option value="${escapeHtml(penalty.id)}">${escapeHtml(penalty.label)} (+${penalty.points} Pkt)</option>
        `).join("")}
      </select>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="fixed-submit-btn" class="btn btn-gold">Strafe einloggen</button>
    `
  });

  document.getElementById("fixed-submit-btn")?.addEventListener("click", async () => {
    const targetId = document.getElementById("fixed-player")?.value;
    const penaltyId = document.getElementById("fixed-type")?.value;
    const target = players.find((player) => player.id === targetId);
    const penalty = FIXED_PENALTIES.find((item) => item.id === penaltyId);
    if (!target || !penalty) return;

    const confirmed = await confirmAction({
      title: "Fix-Strafe einloggen",
      message: `${target.name}: „${penalty.label}“ (+${penalty.points} Punkt${penalty.points === 1 ? "" : "e"}, kein Rad) verbindlich verbuchen?`,
      confirmText: "Ja, verbuchen",
      cancelText: "Abbrechen"
    });
    if (!confirmed) return;

    closeModal();
    await bookCourtHistoryEntry({
      playerId: target.id,
      playerName: target.name,
      reason: penalty.label,
      kind: "fixed",
      points: penalty.points,
      handicap: penalty.handicap || 0
    });
  });
}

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
export function buildGolfFlagSvg(num, status = "upcoming", opts = {}) {
  const colors = {
    done: {
      flag: "#1f9d68",
      flagStroke: "#6ee7b7",
      pole: "#e0bc56",
      cup: "#145339",
      text: "#052015",
      ring: "rgba(110, 231, 183, 0.25)"
    },
    active: {
      flag: "#d8b44e",
      flagStroke: "#f3dd92",
      pole: "#f3dd92",
      cup: "#2b240c",
      text: "#181406",
      ring: "rgba(216, 180, 78, 0.34)"
    },
    upcoming: {
      flag: "#13291e",
      flagStroke: "#9d833b",
      pole: "#c2a552",
      cup: "#0c1a13",
      text: "#e9dec0",
      ring: "rgba(157, 131, 59, 0.16)"
    }
  };
  const palette = colors[status] || colors.upcoming;
  const isMap = opts.size === "map";
  const width = isMap ? 36 : 46;
  const height = isMap ? 44 : 54;

  return `
    <svg class="golf-flag-svg" width="${width}" height="${height}" viewBox="0 0 46 54" fill="none" aria-hidden="true">
      ${status === "active"
        ? `<ellipse cx="16" cy="46" rx="12" ry="4.5" fill="${palette.ring}" stroke="${palette.flag}" stroke-width="1" />`
        : ""}
      <ellipse cx="16" cy="46" rx="7.5" ry="3" fill="${palette.cup}" stroke="${palette.pole}" stroke-width="1.4" />
      <line x1="16" y1="45" x2="16" y2="7" stroke="${palette.pole}" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="16" cy="6.5" r="2.2" fill="${palette.pole}" />
      <path d="M17.2 8.5 H39.5 C40.8 8.5 41.5 9.6 41 10.8 L37.8 18 L41 25.2 C41.5 26.4 40.8 27.5 39.5 27.5 H17.2 Z"
            fill="${palette.flag}" stroke="${palette.flagStroke}" stroke-width="1.4" stroke-linejoin="round" />
      <text x="27.5" y="21.8" text-anchor="middle" font-size="12.5" font-weight="800"
            font-family="system-ui, -apple-system, sans-serif" fill="${palette.text}">${escapeHtml(String(num))}</text>
      ${opts.isCurrentPlayer
        ? `<circle cx="16" cy="45.5" r="3" fill="#f5e6ad" stroke="#0b1a12" stroke-width="1.4" />`
        : ""}
    </svg>
  `;
}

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
      const hasPin = typeof hole.lat === "number" && typeof hole.lng === "number";
      const shortName = hole.name.length > 13 ? `${hole.name.slice(0, 12)}…` : hole.name;
      const status = hole.evaluated ? "done" : isSelected ? "active" : "upcoming";
      const flag = buildGolfFlagSvg(hole.order ?? hole.number ?? "", status, {
        isCurrentPlayer: Boolean(hole.checkIns?.[myPid])
      });

      return `
        <g class="course-node" data-action="select-map-hole" data-hole-id="${escapeHtml(hole.id)}">
          <g transform="translate(${x - 23} ${y - 27})">${flag}</g>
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

function createGolfMapIcon(L, holeNumber, status, isCurrentPlayer = false) {
  return L.divIcon({
    className: "golf-leaflet-flag",
    html: buildGolfFlagSvg(holeNumber, status, { size: "map", isCurrentPlayer }),
    iconSize: [36, 44],
    iconAnchor: [13, 37],
    popupAnchor: [4, -34]
  });
}

export function isLeafletAvailable() {
  return typeof window !== "undefined" && typeof window.L !== "undefined";
}

export function ensureLeafletMap(slotEl, { holes, expandedHoleId, myPid, onHoleClick, onMapClick }) {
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
    const status = h.evaluated ? "done" : h.id === expandedHoleId ? "active" : "upcoming";
    const icon = createGolfMapIcon(
      L,
      h.order ?? h.number ?? "",
      status,
      Boolean(myPid && h.checkIns?.[myPid])
    );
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