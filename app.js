/* =========================================================
   PUB GOLF — Etappe 2 Vollständiges Kernmodul
   Hybrid-Karte (SVG + Leaflet/OSM + Pinning), 5-Schritte-Flow,
   3-Phasen-Bucket-Shift, FIFO-Regelboard (21 Regeln),
   🚨 Petzen, synchronisiertes 12-Felder-Glücksrad & Admin-Undo
========================================================= */
import {
  DEFAULT_SETTINGS,
  DRINK_CATEGORIES,
  DRINK_ORDER,
  BASIC_RULES,
  TEST_HOLES,
  FIFO_RULES,
  TABU_PRESETS,
  WHEEL_SLICES,
  DIRECT_PENALTIES,
  getFifoRule,
  cryptoPick,
  generateRoomCode,
  generateId,
  getDrinkMeta,
  isShotHole,
  calcHoleDrinkScore,
  calcSkipScore,
  calcMaxCountedSips,
  buildSipTableRows,
  createPlayerRecord,
  getHolePreload,
  getPendingHandicap,
  getAfterNextHandicap,
  computeShiftedBuckets,
  buildBuddyPairs,
  normalizeRoomCode,
  formatScore,
  formatTime,
  getInitials,
  escapeHtml,
  getSortedHoles,
  computeStandings
} from "./data.js";

import {
  renderStepBar,
  buildCourseSvg,
  isLeafletAvailable,
  ensureLeafletMap,
  setLeafletPinningClass,
  fitLeafletToHoles,
  locateUserOnMap,
  pickNextFifoRule,
  canAddManualFifoRule,
  pickRandomTabuWords,
  getFifoCategoryLabel,
  buildWheelSvg,
  computeWheelSpinTarget
} from "./features.js";

/* =========================================================
   LOCAL STORAGE KEYS
========================================================= */
const LS_SESSION = "pg_session_v1";
const LS_HOST_ROOMS = "pg_host_rooms_v1";
const LS_DRAFTS = "pg_drafts_v1";
const LS_TAB = "pg_last_tab_v1";
const LS_MAP_MODE = "pg_map_mode_v1";

/* =========================================================
   APP STATE
========================================================= */
let fb = null;
let roomUnsub = null;
let connectedUnsub = null;
let wheelFinalizeTimer = null;

const state = {
  roomCode: null,
  playerId: null,
  actingPlayerId: null,
  isHost: false,
  room: null,
  tab: "route",
  mapMode: "course", // "course" | "street"
  pinMode: null,     // null | { mode: "new" } | { mode: "move", holeId }
  online: null,
  expandedHoleId: null,
  lastEvaluatedSeen: new Set(),
  initialSnapshotDone: false,
  // Gericht & Glücksrad (lokale Anzeige-Synchronisierung)
  courtOpenManual: false,
  dismissedCaseId: null,
  lastSeenCaseId: null,
  lastSeenSpinId: null,
  renderedCourtKey: null,
  activeSpinAnimId: null,
  wheelRotationDeg: 0,
  showAllFifoPool: false
};

/* =========================================================
   STORAGE & DOM HELPERS
========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function saveSession(roomCode, playerId) {
  writeJson(LS_SESSION, { roomCode, playerId });
}

function clearSession() {
  try { localStorage.removeItem(LS_SESSION); } catch {}
}

function getHostRooms() {
  return readJson(LS_HOST_ROOMS, {});
}

function markRoomAsHost(roomCode, hostPlayerId) {
  const map = getHostRooms();
  map[roomCode] = { hostPlayerId, savedAt: Date.now() };
  writeJson(LS_HOST_ROOMS, map);
}

function isLocalHostFor(roomCode) {
  return Boolean(getHostRooms()[roomCode]);
}

function effectivePlayerId() {
  return state.actingPlayerId || state.playerId;
}

function isSwitched() {
  return Boolean(state.isHost && state.actingPlayerId && state.actingPlayerId !== state.playerId);
}

function getEffectivePlayer() {
  return state.room?.players?.[effectivePlayerId()] || null;
}

function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(state.room?.settings || {}) };
}

function getActiveFifoList() {
  const raw = state.room?.fifo?.active;
  return Array.isArray(raw) ? raw.filter(Boolean) : [];
}

function getActivePlayerEntries() {
  return Object.entries(state.room?.players || {})
    .filter(([, p]) => p && !p.removed && !p.paused)
    .map(([id, p]) => ({ id, ...p }));
}

function getLatestRuleChooserId() {
  const holes = getSortedHoles(state.room).filter((h) => h.evaluated && h.bossId);
  if (holes.length > 0) {
    const lastBoss = holes[holes.length - 1].bossId;
    const p = state.room?.players?.[lastBoss];
    if (p && !p.removed && !p.paused) return lastBoss;
  }
  return state.room?.meta?.hostPlayerId || null;
}

function draftKey(holeId, pid = effectivePlayerId()) {
  return `${state.roomCode}__${pid}__${holeId}`;
}

function getDraftSips(holeId, pid = effectivePlayerId()) {
  const drafts = readJson(LS_DRAFTS, {});
  const val = drafts[draftKey(holeId, pid)];
  return typeof val === "number" ? val : null;
}

function setDraftSips(holeId, sips, pid = effectivePlayerId()) {
  const drafts = readJson(LS_DRAFTS, {});
  if (sips === null) delete drafts[draftKey(holeId, pid)];
  else drafts[draftKey(holeId, pid)] = sips;
  writeJson(LS_DRAFTS, drafts);
}

/* =========================================================
   FEEDBACK: VIBRATION, PULSE, TOAST, BANNER
========================================================= */
function triggerFeedback(type = "gold") {
  try {
    if (navigator.vibrate) {
      if (type === "danger") navigator.vibrate([120, 60, 160]);
      else if (type === "green") navigator.vibrate([45, 35, 65]);
      else navigator.vibrate(50);
    }
  } catch {}
  const el = $("#pulse-overlay");
  if (!el) return;
  el.classList.remove("pulse-gold", "pulse-danger", "pulse-green");
  void el.offsetWidth;
  el.classList.add(type === "danger" ? "pulse-danger" : type === "green" ? "pulse-green" : "pulse-gold");
}

function showToast(msg, kind = "") {
  const root = $("#toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

function showBanner(title, text, danger = false) {
  const root = $("#banner-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `alert-banner ${danger ? "danger" : ""}`;
  el.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span>`;
  root.appendChild(el);
  setTimeout(() => el.remove(), 4600);
}

/* =========================================================
   STANDARD MODAL HELPER
========================================================= */
let activeModalCloseable = true;

function openModal({ title, bodyHtml, footerHtml = "", closeable = true, onMount = null }) {
  const root = $("#modal-root");
  activeModalCloseable = closeable;
  root.innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop"></div>
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-header">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        ${closeable ? `<button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">✕</button>` : ""}
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
    </div>
  `;
  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  if (typeof onMount === "function") onMount(root);
}

function closeModal() {
  const root = $("#modal-root");
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
}

/* =========================================================
   FIREBASE INITIALISIERUNG
========================================================= */
async function initFirebase() {
  const cfg = window.FIREBASE_CONFIG;
  const ver = window.FIREBASE_SDK_VERSION || "13.5.1";
  if (!cfg || !cfg.databaseURL || cfg.apiKey === "DEIN_API_KEY") {
    throw new Error("config.js ist noch nicht ausgefüllt.");
  }
  const [appMod, dbMod] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${ver}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${ver}/firebase-database.js`)
  ]);
  const app = appMod.initializeApp(cfg);
  const db = dbMod.getDatabase(app);
  fb = {
    db,
    ref: dbMod.ref,
    get: dbMod.get,
    set: dbMod.set,
    update: dbMod.update,
    push: dbMod.push,
    onValue: dbMod.onValue,
    runTransaction: dbMod.runTransaction,
    remove: dbMod.remove
  };

  if (connectedUnsub) connectedUnsub();
  connectedUnsub = fb.onValue(fb.ref(db, ".info/connected"), (snap) => {
    state.online = Boolean(snap.val());
    updateSyncDot();
  });
}

function updateSyncDot() {
  const dot = $("#sync-dot");
  if (!dot) return;
  dot.classList.remove("online", "offline");
  if (state.online === true) dot.classList.add("online");
  else if (state.online === false) dot.classList.add("offline");
}

function roomRef(subPath = "") {
  const clean = subPath ? `/${subPath.replace(/^\/+/, "")}` : "";
  return fb.ref(fb.db, `rooms/${state.roomCode}${clean}`);
}

async function addFeed(type, text, explicitByHost = false) {
  if (!state.roomCode || !fb) return;
  const byHost = explicitByHost || isSwitched();
  let finalText = text;
  if (byHost && isSwitched() && !text.startsWith("Host hat für")) {
    const pName = getEffectivePlayer()?.name || "Spieler";
    finalText = `Host hat für ${pName} gehandelt: ${text}`;
  }
  await fb.push(roomRef("liveFeed"), {
    ts: Date.now(),
    type,
    text: finalText,
    byHost: Boolean(byHost)
  });
}

/* =========================================================
   RAUM-ABONNEMENT
========================================================= */
function subscribeRoom(roomCode) {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  state.roomCode = roomCode;
  state.initialSnapshotDone = false;
  state.lastEvaluatedSeen = new Set();
  state.lastSeenCaseId = null;
  state.lastSeenSpinId = null;
  state.renderedCourtKey = null;

  roomUnsub = fb.onValue(
    fb.ref(fb.db, `rooms/${roomCode}`),
    (snap) => {
      const data = snap.val();
      if (!data || !data.meta) {
        showToast("Raum nicht gefunden oder gelöscht.", "error");
        logoutLocal();
        return;
      }

      const holes = getSortedHoles(data);
      const activeCase = data.court?.activeCase || null;

      if (!state.initialSnapshotDone) {
        for (const h of holes) {
          if (h.evaluated) state.lastEvaluatedSeen.add(h.id);
        }
        state.lastSeenCaseId = activeCase?.caseId || null;
        state.lastSeenSpinId = activeCase?.spinId || null;
        state.initialSnapshotDone = true;
      } else {
        // Neue Loch-Auswertungen
        for (const h of holes) {
          if (h.evaluated && !state.lastEvaluatedSeen.has(h.id)) {
            state.lastEvaluatedSeen.add(h.id);
            const winners = (h.winnerIds || []).map((id) => data.players?.[id]?.name).filter(Boolean);
            const txt = winners.length > 0
              ? `Loch-Sieger: ${winners.join(", ")} (+1 Krone)`
              : "Alle Spieler haben abgeschlossen.";
            showBanner(`Loch ${h.order}: ${h.name} ausgewertet`, txt, false);
            triggerFeedback("green");
          }
        }
        // Neuer 🚨 Petzen-Alarm -> überall öffnen
        if (activeCase?.caseId && activeCase.caseId !== state.lastSeenCaseId) {
          state.lastSeenCaseId = activeCase.caseId;
          state.dismissedCaseId = null;
          const accName = data.players?.[activeCase.accusedId]?.name || "Spieler";
          showBanner(`🚨 Alarm! ${accName} wurde gepetzt`, activeCase.reason || "Regelverstoß", true);
          triggerFeedback("danger");
        }
        if (activeCase?.spinId && activeCase.spinId !== state.lastSeenSpinId) {
          state.lastSeenSpinId = activeCase.spinId;
          state.dismissedCaseId = null;
        }
        if (!activeCase) {
          state.lastSeenCaseId = null;
          state.lastSeenSpinId = null;
          state.activeSpinAnimId = null;
        }
      }

      state.room = data;
      state.isHost = isLocalHostFor(roomCode) || (Boolean(state.playerId) && data.meta.hostPlayerId === state.playerId);

      if (!state.playerId || !data.players?.[state.playerId]) {
        if (state.isHost && data.meta.hostPlayerId && data.players?.[data.meta.hostPlayerId]) {
          state.playerId = data.meta.hostPlayerId;
          saveSession(roomCode, state.playerId);
        } else {
          showToast("Dein Spielerprofil wurde nicht gefunden.", "error");
          logoutLocal();
          return;
        }
      }

      if (state.actingPlayerId && !data.players?.[state.actingPlayerId]) {
        state.actingPlayerId = null;
      }

      if (!state.expandedHoleId || !data.holes?.[state.expandedHoleId]) {
        const nextOpen = holes.find((h) => !h.evaluated) || holes[0];
        state.expandedHoleId = nextOpen ? nextOpen.id : null;
      }

      showAppScreen();
      renderAll();
      syncCourtOverlay();
    },
    (err) => {
      console.error("Firebase Listener Fehler:", err);
      showToast("Verbindungsfehler zur Datenbank.", "error");
    }
  );
}

function showAuthScreen() {
  $("#auth-screen").classList.remove("hidden");
  $("#app-screen").classList.add("hidden");
}

function showAppScreen() {
  $("#auth-screen").classList.add("hidden");
  $("#app-screen").classList.remove("hidden");
}

function logoutLocal() {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  if (wheelFinalizeTimer) {
    clearTimeout(wheelFinalizeTimer);
    wheelFinalizeTimer = null;
  }
  clearSession();
  state.roomCode = null;
  state.playerId = null;
  state.actingPlayerId = null;
  state.isHost = false;
  state.room = null;
  state.expandedHoleId = null;
  state.pinMode = null;
  state.courtOpenManual = false;
  state.dismissedCaseId = null;
  state.renderedCourtKey = null;
  closeModal();
  hideCourtOverlay();
  showAuthScreen();
}

/* =========================================================
   AUTH-AKTIONEN
========================================================= */
function setAuthError(msg = "") {
  const el = $("#auth-error");
  if (!msg) {
    el.classList.add("hidden");
    el.textContent = "";
  } else {
    el.textContent = msg;
    el.classList.remove("hidden");
  }
}

