/* =========================================================
   PUB GOLF — Etappe 2 Vollständiges Kernmodul
   Hybrid-Karte (SVG + Leaflet/OSM + Pinning), 5-Schritte-Flow,
   3-Phasen-Bucket-Shift, FIFO-Regelboard (22 Regeln),
   🚨 Petzen, synchronisiertes 12-Felder-Glücksrad & Admin-Undo
========================================================= */
import {
  DEFAULT_SETTINGS,
  DRINK_CATEGORIES,
  DRINK_ORDER,
  HOLE_CATEGORY_DEFAULTS,
  DRINK_PRESETS,
  BASIC_RULES,
  TEST_HOLES,
  FIFO_RULES,
  TABU_PRESETS,
  WHEEL_SLICES,
  DIRECT_PENALTIES,
  MAX_VIOLATIONS_PER_RULE_PER_HOLE,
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
  getCurrentRuleHoleId,
  countPlayerRuleViolationsAtHole,
  computeStandings,
  computePlayerScoreBreakdown
} from "./data.js?v=20261222i";

import {
  renderStepBar,
  buildPlayerMapStatusStrip,
  buildCourseSvg,
  isLeafletAvailable,
  ensureLeafletMap,
  focusMapCoords,
  setLeafletPinningClass,
  fitLeafletToHoles,
  locateUserOnMap,
  searchMapPlaces,
  getLastKnownLocation,
  hasAttemptedAutoLocate,
  markAutoLocateAttempted,
  resetLeafletSession,
  getLeafletSessionGeneration,
  pickNextFifoRule,
  canAddManualFifoRule,
  pickRandomTabuWords,
  getFifoCategoryLabel,
  buildWheelSvg,
  computeWheelSpinTarget,
  wheelEaseSuspense,
  WHEEL_SPIN_DURATION_MS,
  WHEEL_HOLD_MS,
  confirmAction,
  closeConfirmOverlay,
  openPlayerPickerModal,
  openReportViolationModal,
  openFixedPenaltyModal
} from "./features.js?v=20261222i";

/* =========================================================
   LOCAL STORAGE KEYS
========================================================= */
const LS_SESSION = "pg_session_v1";
const LS_HOST_ROOMS = "pg_host_rooms_v1";
const LS_DRAFTS = "pg_drafts_v1";
const LS_TAB = "pg_last_tab_v1";
const LS_MAP_MODE = "pg_map_mode_v1";
const LS_DEVICE_TOKEN = "pg_device_token_v1";
const LS_PENDING_REJOIN = "pg_pending_rejoin_v1";
let liveFeedFilter = "game";
let rejoinWatchUnsub = null;
let ephemeralDeviceToken = null;
let pendingRejoinStorageAvailable = true;
let processingRejoinApproval = null;
let activePendingRejoin = null;
let rejoinPendingActive = false;
const checkInFeedKeys = new Set();
let offlineBannerTimer = null;
let hasSeenConnectedState = false;
let mapSearchComposing = false;

/* =========================================================
   APP STATE
========================================================= */
let fb = null;
let roomUnsub = null;
let connectedUnsub = null;
let serverTimeUnsub = null;
let wheelFinalizeTimer = null;
let wheelFinalizeErrorSpinId = null;
let activeSpinTimerId = null;
let activeSpinRafId = null;
let clapperResetTimer = null;

