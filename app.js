/* =========================================================
   PUB GOLF — Etappe 1 Kernlogik & UI
   Firebase RTDB, Räume, Host-PIN, Spieler-Switch,
   Auto-Session/Draft/Backup-Link, Scorecard & Leaderboard
========================================================= */
import {
  DEFAULT_SETTINGS,
  DRINK_CATEGORIES,
  DRINK_ORDER,
  BASIC_RULES,
  TEST_HOLES,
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
  normalizeRoomCode,
  formatScore,
  formatTime,
  getInitials,
  escapeHtml,
  getSortedHoles,
  getHolePreload,
  getPendingHandicap,
  computeStandings
} from "./data.js";

/* =========================================================
   LOCAL STORAGE KEYS (4-Ebenen-Persistenz)
========================================================= */
const LS_SESSION = "pg_session_v1";
const LS_HOST_ROOMS = "pg_host_rooms_v1";
const LS_DRAFTS = "pg_drafts_v1";
const LS_TAB = "pg_last_tab_v1";

/* =========================================================
   APP STATE
========================================================= */
let fb = null; // { db, ref, get, set, update, push, onValue, runTransaction, remove }
let roomUnsub = null;
let connectedUnsub = null;

const state = {
  roomCode: null,
  playerId: null,       // eigenes Profil auf diesem Gerät
  actingPlayerId: null, // im Admin Spieler-Switch weicht dies ab
  isHost: false,
  room: null,
  tab: "route",
  online: null,
  expandedHoleId: null,
  lastEvaluatedSeen: new Set(),
  initialSnapshotDone: false
};

/* =========================================================
   SMALL STORAGE & DOM HELPERS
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
  } catch {
    /* Speicher evtl. voll oder blockiert */
  }
}

function saveSession(roomCode, playerId) {
  writeJson(LS_SESSION, { roomCode, playerId });
}