async function handleCreateRoom(e) {
  e.preventDefault();
  setAuthError("");
  const roomCode = normalizeRoomCode($("#create-code").value);
  const name = $("#create-name").value.trim();
  const pin = $("#create-pin").value.trim();
  const isNonAlcoholic = $("#create-non-alcoholic").checked;

  if (roomCode.length < 3) return setAuthError("Raum-Code muss mind. 3 Zeichen haben.");
  if (!name) return setAuthError("Bitte gib deinen Namen ein.");
  if (!/^\d{4}$/.test(pin)) return setAuthError("Die Admin-PIN muss genau 4 Ziffern haben.");

  try {
    const existing = await fb.get(fb.ref(fb.db, `rooms/${roomCode}/meta`));
    if (existing.exists()) {
      return setAuthError(`Der Raum-Code „${roomCode}“ existiert bereits. Nutze „Neu“.`);
    }

    const hostPlayerId = generateId("p");
    const initialRoom = {
      meta: {
        createdAt: Date.now(),
        status: "setup",
        routeLocked: false,
        currentHoleId: null,
        hostPlayerId,
        adminPin: pin
      },
      settings: { ...DEFAULT_SETTINGS },
      players: {
        [hostPlayerId]: createPlayerRecord(name, isNonAlcoholic)
      },
      holes: {},
      fifo: { active: [] },
      court: { activeCase: null, history: {} },
      liveFeed: {
        [generateId("ev")]: {
          ts: Date.now(),
          type: "room",
          text: `${name} hat den Raum ${roomCode} erstellt.`,
          byHost: false
        }
      }
    };

    await fb.set(fb.ref(fb.db, `rooms/${roomCode}`), initialRoom);
    saveSession(roomCode, hostPlayerId);
    markRoomAsHost(roomCode, hostPlayerId);
    state.playerId = hostPlayerId;
    state.actingPlayerId = null;
    state.isHost = true;
    subscribeRoom(roomCode);
    triggerFeedback("green");
    showToast(`Raum ${roomCode} erstellt`, "success");
  } catch (err) {
    console.error(err);
    setAuthError("Raum konnte nicht erstellt werden. Prüfe Internet & Firebase-Regeln.");
  }
}

async function handleJoinRoom(e) {
  e.preventDefault();
  setAuthError("");
  const roomCode = normalizeRoomCode($("#join-code").value);
  const name = $("#join-name").value.trim();
  const isNonAlcoholic = $("#join-non-alcoholic").checked;

  if (roomCode.length < 3) return setAuthError("Bitte gib einen gültigen Raum-Code ein.");
  if (!name) return setAuthError("Bitte gib deinen Namen ein.");

  try {
    const snap = await fb.get(fb.ref(fb.db, `rooms/${roomCode}`));
    if (!snap.exists() || !snap.val()?.meta) {
      return setAuthError(`Raum „${roomCode}“ wurde nicht gefunden.`);
    }
    const room = snap.val();
    const dup = Object.values(room.players || {}).find(
      (p) => !p.removed && p.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      return setAuthError(`Der Name „${name}“ ist im Raum schon vergeben.`);
    }

    const playerId = generateId("p");
    await fb.set(fb.ref(fb.db, `rooms/${roomCode}/players/${playerId}`), createPlayerRecord(name, isNonAlcoholic));
    await fb.push(fb.ref(fb.db, `rooms/${roomCode}/liveFeed`), {
      ts: Date.now(),
      type: "join",
      text: `${name}${isNonAlcoholic ? " (alkoholfrei)" : ""} ist dem Turnier beigetreten.`,
      byHost: false
    });

    saveSession(roomCode, playerId);
    state.playerId = playerId;
    state.actingPlayerId = null;
    state.isHost = isLocalHostFor(roomCode);
    subscribeRoom(roomCode);
    triggerFeedback("green");
    showToast("Erfolgreich beigetreten", "success");
  } catch (err) {
    console.error(err);
    setAuthError("Beitritt fehlgeschlagen. Prüfe Internet & Raum-Code.");
  }
}

async function handleHostPinLogin(e) {
  e.preventDefault();
  setAuthError("");
  const roomCode = normalizeRoomCode($("#host-code").value);
  const pin = $("#host-pin").value.trim();

  if (roomCode.length < 3) return setAuthError("Bitte Raum-Code eingeben.");
  if (!/^\d{4}$/.test(pin)) return setAuthError("Bitte die 4-stellige Admin-PIN eingeben.");

  try {
    const snap = await fb.get(fb.ref(fb.db, `rooms/${roomCode}/meta`));
    if (!snap.exists()) return setAuthError(`Raum „${roomCode}“ nicht gefunden.`);
    const meta = snap.val();
    if (String(meta.adminPin) !== pin) return setAuthError("Falsche Admin-PIN.");

    const hostId = meta.hostPlayerId;
    markRoomAsHost(roomCode, hostId);
    saveSession(roomCode, hostId);
    state.playerId = hostId;
    state.actingPlayerId = null;
    state.isHost = true;
    subscribeRoom(roomCode);
    triggerFeedback("gold");
    showToast("Host-Rechte übernommen", "success");
  } catch (err) {
    console.error(err);
    setAuthError("Anmeldung fehlgeschlagen.");
  }
}

/* =========================================================
   LÖCHER, PINNING, CHECK-IN, SCORES & 3-BUCKET-SHIFT
========================================================= */
async function addHole({ name, drinkCategory, par, deckel, isExtra = false, lat = null, lng = null }) {
  const holes = getSortedHoles(state.room);
  const nextOrder = holes.length + 1;
  const meta = getDrinkMeta(drinkCategory);
  const finalPar = meta.parEditable ? Math.max(1, Number(par) || meta.par) : meta.par;
  const finalDeckel = meta.deckelEditable ? Math.max(1, Number(deckel) || meta.deckel) : meta.deckel;
  const id = generateId("h");

  const payload = {
    order: nextOrder,
    name: name.trim(),
    drinkCategory,
    par: finalPar,
    deckel: finalDeckel,
    isExtra: Boolean(isExtra),
    started: false,
    evaluated: false,
    ruleStepDone: false,
    bossId: null,
    winnerIds: [],
    checkIns: {},
    scores: {}
  };
  if (typeof lat === "number" && typeof lng === "number") {
    payload.lat = lat;
    payload.lng = lng;
  }

  await fb.set(roomRef(`holes/${id}`), payload);
  await addFeed("hole", `Loch ${nextOrder} angelegt: ${name.trim()} (${meta.label}, Par ${finalPar}).`, true);
  state.expandedHoleId = id;
  showToast(`Loch ${nextOrder} hinzugefügt`, "success");
}

async function setHoleCoords(holeId, lat, lng) {
  const h = state.room?.holes?.[holeId];
  if (!h) return;
  await fb.update(roomRef(`holes/${holeId}`), { lat, lng });
  await addFeed("hole", `Karten-Pin für Loch ${h.order} (${h.name}) gesetzt.`, true);
  state.pinMode = null;
  setLeafletPinningClass(false);
  triggerFeedback("gold");
  showToast(`Pin für ${h.name} gespeichert`, "success");
}

async function addTestHoles() {
  const existing = getSortedHoles(state.room);
  const updates = {};
  TEST_HOLES.forEach((t, idx) => {
    const id = generateId("h");
    updates[`holes/${id}`] = {
      order: existing.length + idx + 1,
      name: t.name,
      drinkCategory: t.drinkCategory,
      par: t.par,
      deckel: t.deckel,
      isExtra: false,
      started: false,
      evaluated: false,
      ruleStepDone: false,
      bossId: null,
      winnerIds: [],
      checkIns: {},
      scores: {}
    };
  });
  await fb.update(roomRef(), updates);
  await addFeed("hole", `${TEST_HOLES.length} Test-Löcher angelegt.`, true);
  showToast("4 Test-Löcher erstellt", "success");
}

async function deleteHole(holeId) {
  const h = state.room?.holes?.[holeId];
  if (!h) return;
  await fb.remove(roomRef(`holes/${holeId}`));
  const remaining = getSortedHoles(state.room).filter((x) => x.id !== holeId);
  const updates = {};
  remaining.forEach((item, idx) => {
    updates[`holes/${item.id}/order`] = idx + 1;
  });
  if (Object.keys(updates).length) await fb.update(roomRef(), updates);
  await addFeed("hole", `Loch „${h.name}“ wurde gelöscht.`, true);
  showToast("Loch entfernt", "success");
}

async function checkInHole(holeId) {
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return;

  const updates = {
    [`holes/${holeId}/checkIns/${pid}`]: { ts: Date.now() },
    [`holes/${holeId}/started`]: true,
    "meta/currentHoleId": holeId
  };
  if (state.room.meta.status === "setup") {
    updates["meta/status"] = "live";
  }
  await fb.update(roomRef(), updates);
  await addFeed("checkin", `${p.name} hat an Loch ${h.order} (${h.name}) eingecheckt.`);
  triggerFeedback("gold");
  showToast(`Eingecheckt: ${h.name}`, "success");
}

async function lockScore(holeId, { actualSips, skipped = false }) {
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return;

  if (h.scores?.[pid]?.locked) {
    showToast("Dieses Loch ist bereits gesperrt.", "error");
    return;
  }

  const preload = getHolePreload(p);
  const hasGegenwind = Boolean((p.activeThisHole?.curses || []).includes("gegenwind"));
  const finalSips = skipped ? 0 : Math.max(1, Number(actualSips) || 1);
  const effectiveScore = skipped
    ? calcSkipScore(h.deckel)
    : calcHoleDrinkScore({
        actualSips: finalSips,
        preloadApplied: preload,
        par: h.par,
        deckel: h.deckel,
        drinkCategory: h.drinkCategory,
        hasGegenwind
      });

  await fb.set(roomRef(`holes/${holeId}/scores/${pid}`), {
    actualSips: finalSips,
    preloadApplied: preload,
    skipped: Boolean(skipped),
    fullSpill: false,
    deliberateSpill: false,
    locked: true,
    effectiveScore,
    crown: false,
    lockedAt: Date.now()
  });

  setDraftSips(holeId, null, pid);
  const summary = skipped
    ? `Skip (${formatScore(effectiveScore)})`
    : `${finalSips} Schluck${finalSips === 1 ? "" : "e"} (${formatScore(effectiveScore)})`;
  await addFeed("score", `${p.name} · Loch ${h.order}: ${summary}`);
  triggerFeedback("green");
  showToast(`Loch ${h.order} gespeichert`, "success");

  await evaluateHoleIfReady(holeId, false);
}

async function evaluateHoleIfReady(holeId, force = false) {
  const latestSnap = await fb.get(roomRef());
  const latest = latestSnap.val();
  const h = latest?.holes?.[holeId];
  if (!h || h.evaluated) return;

  const activePlayers = Object.entries(latest.players || {})
    .filter(([, p]) => !p.removed && !p.paused)
    .map(([id, p]) => ({ id, ...p }));
  if (activePlayers.length === 0) return;

  const allLocked = activePlayers.every((p) => h.scores?.[p.id]?.locked === true);
  if (!force && !allLocked) return;

  let winnersResult = [];
  let bossResult = null;

  const txRes = await fb.runTransaction(roomRef(`holes/${holeId}`), (curr) => {
    if (!curr || curr.evaluated) return curr;
    curr.scores = curr.scores || {};

    const contenders = activePlayers
      .map((p) => ({ id: p.id, sc: curr.scores[p.id] }))
      .filter((x) => x.sc?.locked && !x.sc.skipped && !x.sc.fullSpill)
      .map((x) => ({
        id: x.id,
        effSips: (Number(x.sc.actualSips) || 0) + (Number(x.sc.preloadApplied) || 0)
      }));

    if (contenders.length > 0) {
      const minSips = Math.min(...contenders.map((c) => c.effSips));
      winnersResult = contenders.filter((c) => c.effSips === minSips).map((c) => c.id);
      bossResult = cryptoPick(winnersResult);
      winnersResult.forEach((wid) => {
        if (curr.scores[wid]) curr.scores[wid].crown = true;
      });
    } else {
      winnersResult = [];
      bossResult = null;
    }

    curr.evaluated = true;
    curr.evaluatedAt = Date.now();
    curr.winnerIds = winnersResult;
    curr.bossId = bossResult;
    return curr;
  });

  if (!txRes.committed) return;

  // 1) Kronen atomar vergeben
  if (winnersResult.length > 0) {
    await Promise.all(
      winnersResult.map((wid) =>
        fb.runTransaction(roomRef(`players/${wid}/crowns`), (c) => (Number(c) || 0) + 1)
      )
    );
  }

  // 2) 3-Phasen-Bucket-Shift atomar pro aktivem Spieler (Handicap +1 max. 1x pro Loch)
  await Promise.all(
    activePlayers.map((p) =>
      fb.runTransaction(roomRef(`players/${p.id}`), (currP) => {
        if (!currP || currP.removed || currP.paused) return currP;
        const shifted = computeShiftedBuckets(currP);
        return { ...currP, ...shifted };
      })
    )
  );

  if (winnersResult.length > 0) {
    const names = winnersResult.map((id) => latest.players?.[id]?.name || "?").join(", ");
    const bossName = latest.players?.[bossResult]?.name || "";
    const extra = winnersResult.length > 1 ? ` (Loch-Boss: ${bossName})` : "";
    await addFeed("eval", `Loch ${h.order} ausgewertet — Krone an: ${names}${extra}. Handicaps weitergerückt.`, force);
  } else {
    await addFeed("eval", `Loch ${h.order} abgeschlossen. Handicaps weitergerückt.`, force);
  }
}

async function adminUpdatePlayerScore(holeId, targetPid, { actualSips, skipped, fullSpill, deliberateSpill }) {
  const h = state.room?.holes?.[holeId];
  const target = state.room?.players?.[targetPid];
  if (!h || !target) return;

  const preload = Number(h.scores?.[targetPid]?.preloadApplied) || 0;
  let effectiveScore = 0;
  let finalSips = Math.max(0, Number(actualSips) || 0);
  if (skipped || deliberateSpill) {
    effectiveScore = calcSkipScore(h.deckel);
    finalSips = 0;
  } else if (fullSpill) {
    effectiveScore = Number(h.deckel) || 3;
    finalSips = 0;
  } else {
    if (finalSips < 1) finalSips = 1;
    effectiveScore = calcHoleDrinkScore({
      actualSips: finalSips,
      preloadApplied: preload,
      par: h.par,
      deckel: h.deckel,
      drinkCategory: h.drinkCategory
    });
  }

  await fb.update(roomRef(`holes/${holeId}/scores/${targetPid}`), {
    actualSips: finalSips,
    preloadApplied: preload,
    skipped: Boolean(skipped),
    fullSpill: Boolean(fullSpill),
    deliberateSpill: Boolean(deliberateSpill),
    locked: true,
    effectiveScore,
    editedByAdminAt: Date.now()
  });

  await addFeed("admin", `Host hat Score von ${target.name} an Loch ${h.order} auf ${formatScore(effectiveScore)} korrigiert.`, true);
  showToast("Score aktualisiert", "success");
}