const state = {
  roomCode: null,
  playerId: null,
  actingPlayerId: null,
  isPinHost: false, // Haupt-Host durch Erstellung oder PIN-Login
  isHost: false,    // Abgeleitet aus PIN-Host oder isAdmin des angemeldeten Spielers
  joinMode: "new",
  rejoinCandidates: [],
  selectedRejoinPid: null,
  rejoinCodeChecked: null,
  backupLinkSession: false,
  room: null,
  tab: "route",
  mapMode: "course", // "course" | "street"
  pinMode: null,     // null | { mode: "new" } | { mode: "move", holeId }
  online: null,
  serverTimeOffset: 0,
  expandedHoleId: null,
  collapsedHoleIds: new Set(),
  isLocatingMap: false,
  mapSearchQuery: "",
  mapSearchResults: [],
  lastEvaluatedSeen: new Set(),
  initialSnapshotDone: false,
  // Gericht & Glücksrad (lokale Anzeige-Synchronisierung)
  courtOpenManual: false,
  dismissedCaseId: null,
  lastSeenCaseId: null,
  lastSeenSpinId: null,
  renderedCourtKey: null,
  showAllFifoPool: false,
  showAllCourtHistory: false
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

function getDeviceToken() {
  try {
    const stored = localStorage.getItem(LS_DEVICE_TOKEN);
    if (stored) return stored;
  } catch {}

  if (!ephemeralDeviceToken) {
    ephemeralDeviceToken = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : generateId("dev");
  }
  try {
    localStorage.setItem(LS_DEVICE_TOKEN, ephemeralDeviceToken);
  } catch {}
  return ephemeralDeviceToken;
}

function generateBackupToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function savePendingRejoin(payload) {
  try {
    if (payload) localStorage.setItem(LS_PENDING_REJOIN, JSON.stringify(payload));
    else localStorage.removeItem(LS_PENDING_REJOIN);
    pendingRejoinStorageAvailable = true;
  } catch {
    pendingRejoinStorageAvailable = false;
  }
}

function loadPendingRejoin() {
  try {
    const raw = localStorage.getItem(LS_PENDING_REJOIN);
    pendingRejoinStorageAvailable = true;
    if (!raw) return null;
    const pending = JSON.parse(raw);
    return pending &&
      typeof pending.code === "string" &&
      typeof pending.reqId === "string" &&
      typeof pending.targetPid === "string"
      ? pending
      : null;
  } catch {
    pendingRejoinStorageAvailable = false;
    return null;
  }
}

function stopRejoinWatcher() {
  if (typeof rejoinWatchUnsub === "function") {
    rejoinWatchUnsub();
    rejoinWatchUnsub = null;
  }
  activePendingRejoin = null;
  rejoinPendingActive = false;
}

function getHostRooms() {
  return readJson(LS_HOST_ROOMS, {});
}

function markRoomAsHost(roomCode, hostPlayerId, createdAt) {
  const map = getHostRooms();
  map[roomCode] = { hostPlayerId, createdAt };
  writeJson(LS_HOST_ROOMS, map);
}

function isLocalHostFor(roomCode, playerId, meta) {
  const saved = getHostRooms()[roomCode];
  return Boolean(
    saved &&
    playerId &&
    meta &&
    playerId === meta.hostPlayerId &&
    saved.hostPlayerId === meta.hostPlayerId &&
    (!saved.createdAt || Number(saved.createdAt) === Number(meta.createdAt))
  );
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

function getRoomPlayersArray() {
  return Object.entries(state.room?.players || {})
    .map(([id, player]) => ({ ...(player || {}), id }))
    .filter((player) => !player.removed);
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
  const text = String(msg || "");
  if (Array.from(root.children).some((child) => child.textContent === text)) return;
  while (root.children.length >= 3) root.firstElementChild?.remove();
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

async function runSafeAction(btn, fn, fallbackMsg = "Änderung konnte nicht gespeichert werden.") {
  if (btn?.dataset.safeActionPending === "true") return false;
  if (btn) {
    btn.dataset.safeActionPending = "true";
    btn.disabled = true;
  }

  const timeoutId = setTimeout(() => {
    showToast("Wird gesendet, sobald Netz da ist");
  }, 8000);

  try {
    const result = await fn();
    return result !== false;
  } catch (error) {
    console.error(fallbackMsg, error);
    showToast(error?.message || fallbackMsg, "error");
    return false;
  } finally {
    clearTimeout(timeoutId);
    if (btn) {
      delete btn.dataset.safeActionPending;
      btn.disabled = false;
    }
  }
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

function getCourtModalDependencies() {
  return {
    state,
    getRoomPlayersArray: () => Object.entries(state.room?.players || {})
      .filter(([, player]) => player && !player.removed)
      .map(([id, player]) => ({ id, ...(player || {}) })),
    openModal,
    closeModal,
    showToast,
    hasActiveYellowCard: (playerId) => Boolean(state.room?.players?.[playerId]?.yellowCard),
    bookCourtHistoryEntry,
    triggerWheelCourtCase: ({ targetId, reason, kind, ruleKey = null, holeId = null }) => {
      if (kind !== "wheel") throw new Error("Nur Glücksrad-Verstöße dürfen einen Gerichts-Fall auslösen.");
      return createCourtCase({ accusedId: targetId, reason, ruleKey, holeId });
    }
  };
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
  if (serverTimeUnsub) serverTimeUnsub();
  connectedUnsub = fb.onValue(fb.ref(db, ".info/connected"), (snap) => {
    state.online = Boolean(snap.val());
    updateSyncDot();
    updateOfflineBanner();
  });
  serverTimeUnsub = fb.onValue(fb.ref(db, ".info/serverTimeOffset"), (snap) => {
    state.serverTimeOffset = Number(snap.val()) || 0;
  });
}

function serverNow() {
  return Date.now() + (Number(state.serverTimeOffset) || 0);
}

function updateSyncDot() {
  const dot = $("#sync-dot");
  if (!dot) return;
  dot.classList.remove("online", "offline");
  if (state.online === true) dot.classList.add("online");
  else if (state.online === false) dot.classList.add("offline");
}

function updateOfflineBanner() {
  const banner = $("#offline-banner");
  if (!banner) return;
  if (state.online === true) {
    if (offlineBannerTimer) {
      clearTimeout(offlineBannerTimer);
      offlineBannerTimer = null;
    }
    hasSeenConnectedState = true;
    banner.classList.add("hidden");
    updateMiniFeedStickyOffset();
    return;
  }
  if (offlineBannerTimer) return;
  const delay = hasSeenConnectedState ? 1600 : 1800;
  offlineBannerTimer = setTimeout(() => {
    offlineBannerTimer = null;
    if (state.online === false) {
      banner.classList.remove("hidden");
      updateMiniFeedStickyOffset();
    }
  }, delay);
}

function updateMiniFeedStickyOffset() {
  const banner = $("#offline-banner");
  const miniFeed = $("#view-route .mini-feed-card");
  if (!miniFeed) return;
  const bannerHeight = banner && !banner.classList.contains("hidden") ? banner.offsetHeight : 0;
  miniFeed.style.top = `calc(var(--header-height) + env(safe-area-inset-top) + ${bannerHeight}px + 8px)`;
}

function roomRef(subPath = "") {
  const clean = subPath ? `/${subPath.replace(/^\/+/, "")}` : "";
  return fb.ref(fb.db, `rooms/${state.roomCode}${clean}`);
}

async function addFeed(type, text, explicitByHost = false, meta = {}) {
  if (!state.roomCode || !fb) return;
  const byHost = explicitByHost || isSwitched();
  let finalText = text;
  if (byHost && isSwitched() && !text.startsWith("Host hat für")) {
    const hostName = state.room?.players?.[state.playerId]?.name || "Host";
    const actingName = getEffectivePlayer()?.name || "Spieler";
    finalText = `${hostName} hat für ${actingName} gehandelt: ${text}`;
  }
  await fb.push(roomRef("liveFeed"), {
    ts: Date.now(),
    type,
    text: finalText,
    byHost: Boolean(byHost),
    playerId: meta.playerId ?? state.playerId ?? null
  });
}

function syncHostStatus({ announce = true } = {}) {
  const realPlayer = state.playerId ? state.room?.players?.[state.playerId] : null;
  const hasDelegatedAdmin = Boolean(realPlayer && !realPlayer.removed && realPlayer.isAdmin);
  const nextIsHost = Boolean(state.isPinHost || hasDelegatedAdmin);
  const prevIsHost = Boolean(state.isHost);

  state.isHost = nextIsHost;

  if (prevIsHost !== nextIsHost) {
    if (state.room?.court?.activeCase?.status !== "spinning") {
      state.renderedCourtKey = null;
    }

    if (!nextIsHost) {
      state.pinMode = null;
      state.actingPlayerId = null;
      closeModal();
    }

    if (announce && state.roomCode) {
      if (nextIsHost) {
        showToast("Du hast jetzt Admin-Rechte 👑", "success");
      } else {
        showToast("Deine Admin-Rechte wurden entzogen.");
      }
    }
  }
}

function canManagePlayerStatus(targetPid) {
  const target = state.room?.players?.[targetPid];
  if (!target || targetPid === state.room?.meta?.hostPlayerId) return false;
  return state.isPinHost || !target.isAdmin;
}

function canRemovePlayer(targetPid) {
  return canManagePlayerStatus(targetPid) &&
    targetPid !== state.playerId &&
    targetPid !== state.actingPlayerId;
}

async function setPlayerAdmin(targetPid, grant) {
  if (!state.isPinHost) {
    showToast("Nur der Haupt-Host (PIN) darf Admin-Rechte vergeben.", "error");
    return;
  }
  const target = state.room?.players?.[targetPid];
  if (!target || target.removed) return;

  const ok = await confirmAction({
    title: grant
      ? `${target.name} zum Admin machen?`
      : `Admin-Rechte von ${target.name} entziehen?`,
    message: grant
      ? `${target.name} kann ab sofort ohne PIN alle Admin-Funktionen nutzen (Scores ändern, Fix-Strafen, Direkt-Urteile, Route & Bereinigen). Nur du mit der PIN kannst die Rechte wieder entziehen.`
      : `${target.name} verliert sofort die delegierten Admin-Rechte (die Raum-PIN funktioniert davon unabhängig weiter).`,
    confirmText: grant ? "Ja, Admin geben" : "Ja, entziehen",
    cancelText: "Abbrechen",
    danger: !grant
  });
  if (!ok) return;
  if (!state.isPinHost) {
    showToast("Nur der Haupt-Host (PIN) darf Admin-Rechte vergeben.", "error");
    return;
  }
  const latestTarget = state.room?.players?.[targetPid];
  if (!latestTarget || latestTarget.removed) return;

  await fb.update(roomRef(`players/${targetPid}`), { isAdmin: Boolean(grant) });
  await addFeed(
    "admin",
    grant
      ? `Host hat ${target.name} Admin-Rechte gegeben.`
      : `Host hat ${target.name} die Admin-Rechte entzogen.`,
    true,
    { playerId: targetPid }
  );
  showToast(
    grant ? `${target.name} ist jetzt Admin` : `Admin-Rechte für ${target.name} entzogen`,
    "success"
  );
}

/* =========================================================
   RAUM-ABONNEMENT
========================================================= */
function subscribeRoom(roomCode) {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  resetLeafletSession();
  state.roomCode = roomCode;
  state.room = null;
  state.isLocatingMap = false;
  state.initialSnapshotDone = false;
  state.lastEvaluatedSeen = new Set();
  state.lastSeenCaseId = null;
  state.lastSeenSpinId = null;
  state.renderedCourtKey = null;
  state.collapsedHoleIds.clear();
  checkInFeedKeys.clear();

  let resolveInitialSnapshot;
  let rejectInitialSnapshot;
  let initialSnapshotSettled = false;
  const firstSnapshot = new Promise((resolve, reject) => {
    resolveInitialSnapshot = resolve;
    rejectInitialSnapshot = reject;
  });
  const failInitialSnapshot = (error) => {
    if (initialSnapshotSettled) return;
    initialSnapshotSettled = true;
    rejectInitialSnapshot(error);
  };

  roomUnsub = fb.onValue(
    fb.ref(fb.db, `rooms/${roomCode}`),
    (snap) => {
      const data = snap.val();
      if (!data || !data.meta) {
        const error = new Error("Raum nicht gefunden oder gelöscht.");
        showToast("Raum nicht gefunden oder gelöscht.", "error");
        logoutLocal();
        failInitialSnapshot(error);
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
        }
      }

      const hadRoom = Boolean(state.room);
      state.room = data;
      state.isPinHost = !state.backupLinkSession && isLocalHostFor(roomCode, state.playerId, data.meta);
      const realPlayer = state.playerId ? state.room?.players?.[state.playerId] : null;
      if (realPlayer?.removed && !state.isPinHost) {
        state.actingPlayerId = null;
        const error = new Error("Dein Spielerprofil wurde vom Host entfernt.");
        logoutLocal();
        showToast("Dein Spielerprofil wurde vom Host entfernt.", "error");
        failInitialSnapshot(error);
        return;
      }
      if (
        !state.isPinHost &&
        realPlayer?.activeDeviceToken &&
        realPlayer.activeDeviceToken !== getDeviceToken()
      ) {
        const error = new Error("Du wurdest auf einem anderen Gerät angemeldet.");
        logoutLocal();
        showToast("Du wurdest auf einem anderen Gerät angemeldet.");
        failInitialSnapshot(error);
        return;
      }
      if (realPlayer && !realPlayer.backupToken) {
        fb.runTransaction(fb.ref(fb.db, `rooms/${roomCode}/players/${state.playerId}/backupToken`), (token) => {
          if (token) return;
          return generateBackupToken();
        }).catch((error) => {
          console.error("Backup-Token für bestehendes Spielerprofil konnte nicht erzeugt werden:", error);
          showToast("Backup-Link konnte nicht vorbereitet werden.", "error");
        });
      }
      syncHostStatus({ announce: hadRoom });

      if (!state.playerId || !data.players?.[state.playerId]) {
        if (state.isHost && data.meta.hostPlayerId && data.players?.[data.meta.hostPlayerId]) {
          state.playerId = data.meta.hostPlayerId;
        } else {
          const error = new Error("Dein Spielerprofil wurde nicht gefunden.");
          showToast("Dein Spielerprofil wurde nicht gefunden.", "error");
          logoutLocal();
          failInitialSnapshot(error);
          return;
        }
      }

      if (state.actingPlayerId && !data.players?.[state.actingPlayerId]) {
        state.actingPlayerId = null;
      }

      if (state.expandedHoleId && !data.holes?.[state.expandedHoleId]) {
        state.expandedHoleId = null;
      }
      if (!state.expandedHoleId && state.collapsedHoleIds.size === 0) {
        const nextOpen = holes.find((h) => !h.evaluated) || holes[0];
        state.expandedHoleId = nextOpen ? nextOpen.id : null;
      }

      if (!initialSnapshotSettled) {
        saveSession(roomCode, state.playerId);
        initialSnapshotSettled = true;
        resolveInitialSnapshot(true);
      }
      showAppScreen();
      renderAll();
      syncCourtOverlay();
    },
    (err) => {
      console.error("Firebase Listener Fehler:", err);
      showToast("Verbindungsfehler zur Datenbank.", "error");
      if (!state.room) {
        if (roomUnsub) {
          roomUnsub();
          roomUnsub = null;
        }
        resetLeafletSession();
        clearSession();
        state.roomCode = null;
        state.playerId = null;
        state.actingPlayerId = null;
        state.isPinHost = false;
        state.backupLinkSession = false;
        state.isHost = false;
        state.expandedHoleId = null;
        showAuthScreen();
      }
      failInitialSnapshot(err);
    }
  );
  return firstSnapshot;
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
  closeConfirmOverlay(false);
  stopRejoinWatcher();
  resetLeafletSession();
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  if (wheelFinalizeTimer) {
    clearTimeout(wheelFinalizeTimer);
    wheelFinalizeTimer = null;
  }
  activeSpinTimerId = null;
  if (activeSpinRafId) {
    cancelAnimationFrame(activeSpinRafId);
    activeSpinRafId = null;
  }
  clearSession();
  state.roomCode = null;
  state.playerId = null;
  state.actingPlayerId = null;
  state.isPinHost = false;
  state.backupLinkSession = false;
  state.isHost = false;
  state.room = null;
  state.expandedHoleId = null;
  state.collapsedHoleIds.clear();
  checkInFeedKeys.clear();
  state.pinMode = null;
  state.isLocatingMap = false;
  state.mapSearchQuery = "";
  state.mapSearchResults = [];
  state.rejoinCandidates = [];
  state.selectedRejoinPid = null;
  state.rejoinCodeChecked = null;
  state.showAllCourtHistory = false;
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

async function clearPendingRejoinForManualEntry() {
  const pending = loadPendingRejoin() || activePendingRejoin;
  stopRejoinWatcher();
  if (pending?.code && pending.reqId) {
    try {
      await fb.set(fb.ref(fb.db, `rooms/${pending.code}/rejoinRequests/${pending.reqId}`), null);
    } catch (error) {
      watchPendingRejoin(pending);
      throw error;
    }
  }
  savePendingRejoin(null);
  $("#rejoin-waiting-panel")?.classList.add("hidden");
  renderRejoinJoinUI();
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

    await clearPendingRejoinForManualEntry();
    const hostPlayerId = generateId("p");
    const createdAt = Date.now();
    const initialRoom = {
      meta: {
        createdAt,
        status: "setup",
        routeLocked: false,
        currentHoleId: null,
        hostPlayerId,
        adminPin: pin
      },
      settings: { ...DEFAULT_SETTINGS },
      players: {
        [hostPlayerId]: {
          ...createPlayerRecord(name, isNonAlcoholic),
          activeDeviceToken: getDeviceToken(),
          backupToken: generateBackupToken()
        }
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
    markRoomAsHost(roomCode, hostPlayerId, createdAt);
    state.playerId = hostPlayerId;
    state.actingPlayerId = null;
    state.isPinHost = true;
    state.backupLinkSession = false;
    syncHostStatus({ announce: false });
    await subscribeRoom(roomCode);
    triggerFeedback("green");
    showToast(`Raum ${roomCode} erstellt`, "success");
  } catch (err) {
    console.error(err);
    setAuthError("Raum konnte nicht erstellt werden. Prüfe Internet & Firebase-Regeln.");
    throw err;
  }
}

async function handleJoinRoom(e) {
  e.preventDefault();
  if (state.joinMode === "existing") return;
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

    await clearPendingRejoinForManualEntry();
    const playerId = generateId("p");
    await fb.set(fb.ref(fb.db, `rooms/${roomCode}/players/${playerId}`), {
      ...createPlayerRecord(name, isNonAlcoholic),
      activeDeviceToken: getDeviceToken(),
      backupToken: generateBackupToken()
    });
    await fb.push(fb.ref(fb.db, `rooms/${roomCode}/liveFeed`), {
      ts: Date.now(),
      type: "join",
      text: `${name}${isNonAlcoholic ? " (alkoholfrei)" : ""} ist dem Turnier beigetreten.`,
      byHost: false
    });

    state.playerId = playerId;
    state.actingPlayerId = null;
    state.isPinHost = false;
    state.backupLinkSession = false;
    syncHostStatus({ announce: false });
    await subscribeRoom(roomCode);
    triggerFeedback("green");
    showToast("Erfolgreich beigetreten", "success");
  } catch (err) {
    console.error(err);
    setAuthError("Beitritt fehlgeschlagen. Prüfe Internet & Raum-Code.");
    throw err;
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
    const hostPlayerSnap = await fb.get(fb.ref(fb.db, `rooms/${roomCode}/players/${hostId}`));
    if (!hostPlayerSnap.exists()) return setAuthError("Das Host-Spielerprofil wurde nicht gefunden.");
    markRoomAsHost(roomCode, hostId, meta.createdAt);
    state.playerId = hostId;
    state.actingPlayerId = null;
    state.isPinHost = true;
    state.backupLinkSession = false;
    syncHostStatus({ announce: false });
    await subscribeRoom(roomCode);
    triggerFeedback("gold");
    showToast("Host-Rechte übernommen", "success");
  } catch (err) {
    console.error(err);
    setAuthError("Anmeldung fehlgeschlagen.");
    throw err;
  }
}

async function loadRejoinCandidates(rawCode) {
  const code = normalizeRoomCode(rawCode);
  if (code.length < 3) {
    showToast("Bitte zuerst einen gültigen Raumcode eingeben.", "error");
    return;
  }

  try {
    const roomSnap = await fb.get(fb.ref(fb.db, `rooms/${code}`));
    const room = roomSnap.val();
    const playersMap = room?.meta ? room.players : null;
    if (!playersMap) {
      state.rejoinCandidates = [];
      state.rejoinCodeChecked = null;
      state.selectedRejoinPid = null;
      renderRejoinJoinUI();
      showToast("Raum nicht gefunden oder noch keine Spieler.", "error");
      return;
    }

    state.rejoinCandidates = Object.entries(playersMap)
      .filter(([, player]) => player && !player.removed)
      .map(([id, player]) => ({
        id,
        name: player.name || "Spieler",
        isAdmin: Boolean(player.isAdmin),
        paused: Boolean(player.paused)
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
    state.rejoinCodeChecked = code;
    state.selectedRejoinPid = null;
    renderRejoinJoinUI();
  } catch (error) {
    console.error("Spielerliste für Gerätewechsel konnte nicht geladen werden:", error);
    state.rejoinCandidates = [];
    state.rejoinCodeChecked = null;
    state.selectedRejoinPid = null;
    renderRejoinJoinUI();
    showToast("Spielerliste konnte nicht geladen werden.", "error");
  }
}

async function redirectBackupLinkToRejoin(roomCode, playerId) {
  state.joinMode = "existing";
  state.rejoinCandidates = [];
  state.rejoinCodeChecked = null;
  state.selectedRejoinPid = null;
  $("#join-code").value = roomCode;
  renderRejoinJoinUI();

  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete("player");
  cleanUrl.searchParams.delete("token");
  window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);

  await loadRejoinCandidates(roomCode);
  if (state.rejoinCandidates.some((player) => player.id === playerId)) {
    state.selectedRejoinPid = playerId;
  }
  const noteInput = $("#rejoin-note");
  if (noteInput) noteInput.value = "Backup-Link";
  renderRejoinJoinUI();
  showToast("Backup-Link ungültig oder ohne Token. Bitte Gerätewechsel für deinen Spieler anfragen.", "error");
}

function renderRejoinJoinUI() {
  const isExisting = state.joinMode === "existing";
  const isWaiting = Boolean(loadPendingRejoin()?.reqId || rejoinPendingActive);
  $$("[data-action='set-join-mode']").forEach((btn) => {
    const active = btn.dataset.mode === state.joinMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
    btn.disabled = isWaiting;
  });

  const newPlayerPanel = $("#join-new-player-panel");
  newPlayerPanel?.classList.toggle("hidden", isExisting);
  newPlayerPanel?.querySelectorAll("input, button").forEach((control) => {
    control.disabled = isExisting;
  });
  $("#join-existing-panel")?.classList.toggle("hidden", !isExisting);
  const storageHint = $("#rejoin-storage-hint");
  if (storageHint) {
    storageHint.textContent = pendingRejoinStorageAvailable
      ? ""
      : "Wartestatus kann auf diesem Gerät nicht dauerhaft gespeichert werden.";
    storageHint.classList.toggle("hidden", pendingRejoinStorageAvailable || !isExisting);
  }

  const listEl = $("#rejoin-player-list");
  if (listEl) {
    if (!state.rejoinCodeChecked) {
      listEl.innerHTML = `<div class="text-xs dim">Raumcode eingeben und auf „Spieler laden“ tippen.</div>`;
    } else if (!state.rejoinCandidates.length) {
      listEl.innerHTML = `<div class="text-xs dim">Keine aktiven Spieler gefunden (falls entfernt, kann der Host dich zurückholen).</div>`;
    } else {
      listEl.innerHTML = state.rejoinCandidates.map((player) => `
        <button type="button"
                class="rejoin-player-option ${state.selectedRejoinPid === player.id ? "is-selected" : ""}"
                data-action="pick-rejoin-player"
                data-player-id="${escapeHtml(String(player.id))}">
          <span>
            <strong>${escapeHtml(player.name)}</strong>
            ${player.isAdmin ? `<span class="badge badge-gold">Admin</span>` : ""}
            ${player.paused ? `<span class="text-xs dim"> · pausiert</span>` : ""}
          </span>
          <span class="text-xs">${state.selectedRejoinPid === player.id ? "✓" : "Auswählen"}</span>
        </button>
      `).join("");
    }
  }

  const sendBtn = $("[data-action='request-rejoin']");
  if (sendBtn) sendBtn.disabled = !(state.rejoinCodeChecked && state.selectedRejoinPid);
}

async function submitRejoinRequest() {
  const code = state.rejoinCodeChecked;
  const targetPid = state.selectedRejoinPid;
  const target = state.rejoinCandidates.find((player) => player.id === targetPid);
  if (!code || !target) return;
  if (normalizeRoomCode($("#join-code").value) !== code) {
    showToast("Der Raumcode wurde geändert. Bitte die Spieler erneut laden.", "error");
    state.rejoinCodeChecked = null;
    state.rejoinCandidates = [];
    state.selectedRejoinPid = null;
    renderRejoinJoinUI();
    return;
  }

  const deviceToken = getDeviceToken();
  const note = ($("#rejoin-note")?.value || "").trim().slice(0, 40);
  const reqId = `rq_${deviceToken.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28)}`;
  const reqRef = fb.ref(fb.db, `rooms/${code}/rejoinRequests/${reqId}`);
  const pending = { code, reqId, targetPid, targetName: target.name };

  try {
    await fb.set(reqRef, {
      reqId,
      targetPid,
      targetName: target.name,
      deviceToken,
      note,
      status: "pending",
      createdAt: Date.now(),
      decidedAt: null,
      decidedBy: null
    });
    savePendingRejoin(pending);
    watchPendingRejoin(pending);
  } catch (error) {
    console.error("Gerätewechsel-Anfrage konnte nicht gesendet werden:", error);
    showToast("Anfrage konnte nicht gesendet werden.", "error");
    renderRejoinJoinUI();
  }
}

function watchPendingRejoin(pending) {
  stopRejoinWatcher();
  processingRejoinApproval = null;
  if (!pending?.code || !pending?.reqId) return;
  activePendingRejoin = pending;
  rejoinPendingActive = true;

  $("#join-code").value = pending.code;
  renderRejoinJoinUI();
  $("#join-existing-panel")?.classList.add("hidden");
  $("#rejoin-waiting-panel")?.classList.remove("hidden");
  const waitingText = $("#rejoin-waiting-text");
  if (waitingText) {
    waitingText.textContent = `Warte auf Admin-Freigabe für ${pending.targetName}…`;
  }
  const waitingStorageHint = $("#rejoin-waiting-storage-hint");
  if (waitingStorageHint) {
    waitingStorageHint.textContent = pendingRejoinStorageAvailable
      ? ""
      : "Wartestatus wird auf diesem Gerät nicht dauerhaft gespeichert.";
    waitingStorageHint.classList.toggle("hidden", pendingRejoinStorageAvailable);
  }

  const reqRef = fb.ref(fb.db, `rooms/${pending.code}/rejoinRequests/${pending.reqId}`);
  rejoinWatchUnsub = fb.onValue(reqRef, async (snap) => {
    const request = snap.val();
    if (!request) {
      stopRejoinWatcher();
      savePendingRejoin(null);
      $("#rejoin-waiting-panel")?.classList.add("hidden");
      renderRejoinJoinUI();
      showToast("Anfrage wurde beendet oder abgebrochen.");
      return;
    }

    if (request.deviceToken !== getDeviceToken()) {
      stopRejoinWatcher();
      savePendingRejoin(null);
      $("#rejoin-waiting-panel")?.classList.add("hidden");
      renderRejoinJoinUI();
      showToast("Diese Gerätewechsel-Anfrage gehört zu einem anderen Gerät.", "error");
      return;
    }

    if (request.status === "rejected") {
      stopRejoinWatcher();
      savePendingRejoin(null);
      try {
        await fb.set(reqRef, null);
      } catch (error) {
        console.error("Abgelehnte Gerätewechsel-Anfrage konnte nicht entfernt werden:", error);
        showToast("Abgelehnte Anfrage konnte nicht aus dem Raum entfernt werden.", "error");
      }
      $("#rejoin-waiting-panel")?.classList.add("hidden");
      renderRejoinJoinUI();
      showToast(`Freigabe für ${request.targetName} wurde abgelehnt.`, "error");
      return;
    }

    if (request.status === "approved") {
      if (processingRejoinApproval === pending.reqId) return;
      processingRejoinApproval = pending.reqId;
      try {
        await completeRejoinSession(pending.code, request.targetPid);
        stopRejoinWatcher();
        savePendingRejoin(null);
        await fb.set(reqRef, null);
        $("#rejoin-waiting-panel")?.classList.add("hidden");
        showToast(`Wieder verbunden als ${request.targetName}!`, "success");
      } catch (error) {
        console.error("Spielerprofil konnte nach Freigabe nicht geöffnet werden:", error);
        processingRejoinApproval = null;
        showToast("Freigabe erhalten, aber Abschluss oder Bereinigung ist fehlgeschlagen.", "error");
      }
    }
  }, (error) => {
    console.error("Warten auf Gerätewechsel-Freigabe fehlgeschlagen:", error);
    showToast("Verbindung zur Freigabe-Anfrage unterbrochen.", "error");
  });
}

async function completeRejoinSession(roomCode, playerId) {
  state.roomCode = roomCode;
  state.playerId = playerId;
  state.actingPlayerId = null;
  state.room = null;
  state.isPinHost = false;
  state.backupLinkSession = false;
  syncHostStatus({ announce: false });
  await subscribeRoom(roomCode);
}

async function cancelPendingRejoin() {
  const pending = loadPendingRejoin();
  stopRejoinWatcher();

  if (pending?.code && pending?.reqId) {
    try {
      await fb.set(fb.ref(fb.db, `rooms/${pending.code}/rejoinRequests/${pending.reqId}`), null);
    } catch (error) {
      console.error("Gerätewechsel-Anfrage konnte nicht abgebrochen werden:", error);
      watchPendingRejoin(pending);
      showToast("Anfrage konnte nicht abgebrochen werden. Du wartest weiter.", "error");
      return;
    }
  }

  savePendingRejoin(null);
  $("#rejoin-waiting-panel")?.classList.add("hidden");
  renderRejoinJoinUI();
}

function renderRejoinAdminBanner() {
  const el = $("#rejoin-admin-banner");
  if (!el) return;

  if (!state.isHost || !state.roomCode) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }

  const pendingRequests = Object.values(state.room?.rejoinRequests || {})
    .filter((request) => request && request.status === "pending")
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  if (!pendingRequests.length) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }

  el.classList.remove("hidden");
  el.innerHTML = pendingRequests.map((request) => {
    const target = state.room?.players?.[request.targetPid];
    const needsPinHost = Boolean(
      (target?.isAdmin || request.targetPid === state.room?.meta?.hostPlayerId) &&
      !state.isPinHost
    );
    return `
      <div class="rejoin-banner-card">
        <div>
          <div class="text-sm"><strong>🔄 Gerätewechsel: ${escapeHtml(request.targetName)}</strong>${target?.isAdmin ? ` <span class="badge badge-gold">Admin</span>` : ""}</div>
          <div class="text-xs muted">${request.note ? `${escapeHtml(request.note)} · ` : ""}${formatTime(request.createdAt)}</div>
          ${needsPinHost ? `<div class="text-xs text-bad">Darf nur der Haupt-Host (PIN) freigeben.</div>` : ""}
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary btn-sm" data-action="rejoin-decide" data-req-id="${escapeHtml(String(request.reqId))}" data-approve="1" ${needsPinHost ? "disabled" : ""}>Annehmen</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="rejoin-decide" data-req-id="${escapeHtml(String(request.reqId))}" data-approve="0" ${needsPinHost ? "disabled" : ""}>Ablehnen</button>
        </div>
      </div>
    `;
  }).join("");
}

async function decideRejoinRequest(reqId, approve) {
  if (!state.isHost) return false;
  const request = state.room?.rejoinRequests?.[reqId];
  if (!request || request.status !== "pending") return false;

  const target = state.room?.players?.[request.targetPid];
  if (!target || target.removed) {
    if (!state.isHost) return false;
    await fb.set(roomRef(`rejoinRequests/${reqId}`), null);
    showToast("Spieler existiert nicht mehr oder wurde entfernt.", "error");
    return true;
  }

  if ((target.isAdmin || request.targetPid === state.room?.meta?.hostPlayerId) && !state.isPinHost) {
    showToast("Nur der Haupt-Host (PIN) darf diesen Gerätewechsel freigeben.", "error");
    return false;
  }

  const approverName = state.room?.players?.[state.playerId]?.name || "Host";
  if (!state.isHost) return false;
  const updates = {
    [`rejoinRequests/${reqId}/status`]: approve ? "approved" : "rejected",
    [`rejoinRequests/${reqId}/decidedAt`]: Date.now(),
    [`rejoinRequests/${reqId}/decidedBy`]: approverName
  };
  if (approve) updates[`players/${request.targetPid}/activeDeviceToken`] = request.deviceToken;
  await fb.update(roomRef(), updates);

  await addFeed(
    "admin",
    approve
      ? `${target.name} wurde auf einem neuen Gerät freigegeben.`
      : `Gerätewechsel-Anfrage für ${target.name} wurde abgelehnt.`,
    true,
    { playerId: request.targetPid }
  );
  showToast(approve ? `${target.name} freigegeben` : "Anfrage abgelehnt", approve ? "success" : "");
  return true;
}

/* =========================================================
   LÖCHER, PINNING, CHECK-IN, SCORES & 3-BUCKET-SHIFT
========================================================= */
async function addHole({
  name,
  drinkCategory,
  category = null,
  drink = "",
  drinkAlt = "",
  par,
  deckel,
  isExtra = false,
  lat = null,
  lng = null
}) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Löcher anlegen.", "error");
    return;
  }
  const holes = getSortedHoles(state.room);
  const nextOrder = holes.length + 1;
  const meta = getDrinkMeta(drinkCategory);
  const finalPar = Math.min(15, Math.max(1, Number(par) || meta.par));
  const finalDeckel = Math.min(15, Math.max(1, Number(deckel) || meta.deckel));
  const id = generateId("h");

  const payload = {
    order: nextOrder,
    name: name.trim(),
    category: category || meta.label,
    drink: String(drink || "").trim(),
    drinkAlt: String(drinkAlt || "").trim(),
    drinkCategory,
    par: finalPar,
    deckel: finalDeckel,
    cap: finalDeckel,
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
  if (!state.isHost) {
    showToast("Nur ein Admin darf Karten-Pins ändern.", "error");
    return;
  }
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
  if (!state.isHost) {
    showToast("Nur ein Admin darf Test-Löcher anlegen.", "error");
    return;
  }
  const existing = getSortedHoles(state.room);
  const updates = {};
  TEST_HOLES.forEach((t, idx) => {
    const id = generateId("h");
    updates[`holes/${id}`] = {
      order: existing.length + idx + 1,
      name: t.name,
      category: getDrinkMeta(t.drinkCategory).label,
      drink: "",
      drinkAlt: "",
      drinkCategory: t.drinkCategory,
      par: t.par,
      deckel: t.deckel,
      cap: t.deckel,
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
  if (!state.isHost) {
    showToast("Nur ein Admin darf Löcher löschen.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  if (!h) return;
  if (h.evaluated || state.room?.meta?.routeLocked) {
    showToast("Ausgewertete oder gesperrte Löcher können nicht gelöscht werden.", "error");
    return;
  }
  const confirmed = await confirmAction({
    title: `Loch ${h.order} löschen?`,
    message: `„${h.name}“ wird dauerhaft entfernt. Die übrigen Löcher werden neu nummeriert.`,
    confirmText: "Löschen",
    cancelText: "Abbrechen",
    danger: true
  });
  if (!confirmed) return;
  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return;
  }
  if (h.evaluated || state.room?.meta?.routeLocked) {
    showToast("Ausgewertete oder gesperrte Löcher können nicht gelöscht werden.", "error");
    return;
  }

  await fb.remove(roomRef(`holes/${holeId}`));
  const remaining = getSortedHoles(state.room).filter((x) => x.id !== holeId);
  const updates = {};
  remaining.forEach((item, idx) => {
    updates[`holes/${item.id}/order`] = idx + 1;
  });
  if (state.room?.meta?.currentHoleId === holeId) {
    updates["meta/currentHoleId"] = remaining.find((item) => !item.evaluated)?.id || remaining[0]?.id || null;
  }
  if (Object.keys(updates).length) await fb.update(roomRef(), updates);
  state.collapsedHoleIds.delete(holeId);
  if (state.expandedHoleId === holeId) {
    state.expandedHoleId = remaining.find((item) => !item.evaluated && !state.collapsedHoleIds.has(item.id))?.id ||
      remaining.find((item) => !state.collapsedHoleIds.has(item.id))?.id ||
      null;
  }
  await addFeed("hole", `Loch „${h.name}“ wurde gelöscht.`, true);
  showToast("Loch entfernt", "success");
}

async function checkInHole(holeId) {
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return false;
  const alreadyCheckedIn = Boolean(h.checkIns?.[pid]);
  const feedKey = `${state.roomCode}:${holeId}:${pid}`;
  const shouldAddFeed = !alreadyCheckedIn && !checkInFeedKeys.has(feedKey);
  if (shouldAddFeed) checkInFeedKeys.add(feedKey);

  const updates = {
    [`holes/${holeId}/checkIns/${pid}`]: { ts: Date.now() },
    [`holes/${holeId}/started`]: true,
    "meta/currentHoleId": holeId
  };
  if (state.room.meta.status === "setup") {
    updates["meta/status"] = "live";
  }
  try {
    await fb.update(roomRef(), updates);
    if (shouldAddFeed) {
      await addFeed("checkin", `${p.name} hat an Loch ${h.order} (${h.name}) eingecheckt.`);
    }
  } catch (error) {
    if (shouldAddFeed && !state.room?.holes?.[holeId]?.checkIns?.[pid]) {
      checkInFeedKeys.delete(feedKey);
    }
    throw error;
  }
  triggerFeedback("gold");
  showToast(`Eingecheckt: ${h.name}`, "success");
}

async function lockScore(holeId, { actualSips, skipped = false }) {
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return false;

  if (h.scores?.[pid]?.locked) {
    showToast("Dieses Loch ist bereits gesperrt.", "error");
    return false;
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
    preloadApplied: skipped ? 0 : preload,
    originalPreload: preload,
    wheelHandicapHistoryIds: skipped ? [] : [...(p.activeThisHole?.wheelHandicapHistoryIds || [])],
    hasGegenwind,
    skipped: Boolean(skipped),
    kulanzSkip: false,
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
  return true;
}

async function evaluateHoleIfReady(holeId, force = false) {
  if (force) {
    if (!state.isHost) {
      showToast("Nur ein Admin darf die Auswertung erzwingen.", "error");
      return;
    }
    const hole = state.room?.holes?.[holeId];
    if (!hole) return;
    const confirmed = await confirmAction({
      title: `Loch ${hole.order} auswerten?`,
      message: "Die Auswertung legt Loch-Boss und Kronen für alle Mitspieler fest.",
      confirmText: "Loch auswerten",
      cancelText: "Abbrechen",
      danger: true
    });
    if (!confirmed) return;
    if (!state.isHost) {
      showToast("Admin-Rechte fehlen.", "error");
      return;
    }
  }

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

  const txRes = await fb.runTransaction(roomRef(`holes/${holeId}`), (curr) => {
    if (!curr) return curr;
    if (curr.evaluated) return;
    curr.scores = curr.scores || {};
    curr.participantIds = activePlayers.map((player) => player.id);

    const contenders = activePlayers
      .map((p) => ({ id: p.id, sc: curr.scores[p.id] }))
      .filter((x) => x.sc?.locked && !x.sc.skipped && !x.sc.kulanzSkip && !x.sc.fullSpill && !x.sc.deliberateSpill)
      .map((x) => ({
        id: x.id,
        effSips: (Number(x.sc.actualSips) || 0) + (Number(x.sc.preloadApplied) || 0)
      }));

    const minSips = contenders.length > 0
      ? Math.min(...contenders.map((c) => c.effSips))
      : null;
    const winners = minSips === null
      ? []
      : contenders.filter((c) => c.effSips === minSips).map((c) => c.id);
    curr.bossId = winners.length > 0 ? cryptoPick(winners) : null;
    Object.keys(curr.scores).forEach((pid) => {
      if (curr.scores[pid]) curr.scores[pid].crown = winners.includes(pid);
    });

    curr.evaluated = true;
    curr.evaluatedAt = Date.now();
    curr.winnerIds = winners;
    return curr;
  });

  if (txRes.committed !== true) return;
  const evaluatedHole = txRes.snapshot.val();
  const winnersResult = Array.isArray(evaluatedHole?.winnerIds) ? evaluatedHole.winnerIds : [];
  const bossResult = evaluatedHole?.bossId || null;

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
        if (!currP || currP.removed || currP.paused) return;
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

async function reconcileEvaluatedHole(holeId) {
  const holeSnap = await fb.get(roomRef(`holes/${holeId}`));
  const h = holeSnap.val();
  if (!h?.evaluated) return;
  const roomSnap = await fb.get(roomRef());
  const activePlayerIds = Object.entries(roomSnap.val()?.players || {})
    .filter(([, player]) => player && !player.removed && !player.paused)
    .map(([id]) => id);

  let oldWinnerIds = [];

  const txRes = await fb.runTransaction(roomRef(`holes/${holeId}`), (curr) => {
    oldWinnerIds = [];
    if (!curr) return curr;
    if (!curr.evaluated) return;
    oldWinnerIds = Array.isArray(curr.winnerIds) ? [...curr.winnerIds] : [];
    curr.scores = curr.scores || {};

    const participants = new Set(
      Array.isArray(curr.participantIds)
        ? curr.participantIds
        : [...activePlayerIds, ...oldWinnerIds]
    );
    const hasValidScore = (score) =>
      score?.locked === true &&
      score.actualSips != null &&
      Number.isFinite(Number(score.actualSips)) &&
      score.effectiveScore != null &&
      Number.isFinite(Number(score.effectiveScore));
    for (const id of activePlayerIds) {
      if (hasValidScore(curr.scores[id])) participants.add(id);
    }
    curr.participantIds = [...participants];

    const contenders = [...participants]
      .map((id) => ({ id, sc: curr.scores[id] }))
      .filter((x) =>
        x.sc?.locked &&
        hasValidScore(x.sc) &&
        !x.sc.skipped &&
        !x.sc.kulanzSkip &&
        !x.sc.fullSpill &&
        !x.sc.deliberateSpill &&
        Number.isFinite(Number(x.sc.actualSips)) &&
        Number(x.sc.actualSips) > 0
      )
      .map((x) => ({
        id: x.id,
        effSips: (Number(x.sc.actualSips) || 0) + (Number(x.sc.preloadApplied) || 0)
      }));

    let newWinnerIds = [];
    if (contenders.length > 0) {
      const minSips = Math.min(...contenders.map((c) => c.effSips));
      newWinnerIds = contenders.filter((c) => c.effSips === minSips).map((c) => c.id);
      curr.bossId = newWinnerIds.includes(curr.bossId) ? curr.bossId : cryptoPick(newWinnerIds);
    } else {
      newWinnerIds = [];
      curr.bossId = null;
    }

    Object.keys(curr.scores).forEach((pid) => {
      if (curr.scores[pid]) curr.scores[pid].crown = newWinnerIds.includes(pid);
    });
    curr.winnerIds = newWinnerIds;
    return curr;
  });

  if (txRes.committed === true) {
    const committedHole = txRes.snapshot.val();
    const newWinnerIds = Array.isArray(committedHole?.winnerIds) ? committedHole.winnerIds : [];
    const removed = oldWinnerIds.filter((id) => !newWinnerIds.includes(id));
    const added = newWinnerIds.filter((id) => !oldWinnerIds.includes(id));
    await Promise.all([
      ...removed.map((wid) =>
        fb.runTransaction(roomRef(`players/${wid}/crowns`), (c) => Math.max(0, (Number(c) || 0) - 1))
      ),
      ...added.map((wid) =>
        fb.runTransaction(roomRef(`players/${wid}/crowns`), (c) => (Number(c) || 0) + 1)
      )
    ]);
  }
}

async function adminUpdatePlayerScore(holeId, targetPid, { actualSips, skipped, kulanzSkip, fullSpill, deliberateSpill }) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores korrigieren.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  const target = state.room?.players?.[targetPid];
  if (!h || !target) return;

  const existingScore = h.scores?.[targetPid] || null;
  const originalPreload = Number(
    existingScore?.originalPreload ??
    existingScore?.preloadApplied ??
    getHolePreload(target)
  ) || 0;
  const preload = existingScore?.locked
    ? originalPreload
    : getHolePreload(target);
  const hasGegenwind = Boolean(
    existingScore?.locked
      ? existingScore.hasGegenwind
      : (target.activeThisHole?.curses || []).includes("gegenwind")
  );
  const isSpecialOut = Boolean(skipped || kulanzSkip || fullSpill || deliberateSpill);

  let effectiveScore = 0;
  let finalSips = Math.max(0, Number(actualSips) || 0);
  let label = "";

  if (skipped || fullSpill || deliberateSpill) {
    effectiveScore = calcSkipScore(h.deckel);
    finalSips = 0;
    label = deliberateSpill ? "Absichtlich umgeworfen" : fullSpill ? "Volles Glas verschüttet" : "Skip";
  } else if (kulanzSkip) {
    effectiveScore = Number(h.deckel) || 3;
    finalSips = 0;
    label = "Kulanz-Skip";
  } else {
    if (finalSips < 1) finalSips = 1;
    effectiveScore = calcHoleDrinkScore({
      actualSips: finalSips,
      preloadApplied: preload,
      par: h.par,
      deckel: h.deckel,
      drinkCategory: h.drinkCategory,
      hasGegenwind
    });
  }

  const now = Date.now();
  await fb.update(roomRef(`holes/${holeId}/scores/${targetPid}`), {
    actualSips: finalSips,
    preloadApplied: isSpecialOut ? 0 : preload,
    originalPreload,
    wheelHandicapHistoryIds: isSpecialOut
      ? []
      : [...(existingScore?.wheelHandicapHistoryIds || target.activeThisHole?.wheelHandicapHistoryIds || [])],
    hasGegenwind,
    skipped: Boolean(skipped),
    kulanzSkip: Boolean(kulanzSkip),
    fullSpill: Boolean(fullSpill),
    deliberateSpill: Boolean(deliberateSpill),
    locked: true,
    effectiveScore,
    crown: false,
    ...(!existingScore?.locked ? { lockedAt: now } : {}),
    editedByAdminAt: now
  });

  if (h.evaluated) await reconcileEvaluatedHole(holeId);
  else await evaluateHoleIfReady(holeId, false);

  const suffix = label ? ` (${label})` : "";
  await addFeed("admin", `Host hat Score von ${target.name} an Loch ${h.order} auf ${formatScore(effectiveScore)}${suffix} korrigiert.`, true, { playerId: targetPid });
  showToast("Score aktualisiert", "success");
  return true;
}

async function adminRemovePlayerScore(holeId, targetPid) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores löschen.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  const target = state.room?.players?.[targetPid];
  if (!h || !target) return;

  await fb.remove(roomRef(`holes/${holeId}/scores/${targetPid}`));
  if (h.evaluated) await reconcileEvaluatedHole(holeId);
  await addFeed("admin", `Host hat Score von ${target.name} an Loch ${h.order} entfernt.`, true, { playerId: targetPid });
  showToast("Score entfernt", "success");
}

/* =========================================================
   FIFO-REGELBOARD AKTIONEN (22er-POOL)
========================================================= */
function buildFifoRuleInstance(def, holeId = null) {
  const activePlayers = getActivePlayerEntries().map((p) => p.id);
  const inst = {
    uid: generateId("fifo"),
    ruleId: def.id,
    addedAt: Date.now(),
    holeId,
    activatedBy: state.room?.players?.[state.playerId]?.name || "Host"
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
  if (manualRuleId ? !state.isHost : (holeId ? !state.isHost && effectivePlayerId() !== getLatestRuleChooserId() : !state.isHost)) {
    showToast("Du darfst diese FIFO-Regel nicht aktivieren.", "error");
    return;
  }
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
    evictedTitle = null;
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
  if (!state.isHost && effectivePlayerId() !== getLatestRuleChooserId()) {
    showToast("Nur Loch-Boss oder Host darf überspringen.", "error");
    return;
  }
  await fb.update(roomRef(`holes/${holeId}`), { ruleStepDone: true });
  await addFeed("rule", `Keine neue Zusatzregel für Loch ${state.room?.holes?.[holeId]?.order || "?"}.`);
  showToast("Regel-Schritt übersprungen");
}

async function removeFifoRule(uid) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf FIFO-Regeln entfernen.", "error");
    return;
  }
  const activeRule = getActiveFifoList().find((item) => item.uid === uid);
  if (!activeRule) return;
  const title = getFifoRule(activeRule.ruleId)?.title || "Zusatzregel";
  const confirmed = await confirmAction({
    title: "Regel entfernen?",
    message: `„${title}“ wirklich aus dem aktiven Regelboard entfernen?`,
    confirmText: "Regel entfernen",
    cancelText: "Abbrechen",
    danger: true
  });
  if (!confirmed) return;
  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return;
  }

  let removedTitle = "";
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    removedTitle = "";
    const list = Array.isArray(curr) ? curr.filter(Boolean) : [];
    const target = list.find((x) => x.uid === uid);
    if (target) removedTitle = getFifoRule(target.ruleId)?.title || "";
    return list.filter((x) => x.uid !== uid);
  });
  if (removedTitle) await addFeed("rule", `Regel entfernt: „${removedTitle}“.`, true);
  showToast("Regel entfernt");
}

async function rotateThumbMaster(uid) {
  const currentRule = getActiveFifoList().find((item) => item.uid === uid);
  const currentHolder = currentRule?.thumbMasterId ? state.room?.players?.[currentRule.thumbMasterId] : null;
  if (!state.isHost && effectivePlayerId() !== currentRule?.thumbMasterId &&
      currentHolder && !currentHolder.removed && !currentHolder.paused) {
    showToast("Nur der aktuelle Daumen-Master oder Host darf weitergeben.", "error");
    return;
  }
  const activeIds = getActivePlayerEntries().map((p) => p.id);
  if (activeIds.length === 0) return;
  let newMasterName = "";
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    newMasterName = "";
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
  if (!state.isHost) {
    showToast("Nur ein Admin darf Trink-Buddies neu auslosen.", "error");
    return;
  }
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
  if (!state.isHost && effectivePlayerId() !== getLatestRuleChooserId()) {
    showToast("Nur Loch-Boss oder Host darf Tabu-Wörter ändern.", "error");
    return;
  }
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
async function createCourtCase({ accusedId, reason, ruleKey = null, holeId = null }) {
  const accuserId = state.playerId;
  const accused = state.room?.players?.[accusedId];
  const accuser = state.room?.players?.[accuserId];
  if (!accused || !accuser) return false;

  const targetHoleId = holeId || getCurrentRuleHoleId(state.room);
  const caseId = generateId("case");
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    failure = null;
    if (!room) return;
    const activeCase = room.court?.activeCase;
    if (activeCase && ["pending", "spinning"].includes(activeCase.status)) {
      failure = "active";
      return;
    }
    if (ruleKey && countPlayerRuleViolationsAtHole(room, accusedId, ruleKey, targetHoleId) >= MAX_VIOLATIONS_PER_RULE_PER_HOLE) {
      failure = "limit";
      return;
    }
    room.court = room.court || {};
    room.court.activeCase = {
      caseId,
      status: "pending",
      kind: "wheel",
      accusedId,
      accuserId,
      reason: reason.trim() || "Regelverstoß",
      ruleKey: ruleKey || null,
      holeId: targetHoleId,
      createdAt: Date.now()
    };
    return room;
  });
  if (!tx.committed) {
    showToast(failure === "limit"
      ? `Limit erreicht: Max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× pro Spieler, Regel & Loch.`
      : "Es läuft bereits ein offener Gerichts-Fall!", "error");
    return false;
  }

  state.courtOpenManual = true;
  state.dismissedCaseId = null;
  await addFeed("court", `🚨 ${accuser.name} hat ${accused.name} gepetzt (${reason.trim() || "Regelverstoß"}).`);
  return true;
}

async function bookCourtHistoryEntry({
  playerId,
  playerName,
  reason,
  kind,
  points = 0,
  handicap = 0,
  clearsYellowCard = false,
  ruleKey = null,
  holeId = null
}) {
  if (kind !== "yellow_card_hit" && !state.isHost) {
    showToast("Nur ein Admin darf Fix-Strafen buchen.", "error");
    return false;
  }
  const targetHoleId = holeId || getCurrentRuleHoleId(state.room);
  const pointsAdded = Math.max(0, Number(points) || 0);
  const handicapAdded = Math.max(0, Number(handicap) || 0);
  const historyId = generateId("ch");
  const timestamp = Date.now();
  const emoji = kind === "yellow_card_hit" ? "🟡" : "🧾";
  const label = kind === "yellow_card_hit" ? `+${pointsAdded} Punkte (Gelbe Karte)` : reason;
  const resolvedBy = state.room?.players?.[state.playerId]?.name || "Spieler";
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    failure = null;
    let handicapTargetBucket = null;
    if (!room?.players?.[playerId]) return;
    if (kind === "yellow_card_hit" && room.players[playerId].yellowCard !== true) {
      failure = "yellow-used";
      return;
    }
    if (kind !== "fixed" && ruleKey &&
        countPlayerRuleViolationsAtHole(room, playerId, ruleKey, targetHoleId) >= MAX_VIOLATIONS_PER_RULE_PER_HOLE) {
      failure = "limit";
      return;
    }
    const player = { ...room.players[playerId] };
    player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + pointsAdded;
    player.courtCount = (Number(player.courtCount) || 0) + 1;
    if (clearsYellowCard) player.yellowCard = false;
    if (handicapAdded > 0) {
      const nextHandicap = Number(player.pendingNextHole?.wheelHandicap) || 0;
      handicapTargetBucket = nextHandicap < 1 ? "pendingNextHole" : "pendingAfterNext";
      player[handicapTargetBucket] = player[handicapTargetBucket] || {};
      player[handicapTargetBucket].wheelHandicap =
        (Number(player[handicapTargetBucket].wheelHandicap) || 0) + handicapAdded;
      player[handicapTargetBucket].wheelHandicapHistoryIds = [
        ...(player[handicapTargetBucket].wheelHandicapHistoryIds || []),
        historyId
      ];
    }
    room.players[playerId] = player;
    room.court = room.court || {};
    room.court.history = room.court.history || {};
    room.court.history[historyId] = {
      ts: timestamp,
      accusedId: playerId,
      playerName: playerName || player.name || "Spieler",
      accuserId: state.playerId,
      reason,
      resolutionType: kind,
      ruleKey: ruleKey || null,
      holeId: targetHoleId,
      label,
      emoji,
      appliedSummary: `+${pointsAdded} Strafpunkt${pointsAdded === 1 ? "" : "e"} gebucht.`,
      yellowTriggered: false,
      penaltyPointsAdded: pointsAdded,
      wheelHandicapAdded: handicapAdded,
      handicapTargetBucket,
      yellowCardSet: false,
      yellowCardCleared: Boolean(clearsYellowCard),
      resolvedBy,
      undone: false
    };
    return room;
  });
  if (!tx.committed) {
    if (failure === "yellow-used") {
      showToast("Die Gelbe Karte wurde bereits verbraucht.", "error");
      return false;
    }
    if (failure === "limit") {
      showToast(`Limit erreicht: Max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× pro Spieler, Regel & Loch.`, "error");
      return false;
    }
    throw new Error(`Gerichts-Eintrag für ${playerName} konnte nicht gebucht werden.`);
  }

  await addFeed("court", `${emoji} ${playerName}: ${reason} (+${pointsAdded} Punkt${pointsAdded === 1 ? "" : "e"}, kein Glücksrad).`);
  triggerFeedback(pointsAdded > 0 ? "danger" : "gold");
  showToast("Strafe eingetragen", "success");
  return true;
}