function clearSession() {
  try {
    localStorage.removeItem(LS_SESSION);
  } catch {}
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
   FEEDBACK (VIBRATION + VISUELLER PULSE + TOAST + BANNER)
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
   MODAL / BOTTOM-SHEET HELPER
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
   RAUM-ABONNEMENT & SESSION-VERBINDUNG
========================================================= */
function subscribeRoom(roomCode) {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  state.roomCode = roomCode;
  state.initialSnapshotDone = false;
  state.lastEvaluatedSeen = new Set();

  roomUnsub = fb.onValue(
    fb.ref(fb.db, `rooms/${roomCode}`),
    (snap) => {
      const data = snap.val();
      if (!data || !data.meta) {
        showToast("Raum nicht gefunden oder gelöscht.", "error");
        logoutLocal();
        return;
      }

      // Neue Loch-Auswertungen für Banner/Pulse erkennen
      const holes = getSortedHoles(data);
      if (!state.initialSnapshotDone) {
        for (const h of holes) {
          if (h.evaluated) state.lastEvaluatedSeen.add(h.id);
        }
        state.initialSnapshotDone = true;
      } else {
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
      }

      state.room = data;

      // Host-Status prüfen (lokal gespeichert ODER passt zur meta.hostPlayerId)
      state.isHost = isLocalHostFor(roomCode) || (Boolean(state.playerId) && data.meta.hostPlayerId === state.playerId);

      // Prüfen, ob eigenes Profil noch existiert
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

      // Falls geswitchter Spieler entfernt wurde, zurückspringen
      if (state.actingPlayerId && !data.players?.[state.actingPlayerId]) {
        state.actingPlayerId = null;
      }

      // Standard-Loch aufklappen
      if (!state.expandedHoleId || !data.holes?.[state.expandedHoleId]) {
        const nextOpen = holes.find((h) => !h.evaluated) || holes[0];
        state.expandedHoleId = nextOpen ? nextOpen.id : null;
      }

      showAppScreen();
      renderAll();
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
  clearSession();
  state.roomCode = null;
  state.playerId = null;
  state.actingPlayerId = null;
  state.isHost = false;
  state.room = null;
  state.expandedHoleId = null;
  closeModal();
  showAuthScreen();
}

/* =========================================================
   AUTH-AKTIONEN (ERSTELLEN / BEITRETEN / HOST-PIN)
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

  if (roomCode.length < 3) return setAuthError("Raum-Code muss mind. 3 Zeichen haben (A–Z, 0–9, - oder _).");
  if (!name) return setAuthError("Bitte gib deinen Namen ein.");
  if (!/^\d{4}$/.test(pin)) return setAuthError("Die Admin-PIN muss genau 4 Ziffern haben.");

  try {
    const existing = await fb.get(fb.ref(fb.db, `rooms/${roomCode}/meta`));
    if (existing.exists()) {
      return setAuthError(`Der Raum-Code „${roomCode}“ existiert bereits. Nutze „Neu“ für einen freien Code.`);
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
      return setAuthError(`Der Name „${name}“ ist im Raum schon vergeben. Wähle einen anderen Namen oder öffne deinen Backup-Link.`);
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
   SPIEL-AKTIONEN (LÖCHER, CHECK-IN, SCORES, AUSWERTUNG)
========================================================= */
async function addHole({ name, drinkCategory, par, deckel, isExtra = false }) {
  const holes = getSortedHoles(state.room);
  const nextOrder = holes.length + 1;
  const meta = getDrinkMeta(drinkCategory);
  const finalPar = meta.parEditable ? Math.max(1, Number(par) || meta.par) : meta.par;
  const finalDeckel = meta.deckelEditable ? Math.max(1, Number(deckel) || meta.deckel) : meta.deckel;
  const id = generateId("h");

  await fb.set(roomRef(`holes/${id}`), {
    order: nextOrder,
    name: name.trim(),
    drinkCategory,
    par: finalPar,
    deckel: finalDeckel,
    isExtra: Boolean(isExtra),
    started: false,
    evaluated: false,
    bossId: null,
    winnerIds: [],
    checkIns: {},
    scores: {}
  });
  await addFeed("hole", `Loch ${nextOrder} angelegt: ${name.trim()} (${meta.label}, Par ${finalPar}).`, true);
  state.expandedHoleId = id;
  showToast(`Loch ${nextOrder} hinzugefügt`, "success");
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
  // Reihenfolge sauber neu nummerieren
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

  const existing = h.scores?.[pid];
  if (existing?.locked) {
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
    : `${finalSips} Schluck (${formatScore(effectiveScore)})`;
  await addFeed("score", `${p.name} · Loch ${h.order}: ${summary}`);
  triggerFeedback("green");
  showToast(`Loch ${h.order} gespeichert`, "success");

  // Prüfen, ob alle aktiven Spieler fertig sind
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

    // Kandidaten für Loch-Krone (gesperrt, nicht geskippt, kein volles Glas verschüttet)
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

  if (txRes.committed && winnersResult.length > 0) {
    await Promise.all(
      winnersResult.map((wid) =>
        fb.runTransaction(roomRef(`players/${wid}/crowns`), (c) => (Number(c) || 0) + 1)
      )
    );
    const names = winnersResult.map((id) => latest.players?.[id]?.name || "?").join(", ");
    const bossName = latest.players?.[bossResult]?.name || "";
    const extra = winnersResult.length > 1 ? ` (Loch-Boss per Zufall: ${bossName})` : "";
    await addFeed("eval", `Loch ${h.order} ausgewertet — Loch-Krone an: ${names}${extra}`, force);
  } else if (txRes.committed) {
    await addFeed("eval", `Loch ${h.order} abgeschlossen.`, force);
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
   MODALS: GETRÄNKETABELLE, RAUM-INFO, BESTÄTIGUNG, ADMIN
========================================================= */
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
    ? `Wirklich aufgeben (Skip)?`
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

function openAddHoleModal(isExtra = false) {
  const opts = DRINK_ORDER.map(
    (k) => `<option value="${k}" ${k === "normal" ? "selected" : ""}>${DRINK_CATEGORIES[k].label} (${DRINK_CATEGORIES[k].examples})</option>`
  ).join("");

  openModal({
    title: isExtra ? "Extra-Loch anhängen" : "Neues Loch anlegen",
    bodyHtml: `
      <form id="form-add-hole" class="stack">
        <div class="field">
          <label for="new-hole-name">Bar- / Lochname (frei wählbar)</label>
          <input id="new-hole-name" class="input" type="text" placeholder="z. B. Iris Pub, Finale Bar…" maxlength="36" required />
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
        <small class="field-hint">Ab Etappe 2 platzierst du die Löcher direkt per Tipp auf der echten Karte.</small>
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
          isExtra
        });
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
    title: `Admin: Score ändern`,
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

function openPetzPlaceholderModal() {
  openModal({
    title: "Gericht & Glücksrad",
    bodyHtml: `
      <p class="text-sm muted">Der <strong>🚨 Petzen</strong>-Button ist bereits global im Header verankert und folgt dem Setup-Schalter (<code>${escapeHtml(getSettings().petzMode)}</code>).</p>
      <p class="text-sm muted">In <strong>Etappe 2</strong> kommen hier das globale Alarm-Banner, die 4 Direkt-Buttons (<code>+1</code>, <code>+2</code>, <code>Stamperl</code>, <code>Freispruch</code>) und das synchronisierte <strong>12-Felder-Glücksrad</strong> dazu.</p>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Alles klar</button>`
  });
}

/* =========================================================
   RENDERING
========================================================= */
function renderAll() {
  if (!state.room) return;
  const settings = getSettings();

  // Header & Petz-Button
  $("#header-room-code").textContent = state.roomCode;
  $("#btn-petz").classList.toggle("hidden", settings.petzMode === "off");

  // Host Spieler-Switch Banner
  const switchBanner = $("#host-switch-banner");
  if (isSwitched()) {
    switchBanner.classList.remove("hidden");
    $("#host-switch-label").textContent = `Aktiv als: ${getEffectivePlayer()?.name || "?"}`;
  } else {
    switchBanner.classList.add("hidden");
  }

  // Aktiver Tab
  $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === state.tab));
  $$(".tab-view").forEach((view) => view.classList.toggle("active", view.dataset.tab === state.tab));

  renderRouteTab();
  renderScorecardTab();
  renderCardsTab();
  renderRulesTab();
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
  if (activeHand > 0) badges.push(`<span class="badge badge-red">⛳ +${activeHand}</span>`);
  else if (pendHand > 0) badges.push(`<span class="badge badge-yellow">⛳ +${pendHand} (nächstes)</span>`);
  return badges.length ? `<div class="badge-row">${badges.join("")}</div>` : "";
}

function renderRouteTab() {
  const root = $("#view-route");
  const holes = getSortedHoles(state.room);
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const activePlayers = Object.entries(state.room.players || {}).filter(([, p]) => !p.removed && !p.paused);
  const currentHole = holes.find((h) => h.id === state.expandedHoleId) || holes[0];

  // Kompakte Kopfzeile für das aktive Loch
  const headerCard = currentHole
    ? `<div class="card card-gold">
         <div class="row-between">
           <div>
             <div class="hole-num">Loch ${currentHole.order}${currentHole.isExtra ? " · Extra" : ""}</div>
             <div class="hole-name">${escapeHtml(currentHole.name)}</div>
             <div class="hole-meta">${escapeHtml(getDrinkMeta(currentHole.drinkCategory).label)} · Par ${currentHole.par} · Deckel +${currentHole.deckel}</div>
           </div>
           <button type="button" class="icon-btn" data-action="drink-info" data-cat="${escapeHtml(currentHole.drinkCategory)}" title="Punktetabelle">ⓘ</button>
         </div>
       </div>`
    : `<div class="card card-glass empty-state">
         <strong>Noch keine Löcher angelegt</strong>
         ${state.isHost
           ? "Lege eigene Löcher an oder starte direkt mit 4 Test-Löchern, um den Live-Sync zu prüfen."
           : "Warte kurz, bis der Host die Route anlegt."}
       </div>`;

  // Admin-Schnellleiste
  const adminBar = state.isHost
    ? `<div class="row-wrap">
         <button type="button" class="btn btn-primary btn-sm" data-action="open-add-hole">+ Loch anlegen</button>
         ${holes.length === 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="add-test-holes">4 Test-Löcher anlegen</button>` : `<button type="button" class="btn btn-secondary btn-sm" data-action="open-add-extra">+ Extra-Loch</button>`}
         <span class="badge ${state.room.meta.routeLocked ? "badge-green" : ""}">${state.room.meta.routeLocked ? "Route gesperrt" : "Route offen"}</span>
       </div>`
    : "";

  // Loch-Karten
  const holeCards = holes.map((h) => {
    const isExpanded = h.id === state.expandedHoleId;
    const myScore = h.scores?.[pid];
    const isCheckedIn = Boolean(h.checkIns?.[pid]);
    const checkedIds = Object.keys(h.checkIns || {}).filter((id) => state.room.players?.[id] && !state.room.players[id].removed);
    const lockedCount = activePlayers.filter(([id]) => h.scores?.[id]?.locked).length;
    const maxSips = calcMaxCountedSips(h.par, h.deckel);
    const preload = getHolePreload(me);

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
      if (myScore?.locked) {
        const resLabel = myScore.skipped
          ? "Skip / Aufgegeben"
          : myScore.fullSpill
            ? "Volles Glas verschüttet"
            : myScore.deliberateSpill
              ? "Absichtlich umgeworfen"
              : `${myScore.actualSips} Schluck${myScore.actualSips === 1 ? "" : "e"}`;
        actionArea = `
          <div class="kpi-box" style="border-color:rgba(52,168,116,0.4);">
            <div class="text-xs text-good" style="font-weight:700;">EINGETRAGEN &amp; GESPERRT ${myScore.crown ? "· 👑 LOCH-KRONE" : ""}</div>
            <div class="kpi-value mt-1">${formatScore(myScore.effectiveScore)}</div>
            <div class="kpi-label">${escapeHtml(resLabel)}${myScore.preloadApplied ? ` (inkl. +${myScore.preloadApplied} Handicap)` : ""}</div>
          </div>
          ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${h.id}" data-player-id="${pid}">Admin: Score korrigieren</button>` : ""}
        `;
      } else {
        actionArea = `
          <button type="button" class="btn ${isCheckedIn ? "btn-secondary" : "btn-primary"} btn-block" data-action="check-in" data-hole-id="${h.id}">
            ${isCheckedIn ? "✓ Eingecheckt" : "Hier einchecken"}
          </button>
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
        `;
      }

      // Host-Aktionen pro Loch
      const hostControls = state.isHost
        ? `<div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
             ${!h.evaluated && lockedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="force-eval-hole" data-hole-id="${h.id}">Manuell auswerten (${lockedCount}/${activePlayers.length})</button>` : ""}
             ${!h.evaluated && !state.room.meta.routeLocked ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-hole" data-hole-id="${h.id}">Löschen</button>` : ""}
           </div>`
        : "";

      actionArea += hostControls;
    }

    return `
      <div class="hole-card ${isExpanded ? "is-current" : ""} ${myScore?.locked ? "is-done" : ""}">
        <div class="hole-top" data-action="toggle-hole" data-hole-id="${h.id}" style="cursor:pointer;">
          <div>
            <div class="hole-num">Loch ${h.order}${h.evaluated ? " · Abgeschlossen" : ""}</div>
            <div class="hole-name">${escapeHtml(h.name)}</div>
            <div class="hole-meta">${escapeHtml(getDrinkMeta(h.drinkCategory).label)} · Par ${h.par} · Deckel +${h.deckel} · ${lockedCount}/${activePlayers.length} fertig</div>
          </div>
          <div class="row">
            ${myScore?.locked ? `<span class="badge badge-green tabular">${formatScore(myScore.effectiveScore)}</span>` : ""}
            <span class="dim text-sm">${isExpanded ? "▲" : "▼"}</span>
          </div>
        </div>
        ${isExpanded ? `<div class="stack mt-1">${avatarsHtml}${actionArea}</div>` : ""}
      </div>
    `;
  }).join("");

  root.innerHTML = `
    ${headerCard}
    ${adminBar}
    <div class="section-label">Route (Etappe 1 · echte Karte folgt in Etappe 2)</div>
    <div class="stack">${holeCards}</div>
  `;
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

  const lbRows = standings.map((r) => `
    <div class="lb-row ${r.id === pid ? "is-me" : ""} ${r.rank === 1 ? "rank-1" : ""} ${r.paused ? "is-paused" : ""}">
      <div class="lb-rank">${r.rank ?? "–"}</div>
      <div>
        <div class="lb-name">${escapeHtml(r.name)} ${r.id === state.playerId ? `<span class="text-xs dim">(du)</span>` : ""}</div>
        ${renderPlayerBadges(r)}
      </div>
      <div class="lb-score-wrap">
        <div class="lb-score ${r.totalScore < 0 ? "text-good" : r.totalScore > 0 ? "text-bad" : ""}">${formatScore(r.totalScore)}</div>
        <div class="lb-sub">${r.lockedCount}/${holes.length} Löcher</div>
      </div>
    </div>
  `).join("");

  // Scorecard-Matrix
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
  const feedEntries = Object.values(state.room.liveFeed || {})
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .slice(0, 40);

  const basicRulesHtml = BASIC_RULES.map(
    (r) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">
      <div class="text-sm"><strong>${r.nr}. ${escapeHtml(r.title)}</strong></div>
      <div class="text-xs muted mt-1">${escapeHtml(r.text)}</div>
    </div>`
  ).join("");

  const feedHtml = feedEntries.length
    ? feedEntries.map((ev) => `
        <div class="feed-item">
          <span>${ev.byHost ? `<strong class="text-gold">[Host]</strong> ` : ""}${escapeHtml(ev.text)}</span>
          <span class="feed-time">${formatTime(ev.ts)}</span>
        </div>
      `).join("")
    : `<div class="empty-state">Noch keine Ereignisse.</div>`;

  // Admin-Bereich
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
            <div class="text-xs dim">${p.paused ? "Pausiert" : "Aktiv"}${p.isNonAlcoholic ? " · Alkoholfrei" : ""}</div>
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
          <div class="switch-label"><strong>Route sperren</strong><small>Verhindert versehentliches Löschen von Löchern</small></div>
          <label class="switch"><input type="checkbox" id="toggle-route-lock" ${state.room.meta.routeLocked ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>

        <div class="section-label mt-3 mb-2">Spieler verwalten &amp; Switch</div>
        <div class="stack-sm">${playerManageRows}</div>
      </div>
    `;
  }

  root.innerHTML = `
    ${adminHtml}
    <div class="card">
      <h2 class="card-title mb-2">Die 6 festen Grundregeln</h2>
      <div>${basicRulesHtml}</div>
      <div class="text-xs dim mt-2">Aktive FIFO-Zusatzregeln (21er-Pool) folgen in Etappe 2.</div>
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
   GLOBAL EVENT HANDLERS (Delegation)
========================================================= */
function bindEvents() {
  // Auth-Tabs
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

  // Header
  $("#btn-room-info").addEventListener("click", openRoomInfoModal);
  $("#btn-drink-info").addEventListener("click", () => openDrinkInfoModal(null));
  $("#btn-petz").addEventListener("click", openPetzPlaceholderModal);
  $("#btn-exit-switch").addEventListener("click", () => {
    state.actingPlayerId = null;
    renderAll();
    showToast("Zurück zu deinem Profil");
  });

  // Bottom Nav
  $$(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tab = btn.dataset.nav;
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  });

  // Klick-Delegation für dynamische Inhalte & Modals
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (action === "modal-backdrop") {
      if (activeModalCloseable) closeModal();
      return;
    }
    if (action === "close-modal") {
      closeModal();
      return;
    }
    if (action === "open-room-info") return openRoomInfoModal();
    if (action === "drink-info") return openDrinkInfoModal(el.dataset.cat || null);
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

    if (action === "sip-step") {
      const hid = el.dataset.holeId;
      const delta = Number(el.dataset.delta);
      const curr = getDraftSips(hid) ?? 0;
      const next = Math.max(0, curr + delta);
      setDraftSips(hid, next);
      renderRouteTab(); // Optimistic UI: 0 ms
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

    if (action === "force-eval-hole") {
      return evaluateHoleIfReady(el.dataset.holeId, true);
    }

    if (action === "admin-edit-score") {
      if (!state.isHost) return;
      return openAdminEditScoreModal(el.dataset.holeId, el.dataset.playerId);
    }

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
      return;
    }
  });

  // Live-Settings Änderungen (Selects & Toggles im Admin-Panel)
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
    if (savedTab && ["route", "scorecard", "cards", "rules"].includes(savedTab)) {
      state.tab = savedTab;
    }
  } catch {}

  try {
    await initFirebase();
  } catch (err) {
    console.error(err);
    setAuthError(err.message || "Firebase konnte nicht geladen werden.");
    return;
  }

  // URL-Parameter prüfen (Einladungslink oder persönlicher Backup-Link)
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

  if (urlRoom) {
    $("#join-code").value = urlRoom;
  }

  // Auto-Session aus localStorage wiederherstellen
  const session = readJson(LS_SESSION, null);
  if (session?.roomCode && session?.playerId) {
    state.playerId = session.playerId;
    state.isHost = isLocalHostFor(session.roomCode);
    subscribeRoom(session.roomCode);
  }
}

boot();