/* =========================================================
   FIFO-REGELBOARD AKTIONEN (21er-POOL)
========================================================= */
function buildFifoRuleInstance(def, holeId = null) {
  const activePlayers = getActivePlayerEntries().map((p) => p.id);
  const inst = {
    uid: generateId("fifo"),
    ruleId: def.id,
    addedAt: Date.now(),
    holeId,
    activatedBy: getEffectivePlayer()?.name || "Host"
  };

  if (def.special === "tabu") {
    inst.tabuWords = pickRandomTabuWords();
  } else if (def.special === "thumb") {
    inst.thumbMasterId = cryptoPick(activePlayers) || effectivePlayerId();
  } else if (def.special === "buddies") {
    inst.buddyGroups = buildBuddyPairs(activePlayers);
  }
  return inst;
}

async function activateFifoRule({ manualRuleId = null, holeId = null }) {
  const settings = getSettings();
  const maxSlots = Number(settings.fifoMaxRules) || 0;
  if (maxSlots <= 0) {
    showToast("FIFO-Regeln sind im Setup auf 0 (Aus).", "error");
    return;
  }

  const current = getActiveFifoList();
  let chosenDef = null;
  if (manualRuleId) {
    const check = canAddManualFifoRule(manualRuleId, current, maxSlots);
    if (!check.ok) {
      showToast(check.reason, "error");
      return;
    }
    chosenDef = check.rule;
  } else {
    const res = pickNextFifoRule(current, maxSlots);
    if (res.error) {
      showToast(res.error, "error");
      return;
    }
    chosenDef = res.rule;
  }

  const inst = buildFifoRuleInstance(chosenDef, holeId);
  let evictedTitle = null;

  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = Array.isArray(curr) ? [...curr.filter(Boolean)] : [];
    list.push(inst);
    while (list.length > maxSlots) {
      const removed = list.shift();
      const rd = getFifoRule(removed?.ruleId);
      if (rd) evictedTitle = rd.title;
    }
    return list;
  });

  if (holeId) {
    await fb.update(roomRef(`holes/${holeId}`), { ruleStepDone: true });
  }

  const msg = evictedTitle
    ? `Neue Regel aktiv: „${chosenDef.title}“ (ersetzt „${evictedTitle}“).`
    : `Neue Regel aktiv: „${chosenDef.title}“.`;
  await addFeed("rule", msg, state.isHost && !holeId);
  showBanner("📜 Neue Zusatzregel", `${chosenDef.title}: ${chosenDef.short}`, false);
  triggerFeedback("gold");
  showToast(`Regel aktiv: ${chosenDef.title}`, "success");
}

async function skipHoleRuleStep(holeId) {
  await fb.update(roomRef(`holes/${holeId}`), { ruleStepDone: true });
  await addFeed("rule", `Keine neue Zusatzregel für Loch ${state.room?.holes?.[holeId]?.order || "?"}.`);
  showToast("Regel-Schritt übersprungen");
}

async function removeFifoRule(uid) {
  let removedTitle = "";
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = Array.isArray(curr) ? curr.filter(Boolean) : [];
    const target = list.find((x) => x.uid === uid);
    if (target) removedTitle = getFifoRule(target.ruleId)?.title || "";
    return list.filter((x) => x.uid !== uid);
  });
  if (removedTitle) await addFeed("rule", `Regel entfernt: „${removedTitle}“.`, true);
  showToast("Regel entfernt");
}

async function rotateThumbMaster(uid) {
  const activeIds = getActivePlayerEntries().map((p) => p.id);
  if (activeIds.length === 0) return;
  let newMasterName = "";
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = Array.isArray(curr) ? curr.map((x) => ({ ...x })) : [];
    const item = list.find((x) => x.uid === uid);
    if (!item) return curr;
    const idx = activeIds.indexOf(item.thumbMasterId);
    const nextId = activeIds[(idx + 1) % activeIds.length];
    item.thumbMasterId = nextId;
    newMasterName = state.room?.players?.[nextId]?.name || "?";
    return list;
  });
  if (newMasterName) {
    await addFeed("rule", `👍 Daumen-Master weitergegeben an ${newMasterName}.`);
    showToast(`Neuer Daumen-Master: ${newMasterName}`, "success");
  }
}

async function rerollBuddyPairs(uid) {
  const activeIds = getActivePlayerEntries().map((p) => p.id);
  const newGroups = buildBuddyPairs(activeIds);
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = Array.isArray(curr) ? curr.map((x) => ({ ...x })) : [];
    const item = list.find((x) => x.uid === uid);
    if (!item) return curr;
    item.buddyGroups = newGroups;
    return list;
  });
  await addFeed("rule", "🤝 Trink-Buddies wurden neu ausgelost.", true);
  showToast("Neue Trink-Buddies ausgelost", "success");
}

async function rerollTabuWords(uid, customWords = null) {
  const words = Array.isArray(customWords) && customWords.length > 0
    ? customWords.map((w) => w.trim()).filter(Boolean).slice(0, 4)
    : pickRandomTabuWords();
  if (words.length === 0) return;
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = Array.isArray(curr) ? curr.map((x) => ({ ...x })) : [];
    const item = list.find((x) => x.uid === uid);
    if (!item) return curr;
    item.tabuWords = words;
    return list;
  });
  await addFeed("rule", `🚫 Neue Tabu-Wörter: ${words.join(", ")}.`, true);
  showToast("Tabu-Wörter aktualisiert", "success");
}

/* =========================================================
   🚨 PETZEN, SYNCHRONISIERTES GLÜCKSRAD & ADMIN-UNDO
========================================================= */
async function createCourtCase({ accusedId, reason }) {
  const accuserId = effectivePlayerId();
  const accused = state.room?.players?.[accusedId];
  const accuser = state.room?.players?.[accuserId];
  if (!accused || !accuser) return;

  const caseId = generateId("case");
  await fb.set(roomRef("court/activeCase"), {
    caseId,
    status: "pending",
    accusedId,
    accuserId,
    reason: reason.trim() || "Regelverstoß",
    createdAt: Date.now()
  });

  state.courtOpenManual = true;
  state.dismissedCaseId = null;
  await addFeed("court", `🚨 ${accuser.name} hat ${accused.name} gepetzt (${reason.trim() || "Regelverstoß"}).`);
}

async function applyCourtOutcome({ expectedStatus, expectedSpinId = null, resolutionType, outcome }) {
  const caseSnap = await fb.get(roomRef("court/activeCase"));
  const currCase = caseSnap.val();
  if (!currCase || currCase.status !== expectedStatus) return false;
  if (expectedSpinId && currCase.spinId !== expectedSpinId) return false;

  const accusedSnap = await fb.get(roomRef(`players/${currCase.accusedId}`));
  const accused = accusedSnap.val();
  if (!accused) return false;

  // Was passiert konkret mit den Punkten / Buckets / Gelber Karte?
  let penaltyPointsAdded = 0;
  let wheelHandicapAdded = 0;
  let handicapTargetBucket = null;
  let yellowCardSet = false;
  let yellowCardCleared = false;
  let yellowTriggered = Boolean(outcome.yellowTriggered);
  let appliedSummary = "";

  if (outcome.type === "points") {
    penaltyPointsAdded = Number(outcome.value) || 0;
    appliedSummary = yellowTriggered
      ? `Gelbe Karte ausgelöst → direkt +${penaltyPointsAdded} Punkte!`
      : `+${penaltyPointsAdded} Strafpunkt${penaltyPointsAdded === 1 ? "" : "e"} gebucht.`;
  } else if (outcome.type === "stamperl") {
    appliedSummary = accused.isNonAlcoholic
      ? "0 direkte Punkte · Alkoholfreier Shot / Extra-Schluck trinken!"
      : "0 direkte Punkte · 1 Stamperl sofort trinken!";
  } else if (outcome.type === "free") {
    appliedSummary = "0 Punkte · Freispruch! Schwein gehabt.";
  } else if (outcome.type === "yellow") {
    yellowCardSet = true;
    appliedSummary = "0 direkte Punkte · Verwarnung! Nächster Rad-Dreh wird automatisch +2.";
  } else if (outcome.type === "handicap") {
    wheelHandicapAdded = 1;
    const nextW = Number(accused.pendingNextHole?.wheelHandicap) || 0;
    if (nextW < 1) {
      handicapTargetBucket = "pendingNextHole";
      appliedSummary = "⛳ Handicap +1 eingetragen (gilt ab dem nächsten Loch).";
    } else {
      handicapTargetBucket = "pendingAfterNext";
      appliedSummary = "⛳ Nächstes Loch schon belegt — Handicap +1 auf übernächstes Loch verschoben!";
    }
  }

  const historyId = generateId("ch");
  const resolvedByName = getEffectivePlayer()?.name || "Spieler";

  // Atomare Sperre auf activeCase (verhindert Doppelbuchung bei parallelem Klick!)
  const tx = await fb.runTransaction(roomRef("court/activeCase"), (c) => {
    if (!c || c.status !== expectedStatus) return; // abort
    if (expectedSpinId && c.spinId !== expectedSpinId) return;
    return {
      ...c,
      status: "resolved",
      resolutionType,
      sliceId: outcome.id || "",
      label: outcome.label || "",
      emoji: outcome.emoji || "⚖️",
      appliedSummary,
      yellowTriggered,
      penaltyPointsAdded,
      wheelHandicapAdded,
      handicapTargetBucket,
      yellowCardSet,
      yellowCardCleared: Boolean(outcome.yellowCardCleared),
      resolvedBy: resolvedByName,
      resolvedAt: Date.now(),
      historyId
    };
  });

  if (!tx.committed) return false;

  // Spielerwerte atomar aktualisieren
  await fb.runTransaction(roomRef(`players/${currCase.accusedId}`), (p) => {
    if (!p) return p;
    p.penaltiesTotal = (Number(p.penaltiesTotal) || 0) + penaltyPointsAdded;
    p.courtCount = (Number(p.courtCount) || 0) + 1;
    if (yellowCardSet) p.yellowCard = true;
    if (outcome.yellowCardCleared) p.yellowCard = false;
    if (wheelHandicapAdded > 0 && handicapTargetBucket) {
      p[handicapTargetBucket] = p[handicapTargetBucket] || {};
      p[handicapTargetBucket].wheelHandicap = (Number(p[handicapTargetBucket].wheelHandicap) || 0) + wheelHandicapAdded;
    }
    return p;
  });

  await fb.set(roomRef(`court/history/${historyId}`), {
    ts: Date.now(),
    accusedId: currCase.accusedId,
    accuserId: currCase.accuserId,
    reason: currCase.reason,
    resolutionType,
    label: outcome.label || "",
    emoji: outcome.emoji || "⚖️",
    appliedSummary,
    yellowTriggered,
    penaltyPointsAdded,
    wheelHandicapAdded,
    handicapTargetBucket,
    yellowCardSet,
    yellowCardCleared: Boolean(outcome.yellowCardCleared),
    resolvedBy: resolvedByName,
    undone: false
  });

  await addFeed("court", `${outcome.emoji || "⚖️"} Gericht (${accused.name}): ${outcome.label} — ${appliedSummary}`);
  triggerFeedback(penaltyPointsAdded > 0 ? "danger" : outcome.type === "free" ? "green" : "gold");
  return true;
}

async function triggerCourtWheelSpin() {
  const currCase = state.room?.court?.activeCase;
  if (!currCase || currCase.status !== "pending") return;

  const accused = state.room?.players?.[currCase.accusedId];
  if (!accused) return;

  // Gelbe Karte aktiv? -> Sofort +2 statt Rad zu drehen!
  if (accused.yellowCard) {
    await applyCourtOutcome({
      expectedStatus: "pending",
      resolutionType: "yellow_trigger",
      outcome: {
        id: "yellow_plus2",
        label: "Gelbe Karte → +2",
        emoji: "🟡",
        type: "points",
        value: 2,
        yellowTriggered: true,
        yellowCardCleared: true
      }
    });
    return;
  }

  const spin = computeWheelSpinTarget();
  const spinId = generateId("spin");

  const tx = await fb.runTransaction(roomRef("court/activeCase"), (c) => {
    if (!c || c.status !== "pending") return;
    return {
      ...c,
      status: "spinning",
      spinId,
      targetSliceIdx: spin.targetSliceIdx,
      targetRotation: spin.targetRotation,
      spinStartedAt: Date.now(),
      spinnerId: effectivePlayerId()
    };
  });

  if (!tx.committed) return;
  await addFeed("court", `🎡 Das Glücksrad dreht sich für ${accused.name}…`);
}

async function undoCourtHistory(historyId) {
  let entrySnapshot = null;
  const tx = await fb.runTransaction(roomRef(`court/history/${historyId}`), (curr) => {
    if (!curr || curr.undone) return;
    entrySnapshot = { ...curr };
    return { ...curr, undone: true, undoneAt: Date.now() };
  });

  if (!tx.committed || !entrySnapshot) return;

  await fb.runTransaction(roomRef(`players/${entrySnapshot.accusedId}`), (p) => {
    if (!p) return p;
    p.penaltiesTotal = Math.max(0, (Number(p.penaltiesTotal) || 0) - (Number(entrySnapshot.penaltyPointsAdded) || 0));
    p.courtCount = Math.max(0, (Number(p.courtCount) || 0) - 1);
    if (entrySnapshot.yellowCardSet) p.yellowCard = false;
    if (entrySnapshot.yellowCardCleared) p.yellowCard = true;
    if ((Number(entrySnapshot.wheelHandicapAdded) || 0) > 0) {
      // Handicap möglichst exakt aus der Ursprungsschublade zurücknehmen (Fallback falls schon weitergerückt)
      const order = [entrySnapshot.handicapTargetBucket, "pendingAfterNext", "pendingNextHole", "activeThisHole"].filter(Boolean);
      for (const b of order) {
        if ((Number(p[b]?.wheelHandicap) || 0) > 0) {
          p[b].wheelHandicap = Math.max(0, Number(p[b].wheelHandicap) - 1);
          break;
        }
      }
    }
    return p;
  });

  const name = state.room?.players?.[entrySnapshot.accusedId]?.name || "Spieler";
  await addFeed("admin", `Host hat Gerichts-Urteil für ${name} (${entrySnapshot.label}) rückgängig gemacht.`, true);
  showToast("Urteil rückgängig gemacht", "success");
}