async function applyCourtOutcome({ expectedStatus, expectedSpinId = null, resolutionType, outcome }) {
  if (resolutionType === "direct" && !state.isHost) {
    showToast("Direkt-Strafen darf nur ein Admin vergeben.", "error");
    return false;
  }
  let penaltyPointsAdded = 0;
  let wheelHandicapAdded = 0;
  let handicapTargetBucket = null;
  let yellowCardSet = false;
  let yellowTriggered = Boolean(outcome.yellowTriggered);
  let appliedSummary = "";
  const historyId = generateId("ch");
  const resolvedByName = state.room?.players?.[state.playerId]?.name || "Spieler";
  let failure = null;
  const timestamp = Date.now();
  const tx = await fb.runTransaction(roomRef(), (room) => {
    failure = null;
    penaltyPointsAdded = 0;
    wheelHandicapAdded = 0;
    handicapTargetBucket = null;
    yellowCardSet = false;
    yellowTriggered = Boolean(outcome.yellowTriggered);
    appliedSummary = "";
    const currCase = room?.court?.activeCase;
    if (resolutionType === "direct" && !state.isHost) {
      failure = "permission";
      return;
    }
    if (!currCase || currCase.status !== expectedStatus ||
        (expectedSpinId && currCase.spinId !== expectedSpinId)) {
      failure = "stale";
      return;
    }
    const accused = room.players?.[currCase.accusedId];
    if (!accused) {
      failure = "player";
      return;
    }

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
      handicapTargetBucket = nextW < 1 ? "pendingNextHole" : "pendingAfterNext";
      appliedSummary = nextW < 1
        ? "⛳ Handicap +1 eingetragen (gilt ab dem nächsten Loch)."
        : "⛳ Nächstes Loch schon belegt — Handicap +1 auf übernächstes Loch verschoben!";
    }

    const player = { ...accused };
    player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + penaltyPointsAdded;
    player.courtCount = (Number(player.courtCount) || 0) + 1;
    if (yellowCardSet) player.yellowCard = true;
    if (outcome.yellowCardCleared) player.yellowCard = false;
    if (wheelHandicapAdded > 0 && handicapTargetBucket) {
      player[handicapTargetBucket] = { ...(player[handicapTargetBucket] || {}) };
      player[handicapTargetBucket].wheelHandicap =
        (Number(player[handicapTargetBucket].wheelHandicap) || 0) + wheelHandicapAdded;
      player[handicapTargetBucket].wheelHandicapHistoryIds = [
        ...(player[handicapTargetBucket].wheelHandicapHistoryIds || []),
        historyId
      ];
    }

    const resolvedCase = {
      ...currCase,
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
      resolvedAt: timestamp,
      historyId
    };
    room.players[currCase.accusedId] = player;
    room.court.activeCase = resolvedCase;
    room.court.history = room.court.history || {};
    room.court.history[historyId] = {
      ts: timestamp,
      accusedId: currCase.accusedId,
      playerName: accused.name,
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
      ruleKey: currCase.ruleKey || null,
      holeId: currCase.holeId || getCurrentRuleHoleId(room),
      resolvedBy: resolvedByName,
      undone: false
    };
    return room;
  });
  if (!tx.committed) {
    if (failure === "permission") showToast("Admin-Rechte fehlen.", "error");
    return false;
  }
  const resolvedCase = tx.snapshot.val()?.court?.activeCase;
  const accused = tx.snapshot.val()?.players?.[resolvedCase?.accusedId];

  await addFeed("court", `${outcome.emoji || "⚖️"} Gericht (${accused.name}): ${outcome.label} — ${appliedSummary}`);
  triggerFeedback(penaltyPointsAdded > 0 ? "danger" : outcome.type === "free" ? "green" : "gold");
  return true;
}

async function triggerCourtWheelSpin() {
  const currCase = state.room?.court?.activeCase;
  if (!currCase || currCase.status !== "pending") return false;

  const isAccused = effectivePlayerId() === currCase.accusedId || state.playerId === currCase.accusedId;
  if (!state.isHost && !isAccused) {
    showToast("Nur der Betroffene oder der Admin darf das Glücksrad drehen.", "error");
    return false;
  }

  const accused = state.room?.players?.[currCase.accusedId];
  if (!accused) return false;

  // Gelbe Karte aktiv? -> Sofort +2 statt Rad zu drehen!
  if (accused.yellowCard) {
    return applyCourtOutcome({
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
      spinStartedAt: serverNow(),
      spinnerId: state.playerId
    };
  });

  if (!tx.committed) return false;
  await addFeed("court", `🎡 Das Glücksrad dreht sich für ${accused.name}…`);
  return true;
}

async function clearActiveCourtCase(caseId) {
  if (!caseId) return false;
  const tx = await fb.runTransaction(roomRef("court/activeCase"), (current) => {
    if (!current || current.caseId !== caseId) return;
    return null;
  });
  return tx.committed;
}