/* =========================================================
   COURT OVERLAY RENDERING & WHEEL ANIMATION
========================================================= */
function hideCourtOverlay() {
  const root = $("#court-modal-root");
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedCourtKey = null;
}

function syncCourtOverlay() {
  const root = $("#court-modal-root");
  const settings = getSettings();
  const activeCase = state.room?.court?.activeCase || null;

  // Header-Button blinkt, solange ein offener Fall läuft
  $("#btn-petz").classList.toggle("is-live", Boolean(activeCase && activeCase.status !== "resolved"));

  if (settings.petzMode === "off" && !activeCase) {
    hideCourtOverlay();
    return;
  }

  const shouldShow =
    (activeCase && state.dismissedCaseId !== activeCase.caseId) ||
    state.courtOpenManual;

  if (!shouldShow) {
    hideCourtOverlay();
    return;
  }

  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");

  // 1) Kein aktiver Fall -> Formular „🚨 Petzen“
  if (!activeCase) {
    const key = "form";
    if (state.renderedCourtKey === key) return;
    state.renderedCourtKey = key;

    const myId = effectivePlayerId();
    const players = getActivePlayerEntries();
    const playerOpts = players
      .map((p) => `<option value="${p.id}" ${p.id === myId ? "" : ""}>${escapeHtml(p.name)}${p.yellowCard ? " (🟡 Gelb)" : ""}</option>`)
      .join("");

    const activeRuleReasons = getActiveFifoList()
      .map((x) => getFifoRule(x.ruleId)?.title)
      .filter(Boolean);
    const reasonOpts = [
      ...activeRuleReasons.map((t) => `<option value="${escapeHtml(`Verstoß: ${t}`)}">📜 ${escapeHtml(t)}</option>`),
      ...BASIC_RULES.map((b) => `<option value="${escapeHtml(b.title)}">${escapeHtml(b.title)}</option>`),
      `<option value="__custom__">Sonstiger Grund…</option>`
    ].join("");

    root.innerHTML = `
      <div class="modal-backdrop" data-action="close-court-local"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Petzen">
        <div class="modal-header">
          <h3 class="modal-title text-bad">🚨 Verstoß melden (Petzen)</h3>
          <button type="button" class="icon-btn" data-action="close-court-local" aria-label="Schließen">✕</button>
        </div>
        <div class="modal-body">
          <p class="text-xs muted">Löst sofort auf allen Handys den Alarm aus. Bei aktiver 🟡 Gelber Karte gibt es statt Rad direkt +2 Punkte.</p>
          <div class="field">
            <label for="court-accused">Wen hat's erwischt?</label>
            <select id="court-accused" class="select">${playerOpts}</select>
          </div>
          <div class="field">
            <label for="court-reason">Welcher Verstoß?</label>
            <select id="court-reason" class="select">${reasonOpts}</select>
          </div>
          <div class="field hidden" id="court-custom-wrap">
            <label for="court-custom-text">Kurze Begründung</label>
            <input id="court-custom-text" class="input" type="text" placeholder="z. B. Handy gescrollt…" maxlength="48" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="close-court-local">Abbrechen</button>
          <button type="button" class="btn btn-danger" id="btn-submit-petz">🚨 Alarm auslösen</button>
        </div>
      </div>
    `;

    const selReason = $("#court-reason", root);
    const wrapCustom = $("#court-custom-wrap", root);
    selReason.addEventListener("change", () => {
      wrapCustom.classList.toggle("hidden", selReason.value !== "__custom__");
    });
    $("#btn-submit-petz", root).addEventListener("click", async () => {
      const accusedId = $("#court-accused", root).value;
      const rawReason = selReason.value === "__custom__"
        ? $("#court-custom-text", root).value.trim() || "Regelverstoß"
        : selReason.value;
      if (!accusedId) return;
      await createCourtCase({ accusedId, reason: rawReason });
    });
    return;
  }

  // 2) Aktiver Fall existiert
  const accused = state.room?.players?.[activeCase.accusedId];
  const accuser = state.room?.players?.[activeCase.accuserId];
  const accName = accused?.name || "Spieler";
  const acName = accuser?.name || "Spieler";
  const key = `${activeCase.caseId}|${activeCase.status}|${activeCase.spinId || ""}`;

  // Nicht neu rendern, solange exakt dieselbe Phase/Spin-Animation läuft!
  if (state.renderedCourtKey === key) return;
  state.renderedCourtKey = key;

  if (activeCase.status === "pending") {
    const wheelAllowed = settings.petzMode !== "direct_only";
    const directBtns = DIRECT_PENALTIES.map(
      (d) => `<button type="button" class="btn ${d.cls} btn-sm" data-action="court-direct" data-direct-id="${d.id}">${d.emoji} ${escapeHtml(d.label)}</button>`
    ).join("");

    root.innerHTML = `
      <div class="modal-backdrop" data-action="dismiss-court"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Gerichts-Alarm">
        <div class="modal-header">
          <h3 class="modal-title text-bad">🚨 Gericht: ${escapeHtml(accName)}</h3>
          <button type="button" class="icon-btn" data-action="dismiss-court" aria-label="Ausblenden">✕</button>
        </div>
        <div class="modal-body">
          <div class="kpi-box" style="border-color:rgba(224,90,90,0.45);">
            <div class="text-sm"><strong>${escapeHtml(activeCase.reason)}</strong></div>
            <div class="text-xs muted mt-1">Gemeldet von ${escapeHtml(acName)}${accused?.yellowCard ? " · 🟡 Gelbe Karte aktiv!" : ""}</div>
          </div>

          ${wheelAllowed ? `
            <div class="wheel-stage" style="width:210px;height:210px;">
              <div class="wheel-pointer"></div>
              <div class="wheel-rotator">${buildWheelSvg()}</div>
              <div class="wheel-hub">⚖️</div>
            </div>
            <button type="button" class="btn btn-gold btn-block" data-action="court-spin">
              ${accused?.yellowCard ? "🟡 Gelbe Karte auslösen (+2 direkt)" : "🎡 Glücksrad drehen"}
            </button>
          ` : ""}

          <div>
            <div class="section-label mb-2">Oder Direkt-Entscheidung (4 Buttons)</div>
            <div class="direct-btn-grid">${directBtns}</div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="dismiss-court">Ausblenden</button>
          ${state.isHost ? `<button type="button" class="btn btn-ghost" data-action="court-cancel">Fall abbrechen</button>` : ""}
        </div>
      </div>
    `;
    return;
  }

  if (activeCase.status === "spinning") {
    root.innerHTML = `
      <div class="modal-backdrop"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Glücksrad dreht sich">
        <div class="modal-header">
          <h3 class="modal-title text-gold">🎡 Glücksrad für ${escapeHtml(accName)}</h3>
        </div>
        <div class="modal-body" style="text-align:center;">
          <div class="text-xs muted">${escapeHtml(activeCase.reason)}</div>
          <div class="wheel-stage">
            <div class="wheel-pointer"></div>
            <div class="wheel-rotator" id="live-wheel-rotator" style="transform:rotate(0deg);">${buildWheelSvg()}</div>
            <div class="wheel-hub">⛳</div>
          </div>
          <div class="text-sm text-gold" style="font-weight:700;">Das Urteil fällt gleich…</div>
        </div>
      </div>
    `;

    // Animation synchron auf allen Geräten starten
    const spinId = activeCase.spinId;
    const targetRot = Number(activeCase.targetRotation) || 1800;
    const rotEl = $("#live-wheel-rotator", root);
    if (rotEl) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          rotEl.style.transform = `rotate(${targetRot}deg)`;
        });
      });
    }

    // Nur 1 Gerät bucht (Transaktionsschutz verhindert Doppelbuchung; Host dient als Fallback)
    if (wheelFinalizeTimer) clearTimeout(wheelFinalizeTimer);
    const delay = activeCase.spinnerId === effectivePlayerId() ? 4350 : 5100;
    wheelFinalizeTimer = setTimeout(async () => {
      const slice = WHEEL_SLICES[activeCase.targetSliceIdx];
      if (!slice) return;
      await applyCourtOutcome({
        expectedStatus: "spinning",
        expectedSpinId: spinId,
        resolutionType: "wheel",
        outcome: slice
      });
    }, delay);
    return;
  }

  if (activeCase.status === "resolved") {
    const isDanger = (activeCase.penaltyPointsAdded || 0) > 0 || activeCase.yellowTriggered;
    const isGood = activeCase.sliceId === "freispruch" || activeCase.sliceId === "d_free";
    root.innerHTML = `
      <div class="modal-backdrop" data-action="court-close-resolved"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Urteil">
        <div class="modal-header">
          <h3 class="modal-title">Urteil: ${escapeHtml(accName)}</h3>
          <button type="button" class="icon-btn" data-action="court-close-resolved" aria-label="Schließen">✕</button>
        </div>
        <div class="modal-body">
          <div class="wheel-result-box ${isDanger ? "is-danger" : isGood ? "is-good" : ""}">
            <div style="font-size:44px;line-height:1.1;">${escapeHtml(activeCase.emoji || "⚖️")}</div>
            <div class="card-title mt-2" style="font-size:20px;">${escapeHtml(activeCase.label)}</div>
            <p class="text-sm muted mt-2">${escapeHtml(activeCase.appliedSummary)}</p>
          </div>
          <div class="text-xs dim" style="text-align:center;">Grund: ${escapeHtml(activeCase.reason)} · Entschieden von ${escapeHtml(activeCase.resolvedBy || "?")}</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-action="court-close-resolved">Weiter spielen</button>
        </div>
      </div>
    `;
  }
}

/* =========================================================
   STANDARD-MODALS
   ========================================================= */