async function applyHistoryUndoState(historyId, shouldUndo, { skipConfirm = false, silent = false } = {}) {
  if (!state.isHost) return false;
  const freshHistSnap = await fb.get(roomRef("court/history"));
  const freshHistMap = freshHistSnap.val() || {};
  const visibleEntry = freshHistMap[historyId];
  if (!visibleEntry || Boolean(visibleEntry.undone) === shouldUndo) return false;

  const targetPid = visibleEntry.accusedId || visibleEntry.playerId;
  if (!targetPid) return false;
  if (!skipConfirm) {
    const actionLabel = shouldUndo ? "widerrufen (Undo)" : "wieder aktivieren (Redo)";
    const confirmed = await confirmAction({
      title: shouldUndo ? "Urteil widerrufen (Undo)?" : "Undo rückgängig machen (Redo)?",
      message: `„${visibleEntry.reason || "Eintrag"}“ für ${visibleEntry.playerName || state.room?.players?.[targetPid]?.name || "Spieler"} wirklich ${actionLabel}? Die Scorecard rechnet sofort neu.`,
      confirmText: shouldUndo ? "Ja, Undo" : "Ja, Redo",
      cancelText: "Abbrechen",
      danger: shouldUndo
    });
    if (!confirmed) return false;
  }

  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return false;
  }
  let entrySnapshot = null;
  let affectedHoleIds = [];
  let redirectedToPending = false;
  const decidedBy = state.room?.players?.[state.playerId]?.name || "Host";
  const timestamp = Date.now();
  const tx = await fb.runTransaction(roomRef(), (room) => {
    entrySnapshot = null;
    affectedHoleIds = [];
    redirectedToPending = false;
    const history = room?.court?.history || {};
    const current = history[historyId];
    const player = room?.players?.[targetPid];
    if (!current || !player || Boolean(current.undone) === shouldUndo) return;

    entrySnapshot = { ...current };
    const scoreRefs = Object.entries(room.holes || {}).filter(([, hole]) =>
      hole?.scores?.[targetPid]?.locked === true &&
      hole.scores[targetPid].wheelHandicapHistoryIds?.includes(historyId)
    );
    const bucketNames = ["activeThisHole", "pendingNextHole", "pendingAfterNext"];
    const foundBucket = bucketNames.find((bucket) =>
      player[bucket]?.wheelHandicapHistoryIds?.includes(historyId)
    );
    const handicap = Number(current.wheelHandicapAdded) || 0;
    const undoBucket = shouldUndo
      ? (scoreRefs.length
          ? ((Number(player.pendingNextHole?.wheelHandicap) || 0) < 1 ? "pendingNextHole" : "pendingAfterNext")
          : foundBucket || current.handicapTargetBucket)
      : null;
    const updatedEntry = {
      ...current,
      undone: shouldUndo,
      ...(shouldUndo
        ? {
            undoneAt: timestamp,
            undoneBy: decidedBy,
            ...(undoBucket ? { undoBucket } : {})
          }
        : { redoneAt: timestamp, redoneBy: decidedBy })
    };
    history[historyId] = updatedEntry;

    const allPlayerHistory = Object.entries(history)
      .map(([id, entry]) => ({ id, ...(entry || {}) }))
      .filter((entry) => (entry.accusedId || entry.playerId) === targetPid)
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const hasYellowCardHistory = allPlayerHistory.some((entry) => entry.yellowCardSet || entry.yellowCardCleared);
    let yellowCard = Boolean(player.yellowCard);
    if (hasYellowCardHistory) {
      yellowCard = false;
      for (const entry of allPlayerHistory) {
        if (entry.undone) continue;
        if (entry.yellowCardSet) yellowCard = true;
        if (entry.yellowCardCleared) yellowCard = false;
      }
    }

    const nextPlayer = { ...player, yellowCard };
    const direction = shouldUndo ? -1 : 1;
    nextPlayer.penaltiesTotal = Math.max(
      0,
      (Number(player.penaltiesTotal) || 0) + direction * (Number(current.penaltyPointsAdded) || 0)
    );
    nextPlayer.courtCount = Math.max(0, (Number(player.courtCount) || 0) + direction);

    if (handicap > 0) {
      if (shouldUndo) {
        if (foundBucket) {
          const bucket = { ...nextPlayer[foundBucket] };
          bucket.wheelHandicap = Math.max(0, (Number(bucket.wheelHandicap) || 0) - handicap);
          bucket.wheelHandicapHistoryIds = (bucket.wheelHandicapHistoryIds || []).filter((id) => id !== historyId);
          nextPlayer[foundBucket] = bucket;
        }
        for (const [holeId, hole] of scoreRefs) {
          const score = { ...hole.scores[targetPid] };
          const previousPreload = Number(score.preloadApplied) || 0;
          const previousOriginalPreload = Number(score.originalPreload ?? previousPreload) || 0;
          score.wheelHandicapHistoryIds = (score.wheelHandicapHistoryIds || []).filter((id) => id !== historyId);
          score.preloadApplied = Math.max(0, previousPreload - handicap);
          score.originalPreload = Math.max(0, previousOriginalPreload - handicap);
          if (!score.skipped && !score.kulanzSkip && !score.fullSpill && !score.deliberateSpill) {
            score.effectiveScore = calcHoleDrinkScore({
              actualSips: score.actualSips,
              preloadApplied: score.preloadApplied,
              par: hole.par,
              deckel: hole.deckel,
              drinkCategory: hole.drinkCategory,
              hasGegenwind: Boolean(score.hasGegenwind)
            });
          }
          hole.scores[targetPid] = score;
          affectedHoleIds.push(holeId);
        }
      } else if (!scoreRefs.length) {
        let bucket = updatedEntry.undoBucket || current.handicapTargetBucket || "pendingNextHole";
        if (bucket === "activeThisHole") {
          bucket = (Number(nextPlayer.pendingNextHole?.wheelHandicap) || 0) < 1
            ? "pendingNextHole"
            : "pendingAfterNext";
          redirectedToPending = true;
        }
        nextPlayer[bucket] = { ...(nextPlayer[bucket] || {}) };
        const ids = nextPlayer[bucket].wheelHandicapHistoryIds || [];
        if (!ids.includes(historyId)) {
          nextPlayer[bucket].wheelHandicap =
            (Number(nextPlayer[bucket].wheelHandicap) || 0) + handicap;
          nextPlayer[bucket].wheelHandicapHistoryIds = [...ids, historyId];
        }
      }
    }
    room.players[targetPid] = nextPlayer;
    return room;
  });
  if (!tx.committed || !entrySnapshot) return false;
  for (const holeId of affectedHoleIds) await reconcileEvaluatedHole(holeId);

  if (!silent) {
    const playerName = state.room?.players?.[targetPid]?.name || "Spieler";
    const verb = shouldUndo ? "Undo" : "Redo";
    const restoredHandicap = Number(entrySnapshot.wheelHandicapAdded) || 0;
    await addFeed("court", `${verb}: ${playerName} (${entrySnapshot.label || entrySnapshot.reason}).`, true, { playerId: targetPid });
    showToast(
      shouldUndo
        ? "Urteil rückgängig gemacht"
        : redirectedToPending || restoredHandicap > 0
          ? "Urteil wiederhergestellt; Handicap für ein kommendes Loch vorgemerkt."
          : "Urteil wiederhergestellt",
      "success"
    );
  }
  return true;
}

function toggleHistoryEntryUndo(historyId, shouldUndo) {
  return applyHistoryUndoState(historyId, shouldUndo);
}

function openPlayerCleanupModal(targetPid) {
  if (!state.isHost) return;
  const player = state.room?.players?.[targetPid];
  if (!player) return;

  const holes = getSortedHoles(state.room);
  const allHistory = Object.entries(state.room?.court?.history || {})
    .map(([id, h]) => ({ id, ...(h || {}) }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  const asAccuser = allHistory.filter((h) => h.accuserId === targetPid && (h.accusedId || h.playerId) !== targetPid);
  const asAccuserActive = asAccuser.filter((h) => !h.undone);
  const asAccused = allHistory.filter((h) => (h.accusedId || h.playerId) === targetPid);
  const asAccusedActive = asAccused.filter((h) => !h.undone);
  const playerScores = holes.filter((h) => h.scores?.[targetPid]?.locked);
  const playerCheckIns = holes.filter((h) => h.checkIns?.[targetPid]);

  const rawName = String(player.name || "").trim();
  const escName = rawName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const nameRe = rawName ? new RegExp(`(^|[^\\p{L}\\p{N}])${escName}($|[^\\p{L}\\p{N}])`, "iu") : null;
  const feedMatches = Object.entries(state.room?.liveFeed || {})
    .map(([id, ev]) => ({ id, ...(ev || {}) }))
    .filter((ev) => ev.playerId === targetPid || (nameRe && nameRe.test(String(ev.text || ""))))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
  const visibleFeedMatches = feedMatches.slice(0, 30);

  const openCase = state.room?.court?.activeCase;
  const caseInvolvesPlayer = Boolean(
    openCase &&
    ["pending", "spinning"].includes(openCase.status) &&
    (openCase.accuserId === targetPid || openCase.accusedId === targetPid)
  );

  openModal({
    title: `Einträge bereinigen: ${player.name}`,
    bodyHtml: `
      <div class="text-xs muted">
        Hier kannst du einzelne Aktionen oder Spam-Meldungen sauber entfernen.
        Alle anderen Daten bleiben gespeichert${player.removed ? " (Spieler ist aktuell entfernt)" : ""}.
      </div>

      ${caseInvolvesPlayer ? `
        <div class="cleanup-section" style="border-color:rgba(224,90,90,0.5);">
          <div class="row-between">
            <strong class="text-sm text-bad">Offener Gerichts-Fall beteiligt</strong>
            <button type="button" class="btn btn-danger btn-sm" id="btn-cleanup-cancel-case">Fall abbrechen</button>
          </div>
          <div class="text-xs muted">${escapeHtml(openCase.reason || "")}</div>
        </div>
      ` : ""}

      <div class="cleanup-section">
        <div class="row-between mb-2">
          <strong class="text-sm">Petz-Meldungen von ${escapeHtml(player.name)} (${asAccuserActive.length} aktiv)</strong>
          ${asAccuserActive.length ? `<button type="button" class="btn btn-danger btn-sm" id="btn-cleanup-undo-accuser">Alle widerrufen</button>` : ""}
        </div>
        ${asAccuser.length ? asAccuser.map((h) => `
          <div class="cleanup-item ${h.undone ? "is-undone" : ""}">
            <div>
              <div class="text-xs"><strong>${escapeHtml(state.room.players?.[h.accusedId]?.name || h.playerName || "?")}:</strong> ${escapeHtml(h.label || h.reason)}</div>
              <div class="text-xs dim">${escapeHtml(h.reason || "")} · ${formatTime(h.ts)}</div>
            </div>
            <button type="button" class="btn ${h.undone ? "btn-secondary" : "btn-danger"} btn-sm" data-cleanup-undo="${escapeHtml(String(h.id))}" data-should-undo="${!h.undone}">${h.undone ? "Redo" : "Undo"}</button>
          </div>
        `).join("") : `<div class="text-xs dim">Keine Meldungen gegen andere.</div>`}
      </div>

      <div class="cleanup-section">
        <div class="row-between mb-2">
          <strong class="text-sm">Urteile &amp; Strafen für ${escapeHtml(player.name)} (${asAccusedActive.length} aktiv)</strong>
          ${asAccusedActive.length ? `<button type="button" class="btn btn-danger btn-sm" id="btn-cleanup-undo-accused">Alle widerrufen</button>` : ""}
        </div>
        ${asAccused.length ? asAccused.map((h) => `
          <div class="cleanup-item ${h.undone ? "is-undone" : ""}">
            <div>
              <div class="text-xs"><strong>${escapeHtml(h.emoji || "⚖️")} ${escapeHtml(h.label || h.reason)}</strong></div>
              <div class="text-xs dim">${escapeHtml(h.reason || "")} · ${formatTime(h.ts)}</div>
            </div>
            <button type="button" class="btn ${h.undone ? "btn-secondary" : "btn-danger"} btn-sm" data-cleanup-undo="${escapeHtml(String(h.id))}" data-should-undo="${!h.undone}">${h.undone ? "Redo" : "Undo"}</button>
          </div>
        `).join("") : `<div class="text-xs dim">Keine Urteile oder Fix-Strafen.</div>`}
      </div>

      <div class="cleanup-section">
        <strong class="text-sm">Loch-Scores (${playerScores.length}) &amp; Check-ins (${playerCheckIns.length})</strong>
        <div class="stack-sm mt-2">
          ${playerScores.map((h) => {
            const sc = h.scores[targetPid];
            return `
              <div class="cleanup-item">
                <div class="text-xs"><strong>Loch ${escapeHtml(String(h.order))}:</strong> ${escapeHtml(h.name)} (${escapeHtml(formatScore(sc.effectiveScore))})</div>
                <div class="row">
                  <button type="button" class="btn btn-secondary btn-sm" data-cleanup-edit-score="${escapeHtml(String(h.id))}">Ändern</button>
                  <button type="button" class="btn btn-danger btn-sm" data-cleanup-del-score="${escapeHtml(String(h.id))}">Löschen</button>
                </div>
              </div>
            `;
          }).join("") || `<div class="text-xs dim">Keine gespeicherten Scores.</div>`}
          ${playerCheckIns.map((h) => `
            <div class="cleanup-item">
              <div class="text-xs">Check-in · Loch ${escapeHtml(String(h.order))}: ${escapeHtml(h.name)}</div>
              <button type="button" class="btn btn-secondary btn-sm" data-cleanup-del-checkin="${escapeHtml(String(h.id))}">Entfernen</button>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="cleanup-section">
        <div class="row-between mb-2">
          <strong class="text-sm">Live-Feed-Einträge (${feedMatches.length})${feedMatches.length > 30 ? " · letzte 30 angezeigt" : ""}</strong>
          ${feedMatches.length ? `<button type="button" class="btn btn-danger btn-sm" id="btn-cleanup-del-feed-all">Alle löschen</button>` : ""}
        </div>
        ${feedMatches.length ? visibleFeedMatches.map((ev) => `
          <div class="cleanup-item">
            <div class="text-xs">${escapeHtml(ev.text || "")} <span class="dim">· ${formatTime(ev.ts)}</span></div>
            <button type="button" class="btn btn-secondary btn-sm" data-cleanup-del-feed="${escapeHtml(String(ev.id))}">✕</button>
          </div>
        `).join("") : `<div class="text-xs dim">Keine passenden Feed-Einträge.</div>`}
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Fertig</button>`,
    onMount: (root) => {
      $("#btn-cleanup-cancel-case", root)?.addEventListener("click", async () => {
        const ok = await confirmAction({
          title: "Offenen Gerichts-Fall abbrechen?",
          message: "Der laufende Fall wird ohne Strafe geschlossen.",
          confirmText: "Abbrechen",
          cancelText: "Zurück",
          danger: true
        });
        if (!ok) return;
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const cleared = await clearActiveCourtCase(openCase.caseId);
        if (!cleared) {
          showToast("Der Gerichts-Fall wurde inzwischen geändert.", "error");
          return;
        }
        await addFeed("court", `Host hat den offenen Gerichts-Fall (bez. ${player.name}) abgebrochen.`, true, { playerId: targetPid });
        openPlayerCleanupModal(targetPid);
      });

      $$("[data-cleanup-undo]", root).forEach((btn) => {
        btn.addEventListener("click", async () => {
          const saved = await runSafeAction(
            btn,
            () => applyHistoryUndoState(btn.dataset.cleanupUndo, btn.dataset.shouldUndo === "true"),
            "Undo/Redo konnte nicht gespeichert werden."
          );
          if (saved) openPlayerCleanupModal(targetPid);
        });
      });

      $("#btn-cleanup-undo-accuser", root)?.addEventListener("click", async () => {
        const ok = await confirmAction({
          title: "Alle Meldungen widerrufen?",
          message: `${asAccuserActive.length} aktive Meldung(en) von ${player.name} werden rückgängig gemacht.`,
          confirmText: "Alle widerrufen",
          cancelText: "Abbrechen",
          danger: true
        });
        if (!ok) return;
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        for (const h of asAccuserActive) {
          await applyHistoryUndoState(h.id, true, { skipConfirm: true, silent: true });
        }
        await addFeed("court", `Host hat ${asAccuserActive.length} Meldung(en) von ${player.name} bereinigt.`, true, { playerId: targetPid });
        showToast("Meldungen widerrufen", "success");
        openPlayerCleanupModal(targetPid);
      });

      $("#btn-cleanup-undo-accused", root)?.addEventListener("click", async () => {
        const ok = await confirmAction({
          title: "Alle Strafen widerrufen?",
          message: `${asAccusedActive.length} aktive Urteile/Strafen gegen ${player.name} werden rückgängig gemacht.`,
          confirmText: "Alle widerrufen",
          cancelText: "Abbrechen",
          danger: true
        });
        if (!ok) return;
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        for (const h of asAccusedActive) {
          await applyHistoryUndoState(h.id, true, { skipConfirm: true, silent: true });
        }
        await addFeed("court", `Host hat ${asAccusedActive.length} Strafe(n) von ${player.name} widerrufen.`, true, { playerId: targetPid });
        showToast("Strafen widerrufen", "success");
        openPlayerCleanupModal(targetPid);
      });

      $$("[data-cleanup-edit-score]", root).forEach((btn) => {
        btn.addEventListener("click", () => openAdminEditScoreModal(btn.dataset.cleanupEditScore, targetPid));
      });

      $$("[data-cleanup-del-score]", root).forEach((btn) => {
        btn.addEventListener("click", async () => {
          const hid = btn.dataset.cleanupDelScore;
          const ok = await confirmAction({
            title: "Score löschen?",
            message: `Score von ${player.name} an Loch ${state.room?.holes?.[hid]?.order || "?"} löschen? Kronen werden automatisch neu abgeglichen.`,
            confirmText: "Löschen",
            cancelText: "Abbrechen",
            danger: true
          });
          if (!ok) return;
          if (!state.isHost) {
            showToast("Admin-Rechte fehlen.", "error");
            return;
          }
          await adminRemovePlayerScore(hid, targetPid);
          openPlayerCleanupModal(targetPid);
        });
      });

      $$("[data-cleanup-del-checkin]", root).forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!state.isHost) {
            showToast("Admin-Rechte fehlen.", "error");
            return;
          }
          const hid = btn.dataset.cleanupDelCheckin;
          await fb.remove(roomRef(`holes/${hid}/checkIns/${targetPid}`));
          checkInFeedKeys.delete(`${state.roomCode}:${hid}:${targetPid}`);
          showToast("Check-in entfernt", "success");
          openPlayerCleanupModal(targetPid);
        });
      });

      $$("[data-cleanup-del-feed]", root).forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!state.isHost) {
            showToast("Admin-Rechte fehlen.", "error");
            return;
          }
          await fb.remove(roomRef(`liveFeed/${btn.dataset.cleanupDelFeed}`));
          openPlayerCleanupModal(targetPid);
        });
      });

      $("#btn-cleanup-del-feed-all", root)?.addEventListener("click", async () => {
        const ok = await confirmAction({
          title: "Feed-Einträge löschen?",
          message: `${feedMatches.length} passende Feed-Einträge wirklich löschen?`,
          confirmText: "Alle löschen",
          cancelText: "Abbrechen",
          danger: true
        });
        if (!ok) return;
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const updates = {};
        feedMatches.forEach((ev) => { updates[`liveFeed/${ev.id}`] = null; });
        await fb.update(roomRef(), updates);
        showToast("Feed-Einträge gelöscht", "success");
        openPlayerCleanupModal(targetPid);
      });
    }
  });
}

/* =========================================================
   COURT OVERLAY RENDERING & WHEEL ANIMATION
========================================================= */
function hideCourtOverlay() {
  if (activeSpinRafId) {
    cancelAnimationFrame(activeSpinRafId);
    activeSpinRafId = null;
  }
  if (clapperResetTimer) {
    clearTimeout(clapperResetTimer);
    clapperResetTimer = null;
  }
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
  const validStatuses = ["pending", "spinning", "resolved"];
  const hasValidCase = Boolean(activeCase && activeCase.caseId && validStatuses.includes(activeCase.status));
  if (activeCase && !hasValidCase) {
    console.warn("Ungültiges court/activeCase ignoriert:", activeCase);
    state.courtOpenManual = false;
    hideCourtOverlay();
    return;
  }

  if (!activeCase || activeCase.status !== "spinning") {
    wheelFinalizeErrorSpinId = null;
    if (wheelFinalizeTimer) {
      clearTimeout(wheelFinalizeTimer);
      wheelFinalizeTimer = null;
    }
    activeSpinTimerId = null;
  }
  if (activeCase?.status === "spinning" && wheelFinalizeErrorSpinId !== activeCase.spinId) {
    wheelFinalizeErrorSpinId = null;
  }

  $("#btn-petz").classList.toggle("is-live", Boolean(activeCase && activeCase.status !== "resolved"));

  if (settings.petzMode === "off" && !activeCase) {
    state.courtOpenManual = false;
    hideCourtOverlay();
    return;
  }

  const shouldShow =
    (activeCase && state.dismissedCaseId !== activeCase.caseId) ||
    state.courtOpenManual;

  if (!activeCase) {
    state.courtOpenManual = false;
    hideCourtOverlay();
    return;
  }

  const accused = state.room?.players?.[activeCase.accusedId];
  const accuser = state.room?.players?.[activeCase.accuserId];
  const accName = accused?.name || "Spieler";
  const acName = accuser?.name || "Spieler";
  const isAccused = effectivePlayerId() === activeCase.accusedId || state.playerId === activeCase.accusedId;
  const canSpin = state.isHost || isAccused;
  const canDirect = state.isHost;

  if (activeCase.status === "spinning" && activeCase.spinId &&
      activeSpinTimerId !== activeCase.spinId && wheelFinalizeErrorSpinId !== activeCase.spinId) {
    activeSpinTimerId = activeCase.spinId;
    const spinId = activeCase.spinId;
    const startedAt = Number(activeCase.spinStartedAt) || serverNow();
    const isPrimary = activeCase.spinnerId === effectivePlayerId() || activeCase.spinnerId === state.playerId;
    const targetMs = WHEEL_SPIN_DURATION_MS + WHEEL_HOLD_MS + (isPrimary ? 0 : 850);
    const delay = Math.max(250, targetMs - (serverNow() - startedAt));
    if (wheelFinalizeTimer) clearTimeout(wheelFinalizeTimer);
    wheelFinalizeTimer = setTimeout(async () => {
      if (serverNow() - startedAt < targetMs) {
        activeSpinTimerId = null;
        syncCourtOverlay();
        return;
      }
      const slice = WHEEL_SLICES[activeCase.targetSliceIdx];
      if (!slice) {
        activeSpinTimerId = null;
        wheelFinalizeErrorSpinId = spinId;
        state.renderedCourtKey = null;
        console.error("Ungültiges Glücksrad-Ergebnis:", activeCase.targetSliceIdx);
        showToast("Glücksrad-Ergebnis konnte nicht geladen werden.", "error");
        syncCourtOverlay();
        return;
      }
      try {
        await applyCourtOutcome({
          expectedStatus: "spinning",
          expectedSpinId: spinId,
          resolutionType: "wheel",
          outcome: slice
        });
        wheelFinalizeErrorSpinId = null;
      } catch (error) {
        activeSpinTimerId = null;
        wheelFinalizeErrorSpinId = spinId;
        state.renderedCourtKey = null;
        console.error("Glücksrad-Urteil konnte nicht gebucht werden:", error);
        showToast("Glücksrad-Urteil fehlgeschlagen. Du kannst es erneut versuchen oder den Fall abbrechen.", "error");
        syncCourtOverlay();
      }
    }, delay);
  }

  if (!shouldShow) {
    hideCourtOverlay();
    return;
  }

  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");

  const key = `${activeCase.caseId}|${activeCase.status}|${activeCase.spinId || ""}|${activeCase.status === "spinning" ? "" : `${Boolean(accused?.yellowCard)}|${settings.petzMode}`}`;

  if (state.renderedCourtKey === key) return;
  state.renderedCourtKey = key;

  if (activeSpinRafId) {
    cancelAnimationFrame(activeSpinRafId);
    activeSpinRafId = null;
  }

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
            <div class="wheel-stage wheel-stage-clean" style="width:236px;height:236px;">
              <div class="wheel-pointer wheel-pointer-live"></div>
              <div class="wheel-rotator wheel-rotator-live">${buildWheelSvg()}</div>
              <div class="wheel-hub">⚖️</div>
            </div>
            ${canSpin
              ? `<button type="button" class="btn btn-gold btn-block" data-action="court-spin">
                   ${accused?.yellowCard ? "🟡 Gelbe Karte auslösen (+2 direkt)" : "🎡 Glücksrad drehen"}
                 </button>`
              : `<div class="report-status-box" style="text-align:center;">Wartet darauf, dass <strong>${escapeHtml(accName)}</strong> oder der <strong>Host</strong> das Rad dreht…</div>`}
          ` : ""}

          ${canDirect ? `
            <div>
              <div class="section-label mb-2">Admin: Direkt-Entscheidung (4 Buttons)</div>
              <div class="direct-btn-grid">${directBtns}</div>
            </div>
          ` : `<div class="text-xs dim" style="text-align:center;">${wheelAllowed ? "Direkt-Strafen kann nur der Host vergeben." : "Wartet auf Direkt-Entscheidung durch den Host."}</div>`}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="dismiss-court">Ausblenden</button>
          ${state.isHost ? `<button type="button" class="btn btn-danger" data-action="court-cancel">Fall abbrechen (für alle)</button>` : ""}
        </div>
      </div>
    `;
    return;
  }

  if (activeCase.status === "spinning") {
    const targetSlice = WHEEL_SLICES[activeCase.targetSliceIdx];
    root.innerHTML = `
      <div class="modal-backdrop" data-action="dismiss-court"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Glücksrad dreht sich">
        <div class="modal-header">
          <h3 class="modal-title text-gold">🎡 Glücksrad für ${escapeHtml(accName)}</h3>
          <button type="button" class="icon-btn" data-action="dismiss-court" aria-label="Nur bei mir ausblenden">✕</button>
        </div>
        <div class="modal-body" style="text-align:center;">
          <div class="text-xs muted">${escapeHtml(activeCase.reason)}</div>
          <div class="wheel-stage wheel-stage-clean" style="width:274px;height:274px;">
            <div class="wheel-pointer wheel-pointer-live" id="live-wheel-pointer"></div>
            <div class="wheel-rotator wheel-rotator-live" id="live-wheel-rotator" style="transform:rotate(0deg);">${buildWheelSvg()}</div>
            <div class="wheel-hub">⛳</div>
          </div>
          <div id="live-wheel-status" class="text-sm text-gold" style="font-weight:700;">Das Glücksrad dreht sich…</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="dismiss-court">Im Hintergrund weiterdrehen</button>
          ${wheelFinalizeErrorSpinId === activeCase.spinId ? `<button type="button" class="btn btn-gold" data-action="court-retry-finalize">Urteil erneut versuchen</button>` : ""}
          ${state.isHost ? `<button type="button" class="btn btn-danger" data-action="court-cancel">Spin abbrechen (für alle)</button>` : ""}
        </div>
      </div>
    `;

    const targetRot = Number(activeCase.targetRotation) || 2160;
    const startedAt = Number(activeCase.spinStartedAt) || serverNow();
    const rotEl = $("#live-wheel-rotator", root);
    const ptrEl = $("#live-wheel-pointer", root);
    const statusEl = $("#live-wheel-status", root);
    const step = 360 / WHEEL_SLICES.length;
    let lastPeg = -1;
    const tickFrame = () => {
      const elapsed = serverNow() - startedAt;
      const t = Math.min(1, Math.max(0, elapsed / WHEEL_SPIN_DURATION_MS));
      const angle = wheelEaseSuspense(t) * targetRot;
      if (rotEl) rotEl.style.transform = `rotate(${angle.toFixed(2)}deg)`;

      const peg = Math.floor(angle / step);
      if (peg !== lastPeg && t < 1) {
        if (lastPeg !== -1 && ptrEl) {
          ptrEl.classList.remove("wheel-clapper-hit");
          void ptrEl.offsetWidth;
          ptrEl.classList.add("wheel-clapper-hit");
          if (clapperResetTimer) clearTimeout(clapperResetTimer);
          clapperResetTimer = setTimeout(() => {
            ptrEl.classList.remove("wheel-clapper-hit");
            clapperResetTimer = null;
          }, 95);
        }
        lastPeg = peg;
      }

      if (statusEl) {
        if (t >= 1 && targetSlice) {
          statusEl.textContent = `${targetSlice.emoji} ${targetSlice.label}!`;
          rotEl?.classList.add("is-landed");
        } else if (t > 0.72) {
          statusEl.textContent = "Gleich bleibt es stehen… 👀";
        } else {
          statusEl.textContent = "Das Glücksrad dreht sich…";
        }
      }

      if (t < 1 && state.renderedCourtKey === key) {
        activeSpinRafId = requestAnimationFrame(tickFrame);
      } else {
        activeSpinRafId = null;
      }
    };

    activeSpinRafId = requestAnimationFrame(tickFrame);
    return;
  }

  if (activeCase.status === "resolved") {
    const isDanger = (activeCase.penaltyPointsAdded || 0) > 0 || activeCase.yellowTriggered;
    const isGood = activeCase.sliceId === "freispruch" || activeCase.sliceId === "d_free";
    root.innerHTML = `
      <div class="modal-backdrop" data-action="dismiss-court"></div>
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Urteil">
        <div class="modal-header">
          <h3 class="modal-title">Urteil: ${escapeHtml(accName)}</h3>
          <button type="button" class="icon-btn" data-action="dismiss-court" aria-label="Nur bei mir ausblenden">✕</button>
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
          <button type="button" class="btn btn-secondary" data-action="dismiss-court">Ausblenden</button>
          ${state.isHost ? `<button type="button" class="btn btn-primary" data-action="court-close-resolved">Schließen (für alle)</button>` : ""}
        </div>
      </div>
    `;
  }
}

/* =========================================================
   STANDARD-MODALS
   ========================================================= */
function classifyFeedEntry(ev, text) {
  const categories = ["system", "scores", "court", "rules"];
  if (categories.includes(ev?.category)) return ev.category;
  const value = String(text || "").toLowerCase();

  if (
    value.startsWith("einstellung ") ||
    value.startsWith("admin-schalter ") ||
    value.includes("karten-pin für loch") ||
    value.includes("test-löcher angelegt") ||
    value.includes("hat den raum ") ||
    value.includes("ist dem turnier beigetreten")
  ) {
    return "system";
  }
  if (
    value.includes("verstoß") ||
    value.includes("urteil") ||
    value.includes("gelbe karte") ||
    value.includes("handicap") ||
    value.includes("freispruch") ||
    value.includes("fix-strafe") ||
    value.startsWith("undo:") ||
    value.startsWith("redo:") ||
    value.includes("hat undo ") ||
    value.includes("hat redo ") ||
    value.includes("petz")
  ) {
    return "court";
  }
  if (
    value.includes("regel") ||
    value.includes("daumen-master") ||
    value.includes("trink-buddies") ||
    value.includes("weitergegeben") ||
    value.includes("übergeben")
  ) {
    return "rules";
  }

  const typeCategories = {
    court: "court",
    rule: "rules",
    hole: "rules",
    score: "scores",
    eval: "scores",
    checkin: "scores"
  };
  return typeCategories[ev?.type] || (ev?.type === "admin" ? "system" : "scores");
}

function formatFeedDisplay(ev) {
  let raw = String(ev?.text || "").trim();
  let viaHost = Boolean(ev?.byHost);
  const proxyMatch = raw.match(/^Host hat für\s+(.+?)\s+gehandelt:\s*(.+)$/i);
  if (proxyMatch) {
    viaHost = true;
    raw = proxyMatch[2].trim();
  }

  raw = raw.replace(
    /^(.+?)\s+hat an\s+(Loch\s+\d+(?:\s*\([^)]+\))?)\s+eingecheckt\.?$/i,
    "$1 · Check-in $2"
  );

  const settingMap = {
    caddySwapEnabled: "Caddy-Tausch",
    cardsEnabled: "Kartendeck",
    deckEnabled: "Kartendeck",
    timeBombEnabled: "Zeitbombe",
    timebombEnabled: "Zeitbombe",
    dresscodeEnabled: "Dresscode-Bonus",
    fixPenaltiesEnabled: "Fix-Strafen-Menü",
    fixedPenaltiesEnabled: "Fix-Strafen-Menü"
  };
  raw = raw.replace(/^Einstellung\s+([a-zA-Z0-9_]+):/i, (_, key) =>
    `Admin-Schalter ${settingMap[key] || key}:`
  );

  return {
    text: raw,
    viaHost,
    category: classifyFeedEntry(ev, raw),
    ts: ev?.ts || 0
  };
}

function getSortedFeedEntries(filter = "game") {
  return Object.values(state.room?.liveFeed || {})
    .map((entry) => formatFeedDisplay(entry))
    .filter((entry) => {
      if (filter === "all") return true;
      if (filter === "game") return entry.category !== "system";
      return entry.category === filter;
    })
    .sort((a, b) => a.ts - b.ts);
}

function buildFeedListHtml(entries) {
  if (!entries.length) return `<div class="empty-state">Keine passenden Spiel-Ereignisse.</div>`;
  return entries.map((entry, idx) => `
    <div class="feed-item ${idx === entries.length - 1 ? "is-latest" : ""}">
      <span>${entry.viaHost ? `<span class="host-tag">Host</span>` : ""}${escapeHtml(entry.text)}</span>
      <span class="feed-time">${formatTime(entry.ts)}</span>
    </div>
  `).join("");
}

function buildFeedFilterBarHtml() {
  const filters = [
    ["game", "Spiel"],
    ["scores", "Scores"],
    ["court", "Urteile"],
    ["rules", "Regeln"],
    ["all", "Alles (inkl. Host)"]
  ];
  return `
    <div class="feed-filter-bar">
      ${filters.map(([key, label]) => `
        <button type="button" class="feed-filter-chip ${liveFeedFilter === key ? "is-active" : ""}"
                data-action="set-feed-filter" data-filter="${key}">${label}</button>
      `).join("")}
    </div>
  `;
}

function openLiveFeedModal() {
  const entries = getSortedFeedEntries(liveFeedFilter);
  openModal({
    title: "Live-Feed",
    bodyHtml: `
      <div id="live-feed-filter-wrap">${buildFeedFilterBarHtml()}</div>
      <div id="live-feed-modal-count" class="text-xs dim" style="margin-bottom:6px;">
        ${entries.length} Ereignis${entries.length === 1 ? "" : "se"} · Neueste unten
      </div>
      <div id="live-feed-modal-list" class="feed-list">${buildFeedListHtml(entries)}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });

  requestAnimationFrame(() => {
    const listEl = $("#live-feed-modal-list");
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  });
}

function refreshLiveFeedModalIfOpen(forceScrollBottom = false) {
  const listEl = $("#live-feed-modal-list");
  if (!listEl) return;
  const activeElement = document.activeElement;
  const focusedFilter = activeElement instanceof Element &&
    activeElement.matches("[data-action='set-feed-filter']")
    ? activeElement.dataset.filter
    : null;
  const wasNearBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 64;
  const entries = getSortedFeedEntries(liveFeedFilter);

  listEl.innerHTML = buildFeedListHtml(entries);
  const countEl = $("#live-feed-modal-count");
  if (countEl) countEl.textContent = `${entries.length} Ereignis${entries.length === 1 ? "" : "se"} · Neueste unten`;
  const filterWrap = $("#live-feed-filter-wrap");
  if (filterWrap) filterWrap.innerHTML = buildFeedFilterBarHtml();

  if (forceScrollBottom || wasNearBottom) listEl.scrollTop = listEl.scrollHeight;
  if (focusedFilter) $(`[data-action='set-feed-filter'][data-filter='${focusedFilter}']`)?.focus();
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
  const me = state.room?.players?.[state.playerId];
  const backupTokenParam = me?.backupToken ? `&token=${encodeURIComponent(me.backupToken)}` : "";
  const backupUrl = `${base}?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}${backupTokenParam}`;
  const waText = encodeURIComponent(`Komm ins Pub-Golf-Turnier!\nRaum-Code: ${state.roomCode}\nLink: ${inviteUrl}`);
  const waUrl = `https://wa.me/?text=${waText}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=190x190&margin=8&data=${encodeURIComponent(inviteUrl)}`;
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

      ${state.isPinHost ? `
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
  const hasGegenwind = Boolean((p.activeThisHole?.curses || []).includes("gegenwind"));
  const score = skipped
    ? calcSkipScore(h.deckel)
    : calcHoleDrinkScore({
        actualSips,
        preloadApplied: preload,
        par: h.par,
        deckel: h.deckel,
        drinkCategory: h.drinkCategory,
        hasGegenwind
      });

  const headline = skipped
    ? "Wirklich aufgeben (Skip)?"
    : `Sicher? ${actualSips} Schluck${actualSips === 1 ? "" : "e"} eintragen?`;
  const sub = skipped
    ? `Dein Loch-Score wird fix auf <strong>+${escapeHtml(String(score))}</strong> gesetzt und danach gesperrt.`
    : `${preload > 0 ? `Inkl. +${escapeHtml(String(preload))} Handicap-Vorbelastung ergibt das ` : "Das ergibt "}<strong>${escapeHtml(formatScore(score))}</strong> auf deiner Scorecard. Nach dem Bestätigen ist das Loch für dich gesperrt.`;

  openModal({
    title: `Loch ${h.order}: ${h.name}`,
    bodyHtml: `
      <div class="kpi-box" style="padding:18px;">
        <div class="kpi-value ${score < 0 ? "text-good" : score > 0 ? "text-bad" : ""}">${escapeHtml(formatScore(score))}</div>
        <div class="kpi-label mt-1">${escapeHtml(headline)}</div>
      </div>
      <p class="text-sm muted">${sub}</p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn ${skipped ? "btn-danger" : "btn-gold"}" data-action="confirm-lock-score" data-hole-id="${escapeHtml(String(holeId))}" data-sips="${escapeHtml(String(actualSips))}" data-skipped="${skipped ? "1" : "0"}">Bestätigen</button>
    `
  });
}

function openHoleEditorModal(existingHole = null, { isExtra = false, lat = null, lng = null } = {}) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Löcher bearbeiten.", "error");
    return;
  }
  const isEdit = Boolean(existingHole);
  const hasLockedScores = Boolean(
    existingHole && Object.values(existingHole.scores || {}).some((score) => score?.locked === true)
  );
  const existingDrinkCategory = existingHole?.drinkCategory || "normal";
  const currentCategory = existingHole?.category ||
    DRINK_CATEGORIES[existingDrinkCategory]?.label ||
    "Normal";
  const categories = DRINK_ORDER.map((key) => DRINK_CATEGORIES[key].label);
  if (!categories.includes(currentCategory)) categories.push(currentCategory);
  const currentDefaults = HOLE_CATEGORY_DEFAULTS[currentCategory] || {
    par: existingHole?.par ?? getDrinkMeta(existingDrinkCategory).par,
    cap: existingHole?.cap ?? existingHole?.deckel ?? getDrinkMeta(existingDrinkCategory).deckel
  };
  const pinHint = typeof lat === "number" && typeof lng === "number"
    ? `<span class="badge badge-blue">📍 Karten-Pin gesetzt (${lat.toFixed(4)}, ${lng.toFixed(4)})</span>`
    : "";
  const categoryOptions = categories.map((category) => `
    <option value="${escapeHtml(category)}" ${category === currentCategory ? "selected" : ""}>${escapeHtml(category)}</option>
  `).join("");
  const drinkPresets = DRINK_PRESETS.map((drink) =>
    `<option value="${escapeHtml(drink)}"></option>`
  ).join("");

  openModal({
    title: isEdit ? `Loch ${existingHole.number ?? existingHole.order} bearbeiten` : isExtra ? "Extra-Loch anhängen" : "Neues Loch anlegen",
    bodyHtml: `
      ${pinHint}
      <label class="field-label" for="hole-name">Bar / Ort</label>
      <input id="hole-name" type="text" class="input" maxlength="36" value="${escapeHtml(existingHole?.name || "")}" placeholder="z. B. Clubhaus Bar" />

      <label class="field-label" for="hole-category" style="margin-top:10px;">Kategorie</label>
      <select id="hole-category" class="input" ${hasLockedScores ? "disabled" : ""}>${categoryOptions}</select>

      <label class="field-label" for="hole-drink" style="margin-top:10px;">Getränk (für dieses Loch)</label>
      <input id="hole-drink" type="text" class="input" list="drink-presets-list"
             value="${escapeHtml(existingHole?.drink || "")}" placeholder="z. B. Helles 0,5l oder Aperol Spritz" />
      <datalist id="drink-presets-list">${drinkPresets}</datalist>

      <label class="field-label" for="hole-drink-alt" style="margin-top:10px;">Alkoholfreie Alternative (optional)</label>
      <input id="hole-drink-alt" type="text" class="input"
             value="${escapeHtml(existingHole?.drinkAlt || "")}" placeholder="z. B. Alkoholfreies Radler / Tonic" />

      <div class="grid-2" style="margin-top:10px;">
        <div>
          <label class="field-label" for="hole-par">Par (Schlucke)</label>
          <input id="hole-par" type="number" min="1" max="15" class="input" value="${escapeHtml(String(existingHole?.par ?? currentDefaults.par))}" ${hasLockedScores ? "disabled" : ""} />
        </div>
        <div>
          <label class="field-label" for="hole-cap">Deckel (+)</label>
          <input id="hole-cap" type="number" min="1" max="15" class="input" value="${escapeHtml(String(existingHole?.cap ?? existingHole?.deckel ?? currentDefaults.cap))}" ${hasLockedScores ? "disabled" : ""} />
        </div>
      </div>
      ${hasLockedScores ? `<div class="field-hint">Par, Deckel und Kategorie sind gesperrt, weil bereits ein Score auf diesem Loch gesperrt ist.</div>` : ""}
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="hole-save-btn" class="btn btn-gold">${isEdit ? "Änderungen speichern" : "Loch anlegen"}</button>
    `
  });

  const categoryEl = $("#hole-category");
  const parEl = $("#hole-par");
  const capEl = $("#hole-cap");
  categoryEl?.addEventListener("change", () => {
    const defaults = HOLE_CATEGORY_DEFAULTS[categoryEl.value];
    if (defaults && parEl && capEl) {
      parEl.value = defaults.par;
      capEl.value = defaults.cap;
    }
  });

  $("#hole-save-btn")?.addEventListener("click", async () => {
    if (!state.isHost) {
      showToast("Admin-Rechte fehlen.", "error");
      return;
    }
    const name = $("#hole-name")?.value?.trim() || "";
    if (!name) return showToast("Bitte Namen eingeben.", "error");
    const category = categoryEl?.value || "Normal";
    const drinkCategory = Object.keys(DRINK_CATEGORIES).find((key) => DRINK_CATEGORIES[key].label === category) ||
      existingDrinkCategory;
    const drink = $("#hole-drink")?.value?.trim() || "";
    const drinkAlt = $("#hole-drink-alt")?.value?.trim() || "";
    const par = Math.min(15, Math.max(1, Number(parEl?.value) || 3));
    const cap = Math.min(15, Math.max(1, Number(capEl?.value) || 3));
    const ok = await confirmAction({
      title: isEdit ? "Loch-Änderungen speichern?" : "Loch anlegen?",
      message: `${name}${drink ? ` · ${drink}` : ""} (${category}, Par ${par}, Deckel +${cap})`,
      confirmText: isEdit ? "Speichern" : "Anlegen",
      cancelText: "Abbrechen"
    });
    if (!ok) return;
    if (!state.isHost) {
      showToast("Admin-Rechte fehlen.", "error");
      return;
    }

    if (isEdit) {
      await fb.update(roomRef(`holes/${existingHole.id}`), {
        name,
        category,
        drink,
        drinkAlt,
        drinkCategory,
        par,
        deckel: cap,
        cap
      });
      closeModal();
      await addFeed("hole", `Loch ${existingHole.order} angepasst: ${name}${drink ? ` (${drink})` : ""}`, true);
      showToast("Loch aktualisiert", "success");
      return;
    }

    await addHole({
      name,
      category,
      drink,
      drinkAlt,
      drinkCategory,
      par,
      deckel: cap,
      isExtra,
      lat,
      lng
    });
    closeModal();
    state.pinMode = null;
    setLeafletPinningClass(false);
  });
}

function openAddHoleModal(isExtra = false, lat = null, lng = null) {
  return openHoleEditorModal(null, { isExtra, lat, lng });
}

function openTabuEditModal(uid, currentWords = []) {
  openModal({
    title: "Tabu-Wörter anpassen",
    bodyHtml: `
      <div class="field">
        <label for="tabu-input">3–4 Wörter (mit Komma trennen)</label>
        <input id="tabu-input" class="input" type="text" value="${escapeHtml(currentWords.join(", "))}" placeholder="z. B. Bier, Trinken, Glas, Prost" />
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
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores korrigieren.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  const p = state.room?.players?.[targetPid];
  if (!h || !p) return;
  const sc = h.scores?.[targetPid] || {};
  const currentMode = sc.deliberateSpill
    ? "deliberate"
    : sc.fullSpill
      ? "fullspill"
      : sc.kulanzSkip
        ? "kulanz"
        : sc.skipped
          ? "skip"
          : "normal";
  const skipPts = calcSkipScore(h.deckel);

  openModal({
    title: "Admin: Score ändern",
    bodyHtml: `
      <div class="text-sm muted"><strong>${escapeHtml(p.name)}</strong> · Loch ${escapeHtml(String(h.order))}: ${escapeHtml(h.name)} (Par ${escapeHtml(String(h.par))}, Deckel +${escapeHtml(String(h.deckel))})</div>
      <div class="field">
        <label for="edit-score-mode">Art des Eintrags</label>
        <select id="edit-score-mode" class="select">
          <option value="normal" ${currentMode === "normal" ? "selected" : ""}>Normale Schlücke</option>
          <option value="skip" ${currentMode === "skip" ? "selected" : ""}>Skip / Aufgeben (+${escapeHtml(String(skipPts))})</option>
          <option value="kulanz" ${currentMode === "kulanz" ? "selected" : ""}>Kulanz-Skip (+${escapeHtml(String(h.deckel))})</option>
          <option value="fullspill" ${currentMode === "fullspill" ? "selected" : ""}>Volles Glas verschüttet (+${escapeHtml(String(skipPts))})</option>
          <option value="deliberate" ${currentMode === "deliberate" ? "selected" : ""}>Absichtlich umgeworfen (+${escapeHtml(String(skipPts))})</option>
        </select>
        <small class="field-hint">Volles Glas verschüttet &amp; absichtlich geben Deckel + 3 (+${escapeHtml(String(skipPts))}). Kulanz-Skip gilt separat bei mündlicher Kulanz (+${escapeHtml(String(h.deckel))}).</small>
      </div>
      <div class="field" id="edit-sips-wrap">
        <label for="edit-score-sips">Tatsächliche Schlücke (ohne Handicap)</label>
        <input id="edit-score-sips" class="input tabular" type="number" min="1" max="30" value="${escapeHtml(String(sc.actualSips || h.par))}" />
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
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const mode = modeSel.value;
        const saved = await adminUpdatePlayerScore(holeId, targetPid, {
          actualSips: Number($("#edit-score-sips", root).value),
          skipped: mode === "skip",
          kulanzSkip: mode === "kulanz",
          fullSpill: mode === "fullspill",
          deliberateSpill: mode === "deliberate"
        });
        if (saved) closeModal();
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
  $("#btn-fix-penalty")?.classList.toggle("hidden", !(state.isHost && settings.fixPenaltiesEnabled));
  $("#nav-rules-badge").classList.toggle("hidden", getActiveFifoList().length === 0);
  renderRejoinAdminBanner();

  const switchBanner = $("#host-switch-banner");
  if (isSwitched()) {
    switchBanner.classList.remove("hidden");
    $("#host-switch-label").textContent = `Aktiv als: ${getEffectivePlayer()?.name || "?"}`;
  } else {
    switchBanner.classList.add("hidden");
  }

  $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === state.tab));
  $$(".tab-view").forEach((view) => view.classList.toggle("active", view.dataset.tab === state.tab));

  if (state.tab === "route") renderRouteTab();
  else if (state.tab === "scorecard") renderScorecardTab();
  else if (state.tab === "cards") renderCardsTab();
  else if (state.tab === "rules") renderRulesTab();
  refreshLiveFeedModalIfOpen();
}

function renderPlayerBadges(p) {
  const badges = [];
  if (p.paused) badges.push(`<span class="badge">Pausiert</span>`);
  if (p.isNonAlcoholic) badges.push(`<span class="badge badge-blue">Alkoholfrei</span>`);
  if (p.dresscodeApplied) badges.push(`<span class="badge badge-green">Dresscode −1</span>`);
  if ((p.crowns || 0) > 0) badges.push(`<span class="badge badge-gold">👑 ${escapeHtml(String(p.crowns))}</span>`);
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
  if (mapSearchComposing && document.activeElement?.id !== "map-search-input") {
    mapSearchComposing = false;
  }
  if (mapSearchComposing && document.activeElement?.id === "map-search-input") return;
  const activeElement = document.activeElement;
  const wasSearching = activeElement?.id === "map-search-input";
  const selStart = wasSearching ? activeElement.selectionStart : null;
  const selEnd = wasSearching ? activeElement.selectionEnd : null;
  const holes = getSortedHoles(state.room);
  const settings = getSettings();
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const myScoreBreakdown = computePlayerScoreBreakdown(state.room, pid);
  const activePlayers = getActivePlayerEntries();
  const ruleChooserId = getLatestRuleChooserId();
  const canPickRule = state.isHost || pid === ruleChooserId;
  const activeFifo = getActiveFifoList();
  const routeLocked = Boolean(state.room.meta.routeLocked);

  // Hybrid-Karten-Card (Golfplatz-SVG / Leaflet-Straßenkarte)
  const pinHintBar = state.pinMode
    ? `<div class="pin-hint-bar">
         <span>${state.pinMode.mode === "new" ? "Tippe auf die Karte für ein neues Loch." : `Tippe auf die Karte für Loch ${escapeHtml(String(state.room.holes?.[state.pinMode.holeId]?.order || "?"))}.`}</span>
         <button type="button" class="btn btn-sm btn-secondary" data-action="cancel-pin-mode">Abbrechen</button>
       </div>`
    : "";

  const searchResultsHtml = state.mapSearchResults.length
    ? `<div class="map-search-results">
         ${state.mapSearchResults.map((res, idx) => `
           <button type="button" class="map-search-result" data-action="map-pick-search" data-idx="${idx}">
             📍 ${escapeHtml(res.label)}
           </button>
         `).join("")}
       </div>`
    : "";

  const streetControls = state.mapMode === "street"
    ? `<div class="row-wrap">
         <button type="button" class="btn btn-secondary btn-sm" data-action="map-locate" ${state.isLocatingMap ? "disabled" : ""}>${state.isLocatingMap ? "Suche Standort…" : "📍 Standort"}</button>
         <button type="button" class="btn btn-secondary btn-sm" data-action="map-fit">Route zeigen</button>
         ${state.isHost && !routeLocked ? `<button type="button" class="btn btn-gold btn-sm" data-action="start-pin-new">+ Pin setzen</button>` : ""}
       </div>
       <form id="map-search-form" class="map-search-row">
         <input id="map-search-input" class="input" type="text" placeholder="Ort / Stadt / Bar suchen…" value="${escapeHtml(state.mapSearchQuery)}" />
         <button type="submit" class="btn btn-secondary btn-sm">Suchen</button>
       </form>
       ${searchResultsHtml}`
    : "";

  const statusStrip = holes.length > 0 ? buildPlayerMapStatusStrip(state.room, holes, pid) : "";

  const mapContent = state.mapMode === "course"
    ? `${buildCourseSvg(holes, state.expandedHoleId, pid, state.room)}${statusStrip}`
    : (isLeafletAvailable()
        ? `<div id="leaflet-slot"></div>${pinHintBar}${streetControls}${statusStrip}`
        : `<div class="empty-state">Straßenkarte (Leaflet) konnte nicht geladen werden — Internet prüfen oder „Golfplatz“-Ansicht nutzen.</div>`);

  const hybridMapCard = `
    <div class="card map-shell">
      <div class="row-between">
        <span class="section-label">Hybrid-Route (${holes.length} Löcher)</span>
        <div class="segmented cols-2 map-mode-toggle">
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
    const myScoreItem = myScoreBreakdown.holeItems.find((item) => item.holeId === h.id);
    const isCheckedIn = Boolean(h.checkIns?.[pid]);
    const checkedIds = Object.keys(h.checkIns || {}).filter((id) => state.room.players?.[id] && !state.room.players[id].removed);
    const lockedCount = activePlayers.filter((p) => h.scores?.[p.id]?.locked).length;
    const maxSips = calcMaxCountedSips(h.par, h.deckel);
    const preload = getHolePreload(me);
    const hasPin = Number.isFinite(h.lat) && Number.isFinite(h.lng);

    const draft = getDraftSips(h.id, pid);
    const displaySips = draft !== null ? draft : (myScore?.locked ? myScore.actualSips : 0);
    const hasGegenwind = Boolean((me?.activeThisHole?.curses || []).includes("gegenwind"));
    const previewScore = displaySips > 0
      ? calcHoleDrinkScore({ actualSips: displaySips, preloadApplied: preload, par: h.par, deckel: h.deckel, drinkCategory: h.drinkCategory, hasGegenwind })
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
                 <button type="button" class="btn btn-gold btn-sm flex-1" data-action="draw-fifo-rule" data-hole-id="${escapeHtml(String(h.id))}">🎲 Regel ziehen</button>
                 <button type="button" class="btn btn-secondary btn-sm" data-action="skip-fifo-step" data-hole-id="${escapeHtml(String(h.id))}">Überspringen</button>
               </div>` : ""}
           </div>`
        : "";

      const preloadWarn = !myScore?.locked && preload > 0
        ? `<div class="pin-hint-bar" style="background:var(--danger-soft);border-color:rgba(224,90,90,0.45);color:#f7a4a4;">
             <span>⛳ Vorbelastung an diesem Loch aktiv: <strong>+${escapeHtml(String(preload))}</strong> (wird automatisch addiert)</span>
           </div>`
        : "";

      if (myScore?.locked) {
        const displayedScore = myScoreItem?.points ?? myScore.effectiveScore;
        const displayedPreload = myScoreItem?.preloadApplied ?? myScore.preloadApplied;
        const resLabel = myScore.skipped
          ? "Skip / Aufgegeben"
          : myScore.kulanzSkip
            ? "Kulanz-Skip"
            : myScore.fullSpill
              ? "Volles Glas verschüttet"
              : myScore.deliberateSpill
                ? "Absichtlich umgeworfen"
                : `${myScore.actualSips} Schluck${myScore.actualSips === 1 ? "" : "e"}`;
        actionArea = `
          ${stepBar}
          <div class="kpi-box" style="border-color:rgba(52,168,116,0.4);">
            <div class="text-xs text-good" style="font-weight:700;">EINGETRAGEN &amp; GESPERRT ${myScore.crown ? "· 👑 LOCH-KRONE" : ""}</div>
            <div class="kpi-value mt-1">${escapeHtml(formatScore(displayedScore))}</div>
            <div class="kpi-label">${escapeHtml(resLabel)}${displayedPreload ? ` (inkl. +${escapeHtml(String(displayedPreload))} Handicap)` : ""}</div>
          </div>
          ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(pid))}">Admin: Score korrigieren</button>` : ""}
        `;
      } else {
        actionArea = `
          ${stepBar}
          ${preloadWarn}
          <button type="button" class="btn ${isCheckedIn ? "btn-secondary" : "btn-primary"} btn-block" data-action="check-in" data-hole-id="${escapeHtml(String(h.id))}">
            ${isCheckedIn ? "✓ Eingecheckt" : "Hier einchecken"}
          </button>
          ${ruleStepBox}
          <div class="stepper">
            <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="-1" ${displaySips <= 0 ? "disabled" : ""} aria-label="Minus">−</button>
            <div class="stepper-display">
              <div class="stepper-sips">${escapeHtml(String(displaySips))}</div>
              <div class="stepper-score">
                ${previewScore !== null
                  ? `Score: <strong>${escapeHtml(formatScore(previewScore))}</strong>${displaySips >= maxSips ? " (Deckel)" : ""}`
                  : `Schlücke wählen (Par ${escapeHtml(String(h.par))})`}
              </div>
            </div>
            <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="1" ${displaySips >= maxSips + 2 ? "disabled" : ""} aria-label="Plus">+</button>
          </div>
          <div class="grid-2">
            <button type="button" class="btn btn-danger" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="1">Skip (+${escapeHtml(String(calcSkipScore(h.deckel)))})</button>
            <button type="button" class="btn btn-gold" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="0" ${displaySips < 1 ? "disabled" : ""}>Eintragen</button>
          </div>
          ${settings.cardsEnabled ? `<div class="text-xs dim">* Karten-Phase wird in Etappe 3 ergänzt.</div>` : ""}
        `;
      }

      const hostControls = state.isHost
        ? `<div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
             <div class="text-xs dim" style="width:100%;">Admin: Scores setzen / korrigieren</div>
             ${Object.entries(state.room?.players || {}).filter(([, player]) => player && !player.removed).map(([playerId, player]) => {
               if (playerId === pid) return "";
               const score = h.scores?.[playerId];
               return `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(playerId))}">${escapeHtml(player.name || "Spieler")}: ${score?.locked ? "Score ändern" : "Score setzen"}</button>`;
             }).join("")}
             <button type="button" class="btn btn-secondary btn-sm" data-action="open-hole-editor" data-hole-id="${escapeHtml(h.id)}">Loch bearbeiten</button>
             ${!routeLocked ? `             <button type="button" class="btn btn-secondary btn-sm" data-action="start-pin-move" data-hole-id="${escapeHtml(String(h.id))}">📍 Pin ${hasPin ? "verschieben" : "setzen"}</button>` : ""}
             ${!h.evaluated && lockedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="force-eval-hole" data-hole-id="${escapeHtml(String(h.id))}">Manuell auswerten (${lockedCount}/${activePlayers.length})</button>` : ""}
             ${!h.evaluated && !routeLocked ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-hole" data-hole-id="${escapeHtml(String(h.id))}">Löschen</button>` : ""}
           </div>`
        : "";

      actionArea += hostControls;
    }

    return `
      <div class="hole-card ${isExpanded ? "is-current is-active" : ""} ${myScore?.locked ? "is-done" : ""}" id="hole-card-${escapeHtml(String(h.id))}">
        <div class="hole-top" data-action="toggle-hole" data-hole-id="${escapeHtml(String(h.id))}" style="cursor:pointer;">
          <div>
            <div class="hole-num">Loch ${escapeHtml(String(h.order))}${h.isExtra ? " · Extra" : ""}${h.evaluated ? " · Abgeschlossen" : ""}${hasPin ? " · 📍" : ""}</div>
            <div class="hole-name">${escapeHtml(h.name)}</div>
            <div class="hole-meta">${escapeHtml(h.category || getDrinkMeta(h.drinkCategory).label)} · Par ${escapeHtml(String(h.par))} · Deckel +${escapeHtml(String(h.deckel))} · ${lockedCount}/${activePlayers.length} fertig${h.drink ? ` · ${escapeHtml(h.drink)}` : ""}${h.drinkAlt ? ` · Alkoholfrei: ${escapeHtml(h.drinkAlt)}` : ""}</div>
          </div>
          <div class="row">
            <button type="button" class="icon-btn hole-drink-info" data-action="drink-info" data-cat="${escapeHtml(h.drinkCategory)}" title="Punktetabelle" aria-label="Punktetabelle">ⓘ</button>
            ${myScore?.locked ? `<span class="badge badge-green tabular">${escapeHtml(formatScore(myScoreItem?.points ?? myScore.effectiveScore))}</span>` : ""}
            <span class="dim text-sm">${isExpanded ? "▲" : "▼"}</span>
          </div>
        </div>
        ${isExpanded ? `<div class="stack mt-1">${avatarsHtml}${actionArea}</div>` : ""}
      </div>
    `;
  }).join("");

  const relevantFeed = getSortedFeedEntries("game");
  const latestThree = relevantFeed.slice(-3);
  const miniFeedCard = `
    <button type="button" class="card mini-feed-card" data-action="open-live-feed" aria-label="Vollständigen Live-Feed öffnen">
      <div class="row-between">
        <span class="section-label" style="padding:0;">Live-Feed (${relevantFeed.length})</span>
        <span class="text-xs dim">Verlauf öffnen →</span>
      </div>
      <div class="mini-feed-list">
        ${latestThree.length > 0
          ? latestThree.map((ev, idx) => `
              <div class="mini-feed-item ${idx === latestThree.length - 1 ? "is-latest" : ""}">
                <span class="mini-feed-text">${ev.viaHost ? `<span class="host-tag">Host</span>` : ""}${escapeHtml(ev.text)}</span>
                <span class="feed-time">${formatTime(ev.ts)}</span>
              </div>
            `).join("")
          : `<div class="text-xs dim">Noch keine Spiel-Aktionen.</div>`}
      </div>
    </button>
  `;

  root.innerHTML = `
    ${miniFeedCard}
    ${(holes.length > 0 || state.isHost) ? hybridMapCard : ""}
    ${holeEmpty}
    ${adminBar}
    ${miniRulesBar}
    <div class="stack">${holeCards}</div>
  `;
  updateMiniFeedStickyOffset();

  if (wasSearching) {
    const input = $("#map-search-input", root);
    if (input) {
      input.focus();
      if (typeof selStart === "number" && typeof selEnd === "number") input.setSelectionRange(selStart, selEnd);
    }
  }
  const searchInput = $("#map-search-input", root);
  searchInput?.addEventListener("input", (event) => {
    state.mapSearchQuery = event.target.value;
  });
  searchInput?.addEventListener("compositionstart", () => {
    mapSearchComposing = true;
  });
  searchInput?.addEventListener("compositionend", (event) => {
    state.mapSearchQuery = event.target.value;
    mapSearchComposing = false;
    renderRouteTab();
  });

  // Leaflet flackerfrei im Slot verankern (nur wenn Straßenkarte aktiv)
  if ((holes.length > 0 || state.isHost) && state.mapMode === "street") {
    const slot = $("#leaflet-slot", root);
    if (slot) {
      ensureLeafletMap(slot, {
        holes,
        expandedHoleId: state.expandedHoleId,
        myPid: pid,
        room: state.room,
        onHoleClick: (hid) => {
          state.collapsedHoleIds.delete(hid);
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

    $("#map-search-form", root)?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const q = $("#map-search-input", root)?.value?.trim() || "";
      state.mapSearchQuery = q;
      if (q.length < 2) return showToast("Mind. 2 Zeichen eingeben.");
      try {
        state.mapSearchResults = await searchMapPlaces(q);
        if (!state.mapSearchResults.length) showToast("Kein Ort gefunden.");
        if (state.room) renderRouteTab();
      } catch (error) {
        console.error("Ortssuche gerade nicht erreichbar:", error);
        showToast("Ortssuche gerade nicht erreichbar.", "error");
      }
    });

  }
}

function fmtSigned(value) {
  const number = Number(value) || 0;
  if (number === 0) return "0";
  return number > 0 ? `+${number}` : String(number);
}

function renderScorecardBreakdownTable() {
  const holes = getSortedHoles(state.room);
  const rows = getRoomPlayersArray()
    .map((player) => computePlayerScoreBreakdown(state.room, player.id))
    .sort((a, b) => a.total - b.total);

  if (!rows.length) return `<div class="empty-state">Noch keine Spieler im Raum.</div>`;

  return `
    <div class="scorecard-wrap">
      <table class="scorecard-table">
        <thead>
          <tr>
            <th class="col-player">Spieler</th>
            ${holes.map((hole) => `
              <th class="col-hole" title="${escapeHtml(String(hole.drink || hole.name || ""))}">
                L${escapeHtml(String(hole.number ?? hole.order ?? ""))}
                <div class="text-xs dim">P${escapeHtml(String(hole.par ?? ""))}</div>
              </th>
            `).join("")}
            <th class="scorecard-summary scorecard-summary-holes">Löcher</th>
            <th class="scorecard-summary scorecard-summary-penalties">Strafen</th>
            <th class="scorecard-summary scorecard-summary-bonus">Bonus</th>
            <th class="scorecard-summary scorecard-summary-total">Gesamt</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr class="scorecard-row" data-action="open-score-breakdown" data-player-id="${escapeHtml(String(row.playerId))}">
              <td class="col-player">${escapeHtml(row.playerName)}</td>
              ${holes.map((hole) => {
                const item = row.holeItems.find((score) => score.holeId === hole.id);
                if (!item || item.points == null) {
                  const editAttrs = state.isHost
                    ? `data-action="admin-edit-score" data-hole-id="${escapeHtml(String(hole.id))}" data-player-id="${escapeHtml(String(row.playerId))}"`
                    : "";
                  return `<td class="col-hole dim" ${editAttrs}>–</td>`;
                }
                const cls = item.points < 0 ? "score-under" : item.points > 0 ? "score-over" : "";
                const score = hole.scores?.[row.playerId];
                const hasHcp = Number(item.preloadApplied) > 0 && !score?.skipped && !score?.kulanzSkip && !score?.fullSpill && !score?.deliberateSpill;
                const hcpMark = hasHcp
                  ? `<span class="hole-hcp-mark" title="+${escapeHtml(String(item.preloadApplied))} Handicap im Loch eingerechnet">⛳</span>`
                  : "";
                const editAttrs = state.isHost
                  ? `data-action="admin-edit-score" data-hole-id="${escapeHtml(String(hole.id))}" data-player-id="${escapeHtml(String(row.playerId))}"`
                  : "";
                return `<td class="col-hole ${cls}" ${editAttrs}>${fmtSigned(item.points)}${hcpMark}</td>`;
              }).join("")}
              <td class="scorecard-summary scorecard-summary-holes">${fmtSigned(row.holePoints)}</td>
              <td class="scorecard-summary scorecard-summary-penalties ${row.penaltyPoints > 0 ? "score-over" : "dim"}">${fmtSigned(row.penaltyPoints)}</td>
              <td class="scorecard-summary scorecard-summary-bonus ${row.bonusPoints < 0 ? "score-bonus" : "dim"}">${fmtSigned(row.bonusPoints)}</td>
              <td class="scorecard-summary scorecard-summary-total score-total">${fmtSigned(row.total)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
    <div class="scorecard-scroll-hint text-xs dim">Scorecard horizontal wischen, um alle Löcher und Summen zu sehen.</div>
    <div class="text-xs dim" style="margin-top:8px;">
      ⛳ = Handicap direkt in dieses Loch eingerechnet. Tipp auf einen Namen öffnet die Einzel-Rechnung.${state.isHost ? " Auf einen Loch-Score tippen, um ihn zu korrigieren." : ""}
    </div>
  `;
}

function openScoreBreakdownModal(playerId) {
  const breakdown = computePlayerScoreBreakdown(state.room, playerId);
  const holeRows = breakdown.holeItems.map((item) => `
    <div class="breakdown-row">
      <span>Loch ${escapeHtml(String(item.number))} · ${escapeHtml(item.name)}</span>
      <span class="${item.points < 0 ? "score-under" : item.points > 0 ? "score-over" : "dim"}">${escapeHtml(item.detail)}</span>
    </div>
  `).join("");
  const penaltyRows = breakdown.penaltyItems.length
    ? breakdown.penaltyItems.map((item) => `
        <div class="breakdown-row ${item.undone ? "history-item is-undone" : ""}">
          <span class="history-text">${escapeHtml(item.label)} ${item.undone ? "(Undo)" : ""}</span>
          <span class="${item.undone ? "dim" : "score-over"}">${fmtSigned(item.points)}</span>
        </div>
      `).join("")
    : `<div class="text-xs dim">Keine Urteils- oder Fix-Strafen.</div>`;
  const handicapRows = breakdown.handicapItems.length
    ? breakdown.handicapItems.map((item) => {
        const status = item.undone
          ? "Undo"
          : item.status === "in-hole-score"
            ? "im Lochscore ⛳"
            : item.status === "discarded"
              ? "verfallen"
              : "vorgemerkt";
        return `
          <div class="breakdown-row ${item.undone ? "history-item is-undone" : ""}">
            <span class="history-text">${escapeHtml(item.label)} (${status})</span>
            <span class="${item.undone ? "dim" : "score-hcp"}">${item.undone ? "0" : `+${item.originalPoints} Schluck`}</span>
          </div>
        `;
      }).join("")
    : `<div class="text-xs dim">Kein Handicap aktiv.</div>`;
  const bonusRows = breakdown.bonusItems.length
    ? breakdown.bonusItems.map((item) => `
        <div class="breakdown-row">
          <span>${escapeHtml(item.label)}</span>
          <span class="score-bonus">${fmtSigned(item.points)}</span>
        </div>
      `).join("")
    : `<div class="text-xs dim">Keine Boni aktiv.</div>`;

  openModal({
    title: `Punkte: ${breakdown.playerName}`,
    bodyHtml: `
      <div class="breakdown-section">
        <div class="section-label" style="padding:0 0 4px;">Löcher inkl. ⛳ (${fmtSigned(breakdown.holePoints)})</div>
        ${holeRows}
      </div>
      <div class="breakdown-section">
        <div class="section-label" style="padding:0 0 4px;">Strafen (${fmtSigned(breakdown.penaltyPoints)})</div>
        ${penaltyRows}
      </div>
      <div class="breakdown-section">
        <div class="section-label" style="padding:0 0 4px;">Handicap-Verlauf</div>
        ${handicapRows}
      </div>
      <div class="breakdown-section">
        <div class="section-label" style="padding:0 0 4px;">Boni (${fmtSigned(breakdown.bonusPoints)})</div>
        ${bonusRows}
      </div>
      <div class="breakdown-total-bar">
        <span class="text-xs dim">
          ${fmtSigned(breakdown.holePoints)} (Löcher) + ${fmtSigned(breakdown.penaltyPoints)} (Strafen) + ${fmtSigned(breakdown.bonusPoints)} (Bonus)
        </span>
        <strong class="score-total">Gesamt ${fmtSigned(breakdown.total)}</strong>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function renderScorecardTab() {
  const root = $("#view-scorecard");
  const previousScorecardWrap = $(".scorecard-wrap", root);
  const scorecardScrollLeft = previousScorecardWrap?.scrollLeft || 0;
  const standings = computeStandings(state.room);
  const holes = getSortedHoles(state.room);
  const pid = effectivePlayerId();
  const meRow = standings.find((row) => row.id === pid);

  const kpis = meRow
    ? `<div class="kpi-grid">
         <div class="kpi-box"><div class="kpi-value text-gold">${meRow.rank ?? "–"}</div><div class="kpi-label">Dein Platz</div></div>
         <div class="kpi-box"><div class="kpi-value ${meRow.totalScore < 0 ? "text-good" : meRow.totalScore > 0 ? "text-bad" : ""}">${formatScore(meRow.totalScore)}</div><div class="kpi-label">Gesamt</div></div>
         <div class="kpi-box"><div class="kpi-value">${escapeHtml(String(meRow.crowns || 0))}</div><div class="kpi-label">Kronen</div></div>
       </div>`
    : "";
  const leaderboard = standings.map((row) => {
    let tag = "";
    if (isSwitched()) {
      if (row.id === pid) tag = `<span class="text-xs text-gold">(aktiv)</span>`;
      else if (row.id === state.playerId) tag = `<span class="text-xs dim">(Host)</span>`;
    } else if (row.id === state.playerId) {
      tag = `<span class="text-xs dim">(du)</span>`;
    }
    return `
      <div class="lb-row ${row.id === pid ? "is-me" : ""} ${row.rank === 1 ? "rank-1" : ""} ${row.paused ? "is-paused" : ""}">
        <div class="lb-rank">${row.rank ?? "–"}</div>
        <div>
          <div class="lb-name">${escapeHtml(row.name)} ${tag}</div>
          ${renderPlayerBadges(row)}
        </div>
        <div class="lb-score-wrap">
          <div class="lb-score ${row.totalScore < 0 ? "text-good" : row.totalScore > 0 ? "text-bad" : ""}">${formatScore(row.totalScore)}</div>
          <div class="lb-sub">${row.lockedCount}/${holes.length} Löcher</div>
        </div>
      </div>
    `;
  }).join("");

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
      <div class="lb-list">${leaderboard || `<div class="empty-state">Noch keine Spieler im Raum.</div>`}</div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Scorecard</h2>
          <p class="card-subtitle">Löcher, Urteile, Handicap und Boni im Detail</p>
        </div>
      </div>
      ${renderScorecardBreakdownTable()}
    </div>
  `;
  const nextScorecardWrap = $(".scorecard-wrap", root);
  if (nextScorecardWrap) nextScorecardWrap.scrollLeft = scorecardScrollLeft;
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
  const canEditTabu = state.isHost || effectivePlayerId() === getLatestRuleChooserId();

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
            ${canEditTabu ? `<div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-reroll" data-uid="${escapeHtml(String(entry.uid))}">Neu würfeln</button><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-edit" data-uid="${escapeHtml(String(entry.uid))}">Anpassen</button></div>` : ""}
          `;
        } else if (def.special === "thumb") {
          const masterName = state.room.players?.[entry.thumbMasterId]?.name || "?";
          const master = state.room.players?.[entry.thumbMasterId];
          const masterWarn = !master || master.removed || master.paused ? " (inaktiv — bitte weitergeben)" : "";
          extra = `
            <div class="thumb-box">
              <span>👍 Aktueller Master: <strong>${escapeHtml(masterName)}</strong>${escapeHtml(masterWarn)}</span>
              <div class="row-wrap">
                <button type="button" class="btn btn-secondary btn-sm" data-action="thumb-rotate" data-uid="${escapeHtml(String(entry.uid))}">Weitergeben</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="handover-role" data-role-uid="${escapeHtml(String(entry.uid))}" data-holder-id="${escapeHtml(String(entry.thumbMasterId || ""))}" data-role-label="Daumen-Master">Gezielt übergeben</button>
              </div>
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
            ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="buddies-reroll" data-uid="${escapeHtml(String(entry.uid))}">Neu auslosen</button>` : ""}
          `;
        }

        return `
          <div class="rule-card-active">
            <div class="row-between">
              <div class="row" style="flex-wrap:wrap;">
                <span class="badge badge-gold">Slot ${idx + 1}/${maxSlots}</span>
                <span class="rule-cat-pill ${def.isLanguage ? "is-lang" : ""}">${escapeHtml(getFifoCategoryLabel(def.category))}</span>
              </div>
              ${state.isHost ? `<button type="button" class="btn btn-ghost btn-sm text-bad fifo-remove" data-action="fifo-remove" data-uid="${escapeHtml(String(entry.uid))}">Entfernen</button>` : ""}
            </div>
            <div class="card-title">${escapeHtml(def.title)}</div>
            <div class="text-xs muted">${escapeHtml(def.short)} ${escapeHtml(def.detail)}</div>
            ${extra}
          </div>
        `;
      }).join("")
    : `<div class="empty-state" style="padding:14px;">Aktuell keine FIFO-Zusatzregel aktiv.${maxSlots > 0 ? " Zieh oben eine Regel für eure Runde!" : ""}</div>`;

  // 22er-Pool Liste (aufklappbar)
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
               ${state.isHost && !isAct && maxSlots > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="fifo-activate-manual" data-rule-id="${escapeHtml(String(r.id))}">Aktiv</button>` : ""}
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
          <p class="card-subtitle">Älteste Regel rutscht raus · max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× strafbar/Spieler/Loch</p>
        </div>
        ${state.isHost && maxSlots > 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="draw-fifo-rule">🎲 Ziehen</button>` : ""}
      </div>
      <div class="stack-sm">${activeCardsHtml}</div>
      <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="toggle-fifo-pool">
        ${state.showAllFifoPool ? "22er-Regelpool ausblenden ▲" : "Alle 22 Regeln anzeigen ▼"}
      </button>
      ${poolHtml}
    </div>
  `;

  // Gerichts-Historie (mit Admin-Undo/Redo)
  const allCourtHistory = Object.entries(state.room.court?.history || {})
    .map(([id, h]) => ({ id, ...(h || {}) }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const courtHistory = state.showAllCourtHistory ? allCourtHistory : allCourtHistory.slice(0, 30);

  const historyCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Gerichts-Historie</h2>
          <p class="card-subtitle">${state.isHost ? "Mit Admin-Undo/Redo bei Fehlurteilen" : "Zuletzt gefällte Urteile"}</p>
        </div>
      </div>
      <div class="stack-sm">
        ${courtHistory.length > 0
          ? courtHistory.map((h) => {
              const name = state.room.players?.[h.accusedId]?.name || h.playerName || "?";
              const accuserName = h.accuserId ? (state.room.players?.[h.accuserId]?.name || "") : "";
              return `
                <div class="history-row ${h.undone ? "is-undone" : ""}">
                  <div>
                    <strong>${escapeHtml(h.emoji || "⚖️")} ${escapeHtml(name)}: ${escapeHtml(h.label)}</strong>
                    <div class="text-xs dim">${escapeHtml(h.reason)}${accuserName ? ` · gemeldet von ${escapeHtml(accuserName)}` : ""} · ${formatTime(h.ts)}</div>
                  </div>
                  ${state.isHost
                    ? `<button type="button" class="btn ${h.undone ? "btn-secondary" : "btn-danger"} btn-sm" data-action="court-history-toggle" data-history-id="${escapeHtml(String(h.id))}" data-should-undo="${!h.undone}">
                         ${h.undone ? "Redo" : "Undo"}
                       </button>`
                    : h.undone ? `<span class="badge">Rückgängig</span>` : ""}
                </div>
              `;
            }).join("")
          : `<div class="empty-state" style="padding:12px;">Noch keine Gerichts-Urteile.</div>`}
      </div>
      ${allCourtHistory.length > 30
        ? `<button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="toggle-all-history">
             ${state.showAllCourtHistory ? "Weniger anzeigen" : `Alle ${allCourtHistory.length} Einträge anzeigen`}
           </button>`
        : ""}
    </div>
  `;

  const basicRulesHtml = BASIC_RULES.map(
    (r) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">
      <div class="text-sm"><strong>${r.nr}. ${escapeHtml(r.title)}</strong></div>
      <div class="text-xs muted mt-1">${escapeHtml(r.text)}</div>
    </div>`
  ).join("");

  const allFeed = getSortedFeedEntries("all");
  const feedHtml = buildFeedListHtml(allFeed.slice(-40).reverse());

  // Admin-Panel
  let adminHtml = "";
  if (state.isHost) {
    const allPlayers = Object.entries(state.room.players || {})
      .map(([id, p]) => ({ id, ...p }))
      .filter((p) => !p.removed);
    const removedPlayers = Object.entries(state.room.players || {})
      .map(([id, p]) => ({ id, ...p }))
      .filter((p) => p.removed);

    const playerManageRows = allPlayers.map((p) => {
      const canManageStatus = canManagePlayerStatus(p.id);
      const canRemove = canRemovePlayer(p.id);
      return `
      <div class="card" style="padding:11px;background:var(--bg-soft);">
        <div class="row-between">
          <div>
            <strong>${escapeHtml(p.name)}</strong> ${p.id === state.room.meta.hostPlayerId ? `<span class="badge badge-gold">Host</span>` : ""} ${p.isAdmin ? `<span class="badge badge-gold">Admin</span>` : ""}
            <div class="text-xs dim">${p.paused ? "Pausiert" : "Aktiv"}${p.isNonAlcoholic ? " · Alkoholfrei" : ""}${p.yellowCard ? " · 🟡 Gelb" : ""}</div>
          </div>
          ${p.id === state.playerId
            ? `<span class="text-xs dim">Du</span>`
            : (state.isPinHost || p.id !== state.room.meta.hostPlayerId)
              ? `<button type="button" class="btn btn-sm ${state.actingPlayerId === p.id ? "btn-gold" : "btn-secondary"}" data-action="switch-player" data-player-id="${escapeHtml(String(p.id))}">
                   ${state.actingPlayerId === p.id ? "Aktiv" : "Als spielen"}
                 </button>`
              : ""}
        </div>
        <div class="row-wrap mt-2">
          <button type="button" class="btn btn-sm btn-secondary" data-action="open-player-cleanup" data-player-id="${escapeHtml(String(p.id))}">Bereinigen</button>
          ${state.isPinHost && p.id !== state.playerId
            ? `<button type="button" class="btn btn-sm ${p.isAdmin ? "btn-danger" : "btn-gold"}" data-action="toggle-player-admin" data-player-id="${escapeHtml(String(p.id))}" data-grant="${p.isAdmin ? "0" : "1"}">${p.isAdmin ? "Admin nehmen" : "Admin geben"}</button>`
            : ""}
          ${settings.dresscodeEnabled ? `
            <button type="button" class="btn btn-sm ${p.dresscodeBonus ? "btn-primary" : "btn-secondary"}" data-action="toggle-dresscode" data-player-id="${escapeHtml(String(p.id))}">
              Dresscode ${p.dresscodeBonus ? "✓ (−1)" : "−1"}
            </button>` : ""}
          ${canManageStatus ? `
            <button type="button" class="btn btn-sm btn-secondary" data-action="toggle-pause" data-player-id="${escapeHtml(String(p.id))}">
              ${p.paused ? "Reaktivieren" : "Pausieren"}
            </button>
          ` : ""}
          ${canRemove ? `
            <button type="button" class="btn btn-sm btn-danger" data-action="remove-player" data-player-id="${escapeHtml(String(p.id))}">Entfernen</button>
          ` : ""}
        </div>
      </div>
      `;
    }).join("");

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
          <div class="switch-label"><strong>Fix-Strafen-Menü</strong><small>Verschütten / Klo / Zu spät am Loch</small></div>
          <label class="switch"><input type="checkbox" data-setting-toggle="fixPenaltiesEnabled" ${settings.fixPenaltiesEnabled ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>
        ${settings.fixPenaltiesEnabled ? `
          <button type="button" class="btn btn-secondary btn-block mt-2" data-action="open-fixed-penalty">
            Fix-Strafe buchen (kein Glücksrad)
          </button>` : ""}
        <div class="switch-row">
          <div class="switch-label"><strong>Route sperren</strong><small>Sperrt Löschen &amp; Verschieben von Pins</small></div>
          <label class="switch"><input type="checkbox" id="toggle-route-lock" ${state.room.meta.routeLocked ? "checked" : ""} /><span class="switch-slider"></span></label>
        </div>

        <div class="section-label mt-3 mb-2">Spieler verwalten &amp; Switch</div>
        <div class="stack-sm">${playerManageRows}</div>
        ${!state.isPinHost
          ? `<div class="text-xs dim mt-2">Du bist Co-Admin. Admin-Rechte vergeben oder entziehen kann nur der Haupt-Host (PIN).</div>`
          : ""}
        ${removedPlayers.length ? `
          <div class="section-label mt-3 mb-2">Entfernte Spieler (${removedPlayers.length})</div>
          <div class="stack-sm">
            ${removedPlayers.map((p) => `
              <div class="card" style="padding:11px;background:rgba(255,255,255,0.02);border-style:dashed;">
                <div class="row-between">
                  <div>
                    <strong>${escapeHtml(p.name)}</strong> <span class="badge badge-red">Entfernt</span>
                    <div class="text-xs dim">Alle Scores, Kronen &amp; Historie sind noch gespeichert.</div>
                  </div>
                </div>
                <div class="row-wrap mt-2">
                  <button type="button" class="btn btn-sm btn-primary" data-action="restore-player" data-player-id="${escapeHtml(String(p.id))}">Zurückholen</button>
                  <button type="button" class="btn btn-sm btn-secondary" data-action="open-player-cleanup" data-player-id="${escapeHtml(String(p.id))}">Bereinigen</button>
                </div>
              </div>
            `).join("")}
          </div>
        ` : ""}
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
function runMapLocate({ silent = false } = {}) {
  if (state.isLocatingMap) return;
  const generation = getLeafletSessionGeneration();
  markAutoLocateAttempted();
  state.isLocatingMap = true;
  if (!silent && state.tab === "route" && state.room) renderRouteTab();
  locateUserOnMap(
    () => {
      if (generation !== getLeafletSessionGeneration()) return;
      state.isLocatingMap = false;
      state.mapSearchResults = [];
      if (state.tab === "route" && state.room) renderRouteTab();
      if (!silent) showToast("Standort gefunden", "success");
    },
    (err) => {
      if (generation !== getLeafletSessionGeneration()) return;
      state.isLocatingMap = false;
      if (state.tab === "route" && state.room) renderRouteTab();
      if (!silent) showToast(err, "error");
    }
  );
}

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
  $("#form-create").addEventListener("submit", (event) => {
    const btn = event.submitter || $("#form-create button[type='submit']");
    void runSafeAction(btn, () => handleCreateRoom(event), "Raum konnte nicht erstellt werden.");
  });
  $("#form-join").addEventListener("submit", (event) => {
    const btn = event.submitter || $("#form-join button[type='submit']");
    void runSafeAction(btn, () => handleJoinRoom(event), "Beitritt fehlgeschlagen.");
  });
  $("#form-host-pin").addEventListener("submit", (event) => {
    const btn = event.submitter || $("#form-host-pin button[type='submit']");
    void runSafeAction(btn, () => handleHostPinLogin(event), "Anmeldung fehlgeschlagen.");
  });

  $("#btn-room-info").addEventListener("click", openRoomInfoModal);
  $("#btn-drink-info").addEventListener("click", () => openDrinkInfoModal(null));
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
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (action === "set-join-mode") {
      state.joinMode = el.dataset.mode === "existing" ? "existing" : "new";
      renderRejoinJoinUI();
      return;
    }
    if (action === "load-rejoin-players") {
      return loadRejoinCandidates($("#join-code")?.value || "");
    }
    if (action === "pick-rejoin-player") {
      state.selectedRejoinPid = el.dataset.playerId;
      renderRejoinJoinUI();
      return;
    }
    if (action === "request-rejoin") {
      el.disabled = true;
      try {
        await submitRejoinRequest();
      } catch (error) {
        console.error("Gerätewechsel-Anfrage konnte nicht verarbeitet werden:", error);
        showToast("Anfrage konnte nicht gesendet werden.", "error");
      } finally {
        if (!loadPendingRejoin()) renderRejoinJoinUI();
      }
      return;
    }
    if (action === "cancel-rejoin") {
      return cancelPendingRejoin();
    }
    if (action === "rejoin-decide") {
      el.disabled = true;
      try {
        const decided = await decideRejoinRequest(el.dataset.reqId, el.dataset.approve === "1");
        if (!decided) el.disabled = false;
      } catch (error) {
        console.error("Gerätewechsel-Anfrage konnte nicht verarbeitet werden:", error);
        showToast("Anfrage konnte nicht verarbeitet werden.", "error");
        el.disabled = false;
      }
      return;
    }

    if (action === "open-petz") {
      try {
        if (!state.room) {
          showToast("Raum lädt noch — bitte kurz warten.", "error");
          return;
        }
        const activeCase = state.room?.court?.activeCase || null;
        const isOpenCase = Boolean(activeCase && activeCase.caseId && ["pending", "spinning"].includes(activeCase.status));
        const restoreDismissed = Boolean(activeCase?.caseId && state.dismissedCaseId === activeCase.caseId);
        if (!isOpenCase && !restoreDismissed) {
          state.courtOpenManual = false;
          openReportViolationModal(getCourtModalDependencies());
          return;
        }
        state.courtOpenManual = true;
        state.dismissedCaseId = null;
        state.renderedCourtKey = null;
        syncCourtOverlay();
      } catch (err) {
        console.error("Petzen-Button Fehler:", err);
        showToast(`Petzen-Fehler: ${err.message || err}`, "error");
      }
      return;
    }

    // Standard-Modals
    if (action === "modal-backdrop") { if (activeModalCloseable) closeModal(); return; }
    if (action === "close-modal") return closeModal();
    if (action === "open-room-info") return openRoomInfoModal();
    if (action === "open-live-feed") return openLiveFeedModal();
    if (action === "set-feed-filter") {
      const filter = el.dataset.filter;
      liveFeedFilter = ["game", "scores", "court", "rules", "all"].includes(filter) ? filter : "game";
      return refreshLiveFeedModalIfOpen(true);
    }
    if (action === "open-score-breakdown") {
      return openScoreBreakdownModal(el.dataset.playerId);
    }
    if (action === "open-fixed-penalty" && state.isHost && getSettings().fixPenaltiesEnabled) {
      return openFixedPenaltyModal(getCourtModalDependencies());
    }
    if (action === "open-hole-editor" && state.isHost) {
      const holeId = el.dataset.holeId;
      const hole = holeId ? { id: holeId, ...(state.room?.holes?.[holeId] || {}) } : null;
      if (hole) return openHoleEditorModal(hole);
      return;
    }
    if (action === "handover-role") {
      const roleLabel = el.dataset.roleLabel || "Daumen-Master";
      const roleUid = el.dataset.roleUid;
      const holderId = el.dataset.holderId || "";
      const currentHolder = state.room?.players?.[holderId];
      const holderInactive = !currentHolder || currentHolder.removed || currentHolder.paused;
      if (!state.isHost && (!holderId || (effectivePlayerId() !== holderId && !holderInactive))) {
        return showToast("Nur der aktuelle Rollenhalter oder Host darf übergeben.", "error");
      }
      const availablePlayers = Object.fromEntries(
        Object.entries(state.room?.players || {}).filter(([, player]) => player && !player.removed && !player.paused)
      );
      return openPlayerPickerModal({
        title: `${roleLabel} weitergeben`,
        subtitle: "Wer übernimmt die Rolle?",
        excludeIds: holderId ? [holderId] : [],
        confirmText: "Übergeben",
        itemLabel: roleLabel,
        onConfirmed: async (target) => {
          try {
            if (!state.room?.players?.[target.id] ||
                state.room.players[target.id].removed ||
                state.room.players[target.id].paused) {
              throw new Error("Der ausgewählte Spieler ist nicht mehr aktiv.");
            }
            let latestHolderId = holderId;
            if (roleUid) {
              const roleSnap = await fb.get(roomRef("fifo/active"));
              const currentRule = (Array.isArray(roleSnap.val()) ? roleSnap.val() : [])
                .find((item) => item.uid === roleUid);
              if (!currentRule) throw new Error("Die aktive Regel für die Rollenübergabe wurde nicht gefunden.");
              latestHolderId = currentRule.thumbMasterId || "";
            }
            const latestHolder = state.room?.players?.[latestHolderId];
            const latestHolderInactive = !latestHolder || latestHolder.removed || latestHolder.paused;
            if (!state.isHost && effectivePlayerId() !== latestHolderId && !latestHolderInactive) {
              throw new Error("Nur der aktuelle Rollenhalter oder Host darf übergeben.");
            }
            if (roleUid) {
              let found = false;
              const tx = await fb.runTransaction(roomRef("fifo/active"), (current) => {
                const list = Array.isArray(current) ? current.map((item) => ({ ...item })) : [];
                const rule = list.find((item) => item.uid === roleUid);
                if (!rule) return;
                const holder = state.room?.players?.[rule.thumbMasterId];
                if (!state.isHost && effectivePlayerId() !== rule.thumbMasterId &&
                    holder && !holder.removed && !holder.paused) return;
                found = true;
                rule.thumbMasterId = target.id;
                return list;
              });
              if (!tx.committed || !found) throw new Error("Die aktive Regel für die Rollenübergabe wurde nicht gefunden.");
            } else {
              throw new Error("Für diese Rollenübergabe fehlt eine aktive Regel.");
            }
            await addFeed("rule", `${roleLabel} an ${target.name} übergeben.`);
            showToast(`${roleLabel} an ${target.name} übergeben`, "success");
          } catch (error) {
            console.error("Rollenübergabe fehlgeschlagen:", error);
            showToast("Rolle konnte nicht übergeben werden.", "error");
          }
        }
      }, {
        room: { players: availablePlayers },
        openModal,
        closeModal
      });
    }
    if (action === "drink-info") { e.stopPropagation(); return openDrinkInfoModal(el.dataset.cat || null); }
    if (action === "logout-local") {
      const confirmed = await confirmAction({
        title: "Vom Raum abmelden?",
        message: "Stelle sicher, dass du deinen Backup-Link oder den Raum-Code hast, falls du später zurück möchtest.",
        confirmText: "Abmelden",
        cancelText: "Abbrechen",
        danger: true
      });
      if (confirmed) logoutLocal();
      return;
    }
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
      const activeCase = state.room?.court?.activeCase;
      if (activeCase?.caseId) state.dismissedCaseId = activeCase.caseId;
      hideCourtOverlay();
      if (activeCase && ["pending", "spinning"].includes(activeCase.status)) {
        showToast("Läuft weiter — über „Petzen“ jederzeit öffnen.");
      }
      return;
    }
    if (action === "court-spin") {
      el.disabled = true;
      try {
        const started = await triggerCourtWheelSpin();
        if (!started) el.disabled = false;
      } catch (error) {
        console.error("Glücksrad konnte nicht gestartet werden:", error);
        showToast("Glücksrad konnte nicht gestartet werden. Bitte erneut versuchen.", "error");
        el.disabled = false;
      }
      return;
    }
    if (action === "court-direct") {
      if (!state.isHost) return showToast("Direkt-Strafen darf nur der Host vergeben.", "error");
      const btnDef = DIRECT_PENALTIES.find((d) => d.id === el.dataset.directId);
      if (!btnDef) return;
      el.disabled = true;
      try {
        const applied = await applyCourtOutcome({ expectedStatus: "pending", resolutionType: "direct", outcome: btnDef });
        if (!applied) el.disabled = false;
      } catch (error) {
        console.error("Direkt-Strafe konnte nicht gespeichert werden:", error);
        showToast("Direkt-Strafe konnte nicht gespeichert werden. Bitte erneut versuchen.", "error");
        el.disabled = false;
      }
      return;
    }
    if (action === "court-cancel" && state.isHost) {
      const confirmed = await confirmAction({
        title: "Gerichts-Fall abbrechen?",
        message: "Der aktuell offene Fall wird ohne Strafe geschlossen.",
        confirmText: "Fall abbrechen",
        cancelText: "Zurück",
        danger: true
      });
      if (!confirmed) return;
      if (!state.isHost) return showToast("Admin-Rechte fehlen.", "error");
      const caseId = state.room?.court?.activeCase?.caseId;
      await runSafeAction(el, async () => {
        const cleared = await clearActiveCourtCase(caseId);
        if (!cleared) {
          showToast("Der Gerichts-Fall wurde inzwischen geändert.", "error");
          return false;
        }
        state.courtOpenManual = false;
        await addFeed("court", "Host hat den offenen Gerichts-Fall abgebrochen.", true);
      }, "Gerichts-Fall konnte nicht abgebrochen werden.");
      return;
    }
    if (action === "court-retry-finalize") {
      if (!state.room?.court?.activeCase?.spinId) return;
      wheelFinalizeErrorSpinId = null;
      activeSpinTimerId = null;
      state.renderedCourtKey = null;
      syncCourtOverlay();
      return;
    }
    if (action === "court-close-resolved") {
      state.courtOpenManual = false;
      const cid = state.room?.court?.activeCase?.caseId;
      if (cid) state.dismissedCaseId = cid;
      if (state.isHost && cid) {
        const cleared = await clearActiveCourtCase(cid);
        if (!cleared) showToast("Der Gerichts-Fall wurde inzwischen geändert.", "error");
      }
      hideCourtOverlay();
      return;
    }
    if (action === "court-history-toggle" && state.isHost) {
      try {
        await toggleHistoryEntryUndo(el.dataset.historyId, el.dataset.shouldUndo === "true");
      } catch (error) {
        console.error("Gerichts-Undo/Redo fehlgeschlagen:", error);
        showToast("Undo/Redo konnte nicht gespeichert werden.", "error");
      }
      return;
    }
    if (action === "toggle-all-history") {
      state.showAllCourtHistory = !state.showAllCourtHistory;
      renderRulesTab();
      return;
    }

    // Hybrid-Karte & Pinning
    if (action === "set-map-mode") {
      state.mapMode = el.dataset.mode === "street" ? "street" : "course";
      try { localStorage.setItem(LS_MAP_MODE, state.mapMode); } catch {}
      state.pinMode = null;
      renderRouteTab();
      const hasAnyPin = getSortedHoles(state.room).some((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
      if (state.mapMode === "street" && !hasAnyPin && !getLastKnownLocation() && !hasAttemptedAutoLocate()) {
        runMapLocate({ silent: true });
      }
      return;
    }
    if (action === "select-map-hole") {
      const hid = el.dataset.holeId;
      state.collapsedHoleIds.delete(hid);
      state.expandedHoleId = hid;
      renderRouteTab();
      document.getElementById(`hole-card-${hid}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (action === "map-pick-search") {
      const hit = state.mapSearchResults[Number(el.dataset.idx)];
      if (!hit) return;
      const focused = focusMapCoords(hit.lat, hit.lng, 16);
      state.mapSearchResults = [];
      state.mapSearchQuery = hit.label;
      renderRouteTab();
      if (!focused) return showToast("Kartenposition konnte nicht geöffnet werden.", "error");
      showToast(`Karte zentriert: ${hit.label}`, "success");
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
      runMapLocate({ silent: false });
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
    if (action === "add-test-holes") {
      return runSafeAction(el, () => addTestHoles(), "Test-Löcher konnten nicht angelegt werden.");
    }
    if (action === "delete-hole") return deleteHole(el.dataset.holeId);
    if (action === "toggle-hole") {
      const hid = el.dataset.holeId;
      if (state.expandedHoleId === hid) {
        state.expandedHoleId = null;
        state.collapsedHoleIds.add(hid);
      } else {
        state.collapsedHoleIds.delete(hid);
        state.expandedHoleId = hid;
      }
      renderRouteTab();
      return;
    }
    if (action === "check-in") {
      return runSafeAction(el, () => checkInHole(el.dataset.holeId), "Check-in fehlgeschlagen.");
    }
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
      const saved = await lockScore(hid, { actualSips: sips, skipped });
      if (saved) closeModal();
      return;
    }

    if (action === "force-eval-hole") return evaluateHoleIfReady(el.dataset.holeId, true);
    if (action === "admin-edit-score" && state.isHost) {
      return openAdminEditScoreModal(el.dataset.holeId, el.dataset.playerId);
    }

    // FIFO-Regelboard
    if (action === "draw-fifo-rule") {
      const chooser = getLatestRuleChooserId();
      if (el.dataset.holeId && !state.isHost && effectivePlayerId() !== chooser) {
        return showToast("Nur Loch-Boss oder Host darf eine Regel ziehen.", "error");
      }
      if (!el.dataset.holeId && !state.isHost) {
        return showToast("Nur der Host darf hier ziehen.", "error");
      }
      return runSafeAction(
        el,
        () => activateFifoRule({ manualRuleId: null, holeId: el.dataset.holeId || null }),
        "FIFO-Regel konnte nicht gezogen werden."
      );
    }
    if (action === "skip-fifo-step") {
      if (!state.isHost && effectivePlayerId() !== getLatestRuleChooserId()) {
        return showToast("Nur Loch-Boss oder Host darf überspringen.", "error");
      }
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
    if (action === "thumb-rotate") {
      const rule = getActiveFifoList().find((item) => item.uid === el.dataset.uid);
      if (!rule) return;
      const holder = rule.thumbMasterId ? state.room.players?.[rule.thumbMasterId] : null;
      const inactive = !holder || holder.removed || holder.paused;
      if (!state.isHost && effectivePlayerId() !== rule.thumbMasterId && !inactive) {
        return showToast("Nur der aktuelle Daumen-Master oder Host darf weitergeben.", "error");
      }
      return rotateThumbMaster(el.dataset.uid);
    }
    if (action === "buddies-reroll" && state.isHost) return rerollBuddyPairs(el.dataset.uid);
    if (action === "tabu-reroll" && (state.isHost || effectivePlayerId() === getLatestRuleChooserId())) {
      return rerollTabuWords(el.dataset.uid);
    }
    if (action === "tabu-edit" && (state.isHost || effectivePlayerId() === getLatestRuleChooserId())) {
      const item = getActiveFifoList().find((x) => x.uid === el.dataset.uid);
      return openTabuEditModal(el.dataset.uid, item?.tabuWords || []);
    }

    // Admin Spieler-Verwaltung & Switch
    if (action === "toggle-player-admin") {
      if (!state.isPinHost) {
        return showToast("Nur der Haupt-Host (PIN) darf Admin-Rechte verwalten.", "error");
      }
      return setPlayerAdmin(el.dataset.playerId, el.dataset.grant === "1");
    }
    if (action === "open-player-cleanup" && state.isHost) {
      return openPlayerCleanupModal(el.dataset.playerId);
    }
    if (action === "restore-player" && state.isHost) {
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p) return;
      const ok = await confirmAction({
        title: `${p.name} zurückholen?`,
        message: `Alle bisherigen Scores, Kronen, Boni und Gerichts-Einträge von „${p.name}“ zählen sofort wieder mit.`,
        confirmText: "Zurückholen",
        cancelText: "Abbrechen"
      });
      if (!ok) return;
      if (!state.isHost) {
        showToast("Admin-Rechte fehlen.", "error");
        return;
      }
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${pid}`), { removed: false, paused: false });
        await addFeed("admin", `${p.name} wurde vom Host zurückgeholt.`, true, { playerId: pid });
        showToast(`${p.name} ist wieder dabei`, "success");
      }, "Spieler konnte nicht zurückgeholt werden.");
      return;
    }
    if (action === "switch-player" && state.isHost) {
      const targetId = el.dataset.playerId;
      if (!state.isPinHost && targetId === state.room?.meta?.hostPlayerId) {
        return showToast("Co-Admins dürfen nicht zum Haupt-Host wechseln.", "error");
      }
      if (!state.room?.players?.[targetId] || state.room.players[targetId].removed) return;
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
      if (!p || !canManagePlayerStatus(pid)) {
        return showToast("Co-Admins dürfen Haupt-Host oder Admins nicht pausieren.", "error");
      }
      const next = !p.paused;
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${pid}`), { paused: next });
        await addFeed("admin", `${p.name} wurde ${next ? "pausiert" : "reaktiviert"}.`, true);
      }, "Spielerstatus konnte nicht geändert werden.");
      return;
    }
    if (action === "remove-player" && state.isHost) {
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p || !canRemovePlayer(pid)) {
        return showToast("Dieser Spieler darf nicht durch dich entfernt werden.", "error");
      }
      const confirmed = await confirmAction({
        title: `${p.name} entfernen?`,
        message: `„${p.name}“ wird aus der aktiven Turnier-Wertung entfernt.`,
        confirmText: "Entfernen",
        cancelText: "Abbrechen",
        danger: true
      });
      if (!confirmed) return;
      if (!state.isHost || !canRemovePlayer(pid)) {
        showToast("Admin-Rechte oder Berechtigung fehlen.", "error");
        return;
      }
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${pid}`), { removed: true, paused: true, isAdmin: false });
        if (state.actingPlayerId === pid) state.actingPlayerId = null;
        await addFeed("admin", `${p.name} wurde vom Host entfernt.`, true);
      }, "Spieler konnte nicht entfernt werden.");
      return;
    }
  });

  document.addEventListener("change", async (e) => {
    if (!(e.target instanceof Element)) return;
    const t = e.target;
    if (!state.isHost) {
      if (t.dataset.setting === "fifoMaxRules") {
        t.value = String(state.room?.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules);
      } else if (t.dataset.setting === "petzMode") {
        t.value = state.room?.settings?.petzMode ?? DEFAULT_SETTINGS.petzMode;
      } else if (t.dataset.settingToggle) {
        const key = t.dataset.settingToggle;
        t.checked = Boolean(state.room?.settings?.[key] ?? DEFAULT_SETTINGS[key]);
      } else if (t.id === "toggle-route-lock") {
        t.checked = Boolean(state.room?.meta?.routeLocked);
      }
      return;
    }
    if (t.dataset.setting === "fifoMaxRules") {
      const newLimit = Number(t.value);
      const oldLimit = Number(state.room?.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules);
      const currentActive = getActiveFifoList();
      if (currentActive.length > newLimit) {
        const dropCount = currentActive.length - newLimit;
        const confirmed = await confirmAction({
          title: `FIFO-Limit auf ${newLimit} senken?`,
          message: `Die ${dropCount} älteste${dropCount === 1 ? "" : "n"} aktive${dropCount === 1 ? "" : "n"} Zusatzregel${dropCount === 1 ? "" : "n"} ${dropCount === 1 ? "wird" : "werden"} sofort entfernt.`,
          confirmText: "Senken & kürzen",
          cancelText: "Abbrechen",
          danger: true
        });
        if (!confirmed) {
          t.value = String(oldLimit);
          return;
        }
        if (!state.isHost) {
          t.value = String(oldLimit);
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const trimmed = newLimit === 0 ? [] : currentActive.slice(-newLimit);
        const saved = await runSafeAction(t, async () => {
          await fb.update(roomRef(), {
            "settings/fifoMaxRules": newLimit,
            "fifo/active": trimmed
          });
          await addFeed("admin", `FIFO-Regel-Limit auf ${newLimit} gesenkt (${dropCount} älteste entfernt).`, true);
        }, "FIFO-Einstellung konnte nicht gespeichert werden.");
        if (!saved) t.value = String(oldLimit);
        return;
      }
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef("settings"), { fifoMaxRules: newLimit });
        await addFeed("admin", `FIFO-Regel-Limit geändert auf: ${newLimit}.`, true);
      }, "FIFO-Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.value = String(oldLimit);
      return;
    }
    if (t.dataset.setting === "petzMode") {
      const oldValue = state.room?.settings?.petzMode ?? DEFAULT_SETTINGS.petzMode;
      if (!state.isHost) {
        t.value = oldValue;
        return showToast("Admin-Rechte fehlen.", "error");
      }
      const newValue = t.value;
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef("settings"), { petzMode: newValue });
        await addFeed("admin", `Petz-Modus geändert auf: ${newValue}.`, true);
      }, "Petz-Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.value = oldValue;
      return;
    }
    if (t.dataset.settingToggle) {
      const key = t.dataset.settingToggle;
      const oldValue = Boolean(state.room?.settings?.[key] ?? DEFAULT_SETTINGS[key]);
      if (!state.isHost) {
        t.checked = oldValue;
        return showToast("Admin-Rechte fehlen.", "error");
      }
      const newValue = Boolean(t.checked);
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef("settings"), { [key]: newValue });
        await addFeed("admin", `Einstellung ${key}: ${newValue ? "an" : "aus"}.`, true);
      }, "Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.checked = oldValue;
      return;
    }
    if (t.id === "toggle-route-lock") {
      const oldValue = Boolean(state.room?.meta?.routeLocked);
      if (!state.isHost) {
        t.checked = oldValue;
        return showToast("Admin-Rechte fehlen.", "error");
      }
      const newValue = Boolean(t.checked);
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef("meta"), { routeLocked: newValue });
        await addFeed("admin", `Route ${newValue ? "gesperrt" : "entsperrt"}.`, true);
      }, "Routenstatus konnte nicht gespeichert werden.");
      if (!saved) t.checked = oldValue;
      if (saved && newValue) {
        state.pinMode = null;
        setLeafletPinningClass(false);
      }
    }
  });
}