function getSortedFeedEntries() {
  return Object.values(state.room?.liveFeed || {})
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

function buildFeedListHtml(entries) {
  if (!entries.length) return `<div class="empty-state">Noch keine Ereignisse.</div>`;
  return entries.map((ev) => `
    <div class="feed-item">
      <span>${ev.byHost ? `<strong class="text-gold">[Host]</strong> ` : ""}${escapeHtml(ev.text)}</span>
      <span class="feed-time">${formatTime(ev.ts)}</span>
    </div>
  `).join("");
}

function openLiveFeedModal() {
  const entries = getSortedFeedEntries();
  openModal({
    title: "Live-Feed",
    bodyHtml: `
      <div id="live-feed-modal-count" class="text-xs dim">${entries.length} Ereignis${entries.length === 1 ? "" : "se"} · Neueste oben</div>
      <div id="live-feed-modal-list" class="feed-list">${buildFeedListHtml(entries)}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function refreshLiveFeedModalIfOpen() {
  const listEl = $("#live-feed-modal-list");
  if (!listEl) return;
  const entries = getSortedFeedEntries();
  listEl.innerHTML = buildFeedListHtml(entries);
  const countEl = $("#live-feed-modal-count");
  if (countEl) {
    countEl.textContent = `${entries.length} Ereignis${entries.length === 1 ? "" : "se"} · Neueste oben`;
  }
}
   function openDrinkInfoModal(focusCategory = null) {
  const rows = DRINK_ORDER.map((key) => {
    const d = DRINK_CATEGORIES[key];
    const exScore = isShotHole(key, d.par) ? 0 : Math.max(-3, 1 - d.par);
    const maxSips = calcMaxCountedSips(d.par, d.deckel);
    const skip = calcSkipScore(d.deckel);
    const highlight = focusCategory === key ? ` style="background:rgba(212,175,55,0.1);"` : "";
    return `<tr${highlight}>
      <td><strong>${escapeHtml(d.label)}</strong><div class="text-xs dim">${escapeHtml(d.examples)}</div></td>
      <td class="num">${key === "custom" ? "frei" : d.par}</td>
      <td class="num text-good">${formatScore(exScore)}</td>
      <td class="num text-bad">+${d.deckel}</td>
      <td class="num">${maxSips}</td>
      <td class="num text-bad">+${skip}</td>
    </tr>`;
  }).join("");

  let detailHtml = "";
  if (focusCategory && DRINK_CATEGORIES[focusCategory]) {
    const d = DRINK_CATEGORIES[focusCategory];
    const sipRows = buildSipTableRows(focusCategory, d.par, d.deckel)
      .map(
        (r) => `<tr>
          <td>${r.sips} Schluck${r.sips === 1 ? "" : "e"}</td>
          <td class="num ${r.score < 0 ? "text-good" : r.score > 0 ? "text-bad" : ""}"><strong>${formatScore(r.score)}</strong></td>
          <td class="text-xs muted">${escapeHtml(r.note)}</td>
        </tr>`
      )
      .join("");
    detailHtml = `
      <div class="mt-2">
        <div class="section-label mb-2">Einzelwerte: ${escapeHtml(d.label)} (Par ${d.par}, Deckel +${d.deckel})</div>
        <div class="table-scroll">
          <table class="info-table">
            <thead><tr><th>Schlücke</th><th class="num">Punkte</th><th>Hinweis</th></tr></thead>
            <tbody>${sipRows}
              <tr><td><strong>Skip / Aufgeben</strong></td><td class="num text-bad"><strong>+${calcSkipScore(d.deckel)}</strong></td><td class="text-xs muted">Ersetzt Loch-Score</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  openModal({
    title: "Getränke- & Punktetabelle",
    bodyHtml: `
      <p class="text-sm muted">Alkoholfrei nutzt identische Glasgrößen, Par-Werte, Ex-Regeln und Deckel. Hole-in-One ist immer bei <strong>−3</strong> gedeckelt (kein Ex-Bonus bei Shots).</p>
      <div class="table-scroll">
        <table class="info-table">
          <thead>
            <tr><th>Kategorie</th><th class="num">Par</th><th class="num">Ex (1)</th><th class="num">Deckel</th><th class="num">Max.</th><th class="num">Skip</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${detailHtml}
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function getBaseUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

function openRoomInfoModal() {
  const base = getBaseUrl();
  const inviteUrl = `${base}?room=${encodeURIComponent(state.roomCode)}`;
  const backupUrl = `${base}?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}`;
  const waText = encodeURIComponent(`Komm ins Pub-Golf-Turnier!\nRaum-Code: ${state.roomCode}\nLink: ${inviteUrl}`);
  const waUrl = `https://wa.me/?text=${waText}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=8&data=${encodeURIComponent(inviteUrl)}`;
  const me = state.room?.players?.[state.playerId];

  openModal({
    title: `Raum ${state.roomCode}`,
    bodyHtml: `
      <div class="stack" style="align-items:center;text-align:center;">
        <div style="background:#fff;padding:8px;border-radius:14px;display:inline-flex;">
          <img src="${qrUrl}" alt="QR-Code für ${escapeHtml(state.roomCode)}" width="176" height="176" style="display:block;border-radius:8px;" />
        </div>
        <div class="text-sm muted">Code zum Beitreten: <strong class="text-gold tabular" style="letter-spacing:0.08em;">${escapeHtml(state.roomCode)}</strong></div>
      </div>

      <div class="stack-sm">
        <button type="button" class="btn btn-primary btn-block" data-action="copy-text" data-copy="${escapeHtml(inviteUrl)}" data-label="Einladungslink kopiert">Einladungslink kopieren</button>
        <a class="btn btn-secondary btn-block" style="text-decoration:none;" href="${waUrl}" target="_blank" rel="noopener">Per WhatsApp teilen</a>
      </div>

      <div class="card" style="padding:12px;">
        <div class="text-sm"><strong>Dein persönlicher Backup-Link</strong> (${escapeHtml(me?.name || "Profil")})</div>
        <p class="text-xs muted mt-1">Falls dein Browser-Cache gelöscht wird, öffnest du damit sofort wieder dein eigenes Profil.</p>
        <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="copy-text" data-copy="${escapeHtml(backupUrl)}" data-label="Backup-Link kopiert">Eigenen Spieler-Link kopieren</button>
      </div>

      ${state.isHost ? `
        <div class="card" style="padding:12px;border-color:var(--border-gold);">
          <div class="text-sm text-gold"><strong>Host-Zugang (Admin-PIN)</strong></div>
          <p class="text-xs muted mt-1">PIN auf diesem Gerät dauerhaft gespeichert: <strong class="tabular">${escapeHtml(state.room?.meta?.adminPin || "----")}</strong> (nur für Notfall-Übernahme auf fremdem Handy).</p>
        </div>
      ` : ""}
    `,
    footerHtml: `<button type="button" class="btn btn-danger" data-action="logout-local">Abmelden</button><button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function openConfirmLockModal(holeId, { actualSips, skipped }) {
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return;

  const preload = getHolePreload(p);
  const score = skipped
    ? calcSkipScore(h.deckel)
    : calcHoleDrinkScore({
        actualSips,
        preloadApplied: preload,
        par: h.par,
        deckel: h.deckel,
        drinkCategory: h.drinkCategory
      });

  const headline = skipped
    ? "Wirklich aufgeben (Skip)?"
    : `Sicher? ${actualSips} Schluck${actualSips === 1 ? "" : "e"} eintragen?`;
  const sub = skipped
    ? `Dein Loch-Score wird fix auf <strong>+${score}</strong> gesetzt und danach gesperrt.`
    : `${preload > 0 ? `Inkl. +${preload} Handicap-Vorbelastung ergibt das ` : "Das ergibt "}<strong>${formatScore(score)}</strong> auf deiner Scorecard. Nach dem Bestätigen ist das Loch für dich gesperrt.`;

  openModal({
    title: `Loch ${h.order}: ${h.name}`,
    bodyHtml: `
      <div class="kpi-box" style="padding:18px;">
        <div class="kpi-value ${score < 0 ? "text-good" : score > 0 ? "text-bad" : ""}">${formatScore(score)}</div>
        <div class="kpi-label mt-1">${escapeHtml(headline)}</div>
      </div>
      <p class="text-sm muted">${sub}</p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn ${skipped ? "btn-danger" : "btn-gold"}" data-action="confirm-lock-score" data-hole-id="${holeId}" data-sips="${actualSips}" data-skipped="${skipped ? "1" : "0"}">Bestätigen</button>
    `
  });
}

function openAddHoleModal(isExtra = false, lat = null, lng = null) {
  const opts = DRINK_ORDER.map(
    (k) => `<option value="${k}" ${k === "normal" ? "selected" : ""}>${DRINK_CATEGORIES[k].label} (${DRINK_CATEGORIES[k].examples})</option>`
  ).join("");

  const pinHint = typeof lat === "number" && typeof lng === "number"
    ? `<span class="badge badge-blue">📍 Karten-Pin gesetzt (${lat.toFixed(4)}, ${lng.toFixed(4)})</span>`
    : `<span class="text-xs dim">Ohne Karten-Pin (kannst du später per „📍 Pin“ auf der Straßenkarte nachsetzen).</span>`;

  openModal({
    title: isExtra ? "Extra-Loch anhängen" : "Neues Loch anlegen",
    bodyHtml: `
      <form id="form-add-hole" class="stack">
        ${pinHint}
        <div class="field">
          <label for="new-hole-name">Bar- / Lochname (frei wählbar)</label>
          <input id="new-hole-name" class="input" type="text" placeholder="z. B. Irish Pub, Finale Bar…" maxlength="36" required />
        </div>
        <div class="field">
          <div class="row-between">
            <label for="new-hole-cat">Getränke-Kategorie</label>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-cat-preview-info" style="min-height:auto;padding:2px 6px;">ⓘ Tabelle</button>
          </div>
          <select id="new-hole-cat" class="select">${opts}</select>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="new-hole-par">Par</label>
            <input id="new-hole-par" class="input tabular" type="number" min="1" max="20" value="3" disabled />
          </div>
          <div class="field">
            <label for="new-hole-deckel">Deckel (+)</label>
            <input id="new-hole-deckel" class="input tabular" type="number" min="1" max="15" value="3" disabled />
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn btn-primary" id="btn-submit-hole">Speichern</button>
    `,
    onMount: (root) => {
      const catSel = $("#new-hole-cat", root);
      const parIn = $("#new-hole-par", root);
      const decIn = $("#new-hole-deckel", root);
      const syncFields = () => {
        const meta = getDrinkMeta(catSel.value);
        parIn.value = meta.par;
        decIn.value = meta.deckel;
        parIn.disabled = !meta.parEditable;
        decIn.disabled = !meta.deckelEditable;
      };
      catSel.addEventListener("change", syncFields);
      $("#btn-cat-preview-info", root).addEventListener("click", () => openDrinkInfoModal(catSel.value));
      $("#btn-submit-hole", root).addEventListener("click", async () => {
        const name = $("#new-hole-name", root).value.trim();
        if (!name) return showToast("Bitte Namen eingeben.", "error");
        await addHole({
          name,
          drinkCategory: catSel.value,
          par: Number(parIn.value),
          deckel: Number(decIn.value),
          isExtra,
          lat,
          lng
        });
        state.pinMode = null;
        setLeafletPinningClass(false);
        closeModal();
      });
    }
  });
}

function openTabuEditModal(uid, currentWords = []) {
  openModal({
    title: "Tabu-Wörter anpassen",
    bodyHtml: `
      <div class="field">
        <label for="tabu-input">3 Wörter (mit Komma trennen)</label>
        <input id="tabu-input" class="input" type="text" value="${escapeHtml(currentWords.join(", "))}" placeholder="z. B. Bier, Trinken, Glas" />
      </div>
      <div class="section-label">Schnell-Sets</div>
      <div class="stack-sm">
        ${TABU_PRESETS.map((set, i) => `<button type="button" class="btn btn-secondary btn-sm" data-preset-idx="${i}">${escapeHtml(set.join(" · "))}</button>`).join("")}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn btn-gold" id="btn-save-tabu">Speichern</button>
    `,
    onMount: (root) => {
      $$("[data-preset-idx]", root).forEach((btn) => {
        btn.addEventListener("click", () => {
          $("#tabu-input", root).value = TABU_PRESETS[Number(btn.dataset.presetIdx)].join(", ");
        });
      });
      $("#btn-save-tabu", root).addEventListener("click", async () => {
        const words = $("#tabu-input", root).value.split(",").map((s) => s.trim()).filter(Boolean);
        await rerollTabuWords(uid, words);
        closeModal();
      });
    }
  });
}

function openAdminEditScoreModal(holeId, targetPid) {
  const h = state.room?.holes?.[holeId];
  const p = state.room?.players?.[targetPid];
  if (!h || !p) return;
  const sc = h.scores?.[targetPid] || {};
  const currentMode = sc.deliberateSpill ? "deliberate" : sc.fullSpill ? "fullspill" : sc.skipped ? "skip" : "normal";

  openModal({
    title: "Admin: Score ändern",
    bodyHtml: `
      <div class="text-sm muted"><strong>${escapeHtml(p.name)}</strong> · Loch ${h.order}: ${escapeHtml(h.name)} (Par ${h.par}, Deckel +${h.deckel})</div>
      <div class="field">
        <label for="edit-score-mode">Art des Eintrags</label>
        <select id="edit-score-mode" class="select">
          <option value="normal" ${currentMode === "normal" ? "selected" : ""}>Normale Schlücke</option>
          <option value="skip" ${currentMode === "skip" ? "selected" : ""}>Skip / Aufgeben (+${calcSkipScore(h.deckel)})</option>
          <option value="fullspill" ${currentMode === "fullspill" ? "selected" : ""}>Volles Glas verschüttet / Kulanz-Skip (+${h.deckel})</option>
          <option value="deliberate" ${currentMode === "deliberate" ? "selected" : ""}>Absichtlich umgeworfen (+${calcSkipScore(h.deckel)})</option>
        </select>
      </div>
      <div class="field" id="edit-sips-wrap">
        <label for="edit-score-sips">Tatsächliche Schlücke (ohne Handicap)</label>
        <input id="edit-score-sips" class="input tabular" type="number" min="1" max="30" value="${sc.actualSips || h.par}" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn btn-gold" id="btn-save-admin-score">Speichern</button>
    `,
    onMount: (root) => {
      const modeSel = $("#edit-score-mode", root);
      const sipsWrap = $("#edit-sips-wrap", root);
      const sync = () => sipsWrap.classList.toggle("hidden", modeSel.value !== "normal");
      sync();
      modeSel.addEventListener("change", sync);
      $("#btn-save-admin-score", root).addEventListener("click", async () => {
        const mode = modeSel.value;
        await adminUpdatePlayerScore(holeId, targetPid, {
          actualSips: Number($("#edit-score-sips", root).value),
          skipped: mode === "skip",
          fullSpill: mode === "fullspill",
          deliberateSpill: mode === "deliberate"
        });
        closeModal();
      });
    }
  });
}

/* =========================================================
   RENDERING
========================================================= */
function renderAll() {
  if (!state.room) return;
  const settings = getSettings();

  $("#header-room-code").textContent = state.roomCode;
  $("#btn-petz").classList.toggle("hidden", settings.petzMode === "off");
  $("#nav-rules-badge").classList.toggle("hidden", getActiveFifoList().length === 0);

  const switchBanner = $("#host-switch-banner");
  if (isSwitched()) {
    switchBanner.classList.remove("hidden");
    $("#host-switch-label").textContent = `Aktiv als: ${getEffectivePlayer()?.name || "?"}`;
  } else {
    switchBanner.classList.add("hidden");
  }

  $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === state.tab));
  $$(".tab-view").forEach((view) => view.classList.toggle("active", view.dataset.tab === state.tab));

  renderRouteTab();
  renderScorecardTab();
  renderCardsTab();
  renderRulesTab();
  refreshLiveFeedModalIfOpen();
}

function renderPlayerBadges(p) {
  const badges = [];
  if (p.paused) badges.push(`<span class="badge">Pausiert</span>`);
  if (p.isNonAlcoholic) badges.push(`<span class="badge badge-blue">Alkoholfrei</span>`);
  if (p.dresscodeApplied) badges.push(`<span class="badge badge-green">Dresscode −1</span>`);
  if ((p.crowns || 0) > 0) badges.push(`<span class="badge badge-gold">👑 ${p.crowns}</span>`);
  if (p.yellowCard) badges.push(`<span class="badge badge-yellow">🟡 Gelb</span>`);
  if (p.activeThisHole?.cardBlocked || p.pendingNextHole?.cardBlocked) {
    badges.push(`<span class="badge badge-red">🔒 Sperre</span>`);
  }
  const activeHand = getHolePreload(p);
  const pendHand = getPendingHandicap(p);
  const afterHand = getAfterNextHandicap(p);
  if (activeHand > 0) badges.push(`<span class="badge badge-red">⛳ +${activeHand}</span>`);
  if (pendHand > 0) badges.push(`<span class="badge badge-yellow">⛳ +${pendHand} (nächstes)</span>`);
  if (afterHand > 0) badges.push(`<span class="badge">⛳ +${afterHand} (übern.)</span>`);
  return badges.length ? `<div class="badge-row">${badges.join("")}</div>` : "";
}

function renderRouteTab() {
  const root = $("#view-route");
  const holes = getSortedHoles(state.room);
  const settings = getSettings();
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const activePlayers = getActivePlayerEntries();
  const currentHole = holes.find((h) => h.id === state.expandedHoleId) || holes[0];
  const ruleChooserId = getLatestRuleChooserId();
  const canPickRule = state.isHost || pid === ruleChooserId;
  const activeFifo = getActiveFifoList();
  const routeLocked = Boolean(state.room.meta.routeLocked);

  // Hybrid-Karten-Card (Golfplatz-SVG / Leaflet-Straßenkarte)
  const pinHintBar = state.pinMode
    ? `<div class="pin-hint-bar">
         <span>${state.pinMode.mode === "new" ? "Tippe auf die Karte für ein neues Loch." : `Tippe auf die Karte für Loch ${state.room.holes?.[state.pinMode.holeId]?.order || "?"}.`}</span>
         <button type="button" class="btn btn-sm btn-secondary" data-action="cancel-pin-mode">Abbrechen</button>
       </div>`
    : "";

  const streetControls = state.mapMode === "street"
    ? `<div class="row-wrap">
         <button type="button" class="btn btn-secondary btn-sm" data-action="map-locate">📍 Standort</button>
         <button type="button" class="btn btn-secondary btn-sm" data-action="map-fit">Route zeigen</button>
         ${state.isHost && !routeLocked ? `<button type="button" class="btn btn-gold btn-sm" data-action="start-pin-new">+ Pin setzen</button>` : ""}
       </div>`
    : "";

  const mapContent = state.mapMode === "course"
    ? buildCourseSvg(holes, state.expandedHoleId, pid)
    : (isLeafletAvailable()
        ? `<div id="leaflet-slot"></div>${pinHintBar}${streetControls}`
        : `<div class="empty-state">Straßenkarte (Leaflet) konnte nicht geladen werden — Internet prüfen oder „Golfplatz“-Ansicht nutzen.</div>`);

  const hybridMapCard = `
    <div class="card map-shell">
      <div class="row-between">
        <span class="section-label">Hybrid-Route (${holes.length} Löcher)</span>
        <div class="segmented cols-2" style="width:196px;">
          <button type="button" class="seg-btn ${state.mapMode === "course" ? "active" : ""}" style="padding:5px 8px;font-size:12px;" data-action="set-map-mode" data-mode="course">Golfplatz</button>
          <button type="button" class="seg-btn ${state.mapMode === "street" ? "active" : ""}" style="padding:5px 8px;font-size:12px;" data-action="set-map-mode" data-mode="street">Karte</button>
        </div>
      </div>
      ${mapContent}
    </div>
  `;

  // Admin-Schnellleiste
  const adminBar = state.isHost
    ? `<div class="row-wrap">
         <button type="button" class="btn btn-primary btn-sm" data-action="open-add-hole">+ Loch anlegen</button>
         ${holes.length === 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="add-test-holes">4 Test-Löcher anlegen</button>` : `<button type="button" class="btn btn-secondary btn-sm" data-action="open-add-extra">+ Extra-Loch</button>`}
         <span class="badge ${routeLocked ? "badge-green" : ""}">${routeLocked ? "🔒 Route gesperrt" : "Route offen"}</span>
       </div>`
    : "";

  // Kompakte Anzeige aktiver FIFO-Regeln direkt im Blick
  const miniRulesBar = activeFifo.length > 0
    ? `<div class="card" style="padding:11px 13px;border-color:var(--border-gold);cursor:pointer;" data-action="goto-rules">
         <div class="row-between">
           <span class="text-xs text-gold" style="font-weight:700;letter-spacing:0.06em;">AKTIVE REGELN (${activeFifo.length}/${settings.fifoMaxRules})</span>
           <span class="text-xs dim">Alle anzeigen →</span>
         </div>
         <div class="badge-row mt-1">
           ${activeFifo.map((item) => {
             const def = getFifoRule(item.ruleId);
             return def ? `<span class="badge badge-gold">📜 ${escapeHtml(def.title)}</span>` : "";
           }).join("")}
         </div>
       </div>`
    : "";

  const holeEmpty = holes.length === 0
    ? `<div class="card card-glass empty-state">
         <strong>Noch keine Löcher angelegt</strong>
         ${state.isHost ? "Lege eigene Löcher an, setze Pins auf der Straßenkarte oder starte mit 4 Test-Löchern." : "Warte kurz, bis der Host die Route anlegt."}
       </div>`
    : "";

  // Loch-Karten mit 5-Schritte-Flow
  const holeCards = holes.map((h) => {
    const isExpanded = h.id === state.expandedHoleId;
    const myScore = h.scores?.[pid];
    const isCheckedIn = Boolean(h.checkIns?.[pid]);
    const checkedIds = Object.keys(h.checkIns || {}).filter((id) => state.room.players?.[id] && !state.room.players[id].removed);
    const lockedCount = activePlayers.filter((p) => h.scores?.[p.id]?.locked).length;
    const maxSips = calcMaxCountedSips(h.par, h.deckel);
    const preload = getHolePreload(me);
    const hasPin = typeof h.lat === "number" && typeof h.lng === "number";

    const draft = getDraftSips(h.id, pid);
    const displaySips = draft !== null ? draft : (myScore?.locked ? myScore.actualSips : 0);
    const previewScore = displaySips > 0
      ? calcHoleDrinkScore({ actualSips: displaySips, preloadApplied: preload, par: h.par, deckel: h.deckel, drinkCategory: h.drinkCategory })
      : null;

    const avatarsHtml = checkedIds.length
      ? `<div class="avatar-row">${checkedIds
          .map((id) => {
            const name = state.room.players[id]?.name || "?";
            return `<span class="avatar-chip"><span class="avatar-dot">${escapeHtml(getInitials(name))}</span>${escapeHtml(name)}</span>`;
          })
          .join("")}</div>`
      : `<div class="text-xs dim">Noch niemand eingecheckt</div>`;

    let actionArea = "";
    if (isExpanded) {
      const stepBar = renderStepBar({
        checkedIn: isCheckedIn,
        ruleDone: Boolean(h.ruleStepDone),
        fifoEnabled: settings.fifoMaxRules > 0,
        cardsEnabled: settings.cardsEnabled,
        locked: Boolean(myScore?.locked),
        evaluated: Boolean(h.evaluated)
      });

      const ruleStepBox = settings.fifoMaxRules > 0 && !h.evaluated && !h.ruleStepDone
        ? `<div class="card" style="padding:10px 12px;background:rgba(212,175,55,0.06);border-color:var(--border-gold);">
             <div class="row-between">
               <div>
                 <div class="text-xs text-gold" style="font-weight:700;">Schritt 2: Zusatzregel (FIFO)</div>
                 <div class="text-xs muted">${canPickRule ? "Loch-Boss / Host darf jetzt eine Regel ziehen." : "Wartet auf Loch-Boss oder Host."}</div>
               </div>
             </div>
             ${canPickRule ? `
               <div class="row-wrap mt-2">
                 <button type="button" class="btn btn-gold btn-sm flex-1" data-action="draw-fifo-rule" data-hole-id="${h.id}">🎲 Regel ziehen</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-action="skip-fifo-step" data-hole-id="${h.id}">Überspringen</button>
               </div>` : ""}
           </div>`
        : "";

      const preloadWarn = !myScore?.locked && preload > 0
        ? `<div class="pin-hint-bar" style="background:var(--danger-soft);border-color:rgba(224,90,90,0.45);color:#f7a4a4;">
             <span>⛳ Vorbelastung an diesem Loch aktiv: <strong>+${preload}</strong> (wird automatisch addiert)</span>
           </div>`
        : "";

      if (myScore?.locked) {
        const resLabel = myScore.skipped
          ? "Skip / Aufgegeben"
          : myScore.fullSpill
            ? "Volles Glas verschüttet"
            : myScore.deliberateSpill
              ? "Absichtlich umgeworfen"
              : `${myScore.actualSips} Schluck${myScore.actualSips === 1 ? "" : "e"}`;
        actionArea = `
          ${stepBar}
          <div class="kpi-box" style="border-color:rgba(52,168,116,0.4);">
            <div class="text-xs text-good" style="font-weight:700;">EINGETRAGEN &amp; GESPERRT ${myScore.crown ? "· 👑 LOCH-KRONE" : ""}</div>
            <div class="kpi-value mt-1">${formatScore(myScore.effectiveScore)}</div>
            <div class="kpi-label">${escapeHtml(resLabel)}${myScore.preloadApplied ? ` (inkl. +${myScore.preloadApplied} Handicap)` : ""}</div>
          </div>
          ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${h.id}" data-player-id="${pid}">Admin: Score korrigieren</button>` : ""}
        `;
      } else {
        actionArea = `
          ${stepBar}
          ${preloadWarn}
          <button type="button" class="btn ${isCheckedIn ? "btn-secondary" : "btn-primary"} btn-block" data-action="check-in" data-hole-id="${h.id}">
            ${isCheckedIn ? "✓ Eingecheckt" : "Hier einchecken"}
          </button>
          ${ruleStepBox}
          <div class="stepper">
            <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${h.id}" data-delta="-1" ${displaySips <= 0 ? "disabled" : ""} aria-label="Minus">−</button>
            <div class="stepper-display">
              <div class="stepper-sips">${displaySips}</div>
              <div class="stepper-score">
                ${previewScore !== null
                  ? `Score: <strong>${formatScore(previewScore)}</strong>${displaySips >= maxSips ? " (Deckel)" : ""}`
                  : `Schlücke wählen (Par ${h.par})`}
              </div>
            </div>
            <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${h.id}" data-delta="1" ${displaySips >= maxSips + 2 ? "disabled" : ""} aria-label="Plus">+</button>
          </div>
          <div class="grid-2">
            <button type="button" class="btn btn-danger" data-action="open-confirm-lock" data-hole-id="${h.id}" data-skipped="1">Skip (+${calcSkipScore(h.deckel)})</button>
            <button type="button" class="btn btn-gold" data-action="open-confirm-lock" data-hole-id="${h.id}" data-skipped="0" ${displaySips < 1 ? "disabled" : ""}>Eintragen</button>
          </div>
          ${settings.cardsEnabled ? `<div class="text-xs dim">* Karten-Phase wird in Etappe 3 ergänzt.</div>` : ""}
        `;
      }

      const hostControls = state.isHost
        ? `<div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
             ${!routeLocked ? `<button type="button" class="btn btn-secondary btn-sm" data-action="start-pin-move" data-hole-id="${h.id}">📍 Pin ${hasPin ? "verschieben" : "setzen"}</button>` : ""}
             ${!h.evaluated && lockedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="force-eval-hole" data-hole-id="${h.id}">Manuell auswerten (${lockedCount}/${activePlayers.length})</button>` : ""}
             ${!h.evaluated && !routeLocked ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-hole" data-hole-id="${h.id}">Löschen</button>` : ""}
           </div>`
        : "";

      actionArea += hostControls;
    }

    return `
      <div class="hole-card ${isExpanded ? "is-current" : ""} ${myScore?.locked ? "is-done" : ""}" id="hole-card-${h.id}">
        <div class="hole-top" data-action="toggle-hole" data-hole-id="${h.id}" style="cursor:pointer;">
          <div>
            <div class="hole-num">Loch ${h.order}${h.isExtra ? " · Extra" : ""}${h.evaluated ? " · Abgeschlossen" : ""}${hasPin ? " · 📍" : ""}</div>
            <div class="hole-name">${escapeHtml(h.name)}</div>
            <div class="hole-meta">${escapeHtml(getDrinkMeta(h.drinkCategory).label)} · Par ${h.par} · Deckel +${h.deckel} · ${lockedCount}/${activePlayers.length} fertig</div>
          </div>
          <div class="row">
            <button type="button" class="icon-btn" style="width:30px;height:30px;" data-action="drink-info" data-cat="${escapeHtml(h.drinkCategory)}" title="Punktetabelle">ⓘ</button>
            ${myScore?.locked ? `<span class="badge badge-green tabular">${formatScore(myScore.effectiveScore)}</span>` : ""}
            <span class="dim text-sm">${isExpanded ? "▲" : "▼"}</span>
          </div>
        </div>
        ${isExpanded ? `<div class="stack mt-1">${avatarsHtml}${actionArea}</div>` : ""}
      </div>
    `;
  }).join("");

  const allFeed = getSortedFeedEntries();
  const latestThree = allFeed.slice(0, 3);
  const miniFeedCard = `
    <button type="button" class="card mini-feed-card" data-action="open-live-feed" aria-label="Vollständigen Live-Feed öffnen">
      <div class="row-between">
        <span class="section-label" style="padding:0;">Live-Feed (${allFeed.length})</span>
        <span class="text-xs dim">Alle anzeigen →</span>
      </div>
      <div class="mini-feed-list">
        ${latestThree.length > 0
          ? latestThree.map((ev, idx) => `
              <div class="mini-feed-item ${idx === 0 ? "is-latest" : ""}">
                <span class="mini-feed-text">${ev.byHost ? `<strong class="text-gold">[Host]</strong> ` : ""}${escapeHtml(ev.text)}</span>
                <span class="feed-time">${formatTime(ev.ts)}</span>
              </div>
            `).join("")
          : `<div class="text-xs dim">Noch keine Ereignisse.</div>`}
      </div>
    </button>
  `;

  root.innerHTML = `
    ${holes.length > 0 ? hybridMapCard : ""}
    ${holeEmpty}
    ${adminBar}
    ${miniRulesBar}
    <div class="stack">${holeCards}</div>
    ${miniFeedCard}
  `;

  // Leaflet flackerfrei im Slot verankern (nur wenn Straßenkarte aktiv)
  if (holes.length > 0 && state.mapMode === "street") {
    const slot = $("#leaflet-slot", root);
    if (slot) {
      ensureLeafletMap(slot, {
        holes,
        expandedHoleId: state.expandedHoleId,
        onHoleClick: (hid) => {
          state.expandedHoleId = hid;
          renderRouteTab();
          const card = document.getElementById(`hole-card-${hid}`);
          card?.scrollIntoView({ behavior: "smooth", block: "center" });
        },
        onMapClick: async (lat, lng) => {
          if (!state.pinMode || !state.isHost || state.room?.meta?.routeLocked) return;
          if (state.pinMode.mode === "new") {
            openAddHoleModal(false, lat, lng);
          } else if (state.pinMode.mode === "move" && state.pinMode.holeId) {
            await setHoleCoords(state.pinMode.holeId, lat, lng);
          }
        }
      });
      setLeafletPinningClass(Boolean(state.pinMode));
    }
  }
}

function renderScorecardTab() {
  const root = $("#view-scorecard");
  const standings = computeStandings(state.room);
  const holes = getSortedHoles(state.room);
  const pid = effectivePlayerId();
  const meRow = standings.find((r) => r.id === pid);

  const kpis = meRow
    ? `<div class="kpi-grid">
         <div class="kpi-box"><div class="kpi-value text-gold">${meRow.rank ?? "–"}</div><div class="kpi-label">Dein Platz</div></div>
         <div class="kpi-box"><div class="kpi-value ${meRow.totalScore < 0 ? "text-good" : meRow.totalScore > 0 ? "text-bad" : ""}">${formatScore(meRow.totalScore)}</div><div class="kpi-label">Gesamt</div></div>
         <div class="kpi-box"><div class="kpi-value">${meRow.crowns || 0}</div><div class="kpi-label">Kronen</div></div>
       </div>`
    : "";

  const lbRows = standings.map((r) => {
    let tag = "";
    if (isSwitched()) {
      if (r.id === pid) tag = `<span class="text-xs text-gold">(aktiv)</span>`;
      else if (r.id === state.playerId) tag = `<span class="text-xs dim">(Host)</span>`;
    } else if (r.id === state.playerId) {
      tag = `<span class="text-xs dim">(du)</span>`;
    }
    return `
      <div class="lb-row ${r.id === pid ? "is-me" : ""} ${r.rank === 1 ? "rank-1" : ""} ${r.paused ? "is-paused" : ""}">
        <div class="lb-rank">${r.rank ?? "–"}</div>
        <div>
          <div class="lb-name">${escapeHtml(r.name)} ${tag}</div>
          ${renderPlayerBadges(r)}
        </div>
        <div class="lb-score-wrap">
          <div class="lb-score ${r.totalScore < 0 ? "text-good" : r.totalScore > 0 ? "text-bad" : ""}">${formatScore(r.totalScore)}</div>
          <div class="lb-sub">${r.lockedCount}/${holes.length} Löcher</div>
        </div>
      </div>
    `;
  }).join("");

  let matrixHtml = `<div class="empty-state">Noch keine Löcher für die Scorecard angelegt.</div>`;
  if (holes.length > 0 && standings.length > 0) {
    const headCells = holes.map((h) => `<th class="num" title="${escapeHtml(h.name)}">L${h.order}<div class="text-xs dim">P${h.par}</div></th>`).join("");
    const bodyRows = standings.map((r) => {
      const cells = holes.map((h) => {
        const sc = h.scores?.[r.id];
        if (!sc?.locked) return `<td class="num dim">–</td>`;
        const cls = sc.effectiveScore < 0 ? "text-good" : sc.effectiveScore > 0 ? "text-bad" : "";
        const crown = sc.crown ? "👑" : "";
        const clickAttr = state.isHost ? `data-action="admin-edit-score" data-hole-id="${h.id}" data-player-id="${r.id}" style="cursor:pointer;"` : "";
        return `<td class="num ${cls}" ${clickAttr}>${crown}${formatScore(sc.effectiveScore)}</td>`;
      }).join("");
      return `<tr>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        ${cells}
        <td class="num"><strong>${formatScore(r.totalScore)}</strong></td>
      </tr>`;
    }).join("");

    matrixHtml = `
      <div class="table-scroll">
        <table class="info-table">
          <thead><tr><th>Spieler</th>${headCells}<th class="num">Σ</th></tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      ${state.isHost ? `<p class="text-xs dim mt-2">Admin-Tipp: Tippe direkt auf einen eingetragenen Score, um ihn zu korrigieren.</p>` : ""}
    `;
  }

  root.innerHTML = `
    ${kpis}
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live-Rangliste</h2>
          <p class="card-subtitle">Niedrigster Score gewinnt</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="drink-info">ⓘ Getränke</button>
      </div>
      <div class="lb-list">${lbRows || `<div class="empty-state">Noch keine Spieler im Raum.</div>`}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Scorecard</h2>
          <p class="card-subtitle">Alle Löcher auf einen Blick</p>
        </div>
      </div>
      ${matrixHtml}
    </div>
  `;
}

function renderCardsTab() {
  const root = $("#view-cards");
  const settings = getSettings();
  root.innerHTML = `
    <div class="card empty-state">
      <strong>Karten &amp; Lexikon</strong>
      <p class="mt-1">Status im Setup: <strong>${settings.cardsEnabled ? "Aktiviert" : "Deaktiviert"}</strong>${settings.cardsEnabled ? ` · Zeitbombe: <strong>${settings.timeBombEnabled ? "An" : "Aus"}</strong> · Caddy-Tausch: <strong>${settings.caddySwapEnabled ? "An" : "Aus"}</strong>` : ""}.</p>
      <p class="mt-2 dim">Das vollständige Kartendeck (Starter-Pool, Pools 1–3, 3→2-Überlauf, Konter-Pop-ups, Zeitbombe &amp; ⓘ-Lexikon) wird in <strong>Etappe 3</strong> eingebaut.</p>
    </div>
  `;
}

function renderRulesTab() {
  const root = $("#view-rules");
  const settings = getSettings();
  const activeFifo = getActiveFifoList();
  const maxSlots = Number(settings.fifoMaxRules) || 0;

  // Aktives FIFO-Regelboard
  const activeCardsHtml = activeFifo.length > 0
    ? activeFifo.map((entry, idx) => {
        const def = getFifoRule(entry.ruleId);
        if (!def) return "";
        let extra = "";
        if (def.special === "tabu") {
          const words = entry.tabuWords || [];
          extra = `
            <div class="tabu-chip-row">${words.map((w) => `<span class="tabu-chip">🚫 ${escapeHtml(w)}</span>`).join("")}</div>
            ${state.isHost ? `<div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-reroll" data-uid="${entry.uid}">Neu würfeln</button><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-edit" data-uid="${entry.uid}">Anpassen</button></div>` : ""}
          `;
        } else if (def.special === "thumb") {
          const masterName = state.room.players?.[entry.thumbMasterId]?.name || "?";
          extra = `
            <div class="thumb-box">
              <span>👍 Aktueller Master: <strong>${escapeHtml(masterName)}</strong></span>
              <button type="button" class="btn btn-secondary btn-sm" data-action="thumb-rotate" data-uid="${entry.uid}">Weitergeben</button>
            </div>
          `;
        } else if (def.special === "buddies") {
          const groups = Array.isArray(entry.buddyGroups) ? entry.buddyGroups : [];
          extra = `
            <div class="buddy-grid">
              ${groups.map((grp) => {
                const names = grp.map((id) => state.room.players?.[id]?.name).filter(Boolean);
                return names.length ? `<span class="buddy-pair">🤝 ${escapeHtml(names.join(" + "))}</span>` : "";
              }).join("")}
            </div>
            ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="buddies-reroll" data-uid="${entry.uid}">Neu auslosen</button>` : ""}
          `;
        }

        return `
          <div class="rule-card-active">
            <div class="row-between">
              <div class="row" style="flex-wrap:wrap;">
                <span class="badge badge-gold">Slot ${idx + 1}/${maxSlots}</span>
                <span class="rule-cat-pill ${def.isLanguage ? "is-lang" : ""}">${escapeHtml(getFifoCategoryLabel(def.category))}${def.isLanguage ? " · max. 1" : ""}</span>
              </div>
              ${state.isHost ? `<button type="button" class="btn btn-ghost btn-sm text-bad" style="min-height:auto;padding:2px 6px;" data-action="fifo-remove" data-uid="${entry.uid}">Entfernen</button>` : ""}
            </div>
            <div class="card-title">${escapeHtml(def.title)}</div>
            <div class="text-xs muted">${escapeHtml(def.short)} ${escapeHtml(def.detail)}</div>
            ${extra}
          </div>
        `;
      }).join("")
    : `<div class="empty-state" style="padding:14px;">Aktuell keine FIFO-Zusatzregel aktiv.${maxSlots > 0 ? " Zieh oben eine Regel für eure Runde!" : ""}</div>`;

  // 21er-Pool Liste (aufklappbar)
  const poolHtml = state.showAllFifoPool
    ? `<div class="stack-sm mt-2">
         ${FIFO_RULES.map((r) => {
           const isAct = activeFifo.some((x) => x.ruleId === r.id);
           return `
             <div class="rule-pool-item ${isAct ? "is-active" : ""}">
               <div>
                 <div class="row" style="flex-wrap:wrap;gap:5px;">
                   <strong class="text-sm">${escapeHtml(r.title)}</strong>
                   <span class="rule-cat-pill ${r.isLanguage ? "is-lang" : ""}">${escapeHtml(getFifoCategoryLabel(r.category))}</span>
                   ${isAct ? `<span class="badge badge-gold">Aktiv</span>` : ""}
                 </div>
                 <div class="text-xs dim mt-1">${escapeHtml(r.short)}</div>
               </div>
               ${state.isHost && !isAct && maxSlots > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="fifo-activate-manual" data-rule-id="${r.id}">Aktiv</button>` : ""}
             </div>
           `;
         }).join("")}
       </div>`
    : "";

  const fifoBoardCard = `
    <div class="card card-gold">
      <div class="card-header">
        <div>
          <h2 class="card-title">FIFO-Regelboard (${activeFifo.length}/${maxSlots})</h2>
          <p class="card-subtitle">Älteste Regel rutscht raus · max. 1 Sprachregel</p>
        </div>
        ${state.isHost && maxSlots > 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="draw-fifo-rule">🎲 Ziehen</button>` : ""}
      </div>
      <div class="stack-sm">${activeCardsHtml}</div>
      <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="toggle-fifo-pool">
        ${state.showAllFifoPool ? "21er-Regelpool ausblenden ▲" : "Alle 21 Regeln anzeigen ▼"}
      </button>
      ${poolHtml}
    </div>
  `;

  // Gerichts-Historie (mit Admin-Undo!)
  const courtHistory = Object.entries(state.room.court?.history || {})
    .map(([id, h]) => ({ id, ...h }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .slice(0, 15);

  const historyCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Gerichts-Historie</h2>
          <p class="card-subtitle">${state.isHost ? "Mit Admin-Undo bei Fehlurteilen" : "Zuletzt gefällte Urteile"}</p>
        </div>
      </div>
      <div class="stack-sm">
        ${courtHistory.length > 0
          ? courtHistory.map((h) => {
              const name = state.room.players?.[h.accusedId]?.name || "?";
              return `
                <div class="history-row ${h.undone ? "is-undone" : ""}">
                  <div>
                    <strong>${escapeHtml(h.emoji || "⚖️")} ${escapeHtml(name)}: ${escapeHtml(h.label)}</strong>
                    <div class="text-xs dim">${escapeHtml(h.reason)} · ${formatTime(h.ts)}</div>
                  </div>
                  ${state.isHost && !h.undone
                    ? `<button type="button" class="btn btn-danger btn-sm" data-action="court-undo" data-history-id="${h.id}">Undo</button>`
                    : h.undone ? `<span class="badge">Rückgängig</span>` : ""}
                </div>
              `;
            }).join("")
          : `<div class="empty-state" style="padding:12px;">Noch keine Gerichts-Urteile.</div>`}
      </div>
    </div>
  `;

  const basicRulesHtml = BASIC_RULES.map(
    (r) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">
      <div class="text-sm"><strong>${r.nr}. ${escapeHtml(r.title)}</strong></div>
      <div class="text-xs muted mt-1">${escapeHtml(r.text)}</div>
    </div>`
  ).join("");

  const allFeed = getSortedFeedEntries();
  const feedHtml = buildFeedListHtml(allFeed.slice(0, 40));

  // Admin-Panel
  let adminHtml = "";
  if (state.isHost) {
    const allPlayers = Object.entries(state.room.players || {})
      .map(([id, p]) => ({ id, ...p }))
      .filter((p) => !p.removed);

    const playerManageRows = allPlayers.map((p) => `
      <div class="card" style="padding:11px;background:var(--bg-soft);">
        <div class="row-between">
          <div>
            <strong>${escapeHtml(p.name)}</strong> ${p.id === state.room.meta.hostPlayerId ? `<span class="badge badge-gold">Host</span>` : ""}
            <div class="text-xs dim">${p.paused ? "Pausiert" : "Aktiv"}${p.isNonAlcoholic ? " · Alkoholfrei" : ""}${p.yellowCard ? " · 🟡 Gelb" : ""}</div>
          </div>
          ${p.id !== state.playerId
            ? `<button type="button" class="btn btn-sm ${state.actingPlayerId === p.id ? "btn-gold" : "btn-secondary"}" data-action="switch-player" data-player-id="${p.id}">
                 ${state.actingPlayerId === p.id ? "Aktiv" : "Als spielen"}
               </button>`
            : `<span class="text-xs dim">Du</span>`}
        </div>
        <div class="row-wrap mt-2">
          ${settings.dresscodeEnabled ? `
            <button type="button" class="btn btn-sm ${p.dresscodeBonus ? "btn-primary" : "btn-secondary"}" data-action="toggle-dresscode" data-player-id="${p.id}">
              Dresscode ${p.dresscodeBonus ? "✓ (−1)" : "−1"}
            </button>` : ""}
          ${p.id !== state.room.meta.hostPlayerId ? `
            <button type="button" class="btn btn-sm btn-secondary" data-action="toggle-pause" data-player-id="${p.id}">
              ${p.paused ? "Reaktivieren" : "Pausieren"}
            </button>
            <button type="button" class="btn btn-sm btn-danger" data-action="remove-player" data-player-id="${p.id}">Entfernen</button>
          ` : ""}
        </div>
      </div>
    `).join("");

    adminHtml = `
      <div class="card card-gold">
        <div class="card-header">
          <div>
            <h2 class="card-title text-gold">Admin / Caddy-Master</h2>
            <p class="card-subtitle">Änderungen gelten sofort live für alle Spieler</p>
          </div>
        </div>

        <div class="field mb-3">
          <label for="set-fifo">FIFO-Zusatzregeln gleichzeitig aktiv</label>
          <select id="set-fifo" class="select" data-setting="fifoMaxRules">
            <option value="0" ${settings.fifoMaxRules === 0 ? "selected" : ""}>0 (Aus)</option>
            <option value="1" ${settings.fifoMaxRules === 1 ? "selected" : ""}>Max. 1</option>
            <option value="2" ${settings.fifoMaxRules === 2 ? "selected" : ""}>Max. 2 (Standard)</option>
            <option value="3" ${settings.fifoMaxRules === 3 ? "selected" : ""}>Max. 3</option>
          </select>
        </div>

        <div class="field mb-2">
          <label for="set-petz">Petzen &amp; Glücksrad-Modus</label>
          <select id="set-petz" class="select" data-setting="petzMode">
            <option value="wheel_and_direct" ${settings.petzMode === "wheel_and_direct" ? "selected" : ""}>Glücksrad &amp; Direkt-Buttons (Standard)</option>
            <option value="direct_only" ${settings.petzMode === "direct_only" ? "selected" : ""}>Nur Direkt-Buttons</option>
            <option value="off" ${settings.petzMode === "off" ? "selected" : ""}>Aus</option>
          </select>
        </div>

        <div class="switch-row">
          <div class="switch-label"><strong>Kartendeck aktiv</strong><small>Power-Up-Karten &amp; Ziehphasen</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="cardsEnabled" ${settings.cardsEnabled ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>
        <div class="switch-row">
          <div class="switch-label"><strong>Zeitbombe</strong><small>Nur aktiv, wenn Kartendeck an ist</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="timeBombEnabled" ${settings.timeBombEnabled ? "checked" : ""} ${!settings.cardsEnabled ? "disabled" : ""} /><span class="switch-slider"></span></label>
        </div>
        <div class="switch-row">
          <div class="switch-label"><strong>Caddy-Tausch (Hygiene-Option)</strong><small>Schaltet Gläsertausch in Pool 1 ein/aus</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="caddySwapEnabled" ${settings.caddySwapEnabled ? "checked" : ""} ${!settings.cardsEnabled ? "disabled" : ""} /><span class="switch-slider"></span></label>
        </div>
        <div class="switch-row">
          <div class="switch-label"><strong>Dresscode-Bonus (−1)</strong><small>Aktiviert −1 Schalter je Spieler</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="dresscodeEnabled" ${settings.dresscodeEnabled ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>
        <div class="switch-row">
          <div class="switch-label"><strong>Fix-Strafen-Menü</strong><small>Verschütten / Klo / Zeugen</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="fixPenaltiesEnabled" ${settings.fixPenaltiesEnabled ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>
        <div class="switch-row">
          <div class="switch-label"><strong>Route sperren</strong><small>Sperrt Löschen &amp; Verschieben von Pins</small></div>
          <label class="switch"><input type="checkbox" id="toggle-route-lock" ${state.room.meta.routeLocked ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>

        <div class="section-label mt-3 mb-2">Spieler verwalten &amp; Switch</div>
        <div class="stack-sm">${playerManageRows}</div>
      </div>
    `;
  }

  root.innerHTML = `
    ${fifoBoardCard}
    ${historyCard}
    ${adminHtml}
    <div class="card">
      <h2 class="card-title mb-2">Die 6 festen Grundregeln</h2>
      <div>${basicRulesHtml}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live-Feed</h2>
          <p class="card-subtitle">Neueste Ereignisse oben</p>
        </div>
      </div>
      <div class="feed-list">${feedHtml}</div>
    </div>

    <div class="row-wrap">
      <button type="button" class="btn btn-secondary flex-1" data-action="open-room-info">Raum &amp; Backup-Link</button>
      <button type="button" class="btn btn-danger" data-action="logout-local">Abmelden</button>
    </div>
  `;
}

/* =========================================================
   GLOBAL EVENTS
========================================================= */
function bindEvents() {
  $$("[data-auth-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.authTab;
      $$("[data-auth-tab]").forEach((b) => {
        const active = b.dataset.authTab === target;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      $("#form-join").classList.toggle("hidden", target !== "join");
      $("#form-create").classList.toggle("hidden", target !== "create");
      $("#form-host-pin").classList.toggle("hidden", target !== "host");
      setAuthError("");
    });
  });

  $("#btn-gen-code").addEventListener("click", () => {
    $("#create-code").value = generateRoomCode();
  });
  $("#form-create").addEventListener("submit", handleCreateRoom);
  $("#form-join").addEventListener("submit", handleJoinRoom);
  $("#form-host-pin").addEventListener("submit", handleHostPinLogin);

  $("#btn-room-info").addEventListener("click", openRoomInfoModal);
  $("#btn-drink-info").addEventListener("click", () => openDrinkInfoModal(null));
  $("#btn-petz").addEventListener("click", () => {
    state.courtOpenManual = true;
    state.dismissedCaseId = null;
    state.renderedCourtKey = null;
    syncCourtOverlay();
  });
  $("#btn-exit-switch").addEventListener("click", () => {
    state.actingPlayerId = null;
    renderAll();
    showToast("Zurück zu deinem Profil");
  });

  $$(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tab = btn.dataset.nav;
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  });

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    // Standard-Modals
    if (action === "modal-backdrop") { if (activeModalCloseable) closeModal(); return; }
    if (action === "close-modal") return closeModal();
    if (action === "open-room-info") return openRoomInfoModal();
    if (action === "open-live-feed") return openLiveFeedModal();
    if (action === "drink-info") { e.stopPropagation(); return openDrinkInfoModal(el.dataset.cat || null); }
    if (action === "logout-local") return logoutLocal();
    if (action === "copy-text") {
      const txt = el.dataset.copy;
      try {
        await navigator.clipboard.writeText(txt);
        showToast(el.dataset.label || "Kopiert", "success");
      } catch {
        window.prompt("Bitte manuell kopieren:", txt);
      }
      return;
    }

    // Gericht / Glücksrad Overlay
    if (action === "close-court-local") {
      state.courtOpenManual = false;
      hideCourtOverlay();
      return;
    }
    if (action === "dismiss-court") {
      state.courtOpenManual = false;
      const cid = state.room?.court?.activeCase?.caseId;
      if (cid) state.dismissedCaseId = cid;
      hideCourtOverlay();
      return;
    }
    if (action === "court-spin") return triggerCourtWheelSpin();
    if (action === "court-direct") {
      const btnDef = DIRECT_PENALTIES.find((d) => d.id === el.dataset.directId);
      if (!btnDef) return;
      await applyCourtOutcome({ expectedStatus: "pending", resolutionType: "direct", outcome: btnDef });
      return;
    }
    if (action === "court-cancel" && state.isHost) {
      await fb.set(roomRef("court/activeCase"), null);
      state.courtOpenManual = false;
      await addFeed("admin", "Host hat den offenen Gerichts-Fall abgebrochen.", true);
      return;
    }
    if (action === "court-close-resolved") {
      state.courtOpenManual = false;
      await fb.set(roomRef("court/activeCase"), null);
      hideCourtOverlay();
      return;
    }
    if (action === "court-undo" && state.isHost) {
      await undoCourtHistory(el.dataset.historyId);
      return;
    }

    // Hybrid-Karte & Pinning
    if (action === "set-map-mode") {
      state.mapMode = el.dataset.mode === "street" ? "street" : "course";
      try { localStorage.setItem(LS_MAP_MODE, state.mapMode); } catch {}
      state.pinMode = null;
      renderRouteTab();
      return;
    }
    if (action === "select-map-hole") {
      const hid = el.dataset.holeId;
      state.expandedHoleId = hid;
      renderRouteTab();
      document.getElementById(`hole-card-${hid}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (action === "start-pin-new" && state.isHost) {
      state.mapMode = "street";
      state.pinMode = { mode: "new" };
      renderRouteTab();
      showToast("Tippe jetzt auf die Karte");
      return;
    }
    if (action === "start-pin-move" && state.isHost) {
      state.mapMode = "street";
      state.pinMode = { mode: "move", holeId: el.dataset.holeId };
      renderRouteTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast("Tippe auf die neue Position auf der Karte");
      return;
    }
    if (action === "cancel-pin-mode") {
      state.pinMode = null;
      setLeafletPinningClass(false);
      renderRouteTab();
      return;
    }
    if (action === "map-locate") {
      locateUserOnMap(
        () => showToast("Standort gefunden", "success"),
        (err) => showToast(err, "error")
      );
      return;
    }
    if (action === "map-fit") {
      const ok = fitLeafletToHoles(getSortedHoles(state.room));
      if (!ok) showToast("Noch keine Pins gesetzt.");
      return;
    }

    // Löcher & Score-Eingabe
    if (action === "open-add-hole") return openAddHoleModal(false);
    if (action === "open-add-extra") return openAddHoleModal(true);
    if (action === "add-test-holes") return addTestHoles();
    if (action === "delete-hole") return deleteHole(el.dataset.holeId);
    if (action === "toggle-hole") {
      const hid = el.dataset.holeId;
      state.expandedHoleId = state.expandedHoleId === hid ? null : hid;
      renderRouteTab();
      return;
    }
    if (action === "check-in") return checkInHole(el.dataset.holeId);
    if (action === "goto-rules") {
      state.tab = "rules";
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    if (action === "sip-step") {
      const hid = el.dataset.holeId;
      const delta = Number(el.dataset.delta);
      const curr = getDraftSips(hid) ?? 0;
      setDraftSips(hid, Math.max(0, curr + delta));
      renderRouteTab();
      return;
    }

    if (action === "open-confirm-lock") {
      const hid = el.dataset.holeId;
      const skipped = el.dataset.skipped === "1";
      const sips = getDraftSips(hid) ?? 0;
      if (!skipped && sips < 1) return showToast("Mind. 1 Schluck wählen.", "error");
      return openConfirmLockModal(hid, { actualSips: sips, skipped });
    }

    if (action === "confirm-lock-score") {
      const hid = el.dataset.holeId;
      const skipped = el.dataset.skipped === "1";
      const sips = Number(el.dataset.sips) || 0;
      closeModal();
      return lockScore(hid, { actualSips: sips, skipped });
    }

    if (action === "force-eval-hole") return evaluateHoleIfReady(el.dataset.holeId, true);
    if (action === "admin-edit-score" && state.isHost) {
      return openAdminEditScoreModal(el.dataset.holeId, el.dataset.playerId);
    }

    // FIFO-Regelboard
    if (action === "draw-fifo-rule") {
      return activateFifoRule({ manualRuleId: null, holeId: el.dataset.holeId || null });
    }
    if (action === "skip-fifo-step") {
      return skipHoleRuleStep(el.dataset.holeId);
    }
    if (action === "fifo-activate-manual" && state.isHost) {
      return activateFifoRule({ manualRuleId: el.dataset.ruleId, holeId: null });
    }
    if (action === "fifo-remove" && state.isHost) {
      return removeFifoRule(el.dataset.uid);
    }
    if (action === "toggle-fifo-pool") {
      state.showAllFifoPool = !state.showAllFifoPool;
      renderRulesTab();
      return;
    }
    if (action === "thumb-rotate") return rotateThumbMaster(el.dataset.uid);
    if (action === "buddies-reroll" && state.isHost) return rerollBuddyPairs(el.dataset.uid);
    if (action === "tabu-reroll" && state.isHost) return rerollTabuWords(el.dataset.uid);
    if (action === "tabu-edit" && state.isHost) {
      const item = getActiveFifoList().find((x) => x.uid === el.dataset.uid);
      return openTabuEditModal(el.dataset.uid, item?.tabuWords || []);
    }

    // Admin Spieler-Verwaltung & Switch
    if (action === "switch-player" && state.isHost) {
      const targetId = el.dataset.playerId;
      state.actingPlayerId = state.actingPlayerId === targetId ? null : targetId;
      renderAll();
      if (state.actingPlayerId) {
        const name = state.room.players?.[targetId]?.name || "Spieler";
        triggerFeedback("gold");
        showToast(`Du spielst jetzt als ${name}`, "success");
      }
      return;
    }
    if (action === "toggle-dresscode" && state.isHost) {
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p) return;
      const next = !p.dresscodeBonus;
      await fb.update(roomRef(`players/${pid}`), { dresscodeBonus: next });
      await addFeed("admin", `Dresscode-Bonus (−1) für ${p.name}: ${next ? "aktiviert" : "entfernt"}.`, true);
      return;
    }
    if (action === "toggle-pause" && state.isHost) {
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p) return;
      const next = !p.paused;
      await fb.update(roomRef(`players/${pid}`), { paused: next });
      await addFeed("admin", `${p.name} wurde ${next ? "pausiert" : "reaktiviert"}.`, true);
      return;
    }
    if (action === "remove-player" && state.isHost) {
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p) return;
      if (!window.confirm(`„${p.name}“ wirklich aus dem Turnier entfernen?`)) return;
      await fb.update(roomRef(`players/${pid}`), { removed: true, paused: true });
      await addFeed("admin", `${p.name} wurde vom Host entfernt.`, true);
    }
  });

  document.addEventListener("change", async (e) => {
    if (!state.isHost) return;
    const t = e.target;
    if (t.dataset.setting === "fifoMaxRules") {
      await fb.update(roomRef("settings"), { fifoMaxRules: Number(t.value) });
      await addFeed("admin", `FIFO-Regel-Limit geändert auf: ${t.value}.`, true);
      return;
    }
    if (t.dataset.setting === "petzMode") {
      await fb.update(roomRef("settings"), { petzMode: t.value });
      await addFeed("admin", `Petz-Modus geändert auf: ${t.value}.`, true);
      return;
    }
    if (t.dataset.settingToggle) {
      const key = t.dataset.settingToggle;
      await fb.update(roomRef("settings"), { [key]: Boolean(t.checked) });
      await addFeed("admin", `Einstellung ${key}: ${t.checked ? "an" : "aus"}.`, true);
      return;
    }
    if (t.id === "toggle-route-lock") {
      await fb.update(roomRef("meta"), { routeLocked: Boolean(t.checked) });
      if (t.checked) {
        state.pinMode = null;
        setLeafletPinningClass(false);
      }
      await addFeed("admin", `Route ${t.checked ? "gesperrt" : "entsperrt"}.`, true);
    }
  });
}

/* =========================================================
   BOOT
========================================================= */
async function boot() {
  bindEvents();
  $("#create-code").value = generateRoomCode();

  try {
    const savedTab = localStorage.getItem(LS_TAB);
    if (savedTab && ["route", "scorecard", "cards", "rules"].includes(savedTab)) state.tab = savedTab;
    const savedMap = localStorage.getItem(LS_MAP_MODE);
    if (savedMap === "street" || savedMap === "course") state.mapMode = savedMap;
  } catch {}

  try {
    await initFirebase();
  } catch (err) {
    console.error(err);
    setAuthError(err.message || "Firebase konnte nicht geladen werden.");
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const urlRoom = normalizeRoomCode(params.get("room"));
  const urlPlayer = params.get("player");

  if (urlRoom && urlPlayer) {
    try {
      const pSnap = await fb.get(fb.ref(fb.db, `rooms/${urlRoom}/players/${urlPlayer}`));
      if (pSnap.exists()) {
        saveSession(urlRoom, urlPlayer);
        state.playerId = urlPlayer;
        state.isHost = isLocalHostFor(urlRoom);
        window.history.replaceState({}, "", window.location.pathname);
        subscribeRoom(urlRoom);
        showToast("Profil per Backup-Link wiederhergestellt", "success");
        return;
      }
    } catch {}
  }

  if (urlRoom) $("#join-code").value = urlRoom;

  const session = readJson(LS_SESSION, null);
  if (session?.roomCode && session?.playerId) {
    state.playerId = session.playerId;
    state.isHost = isLocalHostFor(session.roomCode);
    subscribeRoom(session.roomCode);
  }
}

boot();