/* =========================================================
   BOOT
========================================================= */
async function boot() {
  bindEvents();
  renderRejoinJoinUI();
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
  const urlToken = params.get("token");

  if (urlRoom && urlPlayer) {
    if (!/^[A-Za-z0-9_-]+$/.test(urlPlayer)) {
      await redirectBackupLinkToRejoin(urlRoom, urlPlayer);
      return;
    }
    try {
      const pSnap = await fb.get(fb.ref(fb.db, `rooms/${urlRoom}/players/${urlPlayer}`));
      const player = pSnap.val();
      if (player?.removed) {
        setAuthError("Dieses Spielerprofil wurde entfernt. Bitte den Host um Wiederherstellung bitten.");
        return;
      }
      if (player && urlToken && player.backupToken && player.backupToken === urlToken) {
        const metaSnap = await fb.get(fb.ref(fb.db, `rooms/${urlRoom}/meta`));
        const roomMeta = metaSnap.val();
        if (!roomMeta) {
          showToast("Der Raum wurde nicht gefunden.", "error");
          return;
        }
        await fb.update(fb.ref(fb.db, `rooms/${urlRoom}/players/${urlPlayer}`), {
          activeDeviceToken: getDeviceToken()
        });
        state.playerId = urlPlayer;
        state.isPinHost = false;
        state.backupLinkSession = urlPlayer === roomMeta.hostPlayerId;
        syncHostStatus({ announce: false });
        await subscribeRoom(urlRoom);
        window.history.replaceState({}, "", window.location.pathname);
        showToast("Profil per Backup-Link wiederhergestellt", "success");
        return;
      }
    } catch (error) {
      console.error("Backup-Link konnte nicht geprüft werden:", error);
      showToast("Backup-Link konnte nicht geprüft werden. Verbindung prüfen.", "error");
      return;
    }
    await redirectBackupLinkToRejoin(urlRoom, urlPlayer);
    return;
  }

  if (urlRoom) $("#join-code").value = urlRoom;

  const session = readJson(LS_SESSION, null);
  if (session?.roomCode && session?.playerId) {
    state.playerId = session.playerId;
    state.isPinHost = false;
    state.backupLinkSession = false;
    syncHostStatus({ announce: false });
    try {
      await subscribeRoom(session.roomCode);
    } catch (error) {
      console.error("Gespeicherte Sitzung konnte nicht geöffnet werden:", error);
    }
    return;
  }

  const pending = loadPendingRejoin();
  if (!state.roomCode && pending) {
    state.joinMode = "existing";
    $("#join-code").value = pending.code;
    renderRejoinJoinUI();
    watchPendingRejoin(pending);
  } else if (!pendingRejoinStorageAvailable) {
    state.joinMode = "existing";
    renderRejoinJoinUI();
    showToast("Wartestatus nicht verfügbar – Raumcode und Spieler erneut eingeben.", "error");
  }
}

boot();