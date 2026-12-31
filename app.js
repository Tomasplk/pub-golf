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
  pickFifoOptions,
  getFifoRuleDisplayTitle,
  isCustomRuleTextActive,
  normalizeRuleText,
  isRuleEnabled,
  isCardEnabled,
  MAX_HAND_CARDS,
  CARD_POOL_LABELS,
  CARDS,
  CARDS_BY_ID,
  getCardDef,
  getBombDetonationChance,
  drawStarterCard,
  drawCardForPlayer,
  createCardInstance,
  getAheadOrTiedPlayerIds,
  cryptoPick,
  cryptoRandInt,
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
  isNextHoleLastHole,
  isTargetBucketLastHole,
  updateWheelHandicapBuckets,
  buildBuddyPairs,
  normalizeRoomCode,
  formatScore,
  formatTime,
  getInitials,
  buildPlayerShortCodes,
  escapeHtml,
  getSortedHoles,
  getCurrentRuleHoleId,
  countPlayerRuleViolationsAtHole,
  isGenuineCourtEntry,
  computeStandings,
  computePlayerScoreBreakdown,
  calcEffectiveScorePreload,
  toArray
} from "./data.js?v=20261231n";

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
  confirmCriticalAction,
  closeConfirmOverlay,
  openPlayerPickerModal,
  openReportViolationModal,
  openFixedPenaltyModal
} from "./features.js?v=20261231n";

import {
  findUnresolvedFinaleTies,
  buildFinaleOverlayHtml,
  buildFinaleShareText
} from "./finale.js?v=20261231n";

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
  tab: "hole",
  scoreTabView: "ranking", // "ranking" | "hole" | "table"
  scoreViewedHoleId: null,
  mapMode: "course", // "course" | "street"
  pinMode: null,     // null | { mode: "new" } | { mode: "move", holeId }
  online: null,
  serverTimeOffset: 0,
  expandedHoleId: null,
  viewedHoleId: null,
  lastOpenHoleId: null,
  unlockedPastHoleId: null,
  isLocatingMap: false,
  mapSearchQuery: "",
  mapSearchResults: [],
  lastEvaluatedSeen: new Set(),
  initialSnapshotDone: false,
  // Gericht & Glücksrad (lokale Anzeige-Synchronisierung)
  courtOpenManual: false,
  dismissedCaseId: null,
  dismissedCourtKey: null,
  lastSeenCaseId: null,
  lastSeenSpinId: null,
  lastSeenRespinKey: null,
  renderedCourtKey: null,
  showAllFifoPool: false,
  showAllCardsPool: false,
  adminPlayersExpanded: false,

  // 3-Karten-Überlauf-Overlay (nicht wegklickbar) & Card-Deal-Animation
  renderedHandOverflowKey: null,
  overflowPlayFlowActive: false,
  seenHandCardUids: new Set(),
  handCardsSeeded: false,

  // Runden-Ende & Siegerehrung (finale.js)
  finaleOpenManual: false,
  dismissedFinaleAt: null,
  renderedFinaleKey: null,
  stechenDuelType: "ex_duell",
  stechenDraftTieKey: null,
  stechenDraftIds: [],

  // Regelwahl-Popup (Batch B)
  dismissedRuleDraftId: null,
  ruleDraftOpenManual: false,
  lastSeenRuleDraftId: null,
  selectedRuleDraftOptionId: null,
  ruleDraftInput: "",
  renderedRuleDraftKey: null,

  // Versammlung / Treffpunkt
  dismissedGatheringId: null,
  lastSeenGatheringId: null,
  renderedGatheringKey: null,
  lastGatheringCallAt: 0,

  // Etappe 3: Karten & Konter
  renderedChallengeKey: null,
  lastSeenCardNoticeId: null,
  cardLexiconFilter: "all"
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

function saveSession(roomCode, playerId, backupLinkSession = false) {
  writeJson(LS_SESSION, { roomCode, playerId, backupLinkSession: Boolean(backupLinkSession) });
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

function unmarkRoomAsHost(roomCode) {
  if (!roomCode) return;
  const map = getHostRooms();
  if (Object.prototype.hasOwnProperty.call(map, roomCode)) {
    delete map[roomCode];
    writeJson(LS_HOST_ROOMS, map);
  }
}

function getActiveAdminIds(room = state.room) {
  if (!room?.players) return [];
  const hostId = room.meta?.hostPlayerId || null;
  return Object.entries(room.players)
    .filter(([id, p]) => p && !p.removed && (p.isAdmin === true || (id === hostId && p.isAdmin !== false)))
    .map(([id]) => id);
}

function isRoomHost(roomCode, playerId) {
  const saved = getHostRooms()[roomCode];
  return Boolean(saved && playerId && saved.hostPlayerId === playerId);
}

function isLocalHostFor(roomCode, playerId, meta) {
  const saved = getHostRooms()[roomCode];
  return Boolean(
    saved &&
    playerId &&
    meta &&
    saved.hostPlayerId === playerId &&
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
  return toArray(state.room?.fifo?.active);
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

async function runSafeAction(btn, fn, fallbackMsg = "Änderung konnte nicht gespeichert werden.", onError = null) {
  if (btn?.dataset.safeActionPending === "true") return false;
  const wasDisabled = Boolean(btn?.disabled);
  if (btn) {
    btn.dataset.safeActionPending = "true";
    btn.disabled = true;
  }

  const timeoutId = setTimeout(() => {
    showToast(!state.online
      ? "Wird gesendet, sobald Netz da ist"
      : "Die Änderung dauert länger als erwartet…");
  }, 8000);

  try {
    const result = await fn();
    return result !== false;
  } catch (error) {
    if (btn) {
      delete btn.dataset.safeActionPending;
      btn.disabled = wasDisabled;
    }
    console.error(fallbackMsg, error);
    if (typeof onError === "function") onError(error);
    else showToast(error?.message || fallbackMsg, "error");
    return false;
  } finally {
    clearTimeout(timeoutId);
    if (btn) {
      delete btn.dataset.safeActionPending;
      btn.disabled = wasDisabled;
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
let activeModalOnClose = null;

function syncBodyModalLock() {
  const isOpen = (id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains("hidden"));
  };
  const anyOpen = isOpen("modal-root") || isOpen("court-modal-root") || isOpen("rule-draft-root") || isOpen("gathering-modal-root") || isOpen("finale-modal-root") || isOpen("hand-overflow-root") || isOpen("card-challenge-root") || isOpen("confirm-overlay");
  document.body.classList.toggle("modal-open", anyOpen);
}

function isTournamentFinished(room = state.room) {
  return room?.meta?.status === "finished";
}

function isCardChallengeBlocking() {
  const root = document.getElementById("card-challenge-root");
  if (root && !root.classList.contains("hidden")) return true;
  if (!state.room) return false;
  const pid = effectivePlayerId();
  return Object.values(state.room.cardChallenges || {}).some(
    (ch) => ch && ch.status === "pending" && (ch.targetId === pid || ch.targetId === state.playerId)
  );
}

function isHandOverflowBlocking() {
  if (!state.room || isTournamentFinished(state.room) || state.overflowPlayFlowActive) return false;
  const settings = getSettings();
  if (!settings.cardsEnabled) return false;
  const me = getEffectivePlayer();
  return getPlayerHandCards(me).length > MAX_HAND_CARDS;
}

function openModal({ title, bodyHtml, footerHtml = "", closeable = true, onMount = null, onClose = null, sheetClass = "" }) {
  const root = $("#modal-root");
  activeModalCloseable = closeable;
  activeModalOnClose = typeof onClose === "function" ? onClose : null;
  const sheetCls = sheetClass ? `modal-sheet ${escapeHtml(sheetClass)}` : "modal-sheet";
  root.innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop"></div>
    <div class="${sheetCls}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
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
  syncBodyModalLock();
  if (typeof onMount === "function") onMount(root);
}

function closeModal() {
  const root = $("#modal-root");
  const onClose = activeModalOnClose;
  activeModalOnClose = null;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  if (typeof onClose === "function") onClose();
  state.overflowPlayFlowActive = false;
  syncBodyModalLock();
  if (state.room) {
    syncRuleDraftOverlay();
    syncGatheringOverlay();
    syncFinaleOverlay();
    syncHandOverflowOverlay();
    syncCardChallengeOverlay();
  }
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
    runSafeAction,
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
  const header = $(".app-header");
  const offlineBanner = $("#offline-banner");
  const rejoinBanner = $("#rejoin-admin-banner");
  const finishedBanner = $("#finished-banner");
  const switchBanner = $("#host-switch-banner");
  const headerHeight = header ? Math.ceil(header.getBoundingClientRect().height) : 58;
  const offlineHeight = offlineBanner && !offlineBanner.classList.contains("hidden")
    ? Math.ceil(offlineBanner.getBoundingClientRect().height)
    : 0;
  const rejoinHeight = rejoinBanner && !rejoinBanner.classList.contains("hidden")
    ? Math.ceil(rejoinBanner.getBoundingClientRect().height)
    : 0;
  const finishedHeight = finishedBanner && !finishedBanner.classList.contains("hidden")
    ? Math.ceil(finishedBanner.getBoundingClientRect().height)
    : 0;
  if (finishedBanner) {
    finishedBanner.style.top = `${headerHeight + offlineHeight + rejoinHeight}px`;
  }
  if (switchBanner) {
    switchBanner.style.top = `${headerHeight + offlineHeight + rejoinHeight + finishedHeight}px`;
  }
}

function roomRef(subPath = "") {
  const clean = subPath ? `/${subPath.replace(/^\/+/, "")}` : "";
  return fb.ref(fb.db, `rooms/${state.roomCode}${clean}`);
}

async function addFeed(type, text, explicitByHost = false, meta = {}) {
  if (!state.roomCode || !fb) return;
  const byHost = explicitByHost || isSwitched();
  let finalText = text;
  if (byHost && isSwitched() && !explicitByHost && !text.startsWith("Host hat für")) {
    const hostName = state.room?.players?.[state.playerId]?.name || "Host";
    const actingName = getEffectivePlayer()?.name || "Spieler";
    finalText = `${hostName} hat für ${actingName} gehandelt: ${text}`;
  }
  const targetPlayerIds = Array.isArray(meta.targetPlayerIds)
    ? [...new Set(meta.targetPlayerIds.filter(Boolean))]
    : meta.playerId
      ? [meta.playerId]
      : null;
  await fb.push(roomRef("liveFeed"), {
    ts: serverNow(),
    type,
    text: finalText,
    byHost: Boolean(byHost),
    actorId: state.playerId ?? null,
    playerId: meta.playerId ?? state.playerId ?? null,
    ...(targetPlayerIds ? { targetPlayerIds } : {})
  });
}

async function addFeedAfterCommit(type, text, explicitByHost = false, meta = {}) {
  try {
    await addFeed(type, text, explicitByHost, meta);
  } catch (error) {
    console.error("Änderung wurde gespeichert, aber der Live-Feed konnte nicht aktualisiert werden:", error);
    showToast("Änderung gespeichert; Live-Feed konnte nicht aktualisiert werden.", "error");
  }
}

function syncHostStatus({ announce = true } = {}) {
  const realPlayer = state.playerId ? state.room?.players?.[state.playerId] : null;
  const hasDelegatedAdmin = Boolean(realPlayer && !realPlayer.removed && realPlayer.isAdmin === true);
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
      if (state.tab === "admin") state.tab = "hole";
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
  if (!state.isHost || !target) return false;
  return targetPid !== state.playerId;
}

function canRemovePlayer(targetPid) {
  return canManagePlayerStatus(targetPid) &&
    targetPid !== state.playerId &&
    targetPid !== state.actingPlayerId;
}

async function setPlayerAdmin(targetPid, grant) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Admin-Rechte verwalten.", "error");
    return;
  }
  const target = state.room?.players?.[targetPid];
  if (!target || target.removed) return;

  const ok = await confirmAction({
    title: grant
      ? `${target.name} zum Admin machen?`
      : `Admin-Rechte von ${target.name} entziehen?`,
    message: grant
      ? `${target.name} erhält gleichberechtigte Admin-Rechte (Spieler, Route, Scores, Strafen, Gericht & Admin-Tab).`
      : `${target.name} verliert sofort die Admin-Rechte (die 4-stellige Raum-PIN funktioniert davon unabhängig weiter).`,
    confirmText: grant ? "Ja, Admin geben" : "Ja, entziehen",
    cancelText: "Abbrechen",
    danger: !grant
  });
  if (!ok) return;
  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return;
  }
  const latestTarget = state.room?.players?.[targetPid];
  if (!latestTarget || latestTarget.removed) return;

  await fb.update(roomRef(`players/${targetPid}`), { isAdmin: Boolean(grant) });
  await addFeed(
    "admin",
    grant
      ? `Admin hat ${target.name} gleichberechtigte Admin-Rechte gegeben.`
      : `Admin hat ${target.name} die Admin-Rechte entzogen.`,
    true,
    { playerId: targetPid }
  );
  showToast(
    grant ? `${target.name} ist jetzt Admin` : `Admin-Rechte für ${target.name} entzogen`,
    "success"
  );
}

async function relinquishOwnAdmin() {
  if (!state.isHost || !state.room || !state.playerId) return false;
  const me = state.room.players?.[state.playerId];
  const myName = me?.name || "Admin";
  const otherAdmins = getActiveAdminIds(state.room).filter((id) => id !== state.playerId);
  const isLastAdmin = otherAdmins.length === 0;

  const confirmed = isLastAdmin
    ? await confirmCriticalAction({
        title: "Letzten Admin-Modus beenden?",
        message: "Du bist aktuell der letzte aktive Admin in diesem Raum. Danach hat niemand mehr Admin-Rechte, bis jemand die 4-stellige Admin-PIN eingibt.",
        secondTitle: "Wirklich ohne Admin weitermachen?",
        secondMessage: "Stelle sicher, dass du die 4-stellige Admin-PIN kennst. Deine eigenen Admin-Rechte werden auf diesem Gerät und im Raum entfernt.",
        confirmText: "Admin-Modus beenden"
      })
    : await confirmAction({
        title: "Admin-Modus beenden?",
        message: "Du gibst deine eigenen Admin-Rechte ab und spielst normal als Spieler weiter. Per Admin-PIN oder durch einen anderen Admin kannst du sie jederzeit wieder aktivieren.",
        confirmText: "Admin-Modus beenden",
        cancelText: "Abbrechen",
        danger: true
      });
  if (!confirmed) return false;

  await fb.update(roomRef(`players/${state.playerId}`), { isAdmin: false });
  unmarkRoomAsHost(state.roomCode);
  state.isPinHost = false;
  state.actingPlayerId = null;
  state.pinMode = null;
  if (state.tab === "admin") {
    state.tab = "hole";
    try { localStorage.setItem(LS_TAB, state.tab); } catch {}
  }
  syncHostStatus({ announce: false });
  await addFeedAfterCommit("admin", `${myName} hat den Admin-Modus beendet.`, false, { playerId: state.playerId });
  closeModal();
  renderAll();
  showToast("Admin-Modus beendet — du spielst jetzt normal weiter.");
  return true;
}

/* =========================================================
   RAUM-ABONNEMENT
========================================================= */
function getCourtDismissKey(activeCase) {
  if (!activeCase?.caseId) return null;
  return `${activeCase.caseId}:${Number(activeCase.respinCount) || 0}`;
}

function getPersistedDismissedCourtKey(roomCode) {
  if (!roomCode) return state.dismissedCourtKey || null;
  try {
    const stored = localStorage.getItem(`pg_dismissed_court_${roomCode}`);
    if (stored) return stored;
  } catch {}
  return state.dismissedCourtKey || null;
}

function setPersistedDismissedCourtKey(roomCode, key) {
  state.dismissedCourtKey = key || null;
  if (!roomCode) return;
  try {
    if (key) localStorage.setItem(`pg_dismissed_court_${roomCode}`, key);
    else localStorage.removeItem(`pg_dismissed_court_${roomCode}`);
  } catch {}
}

function isCourtCaseDismissed(activeCase) {
  const key = getCourtDismissKey(activeCase);
  if (!key) return false;
  if (activeCase.status === "resolved") {
    return getPersistedDismissedCourtKey(state.roomCode) === key;
  }
  return state.dismissedCaseId === key || state.dismissedCaseId === activeCase.caseId;
}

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
  state.dismissedCaseId = null;
  state.dismissedCourtKey = null;
  state.viewedHoleId = null;
  state.expandedHoleId = null;
  state.unlockedPastHoleId = null;
  state.dismissedRuleDraftId = null;
  state.finaleOpenManual = false;
  state.dismissedFinaleAt = null;
  state.renderedFinaleKey = null;
  state.stechenDraftTieKey = null;
  state.stechenDraftIds = [];
  state.renderedHandOverflowKey = null;
  state.overflowPlayFlowActive = false;
  state.seenHandCardUids = new Set();
  state.handCardsSeeded = false;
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
      const activeDraft = data.ruleDraft || null;

      if (!state.initialSnapshotDone) {
        for (const h of holes) {
          if (h.evaluated) state.lastEvaluatedSeen.add(h.id);
        }
        state.lastSeenCaseId = activeCase?.caseId || null;
        state.lastSeenSpinId = activeCase?.spinId || null;
        state.lastSeenRuleDraftId = activeDraft?.draftId || null;
        state.initialSnapshotDone = true;
      } else {
        // Neue Loch-Auswertungen
        for (const h of holes) {
          if (h.evaluated && !state.lastEvaluatedSeen.has(h.id)) {
            state.lastEvaluatedSeen.add(h.id);
            const winners = toArray(h.winnerIds).map((id) => data.players?.[id]?.name).filter(Boolean);
            const txt = winners.length > 0
              ? `Loch-Sieger: ${winners.join(", ")} (+1 Krone)`
              : "Alle Spieler haben abgeschlossen.";
            showBanner(`Loch ${h.order ?? h.number}: ${h.name} ausgewertet`, txt, false);
            triggerFeedback("green");
          }
        }
        // Neue FIFO-Regelwahl (raumweit)
        if (activeDraft?.draftId && activeDraft.draftId !== state.lastSeenRuleDraftId) {
          state.lastSeenRuleDraftId = activeDraft.draftId;
          state.dismissedRuleDraftId = null;
          state.selectedRuleDraftOptionId = null;
          state.ruleDraftInput = "";
          showBanner("📜 Neue Regel wählen", `${activeDraft.chooserName || "Lochsieger"} wählt für Loch ${(Number(activeDraft.sourceHoleOrder) || 0) + 1}.`, false);
        } else if (!activeDraft) {
          state.lastSeenRuleDraftId = null;
        }
        // Neuer 🚨 Petzen-Alarm -> überall öffnen
        const caseDismissKey = getCourtDismissKey(activeCase);
        if (activeCase?.caseId && activeCase.caseId !== state.lastSeenCaseId) {
          state.lastSeenCaseId = activeCase.caseId;
          state.lastSeenRespinKey = caseDismissKey;
          state.dismissedCaseId = null;
          const accName = data.players?.[activeCase.accusedId]?.name || "Spieler";
          showBanner(`🚨 Alarm! ${accName} wurde gepetzt`, activeCase.reason || "Regelverstoß", true);
          triggerFeedback("danger");
        } else if (caseDismissKey && caseDismissKey !== state.lastSeenRespinKey) {
          state.lastSeenRespinKey = caseDismissKey;
          state.dismissedCaseId = null;
          const accName = data.players?.[activeCase.accusedId]?.name || "Spieler";
          showBanner("🎡 Glücksrad erneut freigegeben", `${accName}: ${activeCase.reason || "Regelverstoß"}`, true);
          triggerFeedback("gold");
        }
        if (activeCase?.spinId && activeCase.spinId !== state.lastSeenSpinId) {
          state.lastSeenSpinId = activeCase.spinId;
          state.dismissedCaseId = null;
        }
        if (!activeCase) {
          state.lastSeenCaseId = null;
          state.lastSeenSpinId = null;
          state.lastSeenRespinKey = null;
        }
      }

      const prevOpenHole = state.room ? (getSortedHoles(state.room).find((h) => !h.evaluated) || null) : null;
      const hadRoom = Boolean(state.room);
      state.room = data;
      const realPlayer = state.playerId ? state.room?.players?.[state.playerId] : null;
      if (realPlayer?.isAdmin === false) {
        unmarkRoomAsHost(roomCode);
        state.isPinHost = false;
      } else {
        state.isPinHost = !state.backupLinkSession && isLocalHostFor(roomCode, state.playerId, data.meta);
      }
      if (realPlayer?.removed && (!state.isPinHost || state.playerId !== data.meta?.hostPlayerId)) {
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
      if (state.viewedHoleId && !data.holes?.[state.viewedHoleId]) {
        state.viewedHoleId = null;
      }
      if (state.unlockedPastHoleId && (!data.holes?.[state.unlockedPastHoleId] || !data.holes[state.unlockedPastHoleId]?.evaluated)) {
        state.unlockedPastHoleId = null;
      }
      if (!state.expandedHoleId) {
        const nextOpen = holes.find((h) => !h.evaluated) || holes[0];
        state.expandedHoleId = nextOpen ? nextOpen.id : null;
      }
      const nextOpenHole = holes.find((h) => !h.evaluated) || null;
      const prevTrackedOpenId = state.lastOpenHoleId || prevOpenHole?.id || null;
      if (
        prevTrackedOpenId &&
        data.holes?.[prevTrackedOpenId]?.evaluated &&
        nextOpenHole &&
        nextOpenHole.id !== prevTrackedOpenId
      ) {
        if (state.viewedHoleId === prevTrackedOpenId || !state.viewedHoleId || !state.isHost) {
          state.viewedHoleId = nextOpenHole.id;
          state.unlockedPastHoleId = null;
        }
      } else if (state.initialSnapshotDone && !prevTrackedOpenId && nextOpenHole) {
        // Neues Extra-Loch (z. B. nach „Turnier wieder öffnen“) oder erstes Loch angelegt -> automatisch dorthin wechseln
        state.viewedHoleId = nextOpenHole.id;
        state.unlockedPastHoleId = null;
      }
      state.lastOpenHoleId = nextOpenHole ? nextOpenHole.id : null;
      if (!state.viewedHoleId) {
        const nextOpen = nextOpenHole || holes[holes.length - 1] || null;
        state.viewedHoleId = nextOpen ? nextOpen.id : null;
      }

      if (!initialSnapshotSettled) {
        saveSession(roomCode, state.playerId, state.backupLinkSession);
        initialSnapshotSettled = true;
        resolveInitialSnapshot(true);
      }
      // Globale Karten-Benachrichtigung (z. B. Zeitbombe-Explosion / Sofortkarte)
      const cardNotice = data.cardsState?.lastNotice || null;
      if (state.initialSnapshotDone && cardNotice?.id && cardNotice.id !== state.lastSeenCardNoticeId) {
        state.lastSeenCardNoticeId = cardNotice.id;
        showBanner(cardNotice.title || "🃏 Karte", cardNotice.text || "", Boolean(cardNotice.danger));
        triggerFeedback(cardNotice.danger ? "danger" : "gold");
      } else if (!state.initialSnapshotDone && cardNotice?.id) {
        state.lastSeenCardNoticeId = cardNotice.id;
      }

      showAppScreen();
      renderAll();
      syncCourtOverlay();
      syncRuleDraftOverlay();
      syncGatheringOverlay();
      syncFinaleOverlay();
      syncHandOverflowOverlay();
      syncCardChallengeOverlay();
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
        state.viewedHoleId = null;
        state.lastOpenHoleId = null;
        state.unlockedPastHoleId = null;
        state.adminPlayersExpanded = false;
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
  if (offlineBannerTimer) {
    clearTimeout(offlineBannerTimer);
    offlineBannerTimer = null;
  }
  resetLeafletSession();
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }
  state.adminPlayersExpanded = false;
  state.showAllFifoPool = false;
  state.viewedHoleId = null;
  state.unlockedPastHoleId = null;
  state.dismissedRuleDraftId = null;
  state.ruleDraftOpenManual = false;
  state.lastSeenRuleDraftId = null;
  state.selectedRuleDraftOptionId = null;
  state.ruleDraftInput = "";
  state.renderedRuleDraftKey = null;
  state.finaleOpenManual = false;
  state.dismissedFinaleAt = null;
  state.renderedFinaleKey = null;
  state.stechenDraftTieKey = null;
  state.stechenDraftIds = [];
  state.renderedHandOverflowKey = null;
  state.overflowPlayFlowActive = false;
  state.seenHandCardUids = new Set();
  state.handCardsSeeded = false;
  wheelFinalizeErrorSpinId = null;
  hideRuleDraftOverlay();
  hideFinaleOverlay();
  hideHandOverflowOverlay();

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
  checkInFeedKeys.clear();
  state.pinMode = null;
  state.isLocatingMap = false;
  state.mapSearchQuery = "";
  state.mapSearchResults = [];
  state.rejoinCandidates = [];
  state.selectedRejoinPid = null;
  state.rejoinCodeChecked = null;
  state.courtOpenManual = false;
  state.dismissedCaseId = null;
  state.dismissedCourtKey = null;
  state.lastSeenCaseId = null;
  state.lastSeenSpinId = null;
  state.lastSeenRespinKey = null;
  state.renderedCourtKey = null;
  state.renderedGatheringKey = null;
  state.renderedChallengeKey = null;
  closeModal();
  hideCourtOverlay();
  hideGatheringOverlay();
  hideCardChallengeOverlay();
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
  const pending = activePendingRejoin || loadPendingRejoin();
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
    const createdAt = serverNow();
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
          isAdmin: true,
          activeDeviceToken: getDeviceToken(),
          backupToken: generateBackupToken()
        }
      },
      holes: {},
      fifo: { active: [] },
      court: { activeCase: null, history: {} },
      liveFeed: {
        [generateId("ev")]: {
          ts: createdAt,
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
  if (state.joinMode === "existing") {
    if (state.selectedRejoinPid) return submitRejoinRequest();
    return loadRejoinCandidates($("#join-code")?.value || "");
  }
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
    if (room.meta?.status === "finished") {
      return setAuthError("Dieses Turnier ist bereits beendet — ein neuer Beitritt ist nicht mehr möglich.");
    }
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
      ts: serverNow(),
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

let inGamePinAttempts = 0;
let inGamePinLockedUntil = 0;

function setInGamePinError(msg) {
  const errEl = $("#in-game-pin-error");
  if (!errEl) return;
  errEl.textContent = msg || "";
  errEl.classList.toggle("hidden", !msg);
}

async function handleInGameHostPinUnlock(e) {
  e.preventDefault();
  setInGamePinError("");
  if (!state.roomCode || !state.playerId || !state.room?.meta) {
    return setInGamePinError("Kein aktiver Raum gefunden.");
  }
  const now = Date.now();
  if (inGamePinLockedUntil > now) {
    const secs = Math.max(1, Math.ceil((inGamePinLockedUntil - now) / 1000));
    return setInGamePinError(`Zu viele Fehlversuche. Bitte ${secs} s warten.`);
  }

  const input = $("#in-game-host-pin");
  const pin = input ? input.value.trim() : "";
  if (!/^\d{4}$/.test(pin)) {
    return setInGamePinError("Bitte die 4-stellige Admin-PIN eingeben.");
  }

  const expectedPin = String(state.room.meta.adminPin || "");
  if (!expectedPin || expectedPin !== pin) {
    inGamePinAttempts += 1;
    if (input) input.value = "";
    if (inGamePinAttempts >= 5) {
      inGamePinLockedUntil = Date.now() + 30000;
      inGamePinAttempts = 0;
      return setInGamePinError("Zu viele Fehlversuche. Bitte 30 s warten.");
    }
    return setInGamePinError(`Falsche Admin-PIN (${inGamePinAttempts}/5).`);
  }

  inGamePinAttempts = 0;
  inGamePinLockedUntil = 0;

  const myPlayer = state.room.players?.[state.playerId];
  if (!myPlayer || myPlayer.removed) {
    return setInGamePinError("Dein Spielerprofil ist nicht aktiv.");
  }

  if (!myPlayer.isAdmin) {
    const tx = await fb.runTransaction(roomRef(`players/${state.playerId}`), (curr) => {
      if (!curr || curr.removed) return;
      if (curr.isAdmin) return curr;
      return { ...curr, isAdmin: true };
    });
    if (!tx.committed) {
      throw new Error("Admin-Status konnte nicht gespeichert werden.");
    }
  }

  state.backupLinkSession = false;
  state.isPinHost = true;
  markRoomAsHost(state.roomCode, state.playerId, state.room.meta.createdAt);
  saveSession(state.roomCode, state.playerId, false);
  syncHostStatus({ announce: false });

  await addFeedAfterCommit("admin", `${myPlayer.name || "Spieler"} hat Host-/Admin-Rechte per PIN übernommen.`, true);
  closeModal();
  renderAll();
  triggerFeedback("gold");
  showToast("Admin-/Host-Modus aktiviert.", "success");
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

    await clearPendingRejoinForManualEntry();
    const hostId = meta.hostPlayerId;
    const hostPlayerSnap = await fb.get(fb.ref(fb.db, `rooms/${roomCode}/players/${hostId}`));
    if (!hostPlayerSnap.exists()) return setAuthError("Das Host-Spielerprofil wurde nicht gefunden.");
    const hostPlayer = hostPlayerSnap.val();
    if (hostPlayer?.removed) {
      return setAuthError("Dieses Host-Spielerprofil wurde entfernt. Bitte lass dich zuerst von einem aktiven Admin zurückholen.");
    }
    if (hostPlayer?.isAdmin !== true) {
      await fb.update(fb.ref(fb.db, `rooms/${roomCode}/players/${hostId}`), { isAdmin: true });
    }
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

async function redirectBackupLinkToRejoin(
  roomCode,
  playerId,
  message = "Backup-Link ungültig oder ohne Token. Bitte Gerätewechsel für deinen Spieler anfragen."
) {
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
  showToast(message, "error");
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
    if (control.id === "join-name") control.required = !isExisting;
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
      createdAt: serverNow(),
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
        try {
          await fb.set(reqRef, null);
        } catch (error) {
          console.error("Erfolgreicher Gerätewechsel-Request konnte nicht entfernt werden:", error);
          showToast("Gerätewechsel erfolgreich; Anfrage konnte nicht aus dem Raum entfernt werden.", "error");
        }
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
  state.isPinHost = isRoomHost(roomCode, playerId);
  state.backupLinkSession = false;
  syncHostStatus({ announce: false });
  await subscribeRoom(roomCode);
}

async function cancelPendingRejoin() {
  const pending = activePendingRejoin || loadPendingRejoin();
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
    return `
      <div class="rejoin-banner-card">
        <div>
          <div class="text-sm"><strong>🔄 Gerätewechsel: ${escapeHtml(request.targetName)}</strong>${target?.isAdmin ? ` <span class="badge badge-gold">Admin</span>` : ""}</div>
          <div class="text-xs muted">${request.note ? `${escapeHtml(request.note)} · ` : ""}${formatTime(request.createdAt)}</div>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary btn-sm" data-action="rejoin-decide" data-req-id="${escapeHtml(String(request.reqId))}" data-approve="1">Annehmen</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="rejoin-decide" data-req-id="${escapeHtml(String(request.reqId))}" data-approve="0">Ablehnen</button>
        </div>
      </div>
    `;
  }).join("");
}

async function decideRejoinRequest(reqId, approve) {
  if (!state.isHost) return false;
  const request = state.room?.rejoinRequests?.[reqId];
  if (!request || request.status !== "pending") return false;

  const roomSnap = await fb.get(roomRef());
  const latestRoom = roomSnap.val();
  const latestRequest = latestRoom?.rejoinRequests?.[reqId];
  const target = latestRoom?.players?.[request.targetPid];
  if (!latestRequest || latestRequest.status !== "pending") return false;
  if (!target || target.removed) {
    await fb.set(roomRef(`rejoinRequests/${reqId}`), null);
    showToast("Spieler existiert nicht mehr oder wurde entfernt.", "error");
    return true;
  }

  const approverName = latestRoom?.players?.[state.playerId]?.name || "Admin";
  if (!state.isHost) return false;
  let decisionApplied = false;
  const decisionTx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    const currentRequest = curr?.rejoinRequests?.[reqId];
    const currentTarget = curr?.players?.[request.targetPid];
    if (!currentRequest || currentRequest.status !== "pending" ||
        !currentTarget || currentTarget.removed) return;
    currentRequest.status = approve ? "approved" : "rejected";
    currentRequest.decidedAt = serverNow();
    currentRequest.decidedBy = approverName;
    if (approve) currentTarget.activeDeviceToken = currentRequest.deviceToken;
    decisionApplied = true;
    return curr;
  });
  if (!decisionTx.committed || !decisionApplied) return false;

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
  const meta = getDrinkMeta(drinkCategory);
  const finalPar = Math.min(15, Math.max(1, Number(par) || meta.par));
  const finalDeckel = Math.min(15, Math.max(1, Number(deckel) || meta.deckel));
  const id = generateId("h");
  let nextOrder = 1;

  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    const existingHoles = getSortedHoles(room);
    const maxOrder = existingHoles.reduce((max, item) => Math.max(max, Number(item.order ?? item.number) || 0), 0);
    nextOrder = Math.max(existingHoles.length, maxOrder) + 1;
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
    room.holes = room.holes || {};
    room.holes[id] = payload;
    return room;
  });
  if (!tx.committed) return;

  await addFeed("hole", `Loch ${nextOrder} angelegt: ${name.trim()} (${meta.label}, Par ${finalPar}).`, true);
  state.expandedHoleId = id;
  state.viewedHoleId = id;
  state.unlockedPastHoleId = null;
  showToast(`Loch ${nextOrder} hinzugefügt`, "success");
}

async function setHoleCoords(holeId, lat, lng) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Karten-Pins ändern.", "error");
    return;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  if (!h) return;
  await fb.update(roomRef(`holes/${holeId}`), { lat, lng });
  await addFeed("hole", `Karten-Pin für Loch ${h.order ?? h.number} (${h.name}) gesetzt.`, true);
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
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return;
  }
  const existing = getSortedHoles(state.room);
  const maxOrder = existing.reduce((max, item) => Math.max(max, Number(item.order ?? item.number) || 0), 0);
  const startOrder = Math.max(existing.length, maxOrder);
  const updates = {};
  TEST_HOLES.forEach((t, idx) => {
    const id = generateId("h");
    updates[`holes/${id}`] = {
      order: startOrder + idx + 1,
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
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  if (!h) return;
  if (h.evaluated || state.room?.meta?.routeLocked) {
    showToast("Ausgewertete oder gesperrte Löcher können nicht gelöscht werden.", "error");
    return;
  }
  const confirmed = await confirmCriticalAction({
    title: `Loch ${h.order ?? h.number} löschen?`,
    message: `„${h.name}“ wird dauerhaft entfernt. Die übrigen Löcher werden neu nummeriert.`,
    secondTitle: "Loch endgültig löschen?",
    secondMessage: `Bist du wirklich sicher, dass Loch ${h.order ?? h.number} („${h.name}“) gelöscht werden soll?`,
    confirmText: "Endgültig löschen"
  });
  if (!confirmed) return;
  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return;
  }
  let deletedName = h.name;
  let failure = null;
  let remainingIds = [];
  let fallbackExpandedId = null;

  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    const currHole = room.holes?.[holeId];
    if (!currHole) {
      failure = "missing";
      return;
    }
    if (currHole.evaluated || room.meta?.routeLocked) {
      failure = "locked";
      return;
    }
    deletedName = currHole.name;
    delete room.holes[holeId];
    const remaining = getSortedHoles(room);
    remaining.forEach((item, idx) => {
      room.holes[item.id].order = idx + 1;
    });
    remainingIds = remaining.map((item) => item.id);
    if (room.meta?.currentHoleId === holeId) {
      room.meta.currentHoleId = remaining.find((item) => !item.evaluated)?.id || remaining[0]?.id || null;
    }
    fallbackExpandedId = remaining.find((item) => !item.evaluated)?.id ||
      remaining[remaining.length - 1]?.id ||
      null;
    return room;
  });
  if (!tx.committed) {
    if (failure === "locked") showToast("Ausgewertete oder gesperrte Löcher können nicht gelöscht werden.", "error");
    return;
  }

  if (state.unlockedPastHoleId === holeId) state.unlockedPastHoleId = null;
  if (state.expandedHoleId === holeId || !remainingIds.includes(state.expandedHoleId)) {
    state.expandedHoleId = fallbackExpandedId;
  }
  if (state.viewedHoleId === holeId || !remainingIds.includes(state.viewedHoleId)) {
    state.viewedHoleId = fallbackExpandedId;
  }
  await addFeed("hole", `Loch „${deletedName}“ wurde gelöscht.`, true);
  showToast("Loch entfernt", "success");
}

async function checkInHole(holeId) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p || p.paused || p.removed) return false;
  const openHole = getSortedHoles(state.room).find((x) => !x.evaluated) || null;
  if (!openHole || openHole.id !== holeId) {
    showToast("Check-in ist nur am aktuell offenen Live-Loch möglich.", "error");
    return false;
  }
  const feedKey = `${state.roomCode}:${holeId}:${pid}`;
  const now = serverNow();
  let shouldAddFeed = false;
  let committedOrder = h.order ?? h.number;
  let committedHoleName = h.name;
  let committedPlayerName = p.name;
  let starterCardDealt = null;
  let failure = null;

  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    shouldAddFeed = false;
    starterCardDealt = null;
    failure = null;
    const hole = room.holes?.[holeId];
    const player = room.players?.[pid];
    if (!hole || !player || player.paused || player.removed) {
      failure = "invalid";
      return;
    }
    const currOpenHole = getSortedHoles(room).find((x) => !x.evaluated) || null;
    if (!currOpenHole || currOpenHole.id !== holeId || hole.evaluated) {
      failure = "closed";
      return;
    }
    hole.checkIns = hole.checkIns || {};
    shouldAddFeed = !hole.checkIns[pid] && !checkInFeedKeys.has(feedKey);
    hole.checkIns[pid] = { ts: now };
    hole.started = true;
    room.meta = room.meta || {};
    room.meta.currentHoleId = holeId;
    if (room.meta.status === "setup") {
      room.meta.status = "live";
    }
    // Startkarte (Etappe 3): Jeder Spieler bekommt beim 1. Check-in (auch Spät-Einsteiger) genau 1 Karte aus dem Starter-Pool
    const cardsOn = (room.settings?.cardsEnabled ?? DEFAULT_SETTINGS.cardsEnabled) === true;
    if (cardsOn && !player.starterCardGiven) {
      const starter = drawStarterCard(room.settings);
      if (starter) {
        player.handCards = [...toArray(player.handCards), starter];
        starterCardDealt = starter;
      }
      player.starterCardGiven = true;
    }
    committedOrder = hole.order ?? hole.number;
    committedHoleName = hole.name;
    committedPlayerName = player.name || p.name;
    return room;
  });

  if (!tx.committed) {
    if (failure === "closed") {
      showToast("Dieses Loch wurde inzwischen bereits ausgewertet.", "error");
    }
    return false;
  }
  if (shouldAddFeed) {
    checkInFeedKeys.add(feedKey);
    await addFeedAfterCommit("checkin", `${committedPlayerName} hat an Loch ${committedOrder} (${committedHoleName}) eingecheckt.`, false, { targetPlayerIds: [pid] });
  }
  triggerFeedback("gold");
  if (starterCardDealt) {
    const def = getCardDef(starterCardDealt.cardId);
    showToast(`Eingecheckt · Startkarte: ${def?.icon || "🃏"} ${def?.title || "Karte"}`, "success");
  } else {
    showToast(`Eingecheckt: ${committedHoleName}`, "success");
  }

  await activateQueuedRuleIfDue(holeId);
}

async function lockScore(holeId, { actualSips, skipped = false, isLateCatchup = false }) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return false;

  let committedScore = null;
  let committedOrder = h.order ?? h.number;
  let committedName = p.name;
  let allesResult = null;
  let lateCatchupCommitted = false;

  const scoreTx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    committedScore = null;
    allesResult = null;
    lateCatchupCommitted = false;
    const hole = room.holes?.[holeId];
    const player = room.players?.[pid];
    if (!hole || !player || player.paused || player.removed || hole.scores?.[pid]?.locked === true) return;

    const currentOpenHole = getSortedHoles(room).find((x) => !x.evaluated) || null;
    const isCurrentOpenHole = Boolean(currentOpenHole && currentOpenHole.id === holeId && !hole.evaluated);
    const isAllowedLateCatchup = Boolean(
      isLateCatchup &&
      hole.evaluated &&
      Number(player.joinedAt || 0) > Number(hole.evaluatedAt || 0)
    );
    if (!isCurrentOpenHole && !isAllowedLateCatchup) return;

    const usedHistoryIds = new Set();
    for (const [otherId, otherHole] of Object.entries(room.holes || {})) {
      if (otherId === holeId) continue;
      const sc = otherHole?.scores?.[pid];
      if (!sc?.locked) continue;
      toArray(sc.wheelHandicapHistoryIds).forEach((id) => usedHistoryIds.add(id));
      toArray(sc.forfeitedHandicapIds).forEach((id) => usedHistoryIds.add(id));
    }

    const activeHandicapIds = isCurrentOpenHole
      ? toArray(player.activeThisHole?.wheelHandicapHistoryIds).filter((id) => !usedHistoryIds.has(id))
      : [];
    const cardPreload = isCurrentOpenHole ? (Number(player.activeThisHole?.cardHandicap) || 0) : 0;
    const preload = isCurrentOpenHole ? (cardPreload + activeHandicapIds.length) : 0;
    const hasGegenwind = Boolean(isCurrentOpenHole && toArray(player.activeThisHole?.curses).includes("gegenwind"));
    const schluckRabatt = Boolean(isCurrentOpenHole && player.activeThisHole?.schluckRabatt);
    const parSaver = Boolean(isCurrentOpenHole && player.activeThisHole?.parSaver);
    const finalSips = skipped ? 0 : Math.max(1, Number(actualSips) || 1);
    const effectiveScore = skipped
      ? calcSkipScore(hole.deckel)
      : calcHoleDrinkScore({
          actualSips: finalSips,
          preloadApplied: preload,
          par: hole.par,
          deckel: hole.deckel,
          drinkCategory: hole.drinkCategory,
          hasGegenwind,
          schluckRabatt,
          parSaver
        });

    const now = serverNow();
    const scoreData = {
      actualSips: finalSips,
      preloadApplied: skipped ? 0 : preload,
      originalPreload: preload,
      wheelHandicapHistoryIds: skipped ? [] : activeHandicapIds,
      forfeitedHandicapIds: skipped ? activeHandicapIds : [],
      hasGegenwind,
      schluckRabatt,
      parSaver,
      lateCatchup: isAllowedLateCatchup,
      skipped: Boolean(skipped),
      kulanzSkip: false,
      fullSpill: false,
      deliberateSpill: false,
      locked: true,
      effectiveScore,
      crown: false,
      lockedAt: now
    };
    hole.scores = hole.scores || {};
    hole.scores[pid] = scoreData;

    // Alles oder Nichts (Pool 3 Wette): Par oder besser -> -2 Bonus; Über Par -> +1 extra
    if (isCurrentOpenHole && player.activeThisHole?.allesOderNichts) {
      player.activeThisHole.allesOderNichts = false;
      if (!skipped && effectiveScore <= 0) {
        player.cardBonuses = [
          ...toArray(player.cardBonuses),
          {
            id: generateId("cb"),
            cardId: "alles_oder_nichts",
            label: `🔥 Alles oder Nichts (Loch ${hole.order ?? hole.number})`,
            points: -2,
            ts: now
          }
        ];
        allesResult = "win";
      } else {
        const histId = generateId("ch");
        player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + 1;
        room.court = room.court || {};
        room.court.history = room.court.history || {};
        room.court.history[histId] = {
          ts: now,
          accusedId: pid,
          playerName: player.name || p.name,
          accuserId: pid,
          reason: `Alles oder Nichts (Loch ${hole.order ?? hole.number})`,
          resolutionType: "card_bet",
          label: "🔥 Alles oder Nichts → +1",
          emoji: "🔥",
          appliedSummary: "Over-Par bei Alles oder Nichts → +1 Strafpunkt.",
          penaltyPointsAdded: 1,
          holeId,
          resolvedBy: "Karte",
          undone: false
        };
        allesResult = "lose";
      }
    }

    lateCatchupCommitted = isAllowedLateCatchup;
    committedScore = scoreData;
    committedOrder = hole.order ?? hole.number;
    committedName = player.name || p.name;
    return room;
  });
  if (!scoreTx.committed || !committedScore) {
    showToast("Dieses Loch ist bereits gesperrt.", "error");
    return false;
  }

  setDraftSips(holeId, null, pid);
  const summary = skipped
    ? `Skip (${formatScore(committedScore.effectiveScore)})`
    : `${committedScore.actualSips} ${committedScore.actualSips === 1 ? "Schluck" : "Schlücke"} (${formatScore(committedScore.effectiveScore)})`;
  await addFeedAfterCommit(
    "score",
    `${committedName} · Loch ${committedOrder}${lateCatchupCommitted ? " (nachgeholt)" : ""}: ${summary}`,
    false,
    { targetPlayerIds: [pid] }
  );
  if (allesResult === "win") {
    await addFeedAfterCommit("score", `🔥 ${committedName} gewinnt „Alles oder Nichts“ (−2 Bonus)!`, false, { playerId: pid });
  } else if (allesResult === "lose") {
    await addFeedAfterCommit("score", `🔥 ${committedName} verliert „Alles oder Nichts“ (+1 Punkt).`, false, { playerId: pid });
  }
  triggerFeedback("green");
  showToast(`Loch ${committedOrder} gespeichert`, "success");

  if (!lateCatchupCommitted) {
    await activateQueuedRuleIfDue(holeId);
    await evaluateHoleIfReady(holeId, false);
  }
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
    const pendingBunkerHolders = Object.values(state.room?.players || {})
      .filter((p) => p && !p.removed && !p.paused && p.pendingBunkerCard)
      .map((p) => p.name);
    const bunkerWarn = pendingBunkerHolders.length > 0
      ? ` Achtung: ${pendingBunkerHolders.join(", ")} ${pendingBunkerHolders.length === 1 ? "hat" : "haben"} noch eine offene Bunker-Strafe, die beim Lochwechsel verfällt.`
      : "";
    const confirmed = await confirmCriticalAction({
      title: `Loch ${hole.order ?? hole.number} vorzeitig auswerten?`,
      message: `Die Auswertung schließt das Loch sofort für alle ab und legt Loch-Boss und Kronen fest.${bunkerWarn}`,
      secondTitle: "Wirklich jetzt auswerten?",
      secondMessage: "Spieler ohne Score können danach nicht mehr regulär eintragen. Auswertung wirklich starten?",
      confirmText: "Endgültig auswerten"
    });
    if (!confirmed) return;
    if (!state.isHost) {
      showToast("Admin-Rechte fehlen.", "error");
      return;
    }
  }

  const hasValidScore = (score) =>
    score?.locked === true &&
    score.actualSips != null &&
    Number.isFinite(Number(score.actualSips)) &&
    score.effectiveScore != null &&
    Number.isFinite(Number(score.effectiveScore));
  let fallbackActivation = null;
  let draftCreatedInfo = null;
  let noRulesAvailable = false;
  let windschattenHits = [];
  let bombExplosions = [];
  let instantCardFeeds = [];

  const txRes = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    if (curr.meta?.status === "finished") return;
    const hole = curr.holes?.[holeId];
    if (!hole || hole.evaluated) return;
    const activePlayers = Object.entries(curr.players || {})
      .filter(([, player]) => player && !player.removed && !player.paused)
      .map(([id]) => id);
    if (!activePlayers.length) return;
    hole.scores = hole.scores || {};
    if (!force && !activePlayers.every((id) => hasValidScore(hole.scores[id]))) return;
    hole.participantIds = activePlayers;

    const now = serverNow();
    const history = curr.court?.history || {};
    const contenders = activePlayers
      .map((id) => ({ id, score: hole.scores[id] }))
      .filter(({ score }) =>
        hasValidScore(score) &&
        Number(score.actualSips) > 0 &&
        !score.skipped &&
        !score.kulanzSkip &&
        !score.fullSpill &&
        !score.deliberateSpill
      )
      .map(({ id, score }) => ({
        id,
        effSips: Number(score.actualSips) + calcEffectiveScorePreload(score, history)
      }));
    const minSips = contenders.length > 0 ? Math.min(...contenders.map((item) => item.effSips)) : null;
    const winners = minSips === null
      ? []
      : contenders.filter((item) => item.effSips === minSips).map((item) => item.id);
    hole.bossId = winners.length > 0 ? cryptoPick(winners) : null;
    Object.keys(hole.scores).forEach((pid) => {
      if (hole.scores[pid]) hole.scores[pid].crown = winners.includes(pid);
    });
    fallbackActivation = null;
    draftCreatedInfo = null;
    noRulesAvailable = false;
    windschattenHits = [];
    bombExplosions = [];
    instantCardFeeds = [];

    const currOrder = Number(hole.order ?? hole.number) || 0;
    const sortedHolesInTx = getSortedHoles(curr);
    const nextHoleObj = sortedHolesInTx.find((other) => other && (Number(other.order ?? other.number) || 0) > currOrder) || null;
    const hasNextHole = Boolean(nextHoleObj);
    const cardsOn = (curr.settings?.cardsEnabled ?? DEFAULT_SETTINGS.cardsEnabled) === true;

    // 1) Kronen atomar vergeben
    winners.forEach((wid) => {
      if (curr.players?.[wid]) {
        curr.players[wid].crowns = (Number(curr.players[wid].crowns) || 0) + 1;
      }
    });

    // 2) Windschatten-Prüfung (Ziel unter Par -> Mulligan-Kopie)
    if (cardsOn) {
      activePlayers.forEach((playerId) => {
        const currP = curr.players?.[playerId];
        const wsTargetId = currP?.activeThisHole?.windschattenFrom?.targetId;
        if (!wsTargetId) return;
        const targetScore = hole.scores?.[wsTargetId];
        if (
          targetScore?.locked &&
          !targetScore.skipped &&
          !targetScore.kulanzSkip &&
          !targetScore.fullSpill &&
          !targetScore.deliberateSpill &&
          Number(targetScore.effectiveScore) < 0
        ) {
          const mulliganCard = createCardInstance("mulligan");
          if (mulliganCard) {
            currP.handCards = [...toArray(currP.handCards), mulliganCard];
            windschattenHits.push({ playerId, playerName: currP.name || "Spieler", targetName: curr.players?.[wsTargetId]?.name || "Ziel" });
          }
        }
      });
    }

    // 3) Zeitbomben-Zünder prüfen (bei JEDER Loch-Auswertung, age 0->0%, 1->25%, 2->40%, 3+->50% Cap)
    curr.cardsState = curr.cardsState || {};
    if ((Number(curr.cardsState.bombCooldownHoles) || 0) > 0) {
      curr.cardsState.bombCooldownHoles = Math.max(0, Number(curr.cardsState.bombCooldownHoles) - 1);
    }
    Object.entries(curr.players || {}).forEach(([playerId, currP]) => {
      if (!currP || currP.removed) return;
      const cards = toArray(currP.handCards);
      if (!cards.some((c) => c?.cardId === "zeitbombe")) return;
      const nextCards = [];
      for (const card of cards) {
        if (!card || card.cardId !== "zeitbombe") {
          if (card) nextCards.push(card);
          continue;
        }
        const age = Math.max(0, Number(card.age) || 0);
        const chance = getBombDetonationChance(age);
        const exploded = chance > 0 && cryptoRandInt(1, 100) <= chance;
        if (exploded) {
          const histId = generateId("ch");
          currP.penaltiesTotal = (Number(currP.penaltiesTotal) || 0) + 1;
          curr.court = curr.court || {};
          curr.court.history = curr.court.history || {};
          curr.court.history[histId] = {
            ts: now,
            accusedId: playerId,
            playerName: currP.name || "Spieler",
            accuserId: playerId,
            reason: "💣 Zeitbombe explodiert",
            resolutionType: "bomb",
            label: "💥 Zeitbombe → +1",
            emoji: "💥",
            appliedSummary: "Die geheime Zeitbombe ist explodiert (+1 Strafpunkt).",
            penaltyPointsAdded: 1,
            holeId,
            resolvedBy: "Zeitbombe",
            undone: false
          };
          curr.cardsState.bombCooldownHoles = 1;
          bombExplosions.push({ playerId, playerName: currP.name || "Spieler" });
        } else {
          nextCards.push({
            ...card,
            age: age + 1,
            lastPassedHoleId: null,
            lastPassedFrom: null
          });
        }
      }
      currP.handCards = nextCards;
    });
    if (bombExplosions.length > 0) {
      const names = bombExplosions.map((b) => b.playerName).join(", ");
      curr.cardsState.lastNotice = {
        id: generateId("cn"),
        title: "💥 BOOM! Zeitbombe explodiert!",
        text: `Die Bombe ging bei ${names} hoch (+1 Strafpunkt)!`,
        danger: true,
        ts: now
      };
    }

    // 4) FIFO-Wahlfenster öffnen (wenn fifoMaxRules >= 1)
    const maxSlots = Number(curr.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules) || 0;
    if (maxSlots > 0) {
      if (curr.queuedRule) {
        fallbackActivation = activateQueuedRuleInRoomTx(curr, holeId, true);
      }
      if (hasNextHole && !curr.ruleDraft) {
        const { options, didResetUsedIds } = pickFifoOptions(curr, 3);
        if (didResetUsedIds) {
          curr.rulesState = { ...(curr.rulesState || {}), usedRuleIds: [] };
        }
        if (options.length > 0) {
          const chooserId = hole.bossId || curr.meta?.hostPlayerId || null;
          const chooserName = (chooserId && curr.players?.[chooserId]?.name) || "Host";
          curr.ruleDraft = {
            draftId: generateId("draft"),
            sourceHoleId: holeId,
            sourceHoleOrder: currOrder,
            chooserId,
            chooserName,
            options,
            createdAt: now
          };
          draftCreatedInfo = curr.ruleDraft;
        } else {
          noRulesAvailable = true;
        }
      }
    }

    // 5) Daumen-Master weiterrotieren & Trink-Buddies automatisch neu auslosen
    const activeFifoList = toArray(curr.fifo?.active);
    if (activeFifoList.length > 0 && hasNextHole) {
      let fifoMutated = false;
      const updatedFifo = activeFifoList.map((entry) => {
        if (!entry) return entry;
        const def = getFifoRule(entry.ruleId);
        if (def?.special === "thumb" && activePlayers.length > 0) {
          const curIdx = activePlayers.indexOf(entry.thumbMasterId);
          const nextMaster = activePlayers[(curIdx + 1) % activePlayers.length];
          fifoMutated = true;
          return { ...entry, thumbMasterId: nextMaster };
        }
        if (def?.special === "buddies" && activePlayers.length >= 2) {
          fifoMutated = true;
          return { ...entry, buddyGroups: buildBuddyPairs(activePlayers) };
        }
        return entry;
      });
      if (fifoMutated) {
        curr.fifo = { ...(curr.fifo || {}), active: updatedFifo };
      }
    }

    // Unbeantwortete Karten-Challenges vom abgeschlossenen Loch bereinigen (Bunker/Schlag-Diebstahl noch anwenden)
    if (curr.cardChallenges) {
      for (const [cid, ch] of Object.entries(curr.cardChallenges)) {
        if (!ch || ch.status !== "pending") continue;
        if (ch.holeId === holeId) {
          if (ch.cardId === "bunker_strafe" || ch.cardId === "schlag_diebstahl") {
            applyChallengeEffectInTx(curr, ch, now);
          }
          delete curr.cardChallenges[cid];
        }
      }
    }

    hole.evaluated = true;
    hole.evaluatedAt = now;
    hole.ruleStepDone = true;
    hole.winnerIds = winners;

    // 6) 3-Phasen-Bucket-Shift, offene alte Bunker-Strafen verfallen lassen & Runden-Flags leeren
    Object.values(curr.players || {}).forEach((currP) => {
      if (currP && currP.pendingBunkerCard) {
        currP.pendingBunkerCard = null;
      }
    });
    activePlayers.forEach((playerId) => {
      const currP = curr.players?.[playerId];
      if (!currP || currP.removed || currP.paused) return;
      const unconsumedIds = !hole.scores?.[playerId]?.locked
        ? toArray(currP.activeThisHole?.wheelHandicapHistoryIds)
        : [];
      const shifted = computeShiftedBuckets(currP);
      if (unconsumedIds.length > 0) {
        for (const uid of unconsumedIds) {
          if ((Number(shifted.pendingNextHole.wheelHandicap) || 0) < 1) {
            shifted.pendingNextHole.wheelHandicap = (Number(shifted.pendingNextHole.wheelHandicap) || 0) + 1;
            shifted.pendingNextHole.wheelHandicapHistoryIds = [...toArray(shifted.pendingNextHole.wheelHandicapHistoryIds), uid];
          } else {
            shifted.pendingAfterNext.wheelHandicap = (Number(shifted.pendingAfterNext.wheelHandicap) || 0) + 1;
            shifted.pendingAfterNext.wheelHandicapHistoryIds = [...toArray(shifted.pendingAfterNext.wheelHandicapHistoryIds), uid];
          }
        }
      }
      curr.players[playerId] = {
        ...currP,
        ...shifted,
        playedCardThisHole: false,
        bombPassedThisHole: false
      };
    });

    // 7) Schritt 5: Sequenzielles Kartenziehen (wenn cardsEnabled && nächstes Loch existiert)
    // Reihenfolge: Erst Loch-Sieger (Pool 1), dann übrige aktive Spieler nach aktuellem Gesamtranking
    if (cardsOn && hasNextHole) {
      const standingsNow = computeStandings(curr).filter((r) => !r.paused && !r.removed);
      const rankedIds = standingsNow.map((r) => r.id);
      const orderedDrawIds = [
        ...winners.filter((id) => activePlayers.includes(id)),
        ...rankedIds.filter((id) => activePlayers.includes(id) && !winners.includes(id))
      ];
      for (const drawPid of orderedDrawIds) {
        const drawPlayer = curr.players?.[drawPid];
        if (!drawPlayer || drawPlayer.removed || drawPlayer.paused) continue;
        const drawn = drawCardForPlayer(curr, drawPid, {
          isHoleWinner: winners.includes(drawPid),
          holeOrder: currOrder,
          standings: standingsNow
        });
        if (!drawn) continue;
        const def = getCardDef(drawn.cardId);
        if (!def) continue;
        if (def.instant === "immediate") {
          const pts = def.id === "albatross" ? -2 : -1;
          drawPlayer.cardBonuses = [
            ...toArray(drawPlayer.cardBonuses),
            {
              id: generateId("cb"),
              cardId: def.id,
              label: `${def.icon} ${def.title} (nach Loch ${currOrder})`,
              points: pts,
              ts: now
            }
          ];
          instantCardFeeds.push({
            playerId: drawPid,
            playerName: drawPlayer.name || "Spieler",
            title: `${def.icon} ${def.title}`,
            pts
          });
        } else if (def.instant === "target_prompt") {
          drawPlayer.pendingBunkerCard = {
            uid: drawn.uid,
            cardId: def.id,
            holeId: nextHoleObj.id,
            acquiredAt: now
          };
        } else {
          if (def.id === "zeitbombe") {
            // Nach dem 1. Loch nach dem Ziehen direkt 25 % (age = 1), danach 40 % (2), ab 3. Loch 50 % Cap
            drawn.age = 1;
          }
          drawPlayer.handCards = [...toArray(drawPlayer.handCards), drawn];
        }
      }
      if (instantCardFeeds.length > 0 && bombExplosions.length === 0) {
        const first = instantCardFeeds[0];
        curr.cardsState.lastNotice = {
          id: generateId("cn"),
          title: `${first.title} gezogen!`,
          text: `${first.playerName} erhält sofort ${formatScore(first.pts)} Punkte auf die Scorecard!`,
          danger: false,
          ts: now
        };
      }
    }

    return curr;
  });

  if (txRes.committed !== true) {
    if (txRes.snapshot.val()?.holes?.[holeId]?.evaluated) {
      await reconcileEvaluatedHole(holeId);
    }
    return;
  }
  const committedRoom = txRes.snapshot.val();
  const evaluatedHole = committedRoom?.holes?.[holeId];
  if (!evaluatedHole?.evaluated) return;
  const nextOpenAfterEval = getSortedHoles(committedRoom).find((item) => !item.evaluated) || null;
  if (nextOpenAfterEval && (state.viewedHoleId === holeId || !state.viewedHoleId)) {
    state.viewedHoleId = nextOpenAfterEval.id;
    state.lastOpenHoleId = nextOpenAfterEval.id;
    state.unlockedPastHoleId = null;
    if (state.room) renderAll();
  }
  const h = evaluatedHole;
  const winnersResult = toArray(evaluatedHole?.winnerIds);
  const bossResult = evaluatedHole?.bossId || null;

    const metaFeed = winnersResult.length > 0 ? { targetPlayerIds: winnersResult } : {};
  if (winnersResult.length > 0) {
    const names = winnersResult.map((id) => committedRoom.players?.[id]?.name || "?").join(", ");
    const bossName = committedRoom.players?.[bossResult]?.name || "";
    const extra = winnersResult.length > 1 ? ` (Loch-Boss: ${bossName})` : "";
    await addFeedAfterCommit("eval", `Loch ${h.order ?? h.number} ausgewertet — Krone an: ${names}${extra}. Handicaps weitergerückt.`, force, metaFeed);
  } else {
    await addFeedAfterCommit("eval", `Loch ${h.order ?? h.number} abgeschlossen. Handicaps weitergerückt.`, force);
  }
  if (fallbackActivation?.activated) {
    const replaced = fallbackActivation.evictedTitles?.length
      ? ` (ersetzt: „${fallbackActivation.evictedTitles.join("“, „")}“)`
      : "";
    await addFeedAfterCommit("rule", `Neue Regel aktiv: „${fallbackActivation.title}“${replaced}.`, true);
  }
  if (noRulesAvailable) {
    showToast("Keine aktiven Zusatzregeln im Pool verfügbar.", "error");
  } else if (draftCreatedInfo) {
    await addFeedAfterCommit(
      "rule",
      `Regelwahl für Loch ${(draftCreatedInfo.sourceHoleOrder || 0) + 1} gestartet (${draftCreatedInfo.chooserName} wählt).`
    );
  }
  for (const hit of windschattenHits) {
    await addFeedAfterCommit("rule", `🏎️ Windschatten: ${hit.playerName} erhält eine Mulligan-Kopie (${hit.targetName} unter Par)!`, false, { playerId: hit.playerId });
  }
  for (const boom of bombExplosions) {
    await addFeedAfterCommit("court", `💥 BOOM! Die Zeitbombe ist bei ${boom.playerName} explodiert (+1 Strafpunkt)!`, false, { playerId: boom.playerId });
  }
  for (const ic of instantCardFeeds) {
    await addFeedAfterCommit("score", `${ic.title}: ${ic.playerName} erhält sofort ${formatScore(ic.pts)} Punkte!`, false, { playerId: ic.playerId });
  }
}

async function reconcileEvaluatedHole(holeId) {
  await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    const curr = room.holes?.[holeId];
    if (!curr?.evaluated) return;
    const oldWinnerIds = toArray(curr.winnerIds);
    curr.scores = curr.scores || {};

    const participants = new Set(
      curr.participantIds != null
        ? toArray(curr.participantIds)
        : [
            ...Object.entries(room.players || {})
              .filter(([, player]) => player && !player.removed && !player.paused)
              .map(([id]) => id),
            ...oldWinnerIds
          ]
    );
    const hasValidScore = (score) =>
      score?.locked === true &&
      score.actualSips != null &&
      Number.isFinite(Number(score.actualSips)) &&
      score.effectiveScore != null &&
      Number.isFinite(Number(score.effectiveScore));
    const history = room.court?.history || {};
    const evaluatedAt = Number(curr.evaluatedAt) || 0;
    for (const [id, score] of Object.entries(curr.scores)) {
      if (!hasValidScore(score) || score.lateCatchup || participants.has(id)) continue;
      const p = room.players?.[id];
      if (!p || p.removed || p.paused) continue;
      if (evaluatedAt > 0 && Number(p.joinedAt || 0) > evaluatedAt) continue;
      const scoreTs = Number(score.lockedAt || score.editedByAdminAt || 0);
      if (evaluatedAt === 0 || scoreTs > evaluatedAt) {
        participants.add(id);
      }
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
        effSips: (Number(x.sc.actualSips) || 0) + calcEffectiveScorePreload(x.sc, history)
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
    room.holes[holeId] = curr;

    const removed = oldWinnerIds.filter((id) => !newWinnerIds.includes(id));
    const added = newWinnerIds.filter((id) => !oldWinnerIds.includes(id));
    removed.forEach((wid) => {
      if (room.players?.[wid]) {
        room.players[wid].crowns = Math.max(0, (Number(room.players[wid].crowns) || 0) - 1);
      }
    });
    added.forEach((wid) => {
      if (room.players?.[wid]) {
        room.players[wid].crowns = (Number(room.players[wid].crowns) || 0) + 1;
      }
    });
    return room;
  });
}

async function adminUpdatePlayerScore(holeId, targetPid, { actualSips, skipped, kulanzSkip, fullSpill, deliberateSpill }) {
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Korrigieren im Admin-Tab wieder öffnen.", "error");
    return false;
  }
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores korrigieren.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  const target = state.room?.players?.[targetPid];
  if (!h || !target) return;

  const isSpecialOut = Boolean(skipped || kulanzSkip || fullSpill || deliberateSpill);
  const now = serverNow();
  let committedScore = 0;
  let committedLabel = "";
  let committedEvaluated = Boolean(h.evaluated);
  let committedOrder = h.order ?? h.number;
  let committedName = target.name;

  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    const hole = room.holes?.[holeId];
    const player = room.players?.[targetPid];
    if (!hole || !player) return;

    const existingScore = hole.scores?.[targetPid] || null;
    const currentOpenHole = getSortedHoles(room).find((x) => !x.evaluated) || null;
    const isCurrentOpenHole = Boolean(currentOpenHole && currentOpenHole.id === holeId);
    const usedHistoryIds = new Set();
    for (const [otherId, otherHole] of Object.entries(room.holes || {})) {
      if (otherId === holeId) continue;
      const sc = otherHole?.scores?.[targetPid];
      if (!sc?.locked) continue;
      toArray(sc.wheelHandicapHistoryIds).forEach((id) => usedHistoryIds.add(id));
      toArray(sc.forfeitedHandicapIds).forEach((id) => usedHistoryIds.add(id));
    }

    const forfeitedHandicapIds = toArray(existingScore?.forfeitedHandicapIds).filter((id) => !usedHistoryIds.has(id));
    const existingHistoryIds = toArray(existingScore?.wheelHandicapHistoryIds).filter((id) => !usedHistoryIds.has(id));
    const freshActiveIds = isCurrentOpenHole
      ? toArray(player.activeThisHole?.wheelHandicapHistoryIds).filter((id) => !usedHistoryIds.has(id))
      : [];
    const freshCardHandicap = isCurrentOpenHole ? (Number(player.activeThisHole?.cardHandicap) || 0) : 0;

    const restoringForfeitedHandicaps = !isSpecialOut && forfeitedHandicapIds.length > 0;
    const activeHandicapIds = existingScore?.locked
      ? [...(forfeitedHandicapIds.length > 0 ? forfeitedHandicapIds : existingHistoryIds)]
      : freshActiveIds;
    const historyMap = room.court?.history || {};
    const existingCardPreload = existingScore?.locked
      ? Math.max(0, (Number(existingScore?.originalPreload ?? existingScore?.preloadApplied) || 0) - existingHistoryIds.length - forfeitedHandicapIds.length)
      : 0;
    const originalPreload = existingScore?.locked
      ? (existingCardPreload + (forfeitedHandicapIds.length > 0 ? forfeitedHandicapIds.length : existingHistoryIds.length))
      : (freshCardHandicap + freshActiveIds.length);
    const activeWheelPreload = calcEffectiveScorePreload({
      preloadApplied: activeHandicapIds.length,
      wheelHandicapHistoryIds: activeHandicapIds
    }, historyMap);
    const preload = restoringForfeitedHandicaps
      ? (existingCardPreload + activeWheelPreload)
      : existingScore?.locked
        ? (existingCardPreload + activeWheelPreload)
        : (freshCardHandicap + freshActiveIds.length);
    const hasGegenwind = Boolean(
      existingScore?.locked
        ? existingScore.hasGegenwind
        : (isCurrentOpenHole && toArray(player.activeThisHole?.curses).includes("gegenwind"))
    );
    const schluckRabatt = Boolean(
      existingScore?.locked
        ? existingScore.schluckRabatt
        : (isCurrentOpenHole && player.activeThisHole?.schluckRabatt)
    );
    const parSaver = Boolean(
      existingScore?.locked
        ? existingScore.parSaver
        : (isCurrentOpenHole && player.activeThisHole?.parSaver)
    );

    let effectiveScore = 0;
    let finalSips = Math.max(0, Number(actualSips) || 0);
    let label = "";

    if (skipped || fullSpill || deliberateSpill) {
      effectiveScore = calcSkipScore(hole.deckel);
      finalSips = 0;
      label = deliberateSpill ? "Absichtlich umgeworfen" : fullSpill ? "Volles Glas verschüttet" : "Skip";
    } else if (kulanzSkip) {
      effectiveScore = Number(hole.deckel) || 3;
      finalSips = 0;
      label = "Kulanz-Skip";
    } else {
      if (finalSips < 1) finalSips = 1;
      effectiveScore = calcHoleDrinkScore({
        actualSips: finalSips,
        preloadApplied: preload,
        par: hole.par,
        deckel: hole.deckel,
        drinkCategory: hole.drinkCategory,
        hasGegenwind,
        schluckRabatt,
        parSaver
      });
    }

    const isAdminLateCatchup = Boolean(
      existingScore?.lateCatchup ||
      (!existingScore?.locked && hole.evaluated && Number(hole.evaluatedAt || 0) > 0 && Number(player.joinedAt || 0) > Number(hole.evaluatedAt || 0))
    );
    hole.scores = hole.scores || {};
    hole.scores[targetPid] = {
      ...(existingScore || {}),
      actualSips: finalSips,
      preloadApplied: isSpecialOut ? 0 : preload,
      originalPreload,
      wheelHandicapHistoryIds: isSpecialOut
        ? []
        : restoringForfeitedHandicaps
          ? forfeitedHandicapIds
          : activeHandicapIds,
      forfeitedHandicapIds: isSpecialOut ? activeHandicapIds : [],
      hasGegenwind,
      schluckRabatt,
      parSaver,
      ...(isAdminLateCatchup ? { lateCatchup: true } : {}),
      skipped: Boolean(skipped),
      kulanzSkip: Boolean(kulanzSkip),
      fullSpill: Boolean(fullSpill),
      deliberateSpill: Boolean(deliberateSpill),
      locked: true,
      effectiveScore,
      ...(!existingScore?.locked ? { lockedAt: now } : {}),
      editedByAdminAt: now
    };
    committedScore = effectiveScore;
    committedLabel = label;
    committedEvaluated = Boolean(hole.evaluated);
    committedOrder = hole.order ?? hole.number;
    committedName = player.name || target.name;
    return room;
  });
  if (!tx.committed) return false;

  if (committedEvaluated) await reconcileEvaluatedHole(holeId);
  else await evaluateHoleIfReady(holeId, false);

  const suffix = committedLabel ? ` (${committedLabel})` : "";
  await addFeedAfterCommit("admin", `Host hat Score von ${committedName} an Loch ${committedOrder} auf ${formatScore(committedScore)}${suffix} korrigiert.`, true, { playerId: targetPid });
  showToast("Score aktualisiert", "success");
  return true;
}

async function adminRemovePlayerScore(holeId, targetPid) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores löschen.", "error");
    return;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return;
  }
  const h = state.room?.holes?.[holeId];
  const target = state.room?.players?.[targetPid];
  if (!h || !target) return;

  await fb.remove(roomRef(`holes/${holeId}/scores/${targetPid}`));
  if (h.evaluated) await reconcileEvaluatedHole(holeId);
  await addFeedAfterCommit("admin", `Host hat Score von ${target.name} an Loch ${h.order ?? h.number} entfernt.`, true, { playerId: targetPid });
  showToast("Score entfernt", "success");
}

/* =========================================================
   FIFO-REGELBOARD AKTIONEN
========================================================= */
function buildFifoRuleInstance(def, holeId = null) {
  const activePlayers = getActivePlayerEntries().map((p) => p.id);
  const inst = {
    uid: generateId("fifo"),
    ruleId: def.id,
    addedAt: serverNow(),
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

async function activateFifoRule({ manualRuleId = null, holeId = null, customText = null }) {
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
    const check = canAddManualFifoRule(manualRuleId, current, maxSlots, settings, state.room?.queuedRule || null);
    if (!check.ok) {
      showToast(check.reason, "error");
      return;
    }
    chosenDef = check.rule;
  } else {
    const res = pickNextFifoRule(current, maxSlots, settings, state.room?.queuedRule || null);
    if (res.error) {
      showToast(res.error, "error");
      return;
    }
    chosenDef = res.rule;
  }

  let cleanCustomText = customText !== null ? String(customText).trim() : null;
  if ((chosenDef.isCustom || chosenDef.needsInput) && !cleanCustomText) {
    openModal({
      title: chosenDef.title,
      bodyHtml: `
        <p class="text-xs muted">${escapeHtml(chosenDef.short || "")}</p>
        <label class="field-label mt-2" for="manual-custom-rule-input">Regeltext eingeben</label>
        <input id="manual-custom-rule-input" class="input mt-1" type="text" maxlength="120" placeholder="z. B. Nur mit links trinken" />
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
        <button type="button" id="manual-custom-rule-save" class="btn btn-gold">Aktivieren</button>
      `,
      onMount: (root) => {
        const inputEl = $("#manual-custom-rule-input", root);
        inputEl?.focus();
        $("#manual-custom-rule-save", root)?.addEventListener("click", async () => {
          const val = inputEl?.value?.trim() || "";
          if (!val) return showToast("Bitte gib einen Regeltext ein.", "error");
          if (isCustomRuleTextActive(state.room, chosenDef.id, val)) {
            return showToast("Exakt dieser Regeltext ist bereits aktiv oder wartet.", "error");
          }
          closeModal();
          await activateFifoRule({ manualRuleId: chosenDef.id, holeId, customText: val });
        });
      }
    });
    return;
  }

  if (cleanCustomText && isCustomRuleTextActive(state.room, chosenDef.id, cleanCustomText)) {
    showToast("Exakt dieser Regeltext ist bereits aktiv oder wartet.", "error");
    return;
  }

  const inst = buildFifoRuleInstance(chosenDef, holeId);
  if (cleanCustomText) inst.customText = cleanCustomText;
  const displayTitle = getFifoRuleDisplayTitle(inst);
  let evictedTitles = [];
  let txFailure = null;

  const tx = await fb.runTransaction(roomRef(), (currRoom) => {
    if (!currRoom) return currRoom;
    evictedTitles = [];
    txFailure = null;
    const txMaxSlots = Number(currRoom.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules) || 0;
    if (txMaxSlots <= 0) {
      txFailure = "disabled_system";
      return;
    }
    if (cleanCustomText && isCustomRuleTextActive(currRoom, chosenDef.id, cleanCustomText)) {
      txFailure = "dup_text";
      return;
    }
    const list = [...toArray(currRoom.fifo?.active)];
    list.push(inst);
    while (list.length > txMaxSlots) {
      const removed = list.shift();
      evictedTitles.push(getFifoRuleDisplayTitle(removed));
    }
    currRoom.fifo = { ...(currRoom.fifo || {}), active: list };
    if (!chosenDef.repeatable) {
      const prevUsed = toArray(currRoom.rulesState?.usedRuleIds);
      currRoom.rulesState = {
        ...(currRoom.rulesState || {}),
        usedRuleIds: [...new Set([...prevUsed, chosenDef.id])]
      };
    }
    return currRoom;
  });
  if (!tx.committed) {
    showToast(
      txFailure === "disabled_system"
        ? "FIFO-Regeln sind im Setup auf 0 (Aus)."
        : txFailure === "dup_text"
          ? "Exakt dieser Regeltext ist bereits aktiv oder wartet."
          : "Regel konnte nicht aktiviert werden.",
      "error"
    );
    return;
  }

  if (holeId) {
    await fb.update(roomRef(`holes/${holeId}`), { ruleStepDone: true });
  }

  const msg = evictedTitles.length > 0
    ? `Neue Regel aktiv: „${displayTitle}“ (ersetzt „${evictedTitles.join("“, „")}“).`
    : `Neue Regel aktiv: „${displayTitle}“.`;
  await addFeed("rule", msg, state.isHost && !holeId);
  showBanner("📜 Neue Zusatzregel", `${displayTitle}: ${chosenDef.short}`, false);
  triggerFeedback("gold");
  showToast(`Regel aktiv: ${displayTitle}`, "success");
}

async function skipHoleRuleStep(holeId) {
  if (!state.isHost && effectivePlayerId() !== getLatestRuleChooserId()) {
    showToast("Nur Loch-Boss oder Host darf überspringen.", "error");
    return;
  }
  await fb.update(roomRef(`holes/${holeId}`), { ruleStepDone: true });
  await addFeed("rule", `Keine neue Zusatzregel für Loch ${state.room?.holes?.[holeId]?.order ?? state.room?.holes?.[holeId]?.number ?? "?"}.`);
  showToast("Regel-Schritt übersprungen");
}

async function removeFifoRule(uid) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf FIFO-Regeln entfernen.", "error");
    return;
  }
  const activeRule = getActiveFifoList().find((item) => item.uid === uid);
  if (!activeRule) return;
  const title = getFifoRuleDisplayTitle(activeRule);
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
    const list = toArray(curr);
    const target = list.find((x) => x.uid === uid);
    if (target) removedTitle = getFifoRuleDisplayTitle(target);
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
    const list = toArray(curr).map((x) => ({ ...x }));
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
    const list = toArray(curr).map((x) => ({ ...x }));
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
  if (words.length === 0) {
    showToast("Bitte mindestens ein Tabu-Wort eingeben.", "error");
    return false;
  }
  await fb.runTransaction(roomRef("fifo/active"), (curr) => {
    const list = toArray(curr).map((x) => ({ ...x }));
    const item = list.find((x) => x.uid === uid);
    if (!item) return curr;
    item.tabuWords = words;
    item.customText = words.join(", ");
    return list;
  });
  await addFeed("rule", `🚫 Neue Tabu-Wörter: ${words.join(", ")}.`, Boolean(state.isHost));
  showToast("Tabu-Wörter aktualisiert", "success");
  return true;
}

/* =========================================================
   🚨 PETZEN, SYNCHRONISIERTES GLÜCKSRAD & ADMIN-UNDO
========================================================= */
async function createCourtCase({ accusedId, reason, ruleKey = null, holeId = null }) {
  const accuserId = state.playerId;
  const accused = state.room?.players?.[accusedId];
  const accuser = state.room?.players?.[accuserId];
  if (!accused || !accuser) return false;
  if (getSettings().petzMode === "off") {
    showToast("Petzen ist in diesem Raum deaktiviert.", "error");
    return false;
  }

  const targetHoleId = holeId || getCurrentRuleHoleId(state.room);
  const caseId = generateId("case");
  const newCase = {
    caseId,
    status: "pending",
    kind: "wheel",
    accusedId,
    accuserId,
    reason: reason.trim() || "Regelverstoß",
    ruleKey: ruleKey || null,
    holeId: targetHoleId,
    createdAt: serverNow()
  };
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    if (!room.meta || !room.players?.[accusedId] || !room.players?.[accuserId]) {
      failure = "missing";
      return;
    }
    if ((room.settings?.petzMode ?? DEFAULT_SETTINGS.petzMode) === "off") {
      failure = "disabled";
      return;
    }
    const activeCase = room.court?.activeCase;
    if (activeCase && ["pending", "spinning"].includes(activeCase.status)) {
      failure = "active";
      return;
    }
    if (ruleKey &&
        countPlayerRuleViolationsAtHole(room, accusedId, ruleKey, targetHoleId) >= MAX_VIOLATIONS_PER_RULE_PER_HOLE) {
      failure = "limit";
      return;
    }
    room.court = room.court || {};
    room.court.activeCase = newCase;
    return room;
  });
  if (!tx.committed) {
    showToast(
      failure === "limit"
        ? `Limit erreicht: Max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× pro Spieler, Regel & Loch.`
        : failure === "disabled"
          ? "Petzen ist in diesem Raum deaktiviert."
          : failure === "missing"
            ? "Spieler oder Raum ist nicht mehr verfügbar."
            : "Es läuft bereits ein offener Gerichts-Fall!",
      "error"
    );
    return false;
  }

  state.courtOpenManual = true;
  state.dismissedCaseId = null;
  await addFeedAfterCommit(
    "court",
    `🚨 ${accuser.name} hat ${accused.name} gepetzt (${reason.trim() || "Regelverstoß"}).`,
    false,
    { targetPlayerIds: [accusedId] }
  );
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
  holeId = null,
  useSpillShield = false
}) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  if (kind !== "yellow_card_hit" && !state.isHost) {
    showToast("Nur ein Admin darf Fix-Strafen buchen.", "error");
    return false;
  }
  const targetHoleId = holeId || getCurrentRuleHoleId(state.room);
  const basePointsAdded = Math.max(0, Number(points) || 0);
  const handicapAdded = Math.max(0, Number(handicap) || 0);
  const historyId = generateId("ch");
  const timestamp = serverNow();
  const baseEmoji = kind === "yellow_card_hit" ? "🟡" : "🧾";
  const baseLabel = kind === "yellow_card_hit" ? `+${basePointsAdded} Punkte (Gelbe Karte)` : reason;
  const resolvedBy = state.room?.players?.[state.playerId]?.name || "Spieler";
  let failure = null;
  let finalPointsAdded = basePointsAdded;
  let finalEmoji = baseEmoji;
  let finalLabel = baseLabel;
  let shieldUsedLabel = null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    finalPointsAdded = basePointsAdded;
    finalEmoji = baseEmoji;
    finalLabel = baseLabel;
    shieldUsedLabel = null;
    let handicapTargetBucket = null;
    if (!room.players?.[playerId]) return;
    if (kind === "fixed" && !(room.settings?.fixPenaltiesEnabled ?? DEFAULT_SETTINGS.fixPenaltiesEnabled)) {
      failure = "fixed_disabled";
      return;
    }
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
    // Verschütten-Schutz: Fehltritt-Retter deckt +1 & +2 ab; Mulligan NUR kleines Verschütten (+1)!
    const isSmallSpill = kind === "fixed" && ruleKey === "fixed:spill_1";
    const isHalfSpill = kind === "fixed" && ruleKey === "fixed:spill_2";
    if (isSmallSpill || isHalfSpill) {
      const act = { ...(player.activeThisHole || {}) };
      if (act.fehltrittRetter) {
        act.fehltrittRetter = false;
        player.activeThisHole = act;
        shieldUsedLabel = "🧻 Fehltritt-Retter";
      } else if (isSmallSpill && act.mulliganManual) {
        act.mulliganManual = false;
        player.activeThisHole = act;
        shieldUsedLabel = "🛡️ Mulligan";
      } else if (useSpillShield) {
        const cards = toArray(player.handCards);
        let idx = cards.findIndex((c) => c?.cardId === "fehltritt_retter");
        if (idx !== -1) {
          cards.splice(idx, 1);
          player.handCards = cards;
          shieldUsedLabel = "🧻 Fehltritt-Retter";
        } else if (isSmallSpill) {
          idx = cards.findIndex((c) => c?.cardId === "mulligan");
          if (idx !== -1) {
            cards.splice(idx, 1);
            player.handCards = cards;
            shieldUsedLabel = "🛡️ Mulligan";
          }
        }
      }
      if (shieldUsedLabel) {
        finalPointsAdded = 0;
        finalEmoji = shieldUsedLabel.startsWith("🧻") ? "🧻" : "🛡️";
        finalLabel = `${reason} (${shieldUsedLabel} → 0)`;
      } else if (useSpillShield) {
        failure = "shield_gone";
        return;
      }
    }

    player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + finalPointsAdded;
    player.courtCount = (Number(player.courtCount) || 0) + 1;
    if (clearsYellowCard) player.yellowCard = false;
    if (handicapAdded > 0) {
      const bucketUpdate = updateWheelHandicapBuckets(player, historyId);
      if (!bucketUpdate.changed) {
        failure = "handicap-capacity";
        return;
      }
      handicapTargetBucket = bucketUpdate.targetBucket;
      Object.assign(player, bucketUpdate.player);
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
      label: finalLabel,
      emoji: finalEmoji,
      appliedSummary: shieldUsedLabel
        ? `0 Punkte · Durch ${shieldUsedLabel} neutralisiert (Schutz verbraucht).`
        : `+${finalPointsAdded} Strafpunkt${finalPointsAdded === 1 ? "" : "e"} gebucht.`,
      yellowTriggered: false,
      penaltyPointsAdded: finalPointsAdded,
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
    if (failure === "handicap-capacity") {
      showToast("Kein freier Handicap-Bucket verfügbar.", "error");
      return false;
    }
    if (failure === "yellow-used") {
      showToast("Die Gelbe Karte wurde bereits verbraucht.", "error");
      return false;
    }
    if (failure === "fixed_disabled") {
      showToast("Fix-Strafen sind in diesem Raum deaktiviert.", "error");
      return false;
    }
    if (failure === "shield_gone") {
      showToast("Verschütten-Schutz war nicht mehr verfügbar — nichts gebucht.", "error");
      return false;
    }
    if (failure === "limit") {
      showToast(`Limit erreicht: Max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× pro Spieler, Regel & Loch.`, "error");
      return false;
    }
    throw new Error(`Gerichts-Eintrag für ${playerName} konnte nicht gebucht werden.`);
  }

  await addFeedAfterCommit(
    "court",
    shieldUsedLabel
      ? `${finalEmoji} ${playerName}: ${reason} durch ${shieldUsedLabel} neutralisiert (0 Punkte).`
      : `${finalEmoji} ${playerName}: ${reason} (+${finalPointsAdded} Punkt${finalPointsAdded === 1 ? "" : "e"}, kein Glücksrad).`,
    kind === "fixed",
    { targetPlayerIds: [playerId] }
  );
  triggerFeedback(finalPointsAdded > 0 ? "danger" : "green");
  showToast(shieldUsedLabel ? `Neutralisiert durch ${shieldUsedLabel} (0 Pkt)` : "Strafe eingetragen", "success");
  return true;
}

async function applyCourtOutcome({ expectedStatus, expectedSpinId = null, expectedCaseId = null, resolutionType, outcome }) {
  if (resolutionType === "direct" && !state.isHost) {
    showToast("Direkt-Strafen darf nur ein Admin vergeben.", "error");
    return false;
  }
  let penaltyPointsAdded = 0;
  let wheelHandicapAdded = 0;
  let cardBlockedAdded = false;
  let blindCardPending = false;
  let handicapTargetBucket = null;
  let yellowCardSet = false;
  let yellowCardCleared = Boolean(outcome.yellowCardCleared);
  let yellowTriggered = Boolean(outcome.yellowTriggered);
  let finalLabel = outcome.label || "";
  let finalEmoji = outcome.emoji || "⚖️";
  let appliedSummary = "";
  const historyId = generateId("ch");
  const resolvedByName = state.room?.players?.[state.playerId]?.name || "Spieler";
  let failure = null;
  const timestamp = serverNow();
  const caseIdToResolve = expectedCaseId || state.room?.court?.activeCase?.caseId || null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    penaltyPointsAdded = 0;
    wheelHandicapAdded = 0;
    cardBlockedAdded = false;
    blindCardPending = false;
    handicapTargetBucket = null;
    yellowCardSet = false;
    yellowCardCleared = Boolean(outcome.yellowCardCleared);
    yellowTriggered = Boolean(outcome.yellowTriggered);
    finalLabel = outcome.label || "";
    finalEmoji = outcome.emoji || "⚖️";
    appliedSummary = "";
    const currCase = room?.court?.activeCase;
    if (resolutionType === "direct" && !state.isHost) {
      failure = "permission";
      return;
    }
    if (!currCase || (caseIdToResolve && currCase.caseId !== caseIdToResolve) || currCase.status !== expectedStatus ||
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
      if (accused.yellowCard) {
        penaltyPointsAdded = 2;
        yellowTriggered = true;
        yellowCardCleared = true;
        yellowCardSet = false;
        finalLabel = "2. Gelbe Karte → +2";
        finalEmoji = "🟥";
        appliedSummary = "2. Gelbe Karte (Gelb-Rot) → +2 Strafpunkte! Verwarnung zurückgesetzt.";
      } else {
        yellowCardSet = true;
        appliedSummary = "0 direkte Punkte · 1. Gelbe Karte (Verwarnung). Erst eine 2. Gelbe Karte gibt +2 Punkte.";
      }
    } else if (outcome.type === "handicap") {
      wheelHandicapAdded = 1;
      const allowLastHoleCombine = isNextHoleLastHole(room);
      const nextWheelCount = Number(accused.pendingNextHole?.wheelHandicap) || 0;
      const nextCardCount = Number(accused.pendingNextHole?.cardHandicap) || 0;
      const fitsNext = allowLastHoleCombine ? nextWheelCount < 1 : (nextWheelCount + nextCardCount) < 1;
      handicapTargetBucket = fitsNext ? "pendingNextHole" : "pendingAfterNext";
    } else if (outcome.type === "blind_card") {
      blindCardPending = true;
      appliedSummary = "Blinde Karte weg: Betroffener wählt blind links oder rechts und legt die Karte auf die Bank (nicht zum Petzer). Bei 0 Handkarten kann der Betroffene oder Admin einmalig +1 Strafpunkt eintragen.";
    } else if (outcome.type === "card_block") {
      cardBlockedAdded = true;
      appliedSummary = "🔒 Karten-Sperre fürs nächste Loch: Dort darf keine aktive Handkarte gespielt werden.";
    }

    const player = { ...accused };
    player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + penaltyPointsAdded;
    if (outcome.type !== "free") {
      player.courtCount = (Number(player.courtCount) || 0) + 1;
    }
    if (yellowCardSet) player.yellowCard = true;
    if (yellowCardCleared) player.yellowCard = false;
    if (wheelHandicapAdded > 0 && handicapTargetBucket) {
      const allowLastHoleCombine = isNextHoleLastHole(room);
      const hadCardHcpNext = (Number(player.pendingNextHole?.cardHandicap) || 0) >= 1;
      const bucketUpdate = updateWheelHandicapBuckets(player, historyId, { allowCombineWithCard: allowLastHoleCombine });
      if (!bucketUpdate.changed) {
        failure = "handicap-capacity";
        return;
      }
      handicapTargetBucket = bucketUpdate.targetBucket;
      Object.assign(player, bucketUpdate.player);
      appliedSummary = handicapTargetBucket === "pendingNextHole"
        ? (allowLastHoleCombine && hadCardHcpNext
            ? "⛳ Handicap +1 eingetragen (kombiniert mit Karten-Handicap am letzten Loch → +2)."
            : "⛳ Handicap +1 eingetragen (gilt ab dem nächsten Loch).")
        : "⛳ Nächstes Loch schon belegt — Handicap +1 auf übernächstes Loch verschoben!";
    }
    if (cardBlockedAdded) {
      const pending = { ...(player.pendingNextHole || {}) };
      const blockedIds = toArray(pending.cardBlockedHistoryIds);
      pending.cardBlocked = true;
      pending.cardBlockedHistoryIds = [...new Set([...blockedIds, historyId])];
      player.pendingNextHole = pending;
    }

    const resolvedCase = {
      ...currCase,
      status: "resolved",
      resolutionType,
      sliceId: outcome.id || "",
      label: finalLabel,
      emoji: finalEmoji,
      appliedSummary,
      yellowTriggered,
      penaltyPointsAdded,
      wheelHandicapAdded,
      handicapTargetBucket,
      cardBlockedAdded,
      blindCardPending,
      blindCardFallbackApplied: false,
      blindCardPenaltyUndone: false,
      yellowCardSet,
      yellowCardCleared,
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
      sliceId: outcome.id || "",
      label: finalLabel,
      emoji: finalEmoji,
      appliedSummary,
      yellowTriggered,
      penaltyPointsAdded,
      wheelHandicapAdded,
      handicapTargetBucket,
      cardBlockedAdded,
      blindCardPending,
      blindCardFallbackApplied: false,
      blindCardPenaltyUndone: false,
      yellowCardSet,
      yellowCardCleared,
      ruleKey: currCase.ruleKey || null,
      holeId: currCase.holeId || getCurrentRuleHoleId(room),
      resolvedBy: resolvedByName,
      undone: false
    };
    return room;
  });
  if (!tx.committed) {
    if (failure === "permission") showToast("Admin-Rechte fehlen.", "error");
    if (failure === "handicap-capacity") showToast("Kein freier Handicap-Bucket verfügbar.", "error");
    return false;
  }
  const committedRoom = tx.snapshot.val();
  const resolvedCase = committedRoom?.court?.activeCase;
  if (tx.committed !== true || resolvedCase?.caseId !== caseIdToResolve) return false;
  const accused = committedRoom?.players?.[resolvedCase.accusedId];
  if (!accused) return false;

  await addFeedAfterCommit("court", `${finalEmoji} Gericht (${accused.name}): ${finalLabel} — ${appliedSummary}`, resolutionType === "direct", { targetPlayerIds: [resolvedCase.accusedId] });
  triggerFeedback(penaltyPointsAdded > 0 ? "danger" : outcome.type === "free" ? "green" : "gold");
  return true;
}

async function applyBlindCardFallbackPenalty(historyId, targetPid, expectedCaseId) {
  if (!state.isHost && effectivePlayerId() !== targetPid && state.playerId !== targetPid) {
    showToast("Nur der betroffene Spieler oder ein Admin darf den +1-Eintrag setzen.", "error");
    return false;
  }

  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    const history = room.court?.history?.[historyId];
    const activeCase = room.court?.activeCase;
    const player = room.players?.[targetPid];
    if (!history?.blindCardPending || history.resolutionType !== "wheel" ||
        !activeCase || activeCase.caseId !== expectedCaseId || activeCase.historyId !== historyId) {
      failure = "stale";
      return;
    }
    if (room.meta?.status === "finished") {
      failure = "stale";
      return;
    }
    if (history.undone) {
      failure = "undone";
      return;
    }
    if (history.blindCardFallbackApplied || history.blindCardDiscarded) {
      failure = "duplicate";
      return;
    }
    if (!player || player.removed) {
      failure = "player";
      return;
    }

    history.penaltyPointsAdded = (Number(history.penaltyPointsAdded) || 0) + 1;
    history.blindCardFallbackApplied = true;
    history.appliedSummary = `${history.appliedSummary || ""} Keine Handkarten: +1 Strafpunkt eingetragen.`.trim();
    player.penaltiesTotal = (Number(player.penaltiesTotal) || 0) + 1;
    activeCase.penaltyPointsAdded = (Number(activeCase.penaltyPointsAdded) || 0) + 1;
    activeCase.blindCardFallbackApplied = true;
    activeCase.blindCardPenaltyUndone = false;
    activeCase.appliedSummary = history.appliedSummary;
    return room;
  });

  if (!tx.committed) {
    showToast(failure === "duplicate"
      ? "Der +1-Eintrag wurde bereits verbucht."
      : failure === "undone"
        ? "Ein widerrufener Fall kann keinen +1-Eintrag erhalten."
        : failure === "player"
          ? "Der betroffene Spieler ist nicht mehr verfügbar."
          : "Der Gerichts-Fall hat sich geändert. Bitte erneut laden.", "error");
    return false;
  }
  await addFeedAfterCommit("court", `+1 Strafpunkt für ${state.room?.players?.[targetPid]?.name || "Spieler"} (keine Handkarte bei „Blinde Karte weg“).`, state.isHost && effectivePlayerId() !== targetPid, { playerId: targetPid });
  showToast("+1 Strafpunkt eingetragen", "success");
  return true;
}

async function triggerCourtWheelSpin() {
  const currCase = state.room?.court?.activeCase;
  if (!currCase || currCase.status !== "pending") return false;
  if (getSettings().petzMode !== "wheel_and_direct") {
    showToast("Das Glücksrad ist im aktuellen Petz-Modus deaktiviert.", "error");
    return false;
  }

  const isAccused = effectivePlayerId() === currCase.accusedId || state.playerId === currCase.accusedId;
  if (!state.isHost && !isAccused) {
    showToast("Nur der Betroffene oder der Admin darf das Glücksrad drehen.", "error");
    return false;
  }

  const accused = state.room?.players?.[currCase.accusedId];
  if (!accused) return false;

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
  await addFeed("court", `🎡 Das Glücksrad dreht sich für ${accused.name}…`, false, { targetPlayerIds: [currCase.accusedId] });
  return true;
}

async function respinResolvedCourtCase() {
  if (!state.isHost) {
    showToast("Nur ein Admin darf das Glücksrad erneut freigeben.", "error");
    return false;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return false;
  }
  const activeCase = state.room?.court?.activeCase;
  if (!activeCase || activeCase.status !== "resolved") {
    showToast("Kein abgeschlossenes Urteil zum erneuten Drehen vorhanden.", "error");
    return false;
  }
  if (getSettings().petzMode !== "wheel_and_direct") {
    showToast("Das Glücksrad ist im aktuellen Petz-Modus deaktiviert.", "error");
    return false;
  }

  const accused = state.room?.players?.[activeCase.accusedId];
  const accName = accused?.name || "Spieler";
  const histId = activeCase.historyId || null;
  const histEntry = histId ? state.room?.court?.history?.[histId] : null;

  if (histId) {
    if (!histEntry || histEntry.undone) {
      showToast("Urteil wurde bereits widerrufen oder ist nicht mehr verfügbar.", "error");
      return false;
    }
    if (histEntry.blindCardPending && histEntry.blindCardFallbackApplied) {
      showToast("Blind-Card-Strafpunkt wurde bereits gebucht — bitte über Gerichts-Historie prüfen.", "error");
      return false;
    }
    if ((Number(histEntry.wheelHandicapAdded) || 0) > 0) {
      const lockedIntoHole = Object.values(state.room?.holes || {}).some((hole) => {
        const sc = hole?.scores?.[activeCase.accusedId];
        return sc?.locked === true && (
          toArray(sc.wheelHandicapHistoryIds).includes(histId) ||
          toArray(sc.forfeitedHandicapIds).includes(histId)
        );
      });
      if (lockedIntoHole) {
        showToast("Handicap wurde bereits in ein Loch eingerechnet oder ist verfallen — bitte über Gerichts-Historie prüfen.", "error");
        return false;
      }
    }
  }

  const confirmed = await confirmAction({
    title: "Nochmal drehen?",
    message: `Letztes Urteil für ${accName} rückgängig machen und das Rad für diesen Fall nochmal freigeben?`,
    confirmText: "Nochmal drehen",
    cancelText: "Abbrechen",
    danger: true
  });
  if (!confirmed) return false;
  if (!state.isHost) {
    showToast("Admin-Rechte fehlen.", "error");
    return false;
  }

  const decidedBy = state.room?.players?.[state.playerId]?.name || "Host";
  const timestamp = serverNow();
  let failure = null;
  let missingHandicapReference = false;

  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    failure = null;
    missingHandicapReference = false;
    const currCase = room.court?.activeCase;
    if (!currCase || currCase.caseId !== activeCase.caseId || currCase.status !== "resolved") {
      failure = "stale";
      return;
    }
    if ((room.settings?.petzMode ?? DEFAULT_SETTINGS.petzMode) !== "wheel_and_direct") {
      failure = "wheel_disabled";
      return;
    }

    const txHistId = currCase.historyId || null;
    if (txHistId) {
      const history = room.court?.history || {};
      const current = history[txHistId];
      const targetPid = current?.accusedId || current?.playerId || currCase.accusedId;
      const player = targetPid ? room.players?.[targetPid] : null;
      if (!current || !player || current.undone) {
        failure = "undone";
        return;
      }
      if (current.blindCardPending && (current.blindCardFallbackApplied || current.blindCardDiscarded)) {
        failure = "blind_fallback";
        return;
      }

      const scoreRefs = Object.entries(room.holes || {}).filter(([, hole]) => {
        const sc = hole?.scores?.[targetPid];
        return sc?.locked === true && toArray(sc.wheelHandicapHistoryIds).includes(txHistId);
      });
      const forfeitedRefs = Object.entries(room.holes || {}).filter(([, hole]) => {
        const sc = hole?.scores?.[targetPid];
        return sc?.locked === true && toArray(sc.forfeitedHandicapIds).includes(txHistId);
      });
      const handicap = Number(current.wheelHandicapAdded) || 0;
      if (handicap > 0 && (scoreRefs.length > 0 || forfeitedRefs.length > 0)) {
        failure = "handicap_used";
        return;
      }

      const bucketNames = ["activeThisHole", "pendingNextHole", "pendingAfterNext"];
      const foundBucket = bucketNames.find((bucket) =>
        toArray(player[bucket]?.wheelHandicapHistoryIds).includes(txHistId)
      );
      const updatedEntry = {
        ...current,
        undone: true,
        undoneAt: timestamp,
        undoneBy: decidedBy,
        ...(foundBucket ? { undoBucket: foundBucket } : {}),
        undoRemovedBucket: null
      };
      history[txHistId] = updatedEntry;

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
      nextPlayer.penaltiesTotal = Math.max(
        0,
        (Number(player.penaltiesTotal) || 0) - (Number(current.penaltyPointsAdded) || 0)
      );
      nextPlayer.courtCount = Math.max(0, (Number(player.courtCount) || 0) - 1);

      if (handicap > 0) {
        if (foundBucket) {
          const bucketUpdate = updateWheelHandicapBuckets(nextPlayer, txHistId, {
            remove: true,
            allowCombineWithCard: isNextHoleLastHole(room)
          });
          Object.assign(nextPlayer, bucketUpdate.player);
          updatedEntry.undoRemovedBucket = bucketUpdate.changed ? bucketUpdate.targetBucket : null;
        } else {
          missingHandicapReference = true;
        }
      }

      if (current.cardBlockedAdded) {
        const blockBuckets = ["activeThisHole", "pendingNextHole"];
        let removedFrom = null;
        for (const bName of blockBuckets) {
          const b = { ...(nextPlayer[bName] || {}) };
          const ids = toArray(b.cardBlockedHistoryIds);
          if (ids.includes(txHistId)) {
            const nextIds = ids.filter((id) => id !== txHistId);
            b.cardBlockedHistoryIds = nextIds;
            b.cardBlocked = Boolean(b.cardBlockedByCard) || nextIds.length > 0;
            nextPlayer[bName] = b;
            removedFrom = bName;
          }
        }
        updatedEntry.undoCardBlockedBucket = removedFrom;
      }

      room.players[targetPid] = nextPlayer;
    }

    const nextCase = { ...currCase };
    nextCase.status = "pending";
    nextCase.respinCount = (Number(currCase.respinCount) || 0) + 1;
    nextCase.lastRespinAt = timestamp;
    const clearFields = [
      "resolutionType", "sliceId", "label", "emoji", "appliedSummary",
      "yellowTriggered", "penaltyPointsAdded", "wheelHandicapAdded",
      "handicapTargetBucket", "cardBlockedAdded", "blindCardPending",
      "blindCardFallbackApplied", "blindCardPenaltyUndone", "yellowCardSet",
      "yellowCardCleared", "resolvedBy", "resolvedAt", "historyId",
      "spinId", "spinStartedAt", "spinnerId", "targetSliceIdx",
      "targetRotation", "result", "outcome"
    ];
    clearFields.forEach((f) => { delete nextCase[f]; });
    room.court.activeCase = nextCase;
    return room;
  });

  if (!tx.committed) {
    const msgs = {
      stale: "Der Gerichts-Fall hat sich inzwischen geändert.",
      wheel_disabled: "Das Glücksrad ist im aktuellen Petz-Modus deaktiviert.",
      undone: "Urteil wurde bereits widerrufen oder ist nicht mehr verfügbar.",
      blind_fallback: "Blind-Card-Strafpunkt wurde bereits gebucht — bitte über Gerichts-Historie prüfen.",
      handicap_used: "Handicap wurde bereits in ein Loch eingerechnet oder ist verfallen — bitte über Gerichts-Historie prüfen."
    };
    showToast(msgs[failure] || "Erneutes Freigeben fehlgeschlagen.", "error");
    return false;
  }

  if (missingHandicapReference) {
    showToast("Hinweis: Vorheriges Handicap war weder im Bucket noch im Score referenziert.", "error");
  }

  state.courtOpenManual = true;
  state.dismissedCaseId = null;
  setPersistedDismissedCourtKey(state.roomCode, null);
  state.renderedCourtKey = null;
  await addFeedAfterCommit(
    "court",
    `Admin hat das Glücksrad für ${accName} erneut freigegeben (vorheriges Urteil zurückgenommen).`,
    true,
    { targetPlayerIds: [activeCase.accusedId] }
  );
  showToast("Glücksrad erneut freigegeben", "success");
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

async function applyHistoryUndoState(historyId, shouldUndo, { skipConfirm = false, silent = false, respinCaseId = null } = {}) {
  if (!state.isHost) return false;
  if (isTournamentFinished()) {
    if (!silent) showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return false;
  }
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
  let missingHandicapReference = false;
  let redoBucketUnavailable = false;
  const decidedBy = state.room?.players?.[state.playerId]?.name || "Host";
  const timestamp = serverNow();
  const tx = await fb.runTransaction(roomRef(), (room) => {
    if (!room) return room;
    entrySnapshot = null;
    affectedHoleIds = [];
    redirectedToPending = false;
    missingHandicapReference = false;
    redoBucketUnavailable = false;
    const history = room?.court?.history || {};
    const current = history[historyId];
    const player = room?.players?.[targetPid];
    if (!current || !player || Boolean(current.undone) === shouldUndo) return;

    entrySnapshot = { ...current };
    const scoreRefs = Object.entries(room.holes || {}).filter(([, hole]) => {
      const sc = hole?.scores?.[targetPid];
      return sc?.locked === true && toArray(sc.wheelHandicapHistoryIds).includes(historyId);
    });
    const forfeitedRefs = Object.entries(room.holes || {}).filter(([, hole]) => {
      const sc = hole?.scores?.[targetPid];
      return sc?.locked === true && toArray(sc.forfeitedHandicapIds).includes(historyId);
    });
    if (respinCaseId) {
      const currCase = room.court?.activeCase;
      if (!currCase || currCase.caseId !== respinCaseId || currCase.status !== "resolved") return;
      if (current.blindCardPending && current.blindCardFallbackApplied) return;
      if ((Number(current.wheelHandicapAdded) || 0) > 0 && (scoreRefs.length > 0 || forfeitedRefs.length > 0)) return;
    }
    const bucketNames = ["activeThisHole", "pendingNextHole", "pendingAfterNext"];
    const foundBucket = bucketNames.find((bucket) =>
      toArray(player[bucket]?.wheelHandicapHistoryIds).includes(historyId)
    );
    const handicap = Number(current.wheelHandicapAdded) || 0;
    const undoBucket = shouldUndo && foundBucket ? foundBucket : null;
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
    if (shouldUndo) updatedEntry.undoRemovedBucket = null;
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
    if (isGenuineCourtEntry({ ...current, undone: false })) {
      nextPlayer.courtCount = Math.max(0, (Number(player.courtCount) || 0) + direction);
    }

    if (handicap > 0) {
      if (shouldUndo) {
        if (foundBucket) {
          const bucketUpdate = updateWheelHandicapBuckets(nextPlayer, historyId, {
            remove: true,
            allowCombineWithCard: isNextHoleLastHole(room)
          });
          Object.assign(nextPlayer, bucketUpdate.player);
          updatedEntry.undoRemovedBucket = bucketUpdate.changed ? bucketUpdate.targetBucket : null;
        }
        for (const [holeId, hole] of scoreRefs) {
          const score = { ...hole.scores[targetPid] };
          if (!score.skipped && !score.kulanzSkip && !score.fullSpill && !score.deliberateSpill) {
            score.effectiveScore = calcHoleDrinkScore({
              actualSips: score.actualSips,
              preloadApplied: calcEffectiveScorePreload(score, history),
              par: hole.par,
              deckel: hole.deckel ?? hole.cap,
              drinkCategory: hole.drinkCategory,
              hasGegenwind: Boolean(score.hasGegenwind),
              schluckRabatt: Boolean(score.schluckRabatt),
              parSaver: Boolean(score.parSaver)
            });
          }
          hole.scores[targetPid] = score;
          affectedHoleIds.push(holeId);
        }
      } else if (current.undoRemovedBucket && scoreRefs.length === 0 && forfeitedRefs.length === 0) {
        let bucket = current.undoRemovedBucket;
        const allowLastHoleCombine = isNextHoleLastHole(room);
        const nextWheelHcp = Number(nextPlayer.pendingNextHole?.wheelHandicap) || 0;
        const nextTotalHcp = nextWheelHcp + (Number(nextPlayer.pendingNextHole?.cardHandicap) || 0);
        const nextHasSpace = allowLastHoleCombine ? nextWheelHcp < 1 : nextTotalHcp < 1;
        if (bucket === "activeThisHole") {
          bucket = nextHasSpace ? "pendingNextHole" : "pendingAfterNext";
          redirectedToPending = true;
        } else if (bucket === "pendingNextHole" && !nextHasSpace) {
          bucket = "pendingAfterNext";
        }
        const bucketUpdate = updateWheelHandicapBuckets(nextPlayer, historyId, {
          preferredBucket: bucket,
          allowCombineWithCard: allowLastHoleCombine
        });
        if (!bucketUpdate.changed) {
          redoBucketUnavailable = true;
          return;
        }
        Object.assign(nextPlayer, bucketUpdate.player);
        updatedEntry.redoBucket = bucketUpdate.targetBucket;
      } else if (scoreRefs.length > 0) {
        for (const [holeId, hole] of scoreRefs) {
          const score = { ...hole.scores[targetPid] };
          if (!score.skipped && !score.kulanzSkip && !score.fullSpill && !score.deliberateSpill) {
            score.effectiveScore = calcHoleDrinkScore({
              actualSips: score.actualSips,
              preloadApplied: calcEffectiveScorePreload(score, history),
              par: hole.par,
              deckel: hole.deckel ?? hole.cap,
              drinkCategory: hole.drinkCategory,
              hasGegenwind: Boolean(score.hasGegenwind),
              schluckRabatt: Boolean(score.schluckRabatt),
              parSaver: Boolean(score.parSaver)
            });
          }
          hole.scores[targetPid] = score;
          affectedHoleIds.push(holeId);
        }
      }
    }

    if (current.cardBlockedAdded) {
      const blockBuckets = ["activeThisHole", "pendingNextHole"];
      if (shouldUndo) {
        let removedFrom = null;
        for (const bName of blockBuckets) {
          const b = { ...(nextPlayer[bName] || {}) };
          const ids = toArray(b.cardBlockedHistoryIds);
          if (ids.includes(historyId)) {
            const nextIds = ids.filter((id) => id !== historyId);
            b.cardBlockedHistoryIds = nextIds;
            b.cardBlocked = Boolean(b.cardBlockedByCard) || nextIds.length > 0;
            nextPlayer[bName] = b;
            removedFrom = bName;
          }
        }
        updatedEntry.undoCardBlockedBucket = removedFrom;
      } else if (blockBuckets.includes(current.undoCardBlockedBucket)) {
        const targetB = current.undoCardBlockedBucket;
        const b = { ...(nextPlayer[targetB] || {}) };
        const ids = toArray(b.cardBlockedHistoryIds);
        b.cardBlockedHistoryIds = [...new Set([...ids, historyId])];
        b.cardBlocked = true;
        nextPlayer[targetB] = b;
      }
    }

    if (current.blindCardDiscarded && current.blindCardDiscardedCard?.uid) {
      const restoredCard = current.blindCardDiscardedCard;
      const cardsNow = toArray(nextPlayer.handCards);
      const baseSummary = String(current.appliedSummary || "")
        .replace(/\s*\(Karte zurückgegeben\)\.?$/g, "")
        .trim();
      if (shouldUndo) {
        if (!cardsNow.some((c) => c && String(c.uid) === String(restoredCard.uid))) {
          nextPlayer.handCards = [...cardsNow, restoredCard];
        }
        updatedEntry.appliedSummary = `${baseSummary} (Karte zurückgegeben)`.trim();
      } else {
        nextPlayer.handCards = cardsNow.filter((c) => !c || String(c.uid) !== String(restoredCard.uid));
        updatedEntry.appliedSummary = baseSummary;
      }
      if (room.court?.activeCase?.historyId === historyId) {
        room.court.activeCase.appliedSummary = updatedEntry.appliedSummary;
      }
    }

    if (room.court?.activeCase?.historyId === historyId) {
      room.court.activeCase.blindCardPenaltyUndone = shouldUndo;
    }
    if (current.blindCardPending && current.blindCardFallbackApplied) {
      const baseSummary = String(current.appliedSummary || "")
        .replace(/\s*\(Strafpunkt widerrufen\)\.?$/g, "")
        .trim();
      const nextSummary = shouldUndo
        ? `${baseSummary} (Strafpunkt widerrufen)`.trim()
        : baseSummary;
      updatedEntry.appliedSummary = nextSummary;
      if (room.court?.activeCase?.historyId === historyId) {
        room.court.activeCase.appliedSummary = nextSummary;
      }
    }

    if (shouldUndo && handicap > 0 && !foundBucket && !scoreRefs.length && !forfeitedRefs.length) {
      missingHandicapReference = true;
    }
    room.players[targetPid] = nextPlayer;
    return room;
  });
  if (!tx.committed || !entrySnapshot) {
    if (redoBucketUnavailable) showToast("Redo abgebrochen: Es gibt keinen freien Handicap-Bucket.", "error");
    return false;
  }
  if (missingHandicapReference) showToast("Undo markiert, aber das Handicap war weder im Bucket noch im Score referenziert.", "error");
  for (const holeId of affectedHoleIds) await reconcileEvaluatedHole(holeId);

  if (!silent) {
    const playerName = state.room?.players?.[targetPid]?.name || "Spieler";
    const verb = shouldUndo ? "Undo" : "Redo";
    const restoredHandicap = Number(entrySnapshot.wheelHandicapAdded) || 0;
    await addFeed("court", `${verb}: ${playerName} (${entrySnapshot.label || entrySnapshot.reason}).`, true, { playerId: targetPid });
    if (!missingHandicapReference) showToast(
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

async function pickRuleDraft(draftId, optionId, rawInput = "") {
  const visibleDraft = state.room?.ruleDraft;
  if (!visibleDraft || visibleDraft.draftId !== draftId) return false;

  const canChoose = state.isHost ||
    state.playerId === visibleDraft.chooserId ||
    effectivePlayerId() === visibleDraft.chooserId;
  if (!canChoose) {
    showToast("Nur der Lochsieger oder ein Admin darf hier wählen.", "error");
    return false;
  }

  const chosenOption = toArray(visibleDraft.options).find((o) => o.id === optionId);
  if (!chosenOption) return false;

  const needsText = Boolean(chosenOption.needsInput || chosenOption.isCustom || chosenOption.special === "tabu");
  const cleanText = String(rawInput || "").trim();
  let parsedTabuWords = null;

  let normalizedInputText = cleanText;
  if (needsText) {
    if (!cleanText) {
      showToast(chosenOption.special === "tabu" ? "Bitte 1–4 Tabu-Wörter eingeben." : "Bitte gib deinen Regeltext ein.", "error");
      return false;
    }
    const maxLen = chosenOption.special === "tabu" ? 60 : 120;
    if (cleanText.length > maxLen) {
      showToast(`Text zu lang (max. ${maxLen} Zeichen).`, "error");
      return false;
    }
    if (chosenOption.special === "tabu") {
      parsedTabuWords = cleanText.split(/[,;\n]+/).map((w) => w.trim()).filter(Boolean).slice(0, 4);
      if (parsedTabuWords.length === 0) {
        showToast("Bitte mindestens ein Tabu-Wort eingeben.", "error");
        return false;
      }
      normalizedInputText = parsedTabuWords.join(", ");
    }
    if (isCustomRuleTextActive(state.room, chosenOption.id, normalizedInputText)) {
      showToast("Exakt dieser Regel-/Tabu-Text ist bereits aktiv oder wartet.", "error");
      return false;
    }
  }

  let failReason = null;
  let queuedSnapshot = null;

  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    failReason = null;
    queuedSnapshot = null;

    const draft = curr.ruleDraft;
    if (!draft || draft.draftId !== draftId) {
      failReason = "stale";
      return;
    }
    const txCanChoose = state.isHost ||
      state.playerId === draft.chooserId ||
      effectivePlayerId() === draft.chooserId;
    if (!txCanChoose) {
      failReason = "permission";
      return;
    }
    if ((Number(curr.settings?.fifoMaxRules) || 0) <= 0) {
      curr.ruleDraft = null;
      failReason = "disabled_system";
      return curr;
    }
    const opt = toArray(draft.options).find((o) => o.id === optionId);
    if (!opt) {
      failReason = "missing";
      return;
    }
    if (!isRuleEnabled(curr.settings, opt.id)) {
      failReason = "disabled_rule";
      return;
    }
    if (needsText && isCustomRuleTextActive(curr, opt.id, normalizedInputText)) {
      failReason = "dup_text";
      return;
    }

    const activeList = toArray(curr.fifo?.active);
    if (!opt.repeatable && (activeList.some((r) => r.ruleId === opt.id) || curr.queuedRule?.ruleId === opt.id)) {
      failReason = "already_active";
      return;
    }

    const pickerName = curr.players?.[state.playerId]?.name || "Spieler";
    const queued = {
      uid: generateId("qrule"),
      ruleId: opt.id,
      title: opt.title,
      short: opt.short || "",
      detail: opt.detail || "",
      isCustom: Boolean(opt.isCustom),
      needsInput: Boolean(opt.needsInput),
      special: opt.special || null,
      customText: needsText ? (parsedTabuWords ? parsedTabuWords.join(", ") : cleanText) : null,
      tabuWords: parsedTabuWords || null,
      activateAfterHoleOrder: Number(draft.sourceHoleOrder) || 0,
      pickedById: state.playerId,
      pickedByName: pickerName,
      createdAt: serverNow()
    };
    curr.queuedRule = queued;
    queuedSnapshot = queued;

    if (!opt.repeatable) {
      const prevUsed = toArray(curr.rulesState?.usedRuleIds);
      curr.rulesState = {
        ...(curr.rulesState || {}),
        usedRuleIds: [...new Set([...prevUsed, opt.id])]
      };
    }

    curr.ruleDraft = null;
    return curr;
  });

  if (!tx.committed || !queuedSnapshot) {
    const msgs = {
      stale: "Diese Regelwahl wurde bereits abgeschlossen.",
      permission: "Nur der Lochsieger oder ein Admin darf hier wählen.",
      disabled_system: "Zusatzregeln wurden im Setup ausgeschaltet.",
      disabled_rule: "Diese Regel wurde inzwischen deaktiviert.",
      dup_text: "Exakt dieser Text ist bereits aktiv oder wartet.",
      already_active: "Diese Regel ist bereits aktiv oder wartet."
    };
    showToast(msgs[failReason] || "Regelwahl konnte nicht gespeichert werden.", "error");
    return false;
  }

  state.selectedRuleDraftOptionId = null;
  state.ruleDraftInput = "";
  state.ruleDraftOpenManual = false;
  state.dismissedRuleDraftId = null;
  state.renderedRuleDraftKey = null;
  hideRuleDraftOverlay();

  const afterOrder = Number(queuedSnapshot.activateAfterHoleOrder) || 0;
  const committedRoom = tx.snapshot.val();
  const targetHole = getSortedHoles(committedRoom).find(
    (h) => (Number(h.order ?? h.number) || 0) > afterOrder
  );
  const nextOrder = targetHole ? (Number(targetHole.order ?? targetHole.number) || afterOrder + 1) : afterOrder + 1;
  const hasTargetCheckIn = Boolean(
    targetHole && Object.keys(targetHole.checkIns || {}).length > 0
  );
  const label = getFifoRuleDisplayTitle(queuedSnapshot);
  if (!targetHole) {
    await addFeedAfterCommit("rule", `${queuedSnapshot.pickedByName} hat gewählt: „${label}“ (kein weiteres Loch vorhanden).`, false, { targetPlayerIds: [queuedSnapshot.pickedById] });
    showToast(`Regel gespeichert: ${label}`, "success");
    return true;
  }
  await addFeedAfterCommit(
    "rule",
    `${queuedSnapshot.pickedByName} hat für Loch ${nextOrder} gewählt: „${label}“${hasTargetCheckIn ? " (wird direkt aktiviert)." : " (wartet auf Check-in)."}`,
    false,
    { targetPlayerIds: [queuedSnapshot.pickedById] }
  );
  if (hasTargetCheckIn) {
    await activateQueuedRuleIfDue(targetHole.id);
  } else {
    showToast(`Wartet auf Loch ${nextOrder}: ${label}`, "success");
  }
  return true;
}

function buildFifoRuleInstanceFromRoom(room, source, holeId = null) {
  const activePlayerIds = Object.entries(room?.players || {})
    .filter(([, p]) => p && !p.removed && !p.paused)
    .map(([id]) => id);
  const ruleId = source.ruleId || source.id;
  const def = getFifoRule(ruleId);
  const inst = {
    uid: generateId("fifo"),
    ruleId,
    addedAt: serverNow(),
    holeId: holeId || null,
    activatedBy: source.pickedByName || room?.players?.[state.playerId]?.name || "Host"
  };

  if (source.customText) inst.customText = String(source.customText).trim();
  if (def?.special === "tabu") {
    const sourceTabuWords = toArray(source.tabuWords).map((w) => String(w || "").trim()).filter(Boolean);
    inst.tabuWords = sourceTabuWords.length > 0
      ? sourceTabuWords.slice(0, 4)
      : pickRandomTabuWords();
  } else if (def?.special === "thumb") {
    inst.thumbMasterId = cryptoPick(activePlayerIds) || state.playerId || null;
  } else if (def?.special === "buddies") {
    inst.buddyGroups = buildBuddyPairs(activePlayerIds);
  }
  return inst;
}

function activateQueuedRuleInRoomTx(curr, triggerHoleId = null, forceNow = false) {
  const queued = curr?.queuedRule;
  if (!queued) return null;

  const maxSlots = Number(curr.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules) || 0;
  if (maxSlots <= 0) {
    curr.queuedRule = null;
    return { cancelled: true, title: getFifoRuleDisplayTitle(queued) };
  }

  const triggerHole = triggerHoleId ? curr.holes?.[triggerHoleId] : null;
  const triggerOrder = Number(triggerHole?.order ?? triggerHole?.number) || 0;
  const waitAfter = Number(queued.activateAfterHoleOrder) || 0;
  if (!forceNow && triggerOrder <= waitAfter) return null;

  const list = [...toArray(curr.fifo?.active)];
  const inst = buildFifoRuleInstanceFromRoom(curr, queued, triggerHoleId);
  list.push(inst);

  const evictedTitles = [];
  while (list.length > maxSlots) {
    const removed = list.shift();
    evictedTitles.push(getFifoRuleDisplayTitle(removed));
  }

  curr.fifo = { ...(curr.fifo || {}), active: list };
  curr.queuedRule = null;
  if (triggerHoleId && curr.holes?.[triggerHoleId]) {
    curr.holes[triggerHoleId].ruleStepDone = true;
  }

  return {
    activated: true,
    title: getFifoRuleDisplayTitle(inst),
    holeOrder: triggerOrder || waitAfter + 1,
    evictedTitles
  };
}

async function activateQueuedRuleIfDue(triggerHoleId, { forceNow = false } = {}) {
  if (!state.room?.queuedRule && !forceNow) return false;
  let resultInfo = null;
  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    resultInfo = activateQueuedRuleInRoomTx(curr, triggerHoleId, forceNow);
    if (!resultInfo) return;
    return curr;
  });
  if (!tx.committed || !resultInfo) return false;

  if (resultInfo.cancelled) {
    showToast(`Wartende Regel „${resultInfo.title}“ entfernt (Regeln deaktiviert).`);
    return true;
  }
  const replaced = resultInfo.evictedTitles?.length
    ? ` (ersetzt älteste Regel: „${resultInfo.evictedTitles.join("“, „")}“)`
    : "";
  const msg = forceNow
    ? `Neue Regel sofort aktiviert: „${resultInfo.title}“${replaced}.`
    : `Neue Regel aktiv ab Loch ${resultInfo.holeOrder}: „${resultInfo.title}“${replaced}.`;
  await addFeedAfterCommit("rule", msg, forceNow);
  showBanner("📜 Neue Zusatzregel aktiv", `${resultInfo.title}${replaced}`, false);
  triggerFeedback("gold");
  showToast(msg, "success");
  return true;
}

function toggleHistoryEntryUndo(historyId, shouldUndo) {
  return applyHistoryUndoState(historyId, shouldUndo);
}

function openPlayerCleanupModal(targetPid) {
  if (!state.isHost) return;
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Bereinigen im Admin-Tab wieder öffnen.", "error");
    return;
  }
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
  const playerScoreBreakdown = computePlayerScoreBreakdown(state.room, targetPid);
  const playerScores = holes.filter((h) => h.scores?.[targetPid]?.locked);
  const playerCheckIns = holes.filter((h) => h.checkIns?.[targetPid]);

  const rawName = String(player.name || "").trim();
  const escName = rawName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const nameRe = rawName.length >= 2 ? new RegExp(`(^|[^\\p{L}\\p{N}])${escName}($|[^\\p{L}\\p{N}])`, "iu") : null;
  const feedMatches = Object.entries(state.room?.liveFeed || {})
    .map(([id, ev]) => ({ id, ...(ev || {}) }))
    .filter((ev) => {
      const targets = toArray(ev.targetPlayerIds);
      if (targets.length > 0) {
        return targets.includes(targetPid);
      }
      if (ev.playerId) return ev.playerId === targetPid;
      return Boolean(nameRe && nameRe.test(String(ev.text || "")));
    })
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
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
            const liveScore = playerScoreBreakdown.holeItems.find((item) => item.holeId === h.id)?.points ?? sc.effectiveScore;
            return `
              <div class="cleanup-item">
                <div class="text-xs"><strong>Loch ${escapeHtml(String(h.order ?? h.number ?? ""))}:</strong> ${escapeHtml(h.name)} (${escapeHtml(formatScore(liveScore))})</div>
                <div class="row">
                  <button type="button" class="btn btn-secondary btn-sm" data-cleanup-edit-score="${escapeHtml(String(h.id))}">Ändern</button>
                  <button type="button" class="btn btn-danger btn-sm" data-cleanup-del-score="${escapeHtml(String(h.id))}">Löschen</button>
                </div>
              </div>
            `;
          }).join("") || `<div class="text-xs dim">Keine gespeicherten Scores.</div>`}
          ${playerCheckIns.map((h) => `
            <div class="cleanup-item">
              <div class="text-xs">Check-in · Loch ${escapeHtml(String(h.order ?? h.number ?? ""))}: ${escapeHtml(h.name)}</div>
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

      $("#btn-cleanup-undo-accuser", root)?.addEventListener("click", async (event) => {
        const btn = event.currentTarget;
        const ok = await confirmCriticalAction({
          title: "Alle Meldungen widerrufen?",
          message: `${asAccuserActive.length} aktive Meldung(en) von ${player.name} werden rückgängig gemacht.`,
          secondTitle: "Wirklich alle widerrufen?",
          secondMessage: `Alle ${asAccuserActive.length} Meldungen von ${player.name} werden gesammelt zurückgesetzt.`,
          confirmText: "Alle widerrufen"
        });
        if (!ok) return;
        await runSafeAction(btn, async () => {
          let undoneCount = 0;
          for (const h of asAccuserActive) {
            if (await applyHistoryUndoState(h.id, true, { skipConfirm: true, silent: true })) undoneCount += 1;
          }
          if (!undoneCount) {
            showToast("Keine Meldung konnte widerrufen werden.", "error");
            return false;
          }
          await addFeedAfterCommit("court", `Host hat ${undoneCount} Meldung(en) von ${player.name} bereinigt.`, true, { playerId: targetPid });
          showToast(`${undoneCount} Meldung(en) widerrufen`, "success");
          openPlayerCleanupModal(targetPid);
        }, "Meldungen konnten nicht widerrufen werden.");
      });

      $("#btn-cleanup-undo-accused", root)?.addEventListener("click", async (event) => {
        const btn = event.currentTarget;
        const ok = await confirmCriticalAction({
          title: "Alle Strafen widerrufen?",
          message: `${asAccusedActive.length} aktive Urteile/Strafen gegen ${player.name} werden rückgängig gemacht.`,
          secondTitle: "Wirklich alle Strafen widerrufen?",
          secondMessage: `Alle ${asAccusedActive.length} Strafen gegen ${player.name} werden gesammelt rückgängig gemacht.`,
          confirmText: "Alle widerrufen"
        });
        if (!ok) return;
        await runSafeAction(btn, async () => {
          let undoneCount = 0;
          for (const h of asAccusedActive) {
            if (await applyHistoryUndoState(h.id, true, { skipConfirm: true, silent: true })) undoneCount += 1;
          }
          if (!undoneCount) {
            showToast("Keine Strafe konnte widerrufen werden.", "error");
            return false;
          }
          await addFeedAfterCommit("court", `Host hat ${undoneCount} Strafe(n) von ${player.name} widerrufen.`, true, { playerId: targetPid });
          showToast(`${undoneCount} Strafe(n) widerrufen`, "success");
          openPlayerCleanupModal(targetPid);
        }, "Strafen konnten nicht widerrufen werden.");
      });

      $$("[data-cleanup-edit-score]", root).forEach((btn) => {
        btn.addEventListener("click", () => openAdminEditScoreModal(btn.dataset.cleanupEditScore, targetPid));
      });

      $$("[data-cleanup-del-score]", root).forEach((btn) => {
        btn.addEventListener("click", async () => {
          const hid = btn.dataset.cleanupDelScore;
          const ok = await confirmAction({
            title: "Score löschen?",
            message: `Score von ${player.name} an Loch ${state.room?.holes?.[hid]?.order ?? state.room?.holes?.[hid]?.number ?? "?"} löschen? Kronen werden automatisch neu abgeglichen.`,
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
        const ok = await confirmCriticalAction({
          title: "Alle Feed-Einträge löschen?",
          message: `${feedMatches.length} passende Feed-Einträge von ${player.name} werden dauerhaft gelöscht.`,
          secondTitle: "Wirklich alle löschen?",
          secondMessage: `Diese ${feedMatches.length} Feed-Einträge können danach nicht wiederhergestellt werden.`,
          confirmText: "Alle löschen"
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
  syncRuleDraftOverlay();
  syncGatheringOverlay();
  syncFinaleOverlay();
  syncHandOverflowOverlay();
  syncCardChallengeOverlay();
  syncBodyModalLock();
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
    (activeCase && !isCourtCaseDismissed(activeCase)) ||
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
        const applied = await applyCourtOutcome({
          expectedStatus: "spinning",
          expectedSpinId: spinId,
          expectedCaseId: activeCase.caseId,
          resolutionType: "wheel",
          outcome: slice
        });
        if (applied) {
          wheelFinalizeErrorSpinId = null;
        } else {
          activeSpinTimerId = null;
          wheelFinalizeErrorSpinId = spinId;
          state.renderedCourtKey = null;
          syncCourtOverlay();
        }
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
  syncBodyModalLock();

  const histEntry = activeCase.historyId ? state.room?.court?.history?.[activeCase.historyId] : null;
  const accusedNonBombCards = getPlayerHandCards(accused).filter((c) => c && c.cardId !== "zeitbombe");
  const canApplyBlindFallback = Boolean(
    histEntry?.blindCardPending &&
    !histEntry?.blindCardFallbackApplied &&
    !histEntry?.blindCardDiscarded &&
    !histEntry?.undone &&
    (state.isHost || effectivePlayerId() === activeCase.accusedId || state.playerId === activeCase.accusedId)
  );
  const canRespin = Boolean(
    state.isHost &&
    settings.petzMode === "wheel_and_direct" &&
    activeCase.status === "resolved" &&
    (!activeCase.historyId || (histEntry && !histEntry.undone && !histEntry.blindCardFallbackApplied && !histEntry.blindCardDiscarded))
  );
  const respinCount = Number(activeCase.respinCount) || 0;
  const key = `${activeCase.caseId}|${respinCount}|${activeCase.status}|${activeCase.spinId || ""}|${canSpin}|${canDirect}|${canApplyBlindFallback}|${accusedNonBombCards.length}|${canRespin}|${activeCase.status === "spinning" ? "" : `${Boolean(accused?.yellowCard)}|${settings.petzMode}|${Boolean(histEntry?.blindCardFallbackApplied)}|${Boolean(histEntry?.blindCardDiscarded)}|${Boolean(histEntry?.undone)}|${Boolean(activeCase.blindCardPenaltyUndone)}`}`;

  if (clapperResetTimer) {
    clearTimeout(clapperResetTimer);
    clapperResetTimer = null;
  }
  if (state.renderedCourtKey === key) return;
  state.renderedCourtKey = key;

  if (activeSpinRafId) {
    cancelAnimationFrame(activeSpinRafId);
    activeSpinRafId = null;
  }

  if (activeCase.status === "pending") {
    const wheelAllowed = settings.petzMode === "wheel_and_direct";
    const wheelGroups = new Map();
    WHEEL_SLICES.forEach((slice) => {
      const groupKey = slice.type === "points" ? `${slice.type}:${slice.value}` : slice.type;
      const groupLabel = slice.type === "points"
        ? `+${slice.value} Strafpunkt${slice.value === 1 ? "" : "e"}`
        : slice.type === "stamperl"
          ? "1 Stamperl"
          : slice.label;
      const group = wheelGroups.get(groupKey) || { label: groupLabel, count: 0 };
      group.count += 1;
      wheelGroups.set(groupKey, group);
    });
    const wheelOddsHtml = [...wheelGroups.values()].map((group) => {
      const percentage = (group.count / WHEEL_SLICES.length * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 });
      return `<span>${group.count}/${WHEEL_SLICES.length} · ${percentage}% ${escapeHtml(group.label)}</span>`;
    }).join("");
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
            <div class="text-xs muted mt-1">Gemeldet von ${escapeHtml(acName)}${accused?.yellowCard ? " · 🟡 1. Gelbe Karte (2. = +2)" : ""}</div>
          </div>

          ${wheelAllowed ? `
            <div class="wheel-stage wheel-stage-clean" style="width:236px;">
              <div class="wheel-pointer wheel-pointer-live"></div>
              <div class="wheel-rotator wheel-rotator-live">${buildWheelSvg()}</div>
              ${canSpin
                ? `<button type="button" class="wheel-hub wheel-hub-btn" data-action="court-spin" aria-label="Glücksrad drehen" title="Glücksrad drehen">⚖️</button>`
                : `<div class="wheel-hub is-disabled" aria-hidden="true">⚖️</div>`}
            </div>
            <div class="wheel-odds-grid text-xs dim">
              ${wheelOddsHtml}
            </div>
            ${canSpin
              ? `<button type="button" class="btn btn-gold btn-block" data-action="court-spin">
                   🎡 Glücksrad drehen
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
          <div class="wheel-stage wheel-stage-clean" style="width:min(274px,100%);">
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
          const winG = rotEl?.querySelector(`[data-slice-idx="${activeCase.targetSliceIdx}"]`);
          winG?.classList.add("is-winning-slice");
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
            <p class="text-sm muted mt-2">${escapeHtml(histEntry?.appliedSummary || activeCase.appliedSummary)}</p>
          </div>
          ${canApplyBlindFallback
            ? (accusedNonBombCards.length > 0
                ? `<div class="mt-2">
                     <div class="text-xs text-gold" style="font-weight:700;text-align:center;">Blinde Karte wählen (Zeitbombe bleibt geschützt):</div>
                     <div class="blind-card-grid">
                       ${accusedNonBombCards.map((_, idx) => `
                         <button type="button" class="blind-card-back"
                                 data-action="blind-card-pick"
                                 data-history-id="${escapeHtml(String(activeCase.historyId))}"
                                 data-player-id="${escapeHtml(String(activeCase.accusedId))}"
                                 data-case-id="${escapeHtml(String(activeCase.caseId))}"
                                 data-pick-idx="${idx}">
                           <span style="font-size:22px;">🃏</span>
                           <span>${accusedNonBombCards.length === 2 ? (idx === 0 ? "Links" : "Rechts") : `Karte ${idx + 1}`}</span>
                         </button>
                       `).join("")}
                     </div>
                   </div>`
                : `<button type="button" class="btn btn-danger btn-block mt-2"
                       data-action="blind-card-no-card"
                       data-history-id="${escapeHtml(String(activeCase.historyId))}"
                       data-player-id="${escapeHtml(String(activeCase.accusedId))}"
                       data-case-id="${escapeHtml(String(activeCase.caseId))}">
                     0 abwerfbare Handkarten → +1 Strafpunkt
                   </button>`)
            : ""}
          <div class="text-xs dim" style="text-align:center;">Grund: ${escapeHtml(activeCase.reason)} · Entschieden von ${escapeHtml(activeCase.resolvedBy || "?")}</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="dismiss-court">Ausblenden</button>
          ${canRespin ? `<button type="button" class="btn btn-gold" data-action="court-respin">Nochmal drehen</button>` : ""}
          ${state.isHost ? `<button type="button" class="btn btn-primary" data-action="court-close-resolved">Schließen (für alle)</button>` : ""}
        </div>
      </div>
    `;
  }
}

function hideRuleDraftOverlay() {
  const root = $("#rule-draft-root");
  if (!root) return;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedRuleDraftKey = null;
  syncBodyModalLock();
}

function isCourtOverlayBlocking() {
  const activeCase = state.room?.court?.activeCase;
  if (!activeCase || !["pending", "spinning", "resolved"].includes(activeCase.status)) return false;
  return !isCourtCaseDismissed(activeCase) || state.courtOpenManual;
}

function syncRuleDraftOverlay() {
  const root = $("#rule-draft-root");
  if (!root) return;
  const settings = getSettings();
  const draft = state.room?.ruleDraft || null;

  const isStandardModalOpen = Boolean($("#modal-root") && !$("#modal-root").classList.contains("hidden"));
  if (!draft || settings.fifoMaxRules <= 0 || isTournamentFinished() || isCourtOverlayBlocking() || isCardChallengeBlocking() || isHandOverflowBlocking() || isStandardModalOpen) {
    hideRuleDraftOverlay();
    return;
  }

  const dismissed = state.dismissedRuleDraftId === draft.draftId && !state.ruleDraftOpenManual;
  if (dismissed) {
    hideRuleDraftOverlay();
    return;
  }

  const canChoose = state.isHost ||
    state.playerId === draft.chooserId ||
    effectivePlayerId() === draft.chooserId;
  const nextOrder = (Number(draft.sourceHoleOrder) || 0) + 1;
  const draftOptions = toArray(draft.options);
  const selectedOpt = draftOptions.find((o) => o.id === state.selectedRuleDraftOptionId && isRuleEnabled(settings, o.id)) || null;
  const needsText = Boolean(selectedOpt && (selectedOpt.needsInput || selectedOpt.isCustom || selectedOpt.special === "tabu"));
  const allOptionsDisabled = draftOptions.length > 0 && draftOptions.every((o) => !isRuleEnabled(settings, o.id));
  const enabledSig = draftOptions.map((o) => (isRuleEnabled(settings, o.id) ? "1" : "0")).join("");
  const myEffPlayer = getEffectivePlayer();
  const myRerollCard = settings.cardsEnabled && myEffPlayer && !myEffPlayer.playedCardThisHole && !myEffPlayer.activeThisHole?.cardBlocked
    ? getPlayerHandCards(myEffPlayer).find((c) => c?.cardId === "reroll") || null
    : null;
  const chooserObj = draft.chooserId ? state.room?.players?.[draft.chooserId] : null;
  const chooserInactive = Boolean(draft.chooserId && (!chooserObj || chooserObj.paused || chooserObj.removed));
  const key = `${draft.draftId}|${canChoose}|${chooserInactive}|${selectedOpt?.id || ""}|${enabledSig}|${allOptionsDisabled}|${myRerollCard?.uid || ""}`;

  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  syncBodyModalLock();
  if (state.renderedRuleDraftKey === key) return;
  state.renderedRuleDraftKey = key;

  const optionsHtml = draftOptions.map((opt) => {
    const isSel = selectedOpt?.id === opt.id;
    const isOptEnabled = isRuleEnabled(settings, opt.id);
    const isCustomLike = Boolean(opt.needsInput || opt.isCustom || opt.special === "tabu");
    const statusPill = !isOptEnabled
      ? `<span class="badge">Deaktiviert</span>`
      : isCustomLike
        ? `<span class="badge badge-gold">Text nötig</span>`
        : opt.isLanguage
          ? `<span class="rule-cat-pill is-lang">Sprache</span>`
          : `<span class="rule-cat-pill">${escapeHtml(getFifoCategoryLabel(opt.category))}</span>`;
    if (canChoose) {
      return `
        <button type="button" class="rule-draft-option ${isSel ? "is-selected" : ""} ${!isOptEnabled ? "is-disabled" : ""}"
                data-action="select-rule-draft-option"
                data-option-id="${escapeHtml(String(opt.id))}"
                ${!isOptEnabled ? "disabled" : ""}>
          <div class="row-between">
            <strong>${escapeHtml(opt.title)}</strong>
            ${statusPill}
          </div>
          <span class="text-xs muted">${escapeHtml(opt.short || "")}</span>
        </button>
      `;
    }
    return `
      <div class="rule-draft-option is-readonly ${!isOptEnabled ? "is-disabled" : ""}">
        <div class="row-between">
          <strong>${escapeHtml(opt.title)}</strong>
          ${!isOptEnabled ? `<span class="badge">Deaktiviert</span>` : `<span class="rule-cat-pill">${escapeHtml(getFifoCategoryLabel(opt.category))}</span>`}
        </div>
        <span class="text-xs muted">${escapeHtml(opt.short || "")}</span>
      </div>
    `;
  }).join("");

  const tabuPresetButtons = selectedOpt?.special === "tabu"
    ? `<div class="row-wrap mt-2">
         ${TABU_PRESETS.map((set, idx) => `
           <button type="button" class="btn btn-secondary btn-sm"
                   data-action="pick-rule-draft-tabu-preset"
                   data-preset-idx="${idx}">${escapeHtml(set.join(" · "))}</button>
         `).join("")}
       </div>`
    : "";

  const tabuWordCount = selectedOpt?.special === "tabu"
    ? String(state.ruleDraftInput || "").split(/[,;\n]+/).map((w) => w.trim()).filter(Boolean).length
    : 0;
  const customInputHtml = canChoose && needsText
    ? `<div class="card" style="padding:11px;border-color:var(--border-gold);">
         <label class="field-label" for="rule-draft-input">
           ${selectedOpt.special === "tabu" ? "1–4 Tabu-Wörter (mit Komma trennen)" : "Eigene Regel eingeben"}
         </label>
         <input id="rule-draft-input" class="input mt-1" type="text"
                maxlength="${selectedOpt.special === "tabu" ? "60" : "120"}"
                value="${escapeHtml(state.ruleDraftInput || "")}"
                placeholder="${selectedOpt.special === "tabu" ? "z. B. Bier, Trinken, Glas" : "z. B. Nur mit ausgestrecktem Arm trinken"}" />
         ${selectedOpt.special === "tabu" ? `<div id="rule-draft-tabu-hint" class="text-xs text-bad mt-1 ${tabuWordCount > 4 ? "" : "hidden"}">Ab dem 5. Wort wird automatisch auf 4 Wörter gekürzt.</div>` : ""}
         ${tabuPresetButtons}
         <button type="button" class="btn btn-gold btn-block mt-2"
                 data-action="confirm-rule-draft"
                 data-draft-id="${escapeHtml(String(draft.draftId))}"
                 data-option-id="${escapeHtml(String(selectedOpt.id))}">Übernehmen</button>
       </div>`
    : "";

  root.innerHTML = `
    <div class="modal-backdrop" data-action="dismiss-rule-draft"></div>
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Zusatzregel wählen">
      <div class="modal-header">
        <h3 class="modal-title text-gold">📜 Regel für Loch ${escapeHtml(String(nextOrder))}</h3>
        <button type="button" class="icon-btn" data-action="dismiss-rule-draft" aria-label="Ausblenden">✕</button>
      </div>
      <div class="modal-body">
        ${chooserInactive ? `<div class="report-status-box is-yellow mb-2"><strong>Loch-Boss ist pausiert</strong> — ein Admin kann die Regel wählen.</div>` : ""}
        <p class="text-xs muted">
          ${canChoose
            ? `Wähle 1 von ${draftOptions.length} Regeln. Sie aktiviert sich beim ersten Check-in an Loch ${escapeHtml(String(nextOrder))}.`
            : `${escapeHtml(draft.chooserName || "Lochsieger")} (Lochsieger) wählt eine Regel für Loch ${escapeHtml(String(nextOrder))}…`}
        </p>
        <div class="stack-sm">${optionsHtml}</div>
        ${customInputHtml}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="dismiss-rule-draft">Ausblenden</button>
        ${myRerollCard ? `<button type="button" class="btn btn-gold-outline" data-action="play-card-direct" data-card-uid="${escapeHtml(String(myRerollCard.uid))}">🎲 Reroll</button>` : ""}
        ${canChoose && allOptionsDisabled ? `<button type="button" class="btn btn-gold" data-action="skip-disabled-rule-draft" data-draft-id="${escapeHtml(String(draft.draftId))}">Überspringen</button>` : ""}
      </div>
    </div>
  `;

  $("#rule-draft-input", root)?.addEventListener("input", (ev) => {
    state.ruleDraftInput = ev.target.value;
    const hint = $("#rule-draft-tabu-hint", root);
    if (hint) {
      const count = String(ev.target.value || "").split(/[,;\n]+/).map((w) => w.trim()).filter(Boolean).length;
      hint.classList.toggle("hidden", count <= 4);
    }
  });
}

/* =========================================================
   VERSAMMLUNG / TREFFPUNKT OVERLAY
========================================================= */
function getDismissedGatheringKey(roomCode) {
  if (!roomCode) return null;
  try {
    return localStorage.getItem(`pg_dismissed_gathering_${roomCode}`) || null;
  } catch {
    return null;
  }
}

function setDismissedGatheringKey(roomCode, gatheringId) {
  state.dismissedGatheringId = gatheringId || null;
  if (!roomCode || !gatheringId) return;
  try {
    localStorage.setItem(`pg_dismissed_gathering_${roomCode}`, String(gatheringId));
  } catch {}
}

function hideGatheringOverlay() {
  const root = $("#gathering-modal-root");
  if (!root) return;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedGatheringKey = null;
  syncBodyModalLock();
}

function syncGatheringOverlay() {
  const root = $("#gathering-modal-root");
  if (!root) return;
  const gathering = state.room?.gathering || null;
  const isStandardModalOpen = Boolean($("#modal-root") && !$("#modal-root").classList.contains("hidden"));
  if (!gathering?.id || isCourtOverlayBlocking() || isCardChallengeBlocking() || isHandOverflowBlocking() || isStandardModalOpen) {
    hideGatheringOverlay();
    return;
  }
  const ageMs = Math.max(0, serverNow() - (Number(gathering.createdAt) || 0));
  if (ageMs > 10 * 60 * 1000) {
    hideGatheringOverlay();
    return;
  }
  const isCaller = gathering.callerId === state.playerId;
  const dismissedId = state.dismissedGatheringId || getDismissedGatheringKey(state.roomCode);
  if (isCaller || dismissedId === gathering.id) {
    hideGatheringOverlay();
    return;
  }

  if (state.lastSeenGatheringId !== gathering.id) {
    state.lastSeenGatheringId = gathering.id;
    triggerFeedback("gold");
    showBanner(
      "📣 Versammlung",
      `${gathering.callerName || "Spieler"} ruft zur Versammlung${gathering.message ? `: ${gathering.message}` : ""}`,
      false
    );
  }

  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  syncBodyModalLock();

  const key = `${gathering.id}|${gathering.message || ""}`;
  if (state.renderedGatheringKey === key) return;
  state.renderedGatheringKey = key;

  root.innerHTML = `
    <div class="modal-backdrop" data-action="dismiss-gathering" data-gathering-id="${escapeHtml(String(gathering.id))}"></div>
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Versammlung">
      <div class="modal-header">
        <h3 class="modal-title text-gold">📣 Versammlung</h3>
        <button type="button" class="icon-btn" data-action="dismiss-gathering" data-gathering-id="${escapeHtml(String(gathering.id))}" aria-label="Ausblenden">✕</button>
      </div>
      <div class="modal-body">
        <div class="gathering-hero">
          <div style="font-size:32px;line-height:1;">📣</div>
          <div class="gathering-hero-title">${escapeHtml(gathering.callerName || "Ein Mitspieler")} ruft zur Versammlung</div>
          ${gathering.message ? `<div class="gathering-hero-msg">${escapeHtml(gathering.message)}</div>` : ""}
          <div class="text-xs dim mt-2">${formatTime(gathering.createdAt)}</div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-gold btn-block" data-action="dismiss-gathering" data-gathering-id="${escapeHtml(String(gathering.id))}">Verstanden / Ausblenden</button>
      </div>
    </div>
  `;
}

/* =========================================================
   RUNDEN-ENDE, STECHEN & SIEGEREHRUNG (finale.js)
========================================================= */
function hideFinaleOverlay() {
  const root = $("#finale-modal-root");
  if (!root) return;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedFinaleKey = null;
  syncBodyModalLock();
}

function syncFinaleOverlay() {
  const root = $("#finale-modal-root");
  if (!root || !state.room) return;
  if (!isTournamentFinished(state.room)) {
    state.finaleOpenManual = false;
    state.stechenDraftTieKey = null;
    state.stechenDraftIds = [];
    hideFinaleOverlay();
    return;
  }

  const finishedAt = state.room.meta?.finishedAt || "finished";
  const shouldOpen = state.finaleOpenManual || state.dismissedFinaleAt !== finishedAt;
  if (!shouldOpen || isCourtOverlayBlocking() || isCardChallengeBlocking()) {
    hideFinaleOverlay();
    return;
  }

  const unresolved = findUnresolvedFinaleTies(state.room);
  const activeTie = unresolved[0] || null;
  if (activeTie && state.stechenDraftTieKey !== activeTie.tieKey) {
    state.stechenDraftTieKey = activeTie.tieKey;
    state.stechenDraftIds = [];
  } else if (!activeTie) {
    state.stechenDraftTieKey = null;
    state.stechenDraftIds = [];
  }

  const tbSig = JSON.stringify(state.room.finale?.tieBreakers || {});
  const key = `${finishedAt}|${state.isHost}|${tbSig}|${state.stechenDuelType}|${state.stechenDraftIds.join(",")}`;
  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  syncBodyModalLock();

  if (state.renderedFinaleKey === key) return;
  const wasClosed = state.renderedFinaleKey === null;
  state.renderedFinaleKey = key;

  root.innerHTML = buildFinaleOverlayHtml({
    room: state.room,
    roomCode: state.roomCode,
    isHost: state.isHost,
    selectedDuelType: state.stechenDuelType,
    stechenDraftIds: state.stechenDraftIds
  });
  if (wasClosed) {
    if ($("#modal-root") && !$("#modal-root").classList.contains("hidden")) {
      closeModal();
    }
    triggerFeedback("gold");
  }
}

async function finishTournament() {
  if (!state.isHost || !state.room) {
    showToast("Nur ein Admin darf das Turnier beenden.", "error");
    return false;
  }
  if (isTournamentFinished()) {
    state.finaleOpenManual = true;
    syncFinaleOverlay();
    return true;
  }

  const holes = getSortedHoles(state.room);
  const openHoles = holes.filter((h) => !h.evaluated);
  const warnings = [];
  if (openHoles.length > 0) {
    warnings.push(`${openHoles.length} noch nicht ausgewertete${openHoles.length === 1 ? "s Loch" : " Löcher"}`);
  }
  const activeCase = state.room.court?.activeCase;
  if (activeCase && ["pending", "spinning", "resolved"].includes(activeCase.status)) {
    warnings.push("1 offener Gerichts-Fall");
  }
  if (state.room.ruleDraft) {
    warnings.push("1 offene FIFO-Regelwahl");
  }
  const pendingChallenges = Object.values(state.room.cardChallenges || {}).filter((c) => c && c.status === "pending");
  if (pendingChallenges.length > 0) {
    warnings.push(`${pendingChallenges.length} offene Karten-Reaktion${pendingChallenges.length === 1 ? "" : "en"}`);
  }

  const warnText = warnings.length > 0
    ? ` Achtung — es laufen noch: ${warnings.join(", ")}. Beim Beenden werden offene Overlays sauber geschlossen.`
    : " Alle Löcher sind fertig — das Turnier wechselt in den Lese-Modus und die Siegerehrung öffnet sich live für alle.";

  const confirmed = openHoles.length > 0
    ? await confirmCriticalAction({
        title: "Turnier jetzt beenden & Siegerehrung starten?",
        message: `Das Turnier wird sofort für alle Spieler abgeschlossen.${warnText}`,
        secondTitle: "Trotz offener Löcher beenden?",
        secondMessage: "Offene Löcher bleiben unbewertet, die Siegerehrung startet sofort. Du kannst das Turnier im Admin-Tab jederzeit wieder öffnen.",
        confirmText: "🏆 Jetzt beenden"
      })
    : await confirmAction({
        title: "Turnier beenden & Siegerehrung starten?",
        message: `Bist du sicher?${warnText}`,
        confirmText: "🏆 Siegerehrung starten",
        cancelText: "Noch weiterspielen"
      });
  if (!confirmed || !state.isHost) return false;

  const now = serverNow();
  const adminName = state.room.players?.[state.playerId]?.name || "Admin";
  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    curr.meta = curr.meta || {};
    curr.meta.status = "finished";
    curr.meta.finishedAt = now;
    curr.meta.finishedBy = adminName;
    // Offene Overlays & wartende Regeln sauber aufräumen, damit nichts über der Siegerehrung hängt
    if (curr.court?.activeCase) curr.court.activeCase = null;
    if (curr.ruleDraft) curr.ruleDraft = null;
    if (curr.queuedRule) curr.queuedRule = null;
    if (curr.cardChallenges) curr.cardChallenges = null;
    Object.values(curr.players || {}).forEach((p) => {
      if (p && p.pendingBunkerCard) p.pendingBunkerCard = null;
    });
    return curr;
  });
  if (!tx.committed) return false;

  state.dismissedFinaleAt = null;
  state.finaleOpenManual = true;
  await addFeedAfterCommit("admin", `🏆 ${adminName} hat das Turnier beendet — Siegerehrung läuft!`, true);
  showToast("Turnier beendet — Siegerehrung gestartet!", "success");
  return true;
}

async function reopenTournament() {
  if (!state.isHost || !state.room) {
    showToast("Nur ein Admin darf das Turnier wieder öffnen.", "error");
    return false;
  }
  const confirmed = await confirmCriticalAction({
    title: "Turnier wieder öffnen?",
    message: "Der Lese-Modus wird aufgehoben — Check-ins, Scores, Extra-Löcher, Karten und Gericht sind wieder aktiv. Bisherige Stechen-Ergebnisse werden zurückgesetzt.",
    secondTitle: "Wirklich wieder öffnen?",
    secondMessage: "Alle Spieler können sofort weiter spielen. Beim nächsten Finale werden Stechen & Awards frisch berechnet.",
    confirmText: "🔓 Turnier wieder öffnen"
  });
  if (!confirmed || !state.isHost) return false;

  const adminName = state.room.players?.[state.playerId]?.name || "Admin";
  await fb.update(roomRef(), {
    "meta/status": "live",
    "meta/finishedAt": null,
    "meta/finishedBy": null,
    "finale": null
  });
  state.finaleOpenManual = false;
  state.dismissedFinaleAt = null;
  state.stechenDraftTieKey = null;
  state.stechenDraftIds = [];
  hideFinaleOverlay();
  await addFeedAfterCommit("admin", `🔓 ${adminName} hat das Turnier wieder geöffnet.`, true);
  showToast("Turnier wieder geöffnet!", "success");
  return true;
}

async function resolveFinaleStechen(tieKey, orderedIds, duelType = "ex_duell") {
  if (!state.isHost || !state.room || !isTournamentFinished() || !tieKey || !Array.isArray(orderedIds) || orderedIds.length < 2) {
    return false;
  }
  const now = serverNow();
  const adminName = state.room.players?.[state.playerId]?.name || "Admin";
  const winnerName = state.room.players?.[orderedIds[0]]?.name || "Spieler";
  await fb.update(roomRef(`finale/tieBreakers/${tieKey}`), {
    orderedIds,
    duelType,
    resolvedAt: now,
    resolvedBy: adminName
  });
  state.stechenDraftTieKey = null;
  state.stechenDraftIds = [];
  await addFeedAfterCommit("admin", `⚡ Stechen entschieden: ${winnerName} setzt sich durch!`, true);
  showToast(`Stechen gespeichert: ${winnerName} gewinnt!`, "success");
  return true;
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (ok) return true;
  } catch {}
  try {
    window.prompt("Ergebnis zum Kopieren:", text);
    return true;
  } catch {}
  return false;
}

async function shareFinaleResult() {
  if (!state.room) return;
  const text = buildFinaleShareText(state.room, state.roomCode);
  try {
    if (navigator.share) {
      await navigator.share({ title: "Pub Golf Finale", text });
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  const copied = await copyTextSafe(text);
  showToast(copied ? "Ergebnis in die Zwischenablage kopiert!" : "Kopieren fehlgeschlagen.", copied ? "success" : "error");
}

async function dismissTableEvent(holeId, eventId) {
  if (!state.room || !holeId || !eventId) return false;
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  let removed = false;
  const tx = await fb.runTransaction(roomRef(`holes/${holeId}/activeTableEvents`), (curr) => {
    const list = toArray(curr);
    const target = list.find((ev) => ev && String(ev.id) === String(eventId));
    if (!target) return;
    if (!state.isHost && target.actorId !== pid && target.actorId !== state.playerId) return;
    removed = true;
    const next = list.filter((ev) => ev && String(ev.id) !== String(eventId));
    return next.length > 0 ? next : null;
  });
  if (tx.committed && removed) {
    showToast("Tisch-Hinweis als erledigt markiert.", "success");
    return true;
  }
  return false;
}

async function callGathering(rawMessage = "") {
  if (!state.room || !state.playerId) return false;
  const now = serverNow();
  const prev = state.room.gathering;
  const lastOwnTs = Math.max(
    Number(state.lastGatheringCallAt) || 0,
    prev?.callerId === state.playerId ? (Number(prev.createdAt) || 0) : 0
  );
  const remainingSec = Math.ceil((30000 - (now - lastOwnTs)) / 1000);
  if (remainingSec > 0) {
    showToast(`Bitte noch ${remainingSec}s warten, bevor du erneut zur Versammlung rufst.`, "error");
    return false;
  }

  const caller = state.room.players?.[state.playerId];
  const callerName = caller?.name || "Spieler";
  const message = String(rawMessage || "").trim().slice(0, 60);
  const id = generateId("gath");
  await fb.set(roomRef("gathering"), {
    id,
    callerId: state.playerId,
    callerName,
    message,
    createdAt: now
  });
  state.lastGatheringCallAt = now;
  setDismissedGatheringKey(state.roomCode, id);
  await addFeedAfterCommit(
    "system",
    `📣 ${callerName} ruft zur Versammlung${message ? `: „${message}“` : ""}.`,
    false,
    { playerId: state.playerId }
  );
  triggerFeedback("gold");
  showToast("Versammlung ausgerufen", "success");
  return true;
}

function openGatheringModal() {
  if (!state.room) return;
  const presets = ["Alle zur Bar", "Gruppenfoto", "Nächstes Loch"];
  openModal({
    title: "📣 Versammlung ausrufen",
    bodyHtml: `
      <p class="text-xs muted">Alle anderen Mitspieler erhalten sofort ein ruhiges Hinweis-Pop-up auf ihrem Handy.</p>
      <div class="gathering-presets">
        ${presets.map((p) => `<button type="button" class="btn btn-secondary btn-sm" data-gathering-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join("")}
      </div>
      <div class="field">
        <label for="gathering-msg-input">Kurze Notiz (optional, max. 60 Zeichen)</label>
        <input id="gathering-msg-input" class="input" type="text" maxlength="60" placeholder="z. B. Alle kurz zusammenkommen" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn btn-gold" id="btn-send-gathering">Versammlung rufen</button>
    `,
    onMount: (root) => {
      const input = $("#gathering-msg-input", root);
      $$("[data-gathering-preset]", root).forEach((btn) => {
        btn.addEventListener("click", () => {
          if (input) input.value = btn.dataset.gatheringPreset || "";
        });
      });
      $("#btn-send-gathering", root)?.addEventListener("click", async (event) => {
        const saved = await runSafeAction(
          event.currentTarget,
          () => callGathering(input?.value || ""),
          "Versammlung konnte nicht gesendet werden."
        );
        if (saved) closeModal();
      });
    }
  });
}

/* =========================================================
   ETAPPE 3: KARTEN-ENGINE, KONTER-OVERLAY & BLINDE KARTE WEG
========================================================= */
function getCardThemeTag(def) {
  if (!def) return "Karte";
  if (def.id === "zeitbombe") return "Geheim";
  if (def.instant) return "Sofort";
  if (def.theme === "defense") return "Schutz";
  if (def.theme === "curse") return "Fluch";
  if (def.theme === "attack") return "Angriff";
  if (def.theme === "bonus") return "Bonus";
  return "Taktik";
}

function getNextHoleBucketKeyForPlayer(room, targetPid) {
  const openHole = getSortedHoles(room).find((h) => !h.evaluated) || null;
  if (!openHole) return "pendingNextHole";
  const checkedIn = Boolean(openHole.checkIns?.[targetPid]);
  const locked = Boolean(openHole.scores?.[targetPid]?.locked);
  return !checkedIn && !locked ? "activeThisHole" : "pendingNextHole";
}

function applyChallengeEffectInTx(room, ch, now) {
  const target = room.players?.[ch.targetId];
  const attacker = room.players?.[ch.attackerId];
  if (!target) return;
  const def = getCardDef(ch.cardId);
  if (!def) return;

  if (ch.cardId === "bunker_strafe") {
    const histId = generateId("ch");
    target.penaltiesTotal = (Number(target.penaltiesTotal) || 0) + 2;
    room.court = room.court || {};
    room.court.history = room.court.history || {};
    room.court.history[histId] = {
      ts: now,
      accusedId: ch.targetId,
      playerName: target.name || "Spieler",
      accuserId: ch.attackerId,
      reason: `🏖️ Bunker-Strafe von ${ch.attackerName || "Spieler"}`,
      resolutionType: "card_attack",
      label: "🏖️ Bunker-Strafe → +2",
      emoji: "🏖️",
      appliedSummary: "+2 Strafpunkte durch Bunker-Strafe.",
      penaltyPointsAdded: 2,
      holeId: ch.holeId || getCurrentRuleHoleId(room),
      resolvedBy: "Karte",
      undone: false
    };
    return;
  }

  if (ch.cardId === "schlag_diebstahl") {
    const histId = generateId("ch");
    target.penaltiesTotal = (Number(target.penaltiesTotal) || 0) + 1;
    room.court = room.court || {};
    room.court.history = room.court.history || {};
    room.court.history[histId] = {
      ts: now,
      accusedId: ch.targetId,
      playerName: target.name || "Spieler",
      accuserId: ch.attackerId,
      reason: `🧲 Schlag-Diebstahl von ${ch.attackerName || "Spieler"}`,
      resolutionType: "card_attack",
      label: "🧲 Schlag-Diebstahl → +1",
      emoji: "🧲",
      appliedSummary: "+1 Strafpunkt durch Schlag-Diebstahl.",
      penaltyPointsAdded: 1,
      holeId: ch.holeId || getCurrentRuleHoleId(room),
      resolvedBy: "Karte",
      undone: false
    };
    if (attacker && !attacker.removed) {
      attacker.cardBonuses = [
        ...toArray(attacker.cardBonuses),
        {
          id: generateId("cb"),
          cardId: "schlag_diebstahl",
          label: `🧲 Schlag-Diebstahl (${target.name || "Ziel"})`,
          points: -1,
          ts: now
        }
      ];
    }
    return;
  }

  if (def.theme === "curse") {
    const bKey = ch.applyToNextHole ? "pendingNextHole" : "activeThisHole";
    target[bKey] = target[bKey] || {};
    const curses = toArray(target[bKey].curses);
    if (!curses.includes(ch.cardId)) {
      target[bKey].curses = [...curses, ch.cardId];
    }
    const details = toArray(target[bKey].curseDetails);
    target[bKey].curseDetails = [
      ...details.filter((d) => d && d.cardId !== ch.cardId),
      {
        id: ch.id,
        cardId: ch.cardId,
        fromId: ch.attackerId,
        fromName: ch.attackerName || "Spieler",
        holeId: ch.applyToNextHole ? null : (ch.holeId || null),
        ts: now
      }
    ];
  }
}

function hideCardChallengeOverlay() {
  const root = $("#card-challenge-root");
  if (!root) return;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedChallengeKey = null;
  syncBodyModalLock();
}

function syncCardChallengeOverlay() {
  const root = $("#card-challenge-root");
  if (!root || !state.room) return;
  const pid = effectivePlayerId();
  const challenges = Object.values(state.room.cardChallenges || {})
    .filter((ch) => ch && ch.status === "pending" && (ch.targetId === pid || ch.targetId === state.playerId))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const active = challenges[0] || null;
  if (!active || isCourtOverlayBlocking()) {
    hideCardChallengeOverlay();
    return;
  }

  const def = getCardDef(active.cardId);
  const targetPlayer = state.room.players?.[active.targetId];
  const targetCards = getPlayerHandCards(targetPlayer);
  const counterable = Array.isArray(active.counterableBy) ? active.counterableBy : (def?.counterableBy || []);
  const hasMulligan = Boolean(targetPlayer?.activeThisHole?.mulliganManual) || targetCards.some((c) => c?.cardId === "mulligan");
  const canMulligan = !active.infoOnly && counterable.includes("mulligan") && hasMulligan;
  const canSpiegel = !active.infoOnly && !active.reflected && counterable.includes("spiegel") && targetCards.some((c) => c?.cardId === "spiegel");

  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  syncBodyModalLock();

  const key = `${active.id}|${canMulligan}|${canSpiegel}|${Boolean(active.reflected)}|${active.customText || ""}`;
  if (state.renderedChallengeKey === key) return;
  state.renderedChallengeKey = key;

  triggerFeedback(active.infoOnly ? "gold" : "danger");

  const themeCls = `theme-${def?.theme || "attack"}`;
  const titleText = active.reflected
    ? `🪞 Zurückgespiegelt: ${def?.title || "Fluch"}`
    : active.infoOnly
      ? `${def?.icon || "🃏"} ${def?.title || "Karten-Effekt"}`
      : `⚡ Angriff: ${def?.title || "Karte"}`;
  const subtitleText = active.reflected
    ? `${active.attackerName || "Spieler"} hat deinen Fluch mit Spiegel zurückgeworfen!`
    : `Ausgespielt von ${active.attackerName || "Mitspieler"}`;
  const bodyNote = active.customText || def?.short || "";

  root.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-sheet is-playing-card-sheet" role="alertdialog" aria-modal="true" aria-label="${escapeHtml(titleText)}">
      <div class="modal-header">
        <h3 class="modal-title ${active.infoOnly ? "text-gold" : "text-bad"}">${escapeHtml(titleText)}</h3>
      </div>
      <div class="modal-body">
        <div class="playing-card-face is-large ${themeCls}">
          <div class="playing-card-head">
            <span class="playing-card-hero-icon" aria-hidden="true">${escapeHtml(def?.icon || "🃏")}</span>
            <span class="playing-card-mini-tag">${active.reflected ? "Gespiegelt" : escapeHtml(getCardThemeTag(def))}</span>
          </div>
          <div class="playing-card-title">${escapeHtml(def?.title || "Karte")}</div>
          <div class="text-xs muted">${escapeHtml(subtitleText)}</div>
          <div class="playing-card-short-lead">${escapeHtml(bodyNote)}</div>
          ${def?.detail ? `
            <details class="card-detail-toggle">
              <summary>Genaue Regel ▾</summary>
              <p>${escapeHtml(def.detail)}</p>
            </details>
          ` : ""}
        </div>

        <div class="stack-sm">
          ${canMulligan ? `<button type="button" class="btn btn-primary btn-block" data-action="respond-card-challenge" data-challenge-id="${escapeHtml(String(active.id))}" data-mode="mulligan">🛡️ Mit Mulligan blocken (zählt nicht zum Limit)</button>` : ""}
          ${canSpiegel ? `<button type="button" class="btn btn-gold btn-block" data-action="respond-card-challenge" data-challenge-id="${escapeHtml(String(active.id))}" data-mode="spiegel">🪞 Mit Spiegel zurückwerfen (1×)</button>` : ""}
          <button type="button" class="btn ${canMulligan || canSpiegel ? "btn-secondary" : "btn-gold"} btn-block" data-action="respond-card-challenge" data-challenge-id="${escapeHtml(String(active.id))}" data-mode="accept">${active.infoOnly ? "OK / Verstanden" : (canMulligan || canSpiegel ? "OK / Akzeptieren (ohne Konter)" : "OK / Verstanden")}</button>
        </div>
      </div>
    </div>
  `;
}

async function respondToCardChallenge(challengeId, mode = "accept") {
  if (!state.room || !challengeId) return false;
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const now = serverNow();
  let outcomeInfo = null;
  let failure = null;

  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    outcomeInfo = null;
    failure = null;
    const ch = curr.cardChallenges?.[challengeId];
    if (!ch || ch.status !== "pending") {
      failure = "stale";
      return;
    }
    const target = curr.players?.[ch.targetId];
    if (!target) {
      failure = "missing";
      return;
    }
    const def = getCardDef(ch.cardId);
    const counterable = Array.isArray(ch.counterableBy) ? ch.counterableBy : (def?.counterableBy || []);

    if (mode === "mulligan") {
      if (ch.infoOnly || !counterable.includes("mulligan")) {
        failure = "cannot_counter";
        return;
      }
      if (target.activeThisHole?.mulliganManual) {
        target.activeThisHole.mulliganManual = false;
      } else {
        const cards = toArray(target.handCards);
        const idx = cards.findIndex((c) => c?.cardId === "mulligan");
        if (idx === -1) {
          failure = "no_card";
          return;
        }
        cards.splice(idx, 1);
        target.handCards = cards;
      }
      ch.status = "blocked_mulligan";
      ch.resolvedAt = now;
      curr.cardsState = curr.cardsState || {};
      curr.cardsState.lastNotice = {
        id: generateId("cn"),
        title: "🛡️ Geblockt mit Mulligan!",
        text: `${target.name || "Spieler"} hat ${def?.title || "den Angriff"} von ${ch.attackerName || "Spieler"} abgewehrt!`,
        danger: false,
        ts: now
      };
      outcomeInfo = { mode: "mulligan", targetName: target.name, attackerName: ch.attackerName, cardTitle: def?.title || "Karte", targetId: ch.targetId };
      return curr;
    }

    if (mode === "spiegel") {
      if (ch.infoOnly || ch.reflected || !counterable.includes("spiegel")) {
        failure = "cannot_counter";
        return;
      }
      const cards = toArray(target.handCards);
      const idx = cards.findIndex((c) => c?.cardId === "spiegel");
      if (idx === -1) {
        failure = "no_card";
        return;
      }
      cards.splice(idx, 1);
      target.handCards = cards;
      ch.status = "reflected";
      ch.resolvedAt = now;

      const chHole = ch.holeId ? curr.holes?.[ch.holeId] : (getSortedHoles(curr).find((h) => !h.evaluated) || null);
      const attackerAlreadyLocked = Boolean(chHole && (chHole.evaluated || chHole.scores?.[ch.attackerId]?.locked));

      const reflectedId = generateId("chg");
      curr.cardChallenges = curr.cardChallenges || {};
      curr.cardChallenges[reflectedId] = {
        id: reflectedId,
        status: "pending",
        cardId: ch.cardId,
        attackerId: ch.targetId,
        attackerName: target.name || "Spieler",
        targetId: ch.attackerId,
        targetName: ch.attackerName || "Spieler",
        holeId: attackerAlreadyLocked ? null : (ch.holeId || null),
        applyToNextHole: attackerAlreadyLocked,
        customText: attackerAlreadyLocked
          ? `${target.name || "Spieler"} hat „${def?.title || "Fluch"}“ zurückgespiegelt! Da du dieses Loch bereits abgeschlossen hast, greift der Fluch automatisch an deinem nächsten Loch.`
          : "",
        reflected: true,
        infoOnly: false,
        counterableBy: ["mulligan"],
        createdAt: now
      };
      curr.cardsState = curr.cardsState || {};
      curr.cardsState.lastNotice = {
        id: generateId("cn"),
        title: "🪞 Spiegel / Uno-Reverse!",
        text: `${target.name || "Spieler"} wirft ${def?.title || "den Fluch"} auf ${ch.attackerName || "Spieler"} zurück!`,
        danger: true,
        ts: now
      };
      outcomeInfo = { mode: "spiegel", targetName: target.name, attackerName: ch.attackerName, cardTitle: def?.title || "Karte", targetId: ch.targetId };
      return curr;
    }

    // Accept / Verstanden
    ch.status = "accepted";
    ch.resolvedAt = now;
    if (!ch.infoOnly) {
      applyChallengeEffectInTx(curr, ch, now);
    }
    outcomeInfo = { mode: "accept", infoOnly: Boolean(ch.infoOnly), targetName: target.name, attackerName: ch.attackerName, cardTitle: def?.title || "Karte", targetId: ch.targetId };
    return curr;
  });

  if (!tx.committed) {
    if (failure === "no_card") showToast("Keine passende Konterkarte mehr auf der Hand.", "error");
    return false;
  }
  if (outcomeInfo?.mode === "mulligan") {
    await addFeedAfterCommit("rule", `🛡️ ${outcomeInfo.targetName} hat „${outcomeInfo.cardTitle}“ mit Mulligan geblockt!`, false, { playerId: outcomeInfo.targetId });
    showToast("Mit Mulligan geblockt!", "success");
  } else if (outcomeInfo?.mode === "spiegel") {
    await addFeedAfterCommit("rule", `🪞 ${outcomeInfo.targetName} spiegelt „${outcomeInfo.cardTitle}“ auf ${outcomeInfo.attackerName} zurück!`, false, { playerId: outcomeInfo.targetId });
    showToast("Fluch zurückgespiegelt!", "success");
  } else if (outcomeInfo && !outcomeInfo.infoOnly) {
    await addFeedAfterCommit("rule", `⚡ ${outcomeInfo.targetName} hat „${outcomeInfo.cardTitle}“ (von ${outcomeInfo.attackerName}) akzeptiert.`, false, { playerId: outcomeInfo.targetId });
  }
  hideCardChallengeOverlay();
  syncCardChallengeOverlay();
  return true;
}

async function applyBlindCardDiscard(historyId, targetPid, expectedCaseId, pickIdx = 0) {
  if (!state.isHost && effectivePlayerId() !== targetPid && state.playerId !== targetPid) {
    showToast("Nur der betroffene Spieler oder ein Admin darf die Karte abwerfen.", "error");
    return false;
  }
  let discardedTitle = null;
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    discardedTitle = null;
    failure = null;
    const history = curr.court?.history?.[historyId];
    const activeCase = curr.court?.activeCase;
    const player = curr.players?.[targetPid];
    if (!history?.blindCardPending || !activeCase || activeCase.caseId !== expectedCaseId || activeCase.historyId !== historyId) {
      failure = "stale";
      return;
    }
    if (history.undone || history.blindCardFallbackApplied || history.blindCardDiscarded) {
      failure = "done";
      return;
    }
    if (!player || player.removed) {
      failure = "player";
      return;
    }
    const cards = toArray(player.handCards);
    const nonBombIndices = [];
    cards.forEach((c, idx) => {
      if (c && c.cardId !== "zeitbombe") nonBombIndices.push(idx);
    });
    if (!nonBombIndices.length) {
      failure = "empty";
      return;
    }
    // Verdeckte zufällige Auswahl aus den nicht-Bomben-Karten (Zeitbombe geschützt)
    const chosenCardIdx = cryptoPick(nonBombIndices);
    const [removed] = cards.splice(chosenCardIdx, 1);
    const def = getCardDef(removed?.cardId);
    discardedTitle = def ? `${def.icon} ${def.title}` : "1 Handkarte";
    player.handCards = cards;
    history.blindCardDiscarded = true;
    history.blindCardDiscardedTitle = discardedTitle;
    history.blindCardDiscardedCard = removed ? { ...removed } : null;
    history.appliedSummary = `Blinde Karte abgelegt: ${discardedTitle} (auf die Bank).`;
    activeCase.blindCardDiscarded = true;
    activeCase.appliedSummary = history.appliedSummary;
    return curr;
  });
  if (!tx.committed) {
    showToast(failure === "empty" ? "Keine abwerfbare Karte vorhanden — nutze den +1 Button." : "Konnte nicht ausgeführt werden.", "error");
    return false;
  }
  await addFeedAfterCommit("court", `🃏 ${state.room?.players?.[targetPid]?.name || "Spieler"} musste blind „${discardedTitle}“ ablegen.`, false, { playerId: targetPid });
  showToast(`Abgelegt: ${discardedTitle}`, "success");
  return true;
}

async function discardHandCard(cardUid) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  let discardedTitle = null;
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    discardedTitle = null;
    failure = null;
    const player = curr.players?.[pid];
    if (!player) return;
    const cards = toArray(player.handCards);
    const idx = cards.findIndex((c) => c && String(c.uid) === String(cardUid));
    if (idx === -1) {
      failure = "missing";
      return;
    }
    if (cards[idx].cardId === "zeitbombe") {
      failure = "bomb";
      return;
    }
    const def = getCardDef(cards[idx].cardId);
    discardedTitle = def?.title || "Karte";
    cards.splice(idx, 1);
    player.handCards = cards;
    return curr;
  });
  if (!tx.committed) {
    if (failure === "bomb") showToast("💣 Die Zeitbombe darf nicht abgeworfen werden — du musst sie weiterreichen!", "error");
    return false;
  }
  showToast(`Abgeworfen: ${discardedTitle}`, "success");
  return true;
}

function canPlayCardNow(card, player, room) {
  const def = getCardDef(card?.cardId);
  if (!def || !player || !room) return { ok: false, reason: "Karte nicht verfügbar." };
  if (isTournamentFinished(room)) {
    return { ok: false, reason: "Das Turnier ist bereits beendet (nur noch Lese-Modus)." };
  }
  const settings = { ...DEFAULT_SETTINGS, ...(room.settings || {}) };
  if (!settings.cardsEnabled) return { ok: false, reason: "Kartendeck ist deaktiviert." };
  if (def.timing === "reactive_only") {
    return { ok: false, reason: "Wird automatisch im Konter-Pop-up bei einem eingehenden Fluch angeboten." };
  }
  if (player.activeThisHole?.cardBlocked) {
    return { ok: false, reason: "🔒 Karten-Sperre an diesem Loch aktiv (reaktive Konter bleiben erlaubt)." };
  }
  if (player.playedCardThisHole) {
    return { ok: false, reason: "Du hast an diesem Loch bereits 1 aktive Karte gespielt." };
  }

  const holes = getSortedHoles(room);
  const openHole = holes.find((h) => !h.evaluated) || null;
  const pid = effectivePlayerId();
  const isLocked = Boolean(openHole?.scores?.[pid]?.locked);
  const isCheckedIn = Boolean(openHole?.checkIns?.[pid]);

  if (def.id === "zeitbombe") {
    if (openHole && card.lastPassedHoleId === openHole.id) {
      return { ok: false, reason: "Anti-Ping-Pong: Die Zeitbombe wurde an diesem Loch bereits weitergereicht." };
    }
    return { ok: true, reason: "" };
  }
  if (def.id === "regel_veto") {
    if (room.ruleDraft) return { ok: false, reason: "Solange noch eine Regelwahl offen ist, bitte zuerst diese abschließen." };
    if (getActiveFifoList().length === 0) return { ok: false, reason: "Aktuell ist keine aktive FIFO-Zusatzregel auf dem Board." };
    return { ok: true, reason: "" };
  }
  if (def.id === "reroll") {
    if (!room.ruleDraft && getActiveFifoList().length === 0) {
      return { ok: false, reason: "Weder Regelwahl offen noch eine aktive Zusatzregel zum Neu-Auswürfeln." };
    }
    return { ok: true, reason: "" };
  }
  if (def.id === "caddy_tausch") {
    if (!settings.caddySwapEnabled) return { ok: false, reason: "Caddy-Tausch ist in den Raum-Einstellungen deaktiviert." };
    if (!openHole || !isCheckedIn || isLocked) return { ok: false, reason: "Nur während des aktuellen Lochs vor dem Eintragen spielbar." };
    if (isShotHole(openHole.drinkCategory, openHole.par)) return { ok: false, reason: "Bei einem Shot (Par 1) gesperrt." };
    const myDraft = getDraftSips(openHole.id, pid) ?? 0;
    if (myDraft >= 2) return { ok: false, reason: "Nur bei 0 oder 1 Schluck erlaubt (vor dem 2. Schluck)." };
    return { ok: true, reason: "" };
  }
  if (def.id === "gegenwind") {
    if (!openHole) return { ok: false, reason: "Nur während eines laufenden Lochs spielbar." };
    if (isShotHole(openHole.drinkCategory, openHole.par)) return { ok: false, reason: "Gegenwind ist auf Par-1-Shots gesperrt." };
    return { ok: true, reason: "" };
  }
  if (def.timing === "before_score") {
    if (!openHole || !isCheckedIn) return { ok: false, reason: "Erst nach deinem Check-in am aktuellen Loch spielbar." };
    if (isLocked) return { ok: false, reason: "Nur vor dem Eintragen deines Scores spielbar." };
    if (def.id === "schluck_rabatt" && player.activeThisHole?.schluckRabatt) return { ok: false, reason: "Schluck-Rabatt ist bereits aktiv." };
    if (def.id === "par_saver" && player.activeThisHole?.parSaver) return { ok: false, reason: "Par-Saver ist bereits aktiv." };
    if (def.id === "alles_oder_nichts" && player.activeThisHole?.allesOderNichts) return { ok: false, reason: "Alles oder Nichts ist bereits aktiv." };
    return { ok: true, reason: "" };
  }
  if (def.id === "blind_tausch") {
    const otherOwn = getPlayerHandCards(player).filter((c) => c && c.uid !== card.uid && c.cardId !== "zeitbombe");
    if (!otherOwn.length) return { ok: false, reason: "Du brauchst mindestens 1 weitere (nicht-Bomben-)Handkarte zum Tauschen." };
    return { ok: true, reason: "" };
  }
  return { ok: true, reason: "" };
}

function getEligibleCardTargets(def, card, room, actorId) {
  const activePlayers = Object.entries(room?.players || {})
    .map(([id, p]) => ({ id, ...(p || {}) }))
    .filter((p) => !p.removed && !p.paused && p.id !== actorId);
  const openHole = getSortedHoles(room).find((h) => !h.evaluated) || null;
  const standings = computeStandings(room);

  if (def.targetRule === "with_visible_cards") {
    return activePlayers.filter((p) => getPlayerHandCards(p).some((c) => c && c.cardId !== "zeitbombe"));
  }
  if (def.targetRule === "with_swappable_cards") {
    return activePlayers.filter((p) => getPlayerHandCards(p).some((c) => c && c.cardId !== "zeitbombe"));
  }
  if (def.targetRule === "caddy_swap") {
    const me = room?.players?.[actorId];
    return activePlayers.filter((p) =>
      Boolean(p.isNonAlcoholic) === Boolean(me?.isNonAlcoholic) &&
      (!openHole || !openHole.scores?.[p.id]?.locked)
    );
  }
  if (def.targetRule === "any_other_unlocked") {
    return activePlayers.filter((p) => !openHole || !openHole.scores?.[p.id]?.locked);
  }
  if (def.targetRule === "bomb_pass") {
    return activePlayers.filter((p) => !(openHole && card?.lastPassedHoleId === openHole.id && card?.lastPassedFrom === p.id));
  }
  if (
    def.targetRule === "ahead_or_tied" ||
    def.targetRule === "ahead_or_tied_no_hcp" ||
    def.targetRule === "bunker_ahead_or_tied"
  ) {
    const aheadIds = getAheadOrTiedPlayerIds(room, actorId, standings);
    let list = aheadIds
      .map((id) => activePlayers.find((p) => p.id === id))
      .filter(Boolean);
    if (def.targetRule === "ahead_or_tied_no_hcp") {
      list = list.filter((p) => {
        const bKey = getNextHoleBucketKeyForPlayer(room, p.id);
        const allowLastHoleCombine = isTargetBucketLastHole(room, bKey);
        const b = p[bKey] || {};
        return allowLastHoleCombine
          ? (Number(b.cardHandicap) || 0) < 1
          : (Number(b.cardHandicap) || 0) + (Number(b.wheelHandicap) || 0) < 1;
      });
    }
    if (def.targetRule === "bunker_ahead_or_tied" && openHole) {
      const hitLeaders = toArray(openHole.bunkerHitLeaderIds);
      const leaderIds = standings.filter((r) => r.rank === 1).map((r) => r.id);
      list = list.filter((p) => !(leaderIds.includes(p.id) && hitLeaders.includes(p.id)));
    }
    return list;
  }
  return activePlayers;
}

function openPendingBunkerModal() {
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const pending = me?.pendingBunkerCard;
  if (!pending || !state.room) return;
  const def = getCardDef("bunker_strafe");
  const targets = getEligibleCardTargets(def, pending, state.room, pid);
  if (!targets.length) {
    openModal({
      title: "🏖️ Bunker-Strafe",
      bodyHtml: `<div class="empty-state">Aktuell gibt es kein zulässiges Ziel vor oder gleichauf mit dir (oder Platz 1 wurde an diesem Loch bereits getroffen).</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="dismiss-pending-bunker">Verfallen lassen</button>`
    });
    return;
  }
  openModal({
    title: "🏖️ Bunker-Strafe (+2)",
    sheetClass: "is-playing-card-sheet",
    bodyHtml: `
      <div class="playing-card-face theme-attack">
        <div class="playing-card-title">🏖️ Sofortkarte gezogen!</div>
        <div class="playing-card-short-lead">Wähle einen Spieler vor dir oder gleichauf für +2 Strafpunkte (nur Mulligan blockt).</div>
      </div>
      <div class="field mt-2">
        <label for="bunker-target-sel">Ziel wählen (Standard: Platz 1)</label>
        <select id="bunker-target-sel" class="select">
          ${targets.map((p, idx) => `<option value="${escapeHtml(String(p.id))}" ${idx === 0 ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
        </select>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Später</button>
      <button type="button" class="btn btn-danger-solid" id="btn-confirm-bunker">🏖️ +2 abschicken</button>
    `,
    onMount: (root) => {
      $("#btn-confirm-bunker", root)?.addEventListener("click", async (ev) => {
        const targetId = $("#bunker-target-sel", root)?.value;
        if (!targetId) return;
        const ok = await runSafeAction(
          ev.currentTarget,
          () => executePendingBunkerCard(targetId),
          "Bunker-Strafe konnte nicht ausgelöst werden."
        );
        if (ok) closeModal();
      });
    }
  });
}

async function executePendingBunkerCard(targetId) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  const now = serverNow();
  let targetName = "Spieler";
  let actorName = "Spieler";
  let failure = null;
  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    failure = null;
    const actor = curr.players?.[pid];
    const target = curr.players?.[targetId];
    const pending = actor?.pendingBunkerCard;
    if (!actor || !target || !pending) {
      failure = "stale";
      return;
    }
    const openHole = getSortedHoles(curr).find((h) => !h.evaluated) || null;
    const standings = computeStandings(curr);
    const leaderIds = standings.filter((r) => r.rank === 1).map((r) => r.id);
    if (openHole && leaderIds.includes(targetId)) {
      const hitLeaders = toArray(openHole.bunkerHitLeaderIds);
      if (hitLeaders.includes(targetId)) {
        failure = "leader_limit";
        return;
      }
      openHole.bunkerHitLeaderIds = [...hitLeaders, targetId];
    }
    actor.pendingBunkerCard = null;
    actor.cursesPlayed = (Number(actor.cursesPlayed) || 0) + 1;
    const chId = generateId("chg");
    curr.cardChallenges = curr.cardChallenges || {};
    curr.cardChallenges[chId] = {
      id: chId,
      status: "pending",
      cardId: "bunker_strafe",
      attackerId: pid,
      attackerName: actor.name || "Spieler",
      targetId,
      targetName: target.name || "Spieler",
      holeId: openHole?.id || pending.holeId || null,
      reflected: false,
      infoOnly: false,
      counterableBy: ["mulligan"],
      createdAt: now
    };
    targetName = target.name || "Spieler";
    actorName = actor.name || "Spieler";
    return curr;
  });
  if (!tx.committed) {
    showToast(failure === "leader_limit" ? "Dieser Platz-1-Spieler wurde an diesem Loch bereits mit einer Bunker-Strafe getroffen." : "Bunker-Strafe konnte nicht gesendet werden.", "error");
    return false;
  }
  await addFeedAfterCommit("court", `🏖️ ${actorName} spielt Bunker-Strafe (+2) auf ${targetName}!`, false, { targetPlayerIds: [targetId] });
  showToast(`Bunker-Strafe an ${targetName} gesendet!`, "success");
  return true;
}

function hideHandOverflowOverlay() {
  const root = $("#hand-overflow-root");
  if (!root) return;
  root.classList.add("hidden");
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = "";
  state.renderedHandOverflowKey = null;
  syncBodyModalLock();
}

function syncHandOverflowOverlay() {
  const root = $("#hand-overflow-root");
  if (!root || !state.room) return;
  const settings = getSettings();
  const me = getEffectivePlayer();
  const cards = getPlayerHandCards(me);
  if (
    !settings.cardsEnabled ||
    isTournamentFinished(state.room) ||
    cards.length <= MAX_HAND_CARDS ||
    state.overflowPlayFlowActive ||
    isCourtOverlayBlocking() ||
    isCardChallengeBlocking()
  ) {
    hideHandOverflowOverlay();
    return;
  }

  const key = `${effectivePlayerId()}|${cards.map((c) => `${c?.uid || ""}:${c?.cardId || ""}`).join(",")}|${Boolean(me?.playedCardThisHole)}|${Boolean(me?.activeThisHole?.cardBlocked)}`;
  root.classList.remove("hidden");
  root.setAttribute("aria-hidden", "false");
  syncBodyModalLock();
  if (state.renderedHandOverflowKey === key) return;
  const wasClosed = state.renderedHandOverflowKey === null;
  state.renderedHandOverflowKey = key;

  root.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-sheet is-playing-card-sheet hand-overflow-sheet" role="alertdialog" aria-modal="true" aria-label="Handkarten-Limit erreicht">
      <div class="modal-header">
        <div>
          <h3 class="modal-title text-gold">🃏 Hand voll (${cards.length}/${MAX_HAND_CARDS})</h3>
          <div class="text-xs muted">Spiele 1 Karte direkt aus oder wirf 1 ab, um weiterzuspielen.</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="overflow-cards-grid">
          ${cards.map((c) => {
            const def = getCardDef(c?.cardId);
            if (!def) return "";
            const playCheck = canPlayCardNow(c, me, state.room);
            const isBomb = def.id === "zeitbombe";
            const tagText = isBomb ? `${getBombDetonationChance(c.age)}%` : getCardThemeTag(def);
            return `
              <div class="overflow-card-col">
                <div class="playing-card-poker theme-${escapeHtml(def.theme || "tactic")}">
                  <div class="playing-card-poker-top">
                    <span class="playing-card-corner-sym" aria-hidden="true">${escapeHtml(getCardCornerSymbol(def))}</span>
                    <span class="playing-card-poker-tag">${escapeHtml(tagText)}</span>
                  </div>
                  <div class="playing-card-poker-center" aria-hidden="true">${escapeHtml(def.icon)}</div>
                  <div class="playing-card-poker-title">${escapeHtml(def.title)}</div>
                </div>
                <div class="overflow-card-desc">${escapeHtml(def.short)}</div>
                <div class="overflow-card-actions">
                  ${playCheck.ok
                    ? `<button type="button" class="btn btn-gold btn-sm btn-block" data-action="play-card-from-overflow" data-card-uid="${escapeHtml(String(c.uid))}">${isBomb ? "💣 Weiterreichen" : "Ausspielen"}</button>`
                    : `<span class="text-xs dim" style="text-align:center;">${escapeHtml(playCheck.reason)}</span>`}
                  ${!isBomb
                    ? `<button type="button" class="btn btn-danger btn-sm btn-block" data-action="discard-hand-card" data-card-uid="${escapeHtml(String(c.uid))}">Abwerfen</button>`
                    : `<span class="badge badge-yellow" style="justify-content:center;">Nicht abwerfbar</span>`}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    </div>
  `;
  if (wasClosed) triggerFeedback("gold");
}

function openHandOverflowModal() {
  state.overflowPlayFlowActive = false;
  state.renderedHandOverflowKey = null;
  syncHandOverflowOverlay();
}

function openPlayCardFlow(cardUid) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return;
  }
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const card = getPlayerHandCards(me).find((c) => c && String(c.uid) === String(cardUid));
  if (!card || !state.room) return;
  const def = getCardDef(card.cardId);
  if (!def) return;

  const check = canPlayCardNow(card, me, state.room);
  if (!check.ok) {
    showToast(check.reason, "error");
    return;
  }

  // 1) Regel-Veto / Reroll (bei aktiven FIFO-Regeln)
  if (def.id === "regel_veto" || (def.id === "reroll" && !state.room.ruleDraft)) {
    const activeRules = getActiveFifoList();
    if (!activeRules.length) {
      showToast("Keine aktive Zusatzregel vorhanden.", "error");
      return;
    }
    openModal({
      title: `${def.icon} ${def.title}`,
      bodyHtml: `
        <p class="text-xs muted">${def.id === "regel_veto" ? "Welche aktive Zusatzregel soll gelöscht werden? Danach wählst du sofort 1 neue aus 3 Vorschlägen." : "Welche aktive Zusatzregel soll zufällig neu ausgewürfelt werden?"}</p>
        <div class="stack-sm mt-2">
          ${activeRules.map((entry) => `
            <button type="button" class="btn btn-secondary btn-block" data-pick-fifo-uid="${escapeHtml(String(entry.uid))}">
              ${escapeHtml(getFifoRuleDisplayTitle(entry))}
            </button>
          `).join("")}
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>`,
      onMount: (root) => {
        $$("[data-pick-fifo-uid]", root).forEach((btn) => {
          btn.addEventListener("click", async () => {
            const ok = await runSafeAction(
              btn,
              () => executePlayCard(cardUid, { fifoUid: btn.dataset.pickFifoUid }),
              "Karte konnte nicht ausgespielt werden."
            );
            if (ok) closeModal();
          });
        });
      }
    });
    return;
  }

  // 2) Reroll bei offenem FIFO-Wahlfenster: direkt ausführen
  if (def.id === "reroll" && state.room.ruleDraft) {
    void executePlayCard(cardUid, {}).then((ok) => {
      state.overflowPlayFlowActive = false;
      if (ok) closeModal();
      syncHandOverflowOverlay();
    });
    return;
  }

  // 3) Blind-Tausch: Eigene Zweitkarte + Ziel wählen
  if (def.id === "blind_tausch") {
    const ownSwappable = getPlayerHandCards(me).filter((c) => c && c.uid !== card.uid && c.cardId !== "zeitbombe");
    const targets = getEligibleCardTargets(def, card, state.room, pid);
    if (!ownSwappable.length) return showToast("Du brauchst 1 weitere tauschbare Handkarte.", "error");
    if (!targets.length) return showToast("Kein Mitspieler hat aktuell eine tauschbare Handkarte.", "error");
    openModal({
      title: "🔀 Blind-Tausch",
      bodyHtml: `
        <div class="field">
          <label for="bt-own-card">Deine Karte zum Abgeben</label>
          <select id="bt-own-card" class="select">
            ${ownSwappable.map((c) => {
              const d = getCardDef(c.cardId);
              return `<option value="${escapeHtml(String(c.uid))}">${escapeHtml(d?.icon || "🃏")} ${escapeHtml(d?.title || "Karte")}</option>`;
            }).join("")}
          </select>
        </div>
        <div class="field mt-2">
          <label for="bt-target">Tauschpartner wählen</label>
          <select id="bt-target" class="select">
            ${targets.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</option>`).join("")}
          </select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
        <button type="button" class="btn btn-gold" id="btn-confirm-bt">Blind tauschen</button>
      `,
      onMount: (root) => {
        $("#btn-confirm-bt", root)?.addEventListener("click", async (ev) => {
          const ok = await runSafeAction(
            ev.currentTarget,
            () => executePlayCard(cardUid, {
              targetId: $("#bt-target", root)?.value,
              swapOwnUid: $("#bt-own-card", root)?.value
            }),
            "Blind-Tausch fehlgeschlagen."
          );
          if (ok) closeModal();
        });
      }
    });
    return;
  }

  // 4) Getränk-Diktator: Ziel + 2 faire Optionen
  if (def.id === "getraenk_diktator") {
    const targets = getEligibleCardTargets(def, card, state.room, pid);
    if (!targets.length) return showToast("Aktuell kein zulässiges Ziel vor oder gleichauf mit dir.", "error");
    openModal({
      title: "👑 Getränk-Diktator",
      bodyHtml: `
        <p class="text-xs muted">Wähle ein Ziel vor/gleichauf und gib 2 faire Getränke-Optionen derselben Preisklasse fürs nächste Loch vor (Alkoholfrei beachten!).</p>
        <div class="field mt-2">
          <label for="gd-target">Ziel</label>
          <select id="gd-target" class="select">
            ${targets.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}${p.isNonAlcoholic ? " (Alkoholfrei!)" : ""}</option>`).join("")}
          </select>
        </div>
        <div class="field mt-2">
          <label for="gd-opt1">Option 1</label>
          <input id="gd-opt1" class="input" type="text" maxlength="40" placeholder="z. B. Radler 0,5l" />
        </div>
        <div class="field mt-2">
          <label for="gd-opt2">Option 2</label>
          <input id="gd-opt2" class="input" type="text" maxlength="40" placeholder="z. B. Aperol Spritz" />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
        <button type="button" class="btn btn-gold" id="btn-confirm-gd">Festlegen</button>
      `,
      onMount: (root) => {
        $("#btn-confirm-gd", root)?.addEventListener("click", async (ev) => {
          const opt1 = $("#gd-opt1", root)?.value?.trim();
          const opt2 = $("#gd-opt2", root)?.value?.trim();
          if (!opt1 || !opt2) return showToast("Bitte beide Getränke-Optionen eingeben.", "error");
          const ok = await runSafeAction(
            ev.currentTarget,
            () => executePlayCard(cardUid, { targetId: $("#gd-target", root)?.value, opt1, opt2 }),
            "Getränk-Diktator fehlgeschlagen."
          );
          if (ok) closeModal();
        });
      }
    });
    return;
  }

  // 5) Karten mit Zielwahl (Flüche, Schlag-Diebstahl, Start-Handicap, Karten-Sperre, Solo-Fluch, Windschatten, Schluck-Spion, Caddy-Tausch, Zeitbombe)
  if (def.requiresTarget) {
    const targets = getEligibleCardTargets(def, card, state.room, pid);
    if (!targets.length) {
      const emptyMsg = def.targetRule === "with_visible_cards"
        ? "Kein Mitspieler hat aktuell sichtbare Handkarten."
        : def.targetRule === "caddy_swap"
          ? "Kein passender Tauschpartner verfügbar (Alkoholfrei-Schutz / Score schon gesperrt)."
          : def.targetRule === "ahead_or_tied_no_hcp"
            ? "Alle Spieler vor/gleichauf haben fürs nächste Loch bereits ein Handicap +1."
            : "Aktuell ist kein zulässiges Ziel verfügbar.";
      showToast(emptyMsg, "error");
      return;
    }
    const isCaddySwap = def.id === "caddy_tausch";
    openModal({
      title: `${def.icon} ${def.title}`,
      bodyHtml: `
        <p class="text-xs muted">${escapeHtml(def.short)}</p>
        <div class="field mt-2">
          <label for="card-target-sel">Ziel wählen</label>
          <select id="card-target-sel" class="select">
            ${targets.map((p, idx) => `<option value="${escapeHtml(String(p.id))}" ${idx === 0 ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
          </select>
        </div>
        ${isCaddySwap ? `
          <label class="checkbox-row mt-2">
            <input id="caddy-swap-confirm" type="checkbox" />
            <span>
              <strong>Haben beide erst 0–1 Schluck?</strong>
              <small>Kein Shot (Par 1) und gleicher Alkoholfrei-Status — persönliche Flüche bleiben am Spieler.</small>
            </span>
          </label>
        ` : ""}
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
        <button type="button" class="btn ${def.theme === "attack" || def.theme === "curse" ? "btn-danger-solid" : "btn-gold"}" id="btn-confirm-card-target" ${isCaddySwap ? "disabled" : ""}>Ausspielen</button>
      `,
      onMount: (root) => {
        if (isCaddySwap) {
          const chk = $("#caddy-swap-confirm", root);
          const submitBtn = $("#btn-confirm-card-target", root);
          chk?.addEventListener("change", () => {
            if (submitBtn) submitBtn.disabled = !chk.checked;
          });
        }
        $("#btn-confirm-card-target", root)?.addEventListener("click", async (ev) => {
          const targetId = $("#card-target-sel", root)?.value;
          if (!targetId) return;
          const ok = await runSafeAction(
            ev.currentTarget,
            () => executePlayCard(cardUid, { targetId }),
            "Karte konnte nicht ausgespielt werden."
          );
          if (ok && def.id !== "schluck_spion") closeModal();
        });
      }
    });
    return;
  }

  // 6) Selbst-Buffs / Tisch-Effekte ohne Ziel
  void confirmAction({
    title: `${def.icon} ${def.title} ausspielen?`,
    message: def.short,
    confirmText: "Ausspielen",
    cancelText: "Abbrechen"
  }).then(async (ok) => {
    if (!ok) {
      state.overflowPlayFlowActive = false;
      syncHandOverflowOverlay();
      return;
    }
    const saved = await executePlayCard(cardUid, {});
    state.overflowPlayFlowActive = false;
    if (saved) closeModal();
    syncHandOverflowOverlay();
  });
}

async function executePlayCard(cardUid, opts = {}) {
  if (isTournamentFinished()) {
    showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
    return false;
  }
  const pid = effectivePlayerId();
  const now = serverNow();
  let spyResult = null;
  let feedMsg = null;
  let toastMsg = null;
  let isSecret = false;
  let failure = null;

  const tx = await fb.runTransaction(roomRef(), (curr) => {
    if (!curr) return curr;
    spyResult = null;
    feedMsg = null;
    toastMsg = null;
    isSecret = false;
    failure = null;

    const actor = curr.players?.[pid];
    if (!actor || actor.removed || actor.paused) {
      failure = "player";
      return;
    }
    const cards = toArray(actor.handCards);
    const cardIdx = cards.findIndex((c) => c && String(c.uid) === String(cardUid));
    if (cardIdx === -1) {
      failure = "missing";
      return;
    }
    const card = cards[cardIdx];
    const def = getCardDef(card.cardId);
    if (!def) {
      failure = "invalid";
      return;
    }
    if (actor.activeThisHole?.cardBlocked) {
      failure = "blocked";
      return;
    }
    if (actor.playedCardThisHole) {
      failure = "limit";
      return;
    }
    const openHole = getSortedHoles(curr).find((h) => !h.evaluated) || null;

    // Karte aus Hand entfernen
    cards.splice(cardIdx, 1);
    actor.handCards = cards;
    actor.playedCardThisHole = true;

    // --- ZEITBOMBE WEITERREICHEN (strikt geheim!) ---
    if (def.id === "zeitbombe") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed || target.paused) {
        failure = "target";
        return;
      }
      if (openHole && card.lastPassedHoleId === openHole.id) {
        failure = "pingpong";
        return;
      }
      const passedBomb = {
        ...card,
        lastPassedHoleId: openHole?.id || "pre_game",
        lastPassedFrom: pid
      };
      target.handCards = [...toArray(target.handCards), passedBomb];
      actor.bombPassedThisHole = true;
      isSecret = true;
      toastMsg = `💣 Zeitbombe heimlich an ${target.name} weitergereicht!`;
      return curr;
    }

    // --- SCHLUCK-SPION (strikt geheim!) ---
    if (def.id === "schluck_spion") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed) {
        failure = "target";
        return;
      }
      const visible = toArray(target.handCards).filter((c) => c && c.cardId !== "zeitbombe");
      spyResult = { targetName: target.name || "Spieler", cards: visible };
      isSecret = true;
      toastMsg = `🕵️ Karten von ${target.name} eingesehen`;
      return curr;
    }

    // --- BLIND-TAUSCH ---
    if (def.id === "blind_tausch") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed || target.paused) {
        failure = "target";
        return;
      }
      const ownIdx = actor.handCards.findIndex((c) => c && String(c.uid) === String(opts.swapOwnUid) && c.cardId !== "zeitbombe");
      const targetCards = toArray(target.handCards);
      const targetNonBombIdxs = [];
      targetCards.forEach((c, i) => { if (c && c.cardId !== "zeitbombe") targetNonBombIdxs.push(i); });
      if (ownIdx === -1 || !targetNonBombIdxs.length) {
        failure = "swap_invalid";
        return;
      }
      const pickTargetIdx = cryptoPick(targetNonBombIdxs);
      const [ownGiven] = actor.handCards.splice(ownIdx, 1);
      const [targetGiven] = targetCards.splice(pickTargetIdx, 1);
      actor.handCards.push(targetGiven);
      targetCards.push(ownGiven);
      target.handCards = targetCards;
      feedMsg = `🔀 ${actor.name} hat per Blind-Tausch 1 Handkarte mit ${target.name} getauscht.`;
      toastMsg = `Erhalten: ${getCardDef(targetGiven?.cardId)?.title || "Neue Karte"}!`;
      return curr;
    }

    // --- REGEL-VETO (löscht 1 aktive FIFO-Regel & öffnet sofort neue 3er-Auswahl für Ausspieler!) ---
    if (def.id === "regel_veto") {
      if (curr.ruleDraft) {
        failure = "draft_open";
        return;
      }
      const active = toArray(curr.fifo?.active);
      const removedRule = active.find((r) => String(r.uid) === String(opts.fifoUid));
      if (!removedRule) {
        failure = "rule_missing";
        return;
      }
      curr.fifo = { ...(curr.fifo || {}), active: active.filter((r) => String(r.uid) !== String(opts.fifoUid)) };
      const { options, didResetUsedIds } = pickFifoOptions(curr, 3);
      if (didResetUsedIds) curr.rulesState = { ...(curr.rulesState || {}), usedRuleIds: [] };
      if (options.length > 0) {
        const refOrder = Math.max(0, (Number(openHole?.order ?? openHole?.number) || 1) - 1);
        curr.ruleDraft = {
          draftId: generateId("draft"),
          sourceHoleId: openHole?.id || "veto",
          sourceHoleOrder: refOrder,
          chooserId: pid,
          chooserName: actor.name || "Spieler",
          options,
          createdAt: now
        };
      }
      feedMsg = `🚫 ${actor.name} spielt Regel-Veto („${getFifoRuleDisplayTitle(removedRule)}“ entfernt) und wählt eine neue Regel!`;
      toastMsg = "Regel entfernt — wähle jetzt eine neue!";
      return curr;
    }

    // --- REROLL (offenes Draft neu mischen ODER aktive Regel neu auswürfeln, ohne leere Custom-Rule) ---
    if (def.id === "reroll") {
      if (curr.ruleDraft) {
        const { options, didResetUsedIds } = pickFifoOptions(curr, 3);
        if (didResetUsedIds) curr.rulesState = { ...(curr.rulesState || {}), usedRuleIds: [] };
        if (options.length > 0) {
          curr.ruleDraft = {
            ...curr.ruleDraft,
            draftId: generateId("draft"),
            options,
            createdAt: now
          };
        }
        feedMsg = `🎲 ${actor.name} spielt Reroll — die 3 Regelvorschläge wurden neu gemischt!`;
        toastMsg = "Regelvorschläge neu gemischt!";
        return curr;
      }
      const active = toArray(curr.fifo?.active);
      const idx = active.findIndex((r) => String(r.uid) === String(opts.fifoUid));
      if (idx === -1) {
        failure = "rule_missing";
        return;
      }
      const oldTitle = getFifoRuleDisplayTitle(active[idx]);
      const activeIds = new Set(active.map((r) => r.ruleId));
      const rerollCandidates = FIFO_RULES.filter(
        (r) => !r.isCustom && !r.needsInput && isRuleEnabled(curr.settings, r.id) && !activeIds.has(r.id)
      );
      const newRuleDef = cryptoPick(rerollCandidates);
      if (!newRuleDef) {
        failure = "no_rules";
        return;
      }
      const newEntry = {
        uid: generateId("fifo"),
        ruleId: newRuleDef.id,
        addedAt: now,
        holeId: openHole?.id || null,
        activatedBy: `${actor.name} (Reroll)`
      };
      if (newRuleDef.special === "tabu") newEntry.tabuWords = pickRandomTabuWords();
      if (newRuleDef.special === "thumb") newEntry.thumbMasterId = pid;
      if (newRuleDef.special === "buddies") {
        const ids = Object.entries(curr.players || {}).filter(([, p]) => p && !p.removed && !p.paused).map(([id]) => id);
        newEntry.buddyGroups = buildBuddyPairs(ids);
      }
      active[idx] = newEntry;
      curr.fifo = { ...(curr.fifo || {}), active };
      feedMsg = `🎲 ${actor.name} würfelt „${oldTitle}“ per Reroll neu aus → „${getFifoRuleDisplayTitle(newEntry)}“!`;
      toastMsg = `Neu aktiv: ${getFifoRuleDisplayTitle(newEntry)}`;
      return curr;
    }

    // --- PROST-STEUER (sichtbares Banner über dem Loch für alle!) ---
    if (def.id === "prost_steuer") {
      if (openHole) {
        openHole.activeTableEvents = [
          ...toArray(openHole.activeTableEvents),
          {
            id: generateId("te"),
            cardId: "prost_steuer",
            actorId: pid,
            actorName: actor.name || "Spieler",
            text: `🥂 Prost-Steuer von ${actor.name}: Beim nächsten Schluck müssen alle mit ${actor.name} anstoßen!`,
            ts: now
          }
        ];
      }
      curr.cardsState = curr.cardsState || {};
      curr.cardsState.lastNotice = {
        id: generateId("cn"),
        title: "🥂 Prost-Steuer!",
        text: `${actor.name} ruft Prost-Steuer aus: Beim nächsten Schluck müssen alle anstoßen!`,
        danger: false,
        ts: now
      };
      feedMsg = `🥂 ${actor.name} spielt Prost-Steuer — alle müssen beim nächsten Schluck anstoßen!`;
      toastMsg = "Prost-Steuer ausgerufen!";
      return curr;
    }

    // --- SELBST-BUFFS ---
    if (["schluck_rabatt", "par_saver", "alles_oder_nichts", "zeitlupe", "regel_freeze", "regel_immunitaet", "freie_wahl", "fehltritt_retter", "mulligan"].includes(def.id)) {
      actor.activeThisHole = actor.activeThisHole || {};
      const flagMap = {
        schluck_rabatt: "schluckRabatt",
        par_saver: "parSaver",
        alles_oder_nichts: "allesOderNichts",
        zeitlupe: "zeitlupe",
        regel_freeze: "regelFreeze",
        regel_immunitaet: "regelImmunitaet",
        freie_wahl: "freieWahl",
        fehltritt_retter: "fehltrittRetter",
        mulligan: "mulliganManual"
      };
      actor.activeThisHole[flagMap[def.id]] = true;
      feedMsg = `${def.icon} ${actor.name} spielt „${def.title}“ (${def.short}).`;
      toastMsg = `${def.title} aktiviert!`;
      return curr;
    }

    // --- CADDY-TAUSCH ---
    if (def.id === "caddy_tausch") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed || target.paused) {
        failure = "target";
        return;
      }
      const chId = generateId("chg");
      curr.cardChallenges = curr.cardChallenges || {};
      curr.cardChallenges[chId] = {
        id: chId,
        status: "pending",
        cardId: "caddy_tausch",
        attackerId: pid,
        attackerName: actor.name || "Spieler",
        targetId: opts.targetId,
        targetName: target.name || "Spieler",
        holeId: openHole?.id || null,
        reflected: false,
        infoOnly: true,
        customText: `${actor.name} tauscht mit dir die Gläser (inkl. Füllstand)! Persönliche Flüche bleiben jeweils an der Person gebunden.`,
        counterableBy: [],
        createdAt: now
      };
      feedMsg = `🔁 ${actor.name} spielt Caddy-Tausch mit ${target.name} (Gläsertausch!).`;
      toastMsg = `Caddy-Tausch mit ${target.name} gestartet!`;
      return curr;
    }

    // --- WINDSCHATTEN (nächstes Loch) ---
    if (def.id === "windschatten") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed) {
        failure = "target";
        return;
      }
      const bKey = getNextHoleBucketKeyForPlayer(curr, pid);
      actor[bKey] = actor[bKey] || {};
      actor[bKey].windschattenFrom = { targetId: opts.targetId, targetName: target.name || "Spieler" };
      feedMsg = `🏎️ ${actor.name} hängt sich per Windschatten an ${target.name} (fürs nächste Loch).`;
      toastMsg = `Windschatten auf ${target.name} gesetzt!`;
      return curr;
    }

    // --- NEXT-HOLE ANGRIFFE (Getränk-Diktator, Start-Handicap, Karten-Sperre, Solo-Fluch) ---
    if (["getraenk_diktator", "start_handicap", "karten_sperre", "solo_fluch"].includes(def.id)) {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed || target.paused) {
        failure = "target";
        return;
      }
      const bKey = getNextHoleBucketKeyForPlayer(curr, opts.targetId);
      target[bKey] = target[bKey] || {};
      let customText = def.short;

      if (def.id === "start_handicap") {
        const allowLastHoleCombine = isTargetBucketLastHole(curr, bKey);
        const blockedByHcp = allowLastHoleCombine
          ? (Number(target[bKey].cardHandicap) || 0) >= 1
          : (Number(target[bKey].cardHandicap) || 0) + (Number(target[bKey].wheelHandicap) || 0) >= 1;
        if (blockedByHcp) {
          failure = "hcp_full";
          return;
        }
        target[bKey].cardHandicap = 1;
        customText = allowLastHoleCombine && (Number(target[bKey].wheelHandicap) || 0) >= 1
          ? `${actor.name} belegt dich fürs letzte Loch zusätzlich mit +1 Vorbelastungs-Schluck (kombiniert +2)!`
          : `${actor.name} belegt dich fürs nächste Loch mit +1 Vorbelastungs-Schluck!`;
      } else if (def.id === "karten_sperre") {
        target[bKey].cardBlocked = true;
        target[bKey].cardBlockedByCard = true;
        customText = `${actor.name} sperrt deine aktiven Handkarten fürs nächste Loch (reaktive Konter bleiben erlaubt).`;
      } else if (def.id === "getraenk_diktator") {
        target[bKey].getraenkDiktator = { byName: actor.name || "Spieler", opt1: opts.opt1, opt2: opts.opt2 };
        customText = `${actor.name} gibt dir fürs nächste Loch 2 Optionen vor: „${opts.opt1}“ oder „${opts.opt2}“.`;
      } else if (def.id === "solo_fluch") {
        const { options } = pickFifoOptions(curr, 1, { excludeCustom: true, excludeSpecial: true });
        const pickedRule = options[0] || FIFO_RULES.find((r) => !r.isCustom && !r.needsInput && !r.special) || FIFO_RULES[0];
        target[bKey].soloFluch = {
          byName: actor.name || "Spieler",
          ruleId: pickedRule.id,
          title: pickedRule.title,
          short: pickedRule.short
        };
        customText = `${actor.name} hängt dir fürs nächste Loch exklusiv die Regel „${pickedRule.title}“ an: ${pickedRule.short}`;
      }

      actor.cursesPlayed = (Number(actor.cursesPlayed) || 0) + 1;
      const chId = generateId("chg");
      curr.cardChallenges = curr.cardChallenges || {};
      curr.cardChallenges[chId] = {
        id: chId,
        status: "pending",
        cardId: def.id,
        attackerId: pid,
        attackerName: actor.name || "Spieler",
        targetId: opts.targetId,
        targetName: target.name || "Spieler",
        holeId: openHole?.id || null,
        reflected: false,
        infoOnly: true,
        customText,
        counterableBy: [],
        createdAt: now
      };
      feedMsg = `${def.icon} ${actor.name} spielt „${def.title}“ auf ${target.name} (nächstes Loch).`;
      toastMsg = `${def.title} auf ${target.name} gespielt!`;
      return curr;
    }

    // --- FLÜCHE & SCHLAG-DIEBSTAHL (blockierendes Konter-Pop-up beim Ziel!) ---
    if (def.theme === "curse" || def.id === "schlag_diebstahl") {
      const target = curr.players?.[opts.targetId];
      if (!target || target.removed || target.paused) {
        failure = "target";
        return;
      }
      actor.cursesPlayed = (Number(actor.cursesPlayed) || 0) + 1;
      const chId = generateId("chg");
      curr.cardChallenges = curr.cardChallenges || {};
      curr.cardChallenges[chId] = {
        id: chId,
        status: "pending",
        cardId: def.id,
        attackerId: pid,
        attackerName: actor.name || "Spieler",
        targetId: opts.targetId,
        targetName: target.name || "Spieler",
        holeId: openHole?.id || null,
        reflected: false,
        infoOnly: false,
        counterableBy: def.counterableBy || [],
        createdAt: now
      };
      feedMsg = `${def.icon} ${actor.name} spielt „${def.title}“ auf ${target.name}!`;
      toastMsg = `${def.title} an ${target.name} gesendet!`;
      return curr;
    }

    return curr;
  });

  if (!tx.committed) {
    const errMap = {
      blocked: "Karten-Sperre aktiv — keine aktive Handkarte erlaubt.",
      limit: "Du hast an diesem Loch bereits 1 aktive Karte gespielt.",
      pingpong: "Anti-Ping-Pong: Zeitbombe an diesem Loch schon weitergereicht.",
      hcp_full: "Dieses Ziel hat fürs nächste Loch bereits ein Handicap +1.",
      swap_invalid: "Tausch nicht mehr möglich.",
      draft_open: "Bitte zuerst die aktuell offene Regelwahl abschließen."
    };
    showToast(errMap[failure] || "Karte konnte nicht ausgespielt werden.", "error");
    return false;
  }

  if (feedMsg && !isSecret) {
    await addFeedAfterCommit("rule", feedMsg, false, { playerId: pid });
  }
  triggerFeedback("gold");
  if (toastMsg) showToast(toastMsg, "success");

  if (spyResult) {
    openModal({
      title: `🕵️ Karten von ${spyResult.targetName}`,
      bodyHtml: spyResult.cards.length
        ? `<div class="stack-sm">
             ${spyResult.cards.map((c) => {
               const d = getCardDef(c.cardId);
               return `<div class="playing-card-face theme-${escapeHtml(d?.theme || "tactic")}" style="padding:12px;">
                 <strong>${escapeHtml(d?.icon || "🃏")} ${escapeHtml(d?.title || "Karte")}</strong>
                 <div class="text-xs muted">${escapeHtml(d?.short || "")}</div>
               </div>`;
             }).join("")}
           </div>`
        : `<div class="empty-state">Keine sichtbaren Handkarten vorhanden.</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
    });
  }
  return true;
}

async function toggleCardEnabled(cardId, triggerBtn = null) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Karten im Pool schalten.", "error");
    return false;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return false;
  }
  const def = getCardDef(cardId);
  if (!def) return false;
  const settings = getSettings();
  const nextEnabled = !isCardEnabled(settings, cardId);
  return runSafeAction(triggerBtn, async () => {
    const tx = await fb.runTransaction(roomRef(), (curr) => {
      if (!curr) return curr;
      curr.settings = curr.settings || {};
      curr.settings.disabledCardIds = curr.settings.disabledCardIds || {};
      if (nextEnabled) delete curr.settings.disabledCardIds[cardId];
      else curr.settings.disabledCardIds[cardId] = true;
      return curr;
    });
    if (!tx.committed) throw new Error("Karten-Status konnte nicht gespeichert werden.");
    await addFeedAfterCommit(
      "admin",
      `Karte „${def.title}“ im Pool ${nextEnabled ? "aktiviert" : "deaktiviert"}.`,
      true
    );
    showToast(nextEnabled ? `Aktiv: ${def.title}` : `Aus: ${def.title}`, "success");
    return true;
  }, "Karten-Status konnte nicht gespeichert werden.");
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
  if (ev?.type === "eval") return "scores";
  if (ev?.type === "admin" && (value.includes("score von ") || value.includes("hat einen score"))) return "scores";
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
  const proxyMatch = raw.match(/^.+?\s+hat für\s+(.+?)\s+gehandelt:\s*(.+)$/i);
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
    sheetClass: "is-scroll-modal",
    bodyHtml: `
      <div id="live-feed-filter-wrap">${buildFeedFilterBarHtml()}</div>
      <div id="live-feed-modal-count" class="text-xs dim" style="margin-bottom:6px;">
        ${entries.length} Ereignis${entries.length === 1 ? "" : "se"} · Neueste unten
      </div>
      <div id="live-feed-modal-list" class="feed-list modal-scroll-list">${buildFeedListHtml(entries)}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });

  requestAnimationFrame(() => {
    const listEl = $("#live-feed-modal-list");
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  });
}

function buildCourtHistoryRowsHtml(entries) {
  if (!entries.length) return `<div class="empty-state" style="padding:12px;">Noch keine Gerichts-Urteile.</div>`;
  return entries.map((h) => {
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
  }).join("");
}

function openCourtHistoryModal() {
  const allCourtHistory = Object.entries(state.room?.court?.history || {})
    .map(([id, h]) => ({ id, ...(h || {}) }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  openModal({
    title: `Gerichts-Historie (${allCourtHistory.length})`,
    sheetClass: "is-scroll-modal",
    bodyHtml: `
      <div class="text-xs muted">${state.isHost ? "Mit Admin-Undo/Redo bei Fehlurteilen" : "Alle gefällten Urteile"}</div>
      <div id="court-history-modal-list" class="stack-sm modal-scroll-list">${buildCourtHistoryRowsHtml(allCourtHistory)}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function refreshCourtHistoryModalIfOpen() {
  const listEl = $("#court-history-modal-list");
  if (!listEl) return;
  const scrollTop = listEl.scrollTop;
  const allCourtHistory = Object.entries(state.room?.court?.history || {})
    .map(([id, h]) => ({ id, ...(h || {}) }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  listEl.innerHTML = buildCourtHistoryRowsHtml(allCourtHistory);
  const titleEl = $("#modal-root .modal-title");
  if (titleEl) titleEl.textContent = `Gerichts-Historie (${allCourtHistory.length})`;
  listEl.scrollTop = scrollTop;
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
function renderBasicRulesListHtml() {
  return BASIC_RULES.map(
    (r) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);">
      <div class="text-sm"><strong>${r.nr}. ${escapeHtml(r.title)}</strong></div>
      <div class="text-xs muted mt-1">${escapeHtml(r.text)}</div>
    </div>`
  ).join("");
}

function openItemInfoModal({ title, badges = [], subtitle = "", description = "", extraHtml = "", footerExtraHtml = "" }) {
  const badgesHtml = badges.length
    ? `<div class="badge-row">${badges.map((b) => `<span class="${escapeHtml(b.className || "badge")}">${escapeHtml(b.text)}</span>`).join("")}</div>`
    : "";
  openModal({
    title: title || "Info",
    bodyHtml: `
      ${badgesHtml}
      ${subtitle ? `<div class="text-xs dim">${escapeHtml(subtitle)}</div>` : ""}
      ${description ? `<p class="text-sm muted" style="line-height:1.5;">${escapeHtml(description)}</p>` : ""}
      ${extraHtml || ""}
    `,
    footerHtml: `${footerExtraHtml}<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function openActiveRuleInfoModal(uid) {
  const entry = getActiveFifoList().find((x) => String(x.uid) === String(uid));
  if (!entry) return;
  const def = getFifoRule(entry.ruleId) || {
    title: `Frühere Regel (${String(entry.ruleId || "unbekannt")})`,
    category: "behavior",
    isLanguage: false,
    short: "Diese Zusatzregel stammt aus einer älteren Pool-Version.",
    detail: "Sie bleibt in diesem Raum sichtbar, ist aber nicht mehr im aktuellen Regelpool."
  };

  let extraHtml = "";
  const tabuWords = toArray(entry.tabuWords);
  const buddyGroups = toArray(entry.buddyGroups);
  if (def.special === "tabu" && tabuWords.length > 0) {
    extraHtml = `
      <div class="stack-sm">
        <div class="text-xs dim" style="font-weight:700;letter-spacing:0.04em;">TABU-WÖRTER</div>
        <div class="tabu-chip-row">${tabuWords.map((w) => `<span class="tabu-chip">🚫 ${escapeHtml(w)}</span>`).join("")}</div>
      </div>
    `;
  } else if (entry.customText) {
    extraHtml = `
      <div class="card" style="padding:10px 12px;background:var(--bg-soft);border-color:var(--border-gold);">
        <div class="text-xs text-gold" style="font-weight:700;">REGELTEXT</div>
        <div class="text-sm mt-1">${escapeHtml(entry.customText)}</div>
      </div>
    `;
  } else if (def.special === "thumb" && entry.thumbMasterId) {
    const masterName = state.room?.players?.[entry.thumbMasterId]?.name || "?";
    extraHtml = `<div class="text-xs muted">👍 Aktueller Daumen-Master: <strong>${escapeHtml(masterName)}</strong></div>`;
  } else if (def.special === "buddies" && buddyGroups.length > 0) {
    extraHtml = `
      <div class="buddy-grid">
        ${buddyGroups.map((grp) => {
          const names = toArray(grp).map((id) => state.room?.players?.[id]?.name).filter(Boolean);
          return names.length ? `<span class="buddy-pair">🤝 ${escapeHtml(names.join(" + "))}</span>` : "";
        }).join("")}
      </div>
    `;
  }

  openItemInfoModal({
    title: getFifoRuleDisplayTitle(entry),
    badges: [
      { text: getFifoCategoryLabel(def.category), className: `rule-cat-pill ${def.isLanguage ? "is-lang" : ""}` }
    ],
    subtitle: entry.activatedBy ? `Aktiviert von ${entry.activatedBy}` : "",
    description: `${def.short || ""}${def.detail ? ` ${def.detail}` : ""}`.trim(),
    extraHtml,
    footerExtraHtml: `<button type="button" class="btn btn-gold-outline" data-action="goto-rules-from-modal">Alle Regeln →</button>`
  });
}

function buildSingleDrinkSipTableHtml(categoryKey, customPar = null, customDeckel = null, titlePrefix = "") {
  const d = DRINK_CATEGORIES[categoryKey] || DRINK_CATEGORIES.normal;
  const par = Math.max(1, Number(customPar) || d.par);
  const deckel = Math.max(1, Number(customDeckel) || d.deckel);
  const maxSips = calcMaxCountedSips(par, deckel);
  const sipRows = buildSipTableRows(d.key, par, deckel)
    .map(
      (r) => `<tr>
        <td>${r.sips} ${r.sips === 1 ? "Schluck" : "Schlücke"}</td>
        <td class="num ${r.score < 0 ? "text-good" : r.score > 0 ? "text-bad" : ""}"><strong>${formatScore(r.score)}</strong></td>
        <td class="text-xs muted">${escapeHtml(r.note)}</td>
      </tr>`
    )
    .join("");
  return `
    <div>
      <div class="section-label mb-2">${escapeHtml(titlePrefix || d.label)} (Par ${par}, Deckel +${deckel})</div>
      <div class="table-scroll drink-breakdown-table-wrap">
        <table class="info-table drink-breakdown-table">
          <thead><tr><th>Schlücke</th><th class="num">Punkte</th><th>Hinweis</th></tr></thead>
          <tbody>${sipRows}
            <tr><td>&gt; ${maxSips} Schlücke</td><td class="num text-bad"><strong>+${deckel + 1}</strong></td><td class="text-xs muted">Über Max (Minigolf)</td></tr>
            <tr><td><strong>Skip / Aufgeben</strong></td><td class="num text-bad"><strong>+${calcSkipScore(deckel)}</strong></td><td class="text-xs muted">Ersetzt Loch-Score</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function buildDrinkOverviewHtml(focusCategory = null) {
  const drinkRows = DRINK_ORDER.map((key) => {
    const d = DRINK_CATEGORIES[key];
    const exScore = isShotHole(key, d.par) ? 0 : Math.max(-3, 1 - d.par);
    const maxSips = calcMaxCountedSips(d.par, d.deckel);
    const skip = calcSkipScore(d.deckel);
    const highlight = focusCategory === key ? ` style="background:rgba(212,175,55,0.1);"` : "";
    const isCustomDeckel = Boolean(d.deckelEditable);
    return {
      key,
      label: d.label,
      examples: d.examples,
      par: key === "custom" ? "frei" : d.par,
      exScore: formatScore(exScore),
      deckel: isCustomDeckel ? "frei" : `+${d.deckel}`,
      maxSips: isCustomDeckel ? "frei" : maxSips,
      skip: isCustomDeckel ? "frei" : `+${skip}`,
      highlight,
      rowHtml: `<tr${highlight}>
      <td><strong>${escapeHtml(d.label)}</strong><div class="text-xs dim">${escapeHtml(d.examples)}</div></td>
      <td class="num">${key === "custom" ? "frei" : d.par}</td>
      <td class="num text-good">${formatScore(exScore)}</td>
      <td class="num text-bad">${isCustomDeckel ? "frei" : `+${d.deckel}`}</td>
      <td class="num">${isCustomDeckel ? "frei" : maxSips}</td>
      <td class="num text-bad">${isCustomDeckel ? "frei" : `+${skip}`}</td>
       </tr>`
    };
  });
  const rows = drinkRows.map((row) => row.rowHtml).join("");
  const categoryCards = drinkRows.map((row) => `
    <article class="drink-category-card"${row.highlight}>
      <div class="drink-category-card-heading">
        <strong>${escapeHtml(row.label)}</strong>
        <span class="text-xs dim">${escapeHtml(row.examples)}</span>
      </div>
      <div class="drink-category-card-stats">
        <div><span>Par</span><strong>${escapeHtml(String(row.par))}</strong></div>
        <div><span>Ex</span><strong class="text-good">${escapeHtml(String(row.exScore))}</strong></div>
        <div><span>Deckel</span><strong class="text-bad">${escapeHtml(String(row.deckel))}</strong></div>
        <div><span>Max</span><strong>${escapeHtml(String(row.maxSips))}</strong></div>
        <div><span>Skip</span><strong class="text-bad">${escapeHtml(String(row.skip))}</strong></div>
      </div>
    </article>
  `).join("");

  let detailHtml = "";
  if (focusCategory && DRINK_CATEGORIES[focusCategory]) {
    detailHtml = buildSingleDrinkSipTableHtml(focusCategory, null, null, `Einzelwerte: ${DRINK_CATEGORIES[focusCategory].label}`);
  }

  const generalTableHtml = `
    <p class="text-sm muted">Alkoholfrei nutzt identische Glasgrößen, Par-Werte, Ex-Regeln und Deckel. Hole-in-One ist immer bei <strong>−3</strong> gedeckelt (kein Ex-Bonus bei Shots). Über Max (Par + Deckel) gibt es <strong>Deckel + 1</strong>.</p>
    <div class="table-scroll drink-category-table-wrap">
      <table class="info-table">
        <thead>
          <tr><th>Kategorie</th><th class="num">Par</th><th class="num">Ex (1)</th><th class="num">Deckel</th><th class="num">Max.</th><th class="num">Skip</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="drink-category-cards">${categoryCards}</div>
  `;

  if (detailHtml) {
    return `${detailHtml}<div class="section-label mt-2 mb-1">Alle Kategorien</div>${generalTableHtml}`;
  }
  return generalTableHtml;
}

function openDrinkInfoModal(focusCategory = null, holeCtx = null, activeTab = null) {
  if (holeCtx || (focusCategory && DRINK_CATEGORIES[focusCategory])) {
    const cat = holeCtx?.drinkCategory || focusCategory || "normal";
    const par = holeCtx?.par ?? DRINK_CATEGORIES[cat]?.par ?? 3;
    const deckel = holeCtx?.deckel ?? DRINK_CATEGORIES[cat]?.deckel ?? 4;
    const label = holeCtx?.label || DRINK_CATEGORIES[cat]?.label || "Getränk";
    const tab = activeTab === "drinks" || activeTab === "rules" ? activeTab : "current";
    const contentHtml = tab === "current"
      ? buildSingleDrinkSipTableHtml(cat, par, deckel, label)
      : tab === "drinks"
        ? buildDrinkOverviewHtml(null)
        : `<div>${renderBasicRulesListHtml()}</div>`;
    const holeIdAttr = holeCtx?.holeId ? ` data-hole-id="${escapeHtml(String(holeCtx.holeId))}"` : "";
    openModal({
      title: "Getränke & Grundregeln",
      bodyHtml: `
        <div class="segmented cols-3" role="tablist">
          <button type="button" class="seg-btn ${tab === "current" ? "active" : ""}" role="tab" aria-selected="${tab === "current" ? "true" : "false"}" data-action="switch-hole-info-tab" data-tab="current" data-cat="${escapeHtml(cat)}"${holeIdAttr}>Aktuelles</button>
          <button type="button" class="seg-btn ${tab === "drinks" ? "active" : ""}" role="tab" aria-selected="${tab === "drinks" ? "true" : "false"}" data-action="switch-hole-info-tab" data-tab="drinks" data-cat="${escapeHtml(cat)}"${holeIdAttr}>Alle Getränke</button>
          <button type="button" class="seg-btn ${tab === "rules" ? "active" : ""}" role="tab" aria-selected="${tab === "rules" ? "true" : "false"}" data-action="switch-hole-info-tab" data-tab="rules" data-cat="${escapeHtml(cat)}"${holeIdAttr}>Grundregeln</button>
        </div>
        ${contentHtml}
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
    });
    return;
  }
  openModal({
    title: "Getränke- & Punktetabelle",
    bodyHtml: buildDrinkOverviewHtml(focusCategory),
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function openHeaderInfoModal(activeTab = "drinks") {
  const tab = activeTab === "rules" ? "rules" : "drinks";
  const contentHtml = tab === "drinks"
    ? buildDrinkOverviewHtml(null)
    : `<div>${renderBasicRulesListHtml()}</div>`;
  openModal({
    title: "Getränke & Grundregeln",
    bodyHtml: `
      <div class="segmented cols-2" role="tablist">
        <button type="button" class="seg-btn ${tab === "drinks" ? "active" : ""}" role="tab" aria-selected="${tab === "drinks" ? "true" : "false"}" data-action="switch-header-info-tab" data-tab="drinks">Getränke</button>
        <button type="button" class="seg-btn ${tab === "rules" ? "active" : ""}" role="tab" aria-selected="${tab === "rules" ? "true" : "false"}" data-action="switch-header-info-tab" data-tab="rules">Grundregeln</button>
      </div>
      ${contentHtml}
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
  const waText = encodeURIComponent(`Komm ins Pub-Golf-Turnier!\nRaum-Code: ${state.roomCode}\nLink: ${inviteUrl}\niPhone-App: erst vom Home-Bildschirm öffnen, dann Raumcode eingeben.`);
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
        <div class="text-xs dim">iPhone-App: erst vom Home-Bildschirm öffnen, dann Raumcode eingeben.</div>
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
          <div class="text-sm text-gold"><strong>Admin-Status aktiv</strong></div>
          ${state.isPinHost
            ? `<p class="text-xs muted mt-1">Admin-PIN auf diesem Gerät gespeichert: <strong class="tabular">${escapeHtml(state.room?.meta?.adminPin || "----")}</strong> (für Notfall-Übernahme auf fremdem Handy).</p>`
            : `<p class="text-xs muted mt-1">Du hast gleichberechtigte Admin-Rechte in diesem Raum.</p>`}
          <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="relinquish-own-admin">Admin-Modus beenden</button>
        </div>
      ` : `
        <div class="card host-pin-takeover-card">
          <button type="button" class="btn btn-secondary btn-sm btn-block" data-action="toggle-in-game-pin-form" aria-expanded="false" aria-controls="in-game-pin-panel">
            Host-PIN eingeben
          </button>
          <form id="in-game-pin-panel" class="host-pin-takeover-form hidden" autocomplete="off">
            <p class="text-xs muted">Falls das Host-Handy ausfällt: Mit der 4-stelligen Admin-PIN übernimmst du sofort Admin-Rechte, ohne dein Profil oder deine Punkte zu verlieren.</p>
            <div class="host-pin-takeover-row">
              <input id="in-game-host-pin" class="input host-pin-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" placeholder="4-stellige PIN" aria-label="4-stellige Host-PIN" />
              <button type="submit" class="btn btn-gold btn-sm host-pin-submit">Freischalten</button>
            </div>
            <div id="in-game-pin-error" class="text-xs text-bad hidden" role="alert"></div>
          </form>
        </div>
      `}
    `,
    footerHtml: `<button type="button" class="btn btn-danger" data-action="logout-local">Abmelden</button><button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
  });
}

function openConfirmLockModal(holeId, { actualSips, skipped, isLateCatchup = false }) {
  const h = state.room?.holes?.[holeId];
  const p = getEffectivePlayer();
  if (!h || !p) return;

  const preload = isLateCatchup ? 0 : getHolePreload(p);
  const hasGegenwind = !isLateCatchup && Boolean(toArray(p.activeThisHole?.curses).includes("gegenwind"));
  const schluckRabatt = !isLateCatchup && Boolean(p.activeThisHole?.schluckRabatt);
  const parSaver = !isLateCatchup && Boolean(p.activeThisHole?.parSaver);
  const score = skipped
    ? calcSkipScore(h.deckel)
    : calcHoleDrinkScore({
        actualSips,
        preloadApplied: preload,
        par: h.par,
        deckel: h.deckel,
        drinkCategory: h.drinkCategory,
        hasGegenwind,
        schluckRabatt,
        parSaver
      });

  const maxSips = calcMaxCountedSips(h.par, h.deckel);
  const overMax = !skipped && actualSips > maxSips;
  const headline = skipped
    ? "Wirklich aufgeben (Skip)?"
    : `Sicher? ${actualSips} ${actualSips === 1 ? "Schluck" : "Schlücke"} eintragen?`;
  const buffParts = [];
  if (schluckRabatt) buffParts.push("🎟️ Schluck-Rabatt (−1)");
  if (parSaver) buffParts.push("⛳ Par-Saver");
  if (!isLateCatchup && p.activeThisHole?.allesOderNichts) buffParts.push("🔥 Alles oder Nichts aktiv");
  const buffNote = buffParts.length ? ` · ${buffParts.join(", ")}` : "";
  const sub = skipped
    ? `Dein Loch-Score wird fix auf <strong>+${escapeHtml(String(score))}</strong> gesetzt und danach gesperrt.`
    : `${isLateCatchup ? "Spät-Einstieg (ohne Änderung alter Kronen/Karten): " : ""}${overMax ? `Über dem Max (${maxSips} Schlücke) zählt die Minigolf-Regel (Deckel + 1) → ` : preload > 0 ? `Inkl. +${escapeHtml(String(preload))} Handicap-Vorbelastung ergibt das ` : "Das ergibt "}<strong>${escapeHtml(formatScore(score))}</strong> auf deiner Scorecard${escapeHtml(buffNote)}. Nach dem Bestätigen ist das Loch für dich gesperrt.`;

  openModal({
    title: `Loch ${h.order ?? h.number}: ${h.name}`,
    bodyHtml: `
      <div class="kpi-box" style="padding:18px;">
        <div class="kpi-value ${score < 0 ? "text-good" : score > 0 ? "text-bad" : ""}">${escapeHtml(formatScore(score))}</div>
        <div class="kpi-label mt-1">${escapeHtml(headline)}</div>
      </div>
      <p class="text-sm muted">${sub}</p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn ${skipped ? "btn-danger" : "btn-gold"}" data-action="confirm-lock-score" data-hole-id="${escapeHtml(String(holeId))}" data-sips="${escapeHtml(String(actualSips))}" data-skipped="${skipped ? "1" : "0"}" data-late-catchup="${isLateCatchup ? "1" : "0"}">Bestätigen</button>
    `
  });
}

function openHoleEditorModal(existingHole = null, { isExtra = false, lat = null, lng = null } = {}) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Löcher bearbeiten.", "error");
    return;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return;
  }
  const isEdit = Boolean(existingHole);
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
    title: isEdit ? `Loch ${existingHole.order ?? existingHole.number} bearbeiten` : isExtra ? "Extra-Loch anhängen" : "Neues Loch anlegen",
    bodyHtml: `
      ${pinHint}
      <label class="field-label" for="hole-name">Bar / Ort</label>
      <input id="hole-name" type="text" class="input" maxlength="36" value="${escapeHtml(existingHole?.name || "")}" placeholder="z. B. Clubhaus Bar" />

      <label class="field-label" for="hole-category" style="margin-top:10px;">Kategorie</label>
      <select id="hole-category" class="input">${categoryOptions}</select>

      <label class="field-label" for="hole-drink" style="margin-top:10px;">Getränk (für dieses Loch)</label>
      <input id="hole-drink" type="text" class="input" list="drink-presets-list"
             value="${escapeHtml(existingHole?.drink || "")}" placeholder="z. B. Helles 0,5l oder Aperol Spritz" />
      <datalist id="drink-presets-list">${drinkPresets}</datalist>

      <label class="field-label" for="hole-drink-alt" style="margin-top:10px;">Alkoholfreie Alternative (optional)</label>
      <input id="hole-drink-alt" type="text" class="input"
             value="${escapeHtml(existingHole?.drinkAlt || "")}" placeholder="z. B. Alkoholfreies Radler / Tonic" />

      <div class="grid-2" style="margin-top:10px;">
        <div>
          <label class="field-label" for="hole-par">Par (Schlücke)</label>
          <input id="hole-par" type="number" min="1" max="15" class="input" value="${escapeHtml(String(existingHole?.par ?? currentDefaults.par))}" />
        </div>
        <div>
          <label class="field-label" for="hole-cap">Deckel (+)</label>
          <input id="hole-cap" type="number" min="1" max="15" class="input" value="${escapeHtml(String(existingHole?.cap ?? existingHole?.deckel ?? currentDefaults.cap))}" />
        </div>
      </div>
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

  $("#hole-save-btn")?.addEventListener("click", (event) => {
    const saveButton = event.currentTarget;
    return runSafeAction(saveButton, async () => {
    if (!state.isHost) {
      showToast("Admin-Rechte fehlen.", "error");
      return;
    }
    const name = $("#hole-name")?.value?.trim() || "";
    if (!name) return showToast("Bitte Namen eingeben.", "error");
    let category = categoryEl?.value || "Normal";
    let drinkCategory = Object.keys(DRINK_CATEGORIES).find((key) => DRINK_CATEGORIES[key].label === category) ||
      existingDrinkCategory;
    const drink = $("#hole-drink")?.value?.trim() || "";
    const drinkAlt = $("#hole-drink-alt")?.value?.trim() || "";
    let par = Math.min(15, Math.max(1, Number(parEl?.value) || 3));
    let cap = Math.min(15, Math.max(1, Number(capEl?.value) || 3));
    let editSnapshot = null;
    if (isEdit) {
      const snap = await fb.get(roomRef(`holes/${existingHole.id}`));
      editSnapshot = snap.val();
      if (!editSnapshot) return showToast("Das Loch wurde inzwischen gelöscht.", "error");

      const latestCategory = editSnapshot.category ||
        DRINK_CATEGORIES[editSnapshot.drinkCategory]?.label ||
        "Normal";
      const latestDrinkCategory = editSnapshot.drinkCategory || existingDrinkCategory;
      const latestPar = Number(editSnapshot.par) || getDrinkMeta(latestDrinkCategory).par;
      const latestCap = Number(editSnapshot.deckel ?? editSnapshot.cap) || getDrinkMeta(latestDrinkCategory).deckel;
      const lockedScores = Object.values(editSnapshot.scores || {}).some((score) => score?.locked === true);
      const changedScoringFields = category !== latestCategory ||
        drinkCategory !== latestDrinkCategory ||
        par !== latestPar ||
        cap !== latestCap;
      if (lockedScores && changedScoringFields) {
        const confirmedRecalculation = await confirmCriticalAction({
          title: "Gesperrte Scores neu berechnen?",
          message: `Par, Deckel oder Getränkekategorie von Loch ${editSnapshot.order ?? editSnapshot.number} ändern alle gesperrten Scores und gleichen gegebenenfalls Kronen neu ab.`,
          secondTitle: "Wirklich neu berechnen?",
          secondMessage: "Alle bereits gesperrten Spieler-Scores an diesem Loch werden mit den neuen Werten überschrieben.",
          confirmText: "Scores neu berechnen",
          cancelText: "Änderungen verwerfen"
        });
        if (confirmedRecalculation) {
          saveButton.dataset.recalculationConfirmed = "true";
        } else {
          category = latestCategory;
          drinkCategory = latestDrinkCategory;
          par = latestPar;
          cap = latestCap;
        }
      }
    }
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
      const saveEdit = async () => {
        let needsReconfirmation = false;
        let savedHoleOrder = editSnapshot?.order ?? editSnapshot?.number ?? existingHole.order ?? existingHole.number;
        const tx = await fb.runTransaction(roomRef(), (currRoom) => {
          needsReconfirmation = false;
          if (!currRoom) return currRoom;
          const currHole = currRoom.holes?.[existingHole.id];
          if (!currHole) return;
          savedHoleOrder = currHole.order ?? currHole.number ?? existingHole.order ?? existingHole.number;
          const currCategory = currHole.category ||
            DRINK_CATEGORIES[currHole.drinkCategory]?.label ||
            "Normal";
          const currPar = Number(currHole.par) || getDrinkMeta(currHole.drinkCategory).par;
          const currCap = Number(currHole.deckel ?? currHole.cap) || getDrinkMeta(currHole.drinkCategory).deckel;
          const hasLockedNow = Object.values(currHole.scores || {}).some((score) => score?.locked === true);
          const scoreRulesChanged = category !== currCategory ||
            drinkCategory !== (currHole.drinkCategory || existingDrinkCategory) ||
            par !== currPar ||
            cap !== currCap;
          if (hasLockedNow && scoreRulesChanged && !saveButton.dataset.recalculationConfirmed) {
            needsReconfirmation = true;
            return;
          }

          currHole.name = name;
          currHole.category = category;
          currHole.drink = drink;
          currHole.drinkAlt = drinkAlt;
          currHole.drinkCategory = drinkCategory;
          currHole.par = par;
          currHole.deckel = cap;
          currHole.cap = cap;
          if (hasLockedNow && scoreRulesChanged) {
            const history = currRoom.court?.history || {};
            for (const score of Object.values(currHole.scores || {})) {
              if (score?.locked !== true) continue;
              if (score.kulanzSkip) {
                score.effectiveScore = cap;
              } else if (score.skipped || score.fullSpill || score.deliberateSpill) {
                score.effectiveScore = calcSkipScore(cap);
              } else {
                const effectivePreload = calcEffectiveScorePreload(score, history);
                score.effectiveScore = calcHoleDrinkScore({
                  actualSips: score.actualSips,
                  preloadApplied: effectivePreload,
                  par,
                  deckel: cap,
                  drinkCategory,
                  hasGegenwind: Boolean(score.hasGegenwind),
                  schluckRabatt: Boolean(score.schluckRabatt),
                  parSaver: Boolean(score.parSaver)
                });
              }
            }
          }
          currRoom.holes[existingHole.id] = currHole;
          return currRoom;
        });
        if (needsReconfirmation) {
          const confirmed = await confirmCriticalAction({
            title: "Neue Scores neu berechnen?",
            message: "Seit dem Öffnen des Editors wurde ein Score gesperrt. Änderungen an Par, Deckel oder Getränkekategorie berechnen alle gesperrten Scores neu.",
            secondTitle: "Wirklich neu berechnen?",
            secondMessage: "Alle gesperrten Scores dieses Lochs werden sofort mit den neuen Regeln neu berechnet.",
            confirmText: "Scores neu berechnen",
            cancelText: "Änderungen verwerfen"
          });
          if (!confirmed) {
            const latestSnap = await fb.get(roomRef(`holes/${existingHole.id}`));
            const latestHole = latestSnap.val();
            if (!latestHole) throw new Error("Das Loch wurde inzwischen gelöscht.");
            category = latestHole.category || DRINK_CATEGORIES[latestHole.drinkCategory]?.label || "Normal";
            drinkCategory = latestHole.drinkCategory || existingDrinkCategory;
            par = Number(latestHole.par) || getDrinkMeta(drinkCategory).par;
            cap = Number(latestHole.deckel ?? latestHole.cap) || getDrinkMeta(drinkCategory).deckel;
          } else {
            saveButton.dataset.recalculationConfirmed = "true";
          }
          return saveEdit();
        }
        if (!tx.committed) throw new Error("Loch konnte nicht gespeichert werden.");
        await reconcileEvaluatedHole(existingHole.id);
        await addFeedAfterCommit("hole", `Loch ${savedHoleOrder} angepasst: ${name}${drink ? ` (${drink})` : ""}`, true);
        showToast("Loch aktualisiert", "success");
      };
      await saveEdit();
      closeModal();
      return;
    }

    await addHole({ name, category, drink, drinkAlt, drinkCategory, par, deckel: cap, isExtra, lat, lng });
    state.pinMode = null;
    setLeafletPinningClass(false);
    closeModal();
    }, "Loch konnte nicht gespeichert werden.");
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
        <input id="tabu-input" class="input" type="text" value="${escapeHtml(currentWords.join(", "))}" placeholder="z. B. Bier, Trinken, Glas, Wuff" />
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
      $("#btn-save-tabu", root).addEventListener("click", async (event) => {
        const words = $("#tabu-input", root).value.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
        if (words.length === 0) {
          showToast("Bitte mindestens ein Tabu-Wort eingeben.", "error");
          return;
        }
        const btn = event.currentTarget;
        const savePromise = runSafeAction(btn, () => rerollTabuWords(uid, words), "Tabu-Wörter konnten nicht gespeichert werden.");
        if (state.online === false) {
          closeModal();
          void savePromise;
        } else if (await savePromise) closeModal();
      });
    }
  });
}

function openAdminEditScoreModal(holeId = null, targetPid = null) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Scores korrigieren.", "error");
    return;
  }
  const holes = getSortedHoles(state.room);
  const players = Object.entries(state.room?.players || {})
    .map(([id, p]) => ({ id, ...(p || {}) }))
    .filter((p) => !p.removed);
  if (!holes.length || !players.length) {
    showToast("Keine Löcher oder Spieler verfügbar.", "error");
    return;
  }
  const defaultHole = (holeId && state.room?.holes?.[holeId])
    ? { id: holeId, ...state.room.holes[holeId] }
    : (holes.find((x) => x.id === state.viewedHoleId) || holes.find((x) => !x.evaluated) || holes[holes.length - 1]);
  const defaultPid = (targetPid && players.some((p) => p.id === targetPid))
    ? targetPid
    : players[0].id;

  const getScoreMode = (sc = {}) => (
    sc.deliberateSpill
      ? "deliberate"
      : sc.fullSpill
        ? "fullspill"
        : sc.kulanzSkip
          ? "kulanz"
          : sc.skipped
            ? "skip"
            : "normal"
  );

  openModal({
    title: "Admin: Score korrigieren",
    bodyHtml: `
      <div class="text-xs muted">Aktualisiert sofort live auf dem Handy des Spielers.</div>
      <div class="field">
        <label for="edit-score-player">Spieler</label>
        <select id="edit-score-player" class="select">
          ${players.map((p) => `<option value="${escapeHtml(String(p.id))}" ${p.id === defaultPid ? "selected" : ""}>${escapeHtml(p.name)}${p.paused ? " (pausiert)" : ""}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="edit-score-hole">Loch</label>
        <select id="edit-score-hole" class="select">
          ${holes.map((h) => `<option value="${escapeHtml(String(h.id))}" ${h.id === defaultHole.id ? "selected" : ""}>Loch ${escapeHtml(String(h.order ?? h.number ?? ""))}: ${escapeHtml(h.name)} (Par ${escapeHtml(String(h.par))})</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="edit-score-mode">Art des Eintrags</label>
        <select id="edit-score-mode" class="select"></select>
        <small id="edit-score-mode-hint" class="field-hint"></small>
      </div>
      <div class="field" id="edit-sips-wrap">
        <label for="edit-score-sips">Tatsächliche Schlücke (ohne Handicap)</label>
        <input id="edit-score-sips" class="input tabular" type="number" min="1" max="30" value="3" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" class="btn btn-gold" id="btn-save-admin-score">Speichern</button>
    `,
    onMount: (root) => {
      const playerSel = $("#edit-score-player", root);
      const holeSel = $("#edit-score-hole", root);
      const modeSel = $("#edit-score-mode", root);
      const modeHint = $("#edit-score-mode-hint", root);
      const sipsWrap = $("#edit-sips-wrap", root);
      const sipsInput = $("#edit-score-sips", root);

      const syncModeVisibility = () => sipsWrap.classList.toggle("hidden", modeSel.value !== "normal");
      const syncSelectionFields = () => {
        const selHole = state.room?.holes?.[holeSel.value] || defaultHole;
        const sc = selHole?.scores?.[playerSel.value] || {};
        const deckel = Number(selHole?.deckel ?? selHole?.cap ?? 4);
        const skipPts = calcSkipScore(deckel);
        const curMode = getScoreMode(sc);
        modeSel.innerHTML = `
          <option value="normal" ${curMode === "normal" ? "selected" : ""}>Normale Schlücke</option>
          <option value="skip" ${curMode === "skip" ? "selected" : ""}>Skip / Aufgeben (+${skipPts})</option>
          <option value="kulanz" ${curMode === "kulanz" ? "selected" : ""}>Kulanz-Skip (+${deckel})</option>
          <option value="fullspill" ${curMode === "fullspill" ? "selected" : ""}>Volles Glas verschüttet (+${skipPts})</option>
          <option value="deliberate" ${curMode === "deliberate" ? "selected" : ""}>Absichtlich umgeworfen (+${skipPts})</option>
        `;
        if (modeHint) {
          modeHint.textContent = `Par ${selHole?.par ?? 3}, Deckel +${deckel} · Skip/Verschüttet: +${skipPts} · Kulanz-Skip: +${deckel}`;
        }
        sipsInput.value = String(sc.actualSips || selHole?.par || 3);
        syncModeVisibility();
      };

      syncSelectionFields();
      playerSel.addEventListener("change", syncSelectionFields);
      holeSel.addEventListener("change", syncSelectionFields);
      modeSel.addEventListener("change", syncModeVisibility);

      $("#btn-save-admin-score", root).addEventListener("click", async (event) => {
        if (!state.isHost) {
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const chosenHoleId = holeSel.value;
        const chosenPid = playerSel.value;
        const mode = modeSel.value;
        const btn = event.currentTarget;
        const savePromise = runSafeAction(btn, () => adminUpdatePlayerScore(chosenHoleId, chosenPid, {
          actualSips: Number(sipsInput.value),
          skipped: mode === "skip",
          kulanzSkip: mode === "kulanz",
          fullSpill: mode === "fullspill",
          deliberateSpill: mode === "deliberate"
        }), "Score konnte nicht gespeichert werden.");
        if (state.online === false) {
          closeModal();
          void savePromise;
        } else if (await savePromise) closeModal();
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
  const finished = isTournamentFinished();

  $("#header-room-code").textContent = state.roomCode;
  $("#btn-petz").classList.toggle("hidden", finished || settings.petzMode === "off");
  $("#btn-fix-penalty")?.classList.toggle("hidden", finished || !(state.isHost && settings.fixPenaltiesEnabled));
  $("#finished-banner")?.classList.toggle("hidden", !finished);
  $("#nav-rules-badge").classList.toggle("hidden", getActiveFifoList().length === 0);
  renderRejoinAdminBanner();

  const switchBanner = $("#host-switch-banner");
  if (isSwitched()) {
    switchBanner.classList.remove("hidden");
    $("#host-switch-label").textContent = `Aktiv als: ${getEffectivePlayer()?.name || "?"}`;
  } else {
    switchBanner.classList.add("hidden");
  }
  updateMiniFeedStickyOffset();

  $("#nav-admin-btn")?.classList.toggle("hidden", !state.isHost);
  $("#bottom-nav")?.classList.toggle("has-5-tabs", Boolean(state.isHost));
  if (state.tab === "admin" && !state.isHost) {
    state.tab = "hole";
  }

  $$(".nav-item").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === state.tab));
  $$(".tab-view").forEach((view) => view.classList.toggle("active", view.dataset.tab === state.tab));

  if (state.tab === "hole") renderHoleTab();
  else if (state.tab === "route") renderRouteTab();
  else if (state.tab === "scorecard") renderScorecardTab();
  else if (state.tab === "cards") renderCardsTab();
  else if (state.tab === "rules") renderRulesTab();
  else if (state.tab === "admin") renderAdminTab();
  refreshLiveFeedModalIfOpen();
  refreshCourtHistoryModalIfOpen();
  refreshDresscodeChecklistModalIfOpen();
  refreshCardLexiconModalIfOpen();
}

function buildDresscodeChecklistRowsHtml() {
  if (!state.room) return "";
  const players = Object.entries(state.room.players || {})
    .map(([id, p]) => ({ id, ...(p || {}) }))
    .filter((p) => !p.removed);
  if (!players.length) return `<div class="empty-state">Noch keine Spieler im Raum.</div>`;
  const shortCodes = buildPlayerShortCodes(state.room.players);
  return players.map((p) => {
    const canEdit = Boolean(state.isHost);
    const active = Boolean(p.dresscodeBonus);
    const roleTag = p.id === state.room.meta?.hostPlayerId
      ? ` <span class="badge badge-gold">Host</span>`
      : p.isAdmin
        ? ` <span class="badge badge-gold">Admin</span>`
        : "";
    return `
      <div class="dresscode-check-row ${active ? "is-active" : ""}">
        <span class="lb-short-dot">${escapeHtml(shortCodes[p.id] || getInitials(p.name))}</span>
        <div class="dresscode-check-main">
          <div class="dresscode-check-name">${escapeHtml(p.name)}${roleTag}</div>
          <div class="text-xs dim">${p.paused ? "Pausiert · " : ""}${active ? "Dresscode-Bonus (−1) aktiv" : "Kein Bonus"}</div>
        </div>
        ${canEdit
          ? `<label class="switch" aria-label="Dresscode-Bonus für ${escapeHtml(p.name)}">
               <input type="checkbox" data-action="toggle-dresscode-checkbox" data-player-id="${escapeHtml(String(p.id))}" ${active ? "checked" : ""} />
               <span class="switch-slider"></span>
             </label>`
          : `<span class="badge">${active ? "✓ −1" : "Aus"}</span>`}
      </div>
    `;
  }).join("");
}

function openDresscodeChecklistModal() {
  if (!state.isHost || !state.room) return;
  const players = Object.values(state.room.players || {}).filter((p) => p && !p.removed);
  const activeCount = players.filter((p) => p.dresscodeBonus).length;
  openModal({
    title: `Dresscode-Bonus (−1) · ${activeCount}/${players.length}`,
    sheetClass: "is-scroll-modal",
    bodyHtml: `
      <div class="text-xs muted">Aktiviere −1 Punkt für Spieler mit eingehaltenem Dresscode. Änderungen wirken sofort live.</div>
      <div id="dresscode-checklist-list" class="stack-sm modal-scroll-list">${buildDresscodeChecklistRowsHtml()}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Fertig</button>`
  });
}

function refreshDresscodeChecklistModalIfOpen() {
  const listEl = $("#dresscode-checklist-list");
  if (!listEl || !state.room) return;
  const scrollTop = listEl.scrollTop;
  const players = Object.values(state.room.players || {}).filter((p) => p && !p.removed);
  const activeCount = players.filter((p) => p.dresscodeBonus).length;
  listEl.innerHTML = buildDresscodeChecklistRowsHtml();
  const titleEl = $("#modal-root .modal-title");
  if (titleEl) titleEl.textContent = `Dresscode-Bonus (−1) · ${activeCount}/${players.length}`;
  listEl.scrollTop = scrollTop;
}

function resolveViewedHoleState(holes) {
  const currentOpenHole = holes.find((h) => !h.evaluated) || null;
  const currentOpenIdx = currentOpenHole ? holes.findIndex((h) => h.id === currentOpenHole.id) : (holes.length - 1);
  const allowedHoles = state.isHost
    ? holes
    : (currentOpenIdx >= 0 ? holes.slice(0, currentOpenIdx + 1) : holes);

  let viewedHole = allowedHoles.find((h) => h.id === state.viewedHoleId) || null;
  if (!viewedHole) {
    viewedHole = currentOpenHole || allowedHoles[allowedHoles.length - 1] || null;
    state.viewedHoleId = viewedHole ? viewedHole.id : null;
  }
  const viewedIdx = viewedHole ? allowedHoles.findIndex((h) => h.id === viewedHole.id) : -1;
  return { currentOpenHole, currentOpenIdx, allowedHoles, viewedHole, viewedIdx };
}

function getPlayerHandCards(player) {
  if (!player) return [];
  if (player.handCards != null) return toArray(player.handCards).filter(Boolean);
  if (player.cards != null) return toArray(player.cards).filter(Boolean);
  return [];
}

function openHandCardModal(cardIndex = 0) {
  const me = getEffectivePlayer();
  const handCards = getPlayerHandCards(me);
  const card = handCards[Number(cardIndex)] || handCards[0];
  if (!card) return openCardsSheetModal();
  const def = typeof card === "object" ? getCardDef(card.cardId) : null;
  const title = def?.title || (typeof card === "string" ? card : (card.title || card.name || "Handkarte"));
  const icon = def?.icon || "🃏";
  const themeCls = `theme-${def?.theme || "tactic"}`;
  const tagText = def ? getCardThemeTag(def) : "Handkarte";
  const cornerSym = getCardCornerSymbol(def);
  const shortText = def?.short || (typeof card === "object" ? (card.short || card.description || "") : "");
  const detailText = def?.detail || "";
  const playCheck = def ? canPlayCardNow(card, me, state.room) : { ok: false, reason: "" };
  const bombHint = def?.id === "zeitbombe"
    ? `<div class="playing-card-zoom-bomb">💣 Zünder bei nächster Auswertung: ${getBombDetonationChance(card.age)} % (Alter ${Number(card.age) || 0})</div>`
    : "";

  openModal({
    title: `Spielkarte (${Number(cardIndex) + 1}/${handCards.length})`,
    sheetClass: "is-playing-card-sheet",
    bodyHtml: `
      <div class="playing-card-zoom-stage">
        <div class="playing-card-poker-zoom ${themeCls}">
          <div class="playing-card-zoom-corner is-top">
            <span class="playing-card-zoom-sym" aria-hidden="true">${escapeHtml(cornerSym)}</span>
            <span class="playing-card-zoom-tag">${escapeHtml(tagText)}</span>
          </div>
          <div class="playing-card-zoom-emblem" aria-hidden="true">
            <span class="playing-card-zoom-icon">${escapeHtml(icon)}</span>
          </div>
          <div class="playing-card-zoom-title">${escapeHtml(title)}</div>
          <div class="playing-card-zoom-divider" aria-hidden="true"></div>
          <div class="playing-card-zoom-short">${escapeHtml(shortText)}</div>
          ${bombHint}
          ${detailText ? `
            <details class="card-detail-toggle playing-card-zoom-details">
              <summary>Genaue Regel ▾</summary>
              <p>${escapeHtml(detailText)}</p>
            </details>
          ` : ""}
          <div class="playing-card-zoom-corner is-bottom" aria-hidden="true">
            <span class="playing-card-zoom-tag">${escapeHtml(tagText)}</span>
            <span class="playing-card-zoom-sym">${escapeHtml(cornerSym)}</span>
          </div>
        </div>
      </div>
      ${playCheck.ok
        ? `<button type="button" class="btn ${def?.theme === "attack" || def?.theme === "curse" || def?.theme === "bomb" ? "btn-danger-solid" : "btn-gold"} btn-block" data-action="play-card-direct" data-card-uid="${escapeHtml(String(card.uid))}">${def?.id === "zeitbombe" ? "💣 Weiterreichen" : `${escapeHtml(icon)} Karte ausspielen`}</button>`
        : playCheck.reason
          ? `<div class="text-xs muted" style="text-align:center;padding:4px 6px;">${escapeHtml(playCheck.reason)}</div>`
          : ""}
    `,
    footerHtml: `
      <button type="button" class="btn btn-gold-outline" data-action="open-card-lexicon-modal">Alle Karten →</button>
      <button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>
    `
  });
}

function openCardsSheetModal() {
  openCardLexiconModal();
}

function getCardCornerSymbol(def) {
  if (!def) return "🃏";
  if (def.id === "zeitbombe" || def.theme === "bomb") return "💣";
  if (def.theme === "bonus") return "★";
  if (def.theme === "defense") return "🛡️";
  if (def.theme === "curse") return "⚡";
  if (def.theme === "attack") return "☠️";
  return "✦";
}

function buildMiniPlayingCardHtml(card, idx, { isNew = false } = {}) {
  const def = typeof card === "object" ? getCardDef(card.cardId) : null;
  const title = def?.title || (typeof card === "string" ? card : (card.title || card.name || "Karte"));
  const icon = def?.icon || "🃏";
  const themeCls = `theme-${def?.theme || "tactic"}`;
  const tagText = def?.id === "zeitbombe"
    ? `${getBombDetonationChance(card.age)}%`
    : getCardThemeTag(def);
  const cornerSym = getCardCornerSymbol(def);
  return `
    <button type="button" class="playing-card-poker ${themeCls}${isNew ? " is-just-drawn" : ""}" data-action="open-hand-card" data-card-index="${idx}" aria-label="${escapeHtml(title)} (${escapeHtml(tagText)})">
      <div class="playing-card-poker-top">
        <span class="playing-card-corner-sym" aria-hidden="true">${escapeHtml(cornerSym)}</span>
        <span class="playing-card-poker-tag">${escapeHtml(tagText)}</span>
      </div>
      <div class="playing-card-poker-center" aria-hidden="true">${escapeHtml(icon)}</div>
      <div class="playing-card-poker-title">${escapeHtml(title)}</div>
    </button>
  `;
}

function getLiveStepperGolfBadge({ actualSips, previewScore, preload = 0, maxSips, drinkCategory, par }) {
  if (previewScore === null || actualSips < 1) return "";
  if (!isShotHole(drinkCategory, par) && actualSips === 1 && preload === 0) {
    return `<span class="stepper-golf-tag is-golf-hio">Hole-in-One</span>`;
  }
  if (actualSips > maxSips) {
    return `<span class="stepper-golf-tag is-golf-max">Über Max</span>`;
  }
  if (actualSips === maxSips) {
    return `<span class="stepper-golf-tag is-golf-max">Deckel</span>`;
  }
  if (previewScore < 0) {
    return `<span class="stepper-golf-tag is-golf-under">${previewScore === -1 ? "Birdie" : "Under Par"}</span>`;
  }
  if (previewScore === 0) {
    return `<span class="stepper-golf-tag is-golf-par">Par</span>`;
  }
  return `<span class="stepper-golf-tag is-golf-over">${previewScore === 1 ? "Bogey" : "Over Par"}</span>`;
}

function buildCardLexiconInnerHtml(settings, filter = "all") {
  const filters = [
    ["all", `Alle (${CARDS.length})`],
    ["p1", "Pool 1"],
    ["p2", "Pool 2"],
    ["p3", "Pool 3"],
    ["bomb", "Zeitbombe"]
  ];
  const visibleCards = CARDS.filter((c) => filter === "all" || c.poolGroup === filter);
  const itemsHtml = visibleCards.map((c) => {
    const enabled = isCardEnabled(settings, c.id);
    const lockedBySetting = (c.requiresCaddySwap && !settings.caddySwapEnabled) || (c.id === "zeitbombe" && !settings.timeBombEnabled);
    const toggleHtml = state.isHost
      ? `<button type="button"
                 class="rule-pool-switch ${enabled ? "is-on" : ""}"
                 role="switch"
                 aria-checked="${enabled ? "true" : "false"}"
                 aria-label="${escapeHtml(c.title)}: ${enabled ? "im Karten-Pool aktiv" : "aus dem Karten-Pool deaktiviert"}"
                 data-action="toggle-card-enabled"
                 data-card-id="${escapeHtml(c.id)}">
           <span class="rule-pool-switch-track" aria-hidden="true"><span class="rule-pool-switch-thumb"></span></span>
         </button>`
      : "";
    return `
      <div class="card-lexicon-item ${!enabled || lockedBySetting ? "is-disabled" : ""}">
        <div class="card-lexicon-main">
          <div class="row" style="flex-wrap:wrap;gap:6px;">
            <strong class="text-sm">${escapeHtml(c.icon)} ${escapeHtml(c.title)}</strong>
            <span class="playing-card-mini-tag">${escapeHtml(getCardThemeTag(c))}</span>
            <span class="text-xs dim">${escapeHtml(CARD_POOL_LABELS[c.poolGroup] || "")}</span>
            ${lockedBySetting ? `<span class="badge">Per Schalter aus</span>` : (!state.isHost && !enabled ? `<span class="badge">Aus</span>` : "")}
          </div>
          <div class="text-xs muted mt-1">${escapeHtml(c.short)}</div>
          <details class="card-detail-toggle mt-1">
            <summary>Genaue Regel ▾</summary>
            <p>${escapeHtml(c.detail)}</p>
          </details>
        </div>
        ${toggleHtml}
      </div>
    `;
  }).join("");

  return `
    <div class="feed-filter-bar mb-2">
      ${filters.map(([key, label]) => `
        <button type="button" class="feed-filter-chip ${filter === key ? "is-active" : ""}" data-action="set-card-lexicon-filter" data-filter="${key}">${escapeHtml(label)}</button>
      `).join("")}
    </div>
    <div class="stack-sm">${itemsHtml}</div>
  `;
}

function getCardLexiconSignature(settings, filter) {
  const disabled = Object.keys(settings?.disabledCardIds || {}).filter((k) => settings.disabledCardIds[k]).sort().join(",");
  return `${filter}|${state.isHost ? 1 : 0}|${settings?.cardsEnabled ? 1 : 0}|${settings?.timeBombEnabled ? 1 : 0}|${settings?.caddySwapEnabled ? 1 : 0}|${disabled}`;
}

function openCardLexiconModal() {
  if (!state.room) return;
  const settings = getSettings();
  const filter = state.cardLexiconFilter || "all";
  const enabledCount = CARDS.filter((c) => isCardEnabled(settings, c.id)).length;
  const sig = getCardLexiconSignature(settings, filter);
  openModal({
    title: `🃏 Karten-Lexikon (${enabledCount}/${CARDS.length})`,
    sheetClass: "is-scroll-modal",
    bodyHtml: `
      <div class="text-xs muted">${state.isHost ? "Alle Power-Up-Karten & Pools — einzelne Karten direkt per Schalter steuerbar." : "Alle Power-Up-Karten & Pools im Überblick."}</div>
      <div id="card-lexicon-modal-content" class="modal-scroll-list" data-lex-sig="${escapeHtml(sig)}">${buildCardLexiconInnerHtml(settings, filter)}</div>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary btn-block" data-action="close-modal">Schließen</button>`
  });
}

function refreshCardLexiconModalIfOpen() {
  const el = $("#card-lexicon-modal-content");
  if (!el || !state.room) return;
  const settings = getSettings();
  const filter = state.cardLexiconFilter || "all";
  const nextSig = getCardLexiconSignature(settings, filter);
  if (el.dataset.lexSig === nextSig) return;
  const prevScroll = el.scrollTop;
  el.dataset.lexSig = nextSig;
  el.innerHTML = buildCardLexiconInnerHtml(settings, filter);
  el.scrollTop = prevScroll;
  const titleEl = $("#modal-root .modal-title");
  if (titleEl) {
    const enabledCount = CARDS.filter((c) => isCardEnabled(settings, c.id)).length;
    titleEl.textContent = `🃏 Karten-Lexikon (${enabledCount}/${CARDS.length})`;
  }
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

function buildHeaderMiniRankingHtml(standings, pid, shortCodes) {
  if (!standings.length) return "";
  const top3 = standings.slice(0, 3);
  const meInTop3 = top3.some((r) => r.id === pid);
  const meRow = !meInTop3 ? (standings.find((r) => r.id === pid) || null) : null;

  const dotsHtml = top3.map((row) => {
    const rankCls = row.rank === 1
      ? "is-rank-1"
      : row.rank === 2
        ? "is-rank-2"
        : row.rank === 3
          ? "is-rank-3"
          : "is-rank-other";
    const meCls = row.id === pid ? "is-me" : "";
    const code = shortCodes[row.id] || getInitials(row.name);
    return `<span class="map-rank-dot ${rankCls} ${meCls}">${escapeHtml(code)}</span>`;
  }).join("");

  const meExtraHtml = meRow
    ? `<span class="map-rank-sep" aria-hidden="true"></span><span class="map-rank-me">#${escapeHtml(String(meRow.rank ?? "–"))}</span>`
    : "";

  const ariaTop = top3.map((r) => `${r.rank ?? "–"}. ${r.name}`).join(", ");
  const ariaMe = meRow ? `, deine Position: Platz ${meRow.rank ?? "–"}` : "";

  return `
    <button type="button" class="map-mini-ranking" data-action="open-live-ranking-modal" aria-label="Live-Rangliste öffnen (Top 3: ${escapeHtml(ariaTop)}${escapeHtml(ariaMe)})">
      <span class="map-rank-dots">${dotsHtml}</span>
      ${meExtraHtml}
      <span class="map-rank-chevron" aria-hidden="true">›</span>
    </button>
  `;
}

function openLiveRankingModal() {
  if (!state.room) return;
  const standings = computeStandings(state.room);
  const holes = getSortedHoles(state.room);
  const pid = effectivePlayerId();
  const shortCodes = buildPlayerShortCodes(state.room.players);

  const rowsHtml = standings.length
    ? standings.map((row) => {
        const rankCls = row.rank === 1
          ? "is-rank-1"
          : row.rank === 2
            ? "is-rank-2"
            : row.rank === 3
              ? "is-rank-3"
              : "";
        const scoreCls = row.totalScore < 0 ? "text-good" : row.totalScore > 0 ? "text-bad" : "";
        let tag = "";
        if (isSwitched()) {
          if (row.id === pid) tag = `<span class="text-xs text-gold">(aktiv)</span>`;
          else if (row.id === state.playerId) tag = `<span class="text-xs dim">(Host)</span>`;
        } else if (row.id === state.playerId) {
          tag = `<span class="text-xs dim">(du)</span>`;
        }
        return `
          <div class="live-rank-modal-row ${row.id === pid ? "is-me" : ""} ${row.paused ? "is-paused" : ""}">
            <span class="live-rank-modal-pos">${row.rank !== null ? `${row.rank}.` : "–"}</span>
            <span class="lb-short-dot ${rankCls}">${escapeHtml(shortCodes[row.id] || getInitials(row.name))}</span>
            <div class="live-rank-modal-main">
              <div class="live-rank-modal-name">${escapeHtml(row.name)} ${tag}${row.crowns ? ` <span class="text-xs">👑${row.crowns > 1 ? `×${row.crowns}` : ""}</span>` : ""}</div>
              <div class="text-xs dim">${row.lockedCount}/${holes.length} Löcher${row.paused ? " · Pausiert" : ""}</div>
            </div>
            <div class="live-rank-modal-score tabular ${scoreCls}">${escapeHtml(formatScore(row.totalScore))}</div>
          </div>
        `;
      }).join("")
    : `<div class="empty-state">Noch keine Spieler im Raum.</div>`;

  openModal({
    title: "Live-Rangliste",
    sheetClass: "is-scroll-modal",
    bodyHtml: `<div class="stack-sm modal-scroll-list">${rowsHtml}</div>`,
    footerHtml: `<button type="button" class="btn btn-gold btn-block" data-action="goto-scorecard-from-modal">Ganze Scorecard öffnen →</button>`
  });
}

function renderActiveGameTab() {
  if (!state.room) return;
  if (state.tab === "hole") renderHoleTab();
  else if (state.tab === "route") renderRouteTab();
}

function buildHoleAvatarsHtml(h, pid, activePlayers, shortCodes, isCurrentOpenHole) {
  if (!activePlayers.length) return `<div class="text-xs dim">Keine aktiven Spieler</div>`;
  return `<div class="avatar-row">${activePlayers
    .map((p) => {
      const score = h.scores?.[p.id];
      const isLocked = Boolean(score?.locked);
      const isSkipped = Boolean(isLocked && (score?.skipped || score?.kulanzSkip || score?.fullSpill || score?.deliberateSpill));
      const checkedIn = Boolean(h.checkIns?.[p.id]);
      const statusCls = isLocked ? "is-locked" : checkedIn ? "is-checked" : "is-transit";
      const statusText = isSkipped ? "Skip" : isLocked ? "Score fertig" : checkedIn ? "Eingecheckt" : "Unterwegs";
      const handicap = isLocked
        ? (isSkipped ? 0 : calcEffectiveScorePreload(score, state.room?.court?.history))
        : (isCurrentOpenHole ? getHolePreload(p) : 0);
      const isCardBlocked = Boolean(isCurrentOpenHole && p.activeThisHole?.cardBlocked);
      const code = shortCodes[p.id] || getInitials(p.name);
      const effectBadge = handicap > 0
        ? `<span class="avatar-mini-flag" aria-hidden="true">⛳</span>`
        : isCardBlocked
          ? `<span class="avatar-mini-flag is-lock" aria-hidden="true">🔒</span>`
          : "";
      const labelParts = [`${p.name}: ${statusText}`];
      if (handicap > 0) labelParts.push(`Handicap +${handicap}`);
      if (isCardBlocked) labelParts.push("Karten-Sperre");
      const fullLabel = labelParts.join(" · ");
      return `<button type="button" class="avatar-circle ${statusCls}${isSkipped ? " is-skipped" : ""}${p.id === pid ? " is-me" : ""}" data-action="open-hole-player-status" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(p.id))}" title="${escapeHtml(fullLabel)}" aria-label="${escapeHtml(fullLabel)}">${escapeHtml(code)}${effectBadge}</button>`;
    })
    .join("")}</div>`;
}

function renderHoleCard(h, ctx) {
  const {
    pid,
    activePlayers,
    settings,
    me,
    myScoreBreakdown,
    routeLocked,
    currentHole,
    allowedHoles,
    viewedIdx,
    isViewingLive,
    shortCodes,
    activeFifo
  } = ctx;
  const isCurrentOpenHole = Boolean(currentHole && currentHole.id === h.id);
  const isPastHole = Boolean(h.evaluated);
  const isFutureHole = !isPastHole && !isCurrentOpenHole;
  const isPastUnlocked = isPastHole && state.isHost && state.unlockedPastHoleId === h.id;
  const myScore = h.scores?.[pid];
  const myScoreItem = myScoreBreakdown.holeItems.find((item) => item.holeId === h.id);
  const isCheckedIn = Boolean(h.checkIns?.[pid]);
  const lockedCount = activePlayers.filter((p) => h.scores?.[p.id]?.locked).length;
  const maxSips = calcMaxCountedSips(h.par, h.deckel);
  const preload = getHolePreload(me);
  const hasPin = Number.isFinite(h.lat) && Number.isFinite(h.lng);

  const draft = getDraftSips(h.id, pid);
  const displaySips = draft !== null ? draft : (myScore?.locked ? myScore.actualSips : 0);
  const hasGegenwind = Boolean(isCurrentOpenHole && toArray(me?.activeThisHole?.curses).includes("gegenwind"));
  const schluckRabatt = Boolean(isCurrentOpenHole && me?.activeThisHole?.schluckRabatt);
  const parSaver = Boolean(isCurrentOpenHole && me?.activeThisHole?.parSaver);
  const previewScore = displaySips > 0
    ? calcHoleDrinkScore({
        actualSips: displaySips,
        preloadApplied: isCurrentOpenHole ? preload : 0,
        par: h.par,
        deckel: h.deckel,
        drinkCategory: h.drinkCategory,
        hasGegenwind,
        schluckRabatt,
        parSaver
      })
    : null;

  // Aktive Flüche & Karten-Effekte für den Spieler am Live-Loch
  const activeEffectPills = [];
  let firstActiveCurseId = null;
  let hasActiveCurse = false;
  if (isCurrentOpenHole && me?.activeThisHole) {
    const act = me.activeThisHole;
    const curseDetails = toArray(act.curseDetails);
    for (const cid of toArray(act.curses)) {
      const cdef = getCardDef(cid);
      if (!cdef) continue;
      const detail = curseDetails.find((d) => d?.cardId === cid);
      if (cid === "schatten_fluch" && detail?.fromId && h.scores?.[detail.fromId]?.locked) {
        continue; // Schatten-Fluch endet sofort, sobald Ausspieler sein Glas geleert/eingetragen hat!
      }
      hasActiveCurse = true;
      if (!firstActiveCurseId) firstActiveCurseId = cid;
      activeEffectPills.push(`<button type="button" class="active-effect-pill" data-action="open-card-lexicon-detail" data-card-id="${escapeHtml(cid)}">${escapeHtml(cdef.icon)} ${escapeHtml(cdef.title)}</button>`);
    }
    if (act.getraenkDiktator) {
      hasActiveCurse = true;
      if (!firstActiveCurseId) firstActiveCurseId = "getraenk_diktator";
      activeEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="getraenk_diktator">👑 Drink-Wahl: ${escapeHtml(act.getraenkDiktator.opt1)} / ${escapeHtml(act.getraenkDiktator.opt2)}</button>`);
    }
    if (act.soloFluch) {
      hasActiveCurse = true;
      if (!firstActiveCurseId) firstActiveCurseId = "solo_fluch";
      activeEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="solo_fluch">🎯 Solo-Regel: ${escapeHtml(act.soloFluch.title)}</button>`);
    }
    if (act.cardBlocked) {
      hasActiveCurse = true;
      if (!firstActiveCurseId) firstActiveCurseId = "karten_sperre";
      activeEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="karten_sperre">🔒 Karten-Sperre</button>`);
    }
    if (act.schluckRabatt) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="schluck_rabatt">🎟️ Schluck-Rabatt (−1)</button>`);
    if (act.parSaver) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="par_saver">⛳ Par-Saver</button>`);
    if (act.allesOderNichts) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="alles_oder_nichts">🔥 Alles oder Nichts</button>`);
    if (act.zeitlupe) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="zeitlupe">⏱️ Zeitlupe</button>`);
    if (act.regelFreeze) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="regel_freeze">❄️ Regel-Freeze</button>`);
    if (act.regelImmunitaet) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="regel_immunitaet">✨ Regel-Immunität</button>`);
    if (act.freieWahl) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="freie_wahl">🍹 Freie Wahl</button>`);
    if (act.fehltrittRetter) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="fehltritt_retter">🧻 Fehltritt-Retter</button>`);
    if (act.mulliganManual) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="mulligan">🛡️ Mulligan aktiv</button>`);
    if (act.windschattenFrom?.targetName) activeEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="windschatten">🏎️ Windschatten: ${escapeHtml(act.windschattenFrom.targetName)}</button>`);
  }
  const activeEffectsHtml = activeEffectPills.length
    ? `<div class="active-effects-strip">${activeEffectPills.join("")}</div>`
    : "";

  const avatarsHtml = buildHoleAvatarsHtml(h, pid, activePlayers, shortCodes, isCurrentOpenHole);

  const dresscodeCount = Object.values(state.room?.players || {}).filter((p) => p && !p.removed && p.dresscodeBonus).length;
  const totalRoomPlayers = Object.values(state.room?.players || {}).filter((p) => p && !p.removed).length;
  const holeOneDresscodePill = state.isHost && settings.dresscodeEnabled && Number(h.order ?? h.number) === 1 && !isPastHole
    ? `<button type="button" class="hole-dresscode-pill" data-action="open-dresscode-modal">
         <span>👕 Dresscode −1 (${dresscodeCount}/${totalRoomPlayers})</span>
         <span class="text-gold">Vergeben →</span>
       </button>`
    : "";

  let actionArea = "";
  const stepBar = renderStepBar({
    checkedIn: isCheckedIn,
    locked: Boolean(myScore?.locked),
    evaluated: Boolean(h.evaluated)
  });

  if (isPastHole) {
    const historyMap = state.room?.court?.history || {};
    const holeNum = h.order ?? h.number ?? "";
    const displayedScore = myScore?.locked ? (myScoreItem?.points ?? myScore.effectiveScore) : null;
    const displayedPreload = myScore?.locked ? (myScoreItem?.preloadApplied ?? myScore.preloadApplied ?? 0) : 0;
    const forfeitedIds = toArray(myScore?.forfeitedHandicapIds);
    const discardedHandicaps = forfeitedIds.filter((id) => historyMap[id] && !historyMap[id].undone).length;

    const myHoleEvents = Object.entries(historyMap)
      .map(([id, ev]) => ({ id, ...(ev || {}) }))
      .filter((ev) => !ev.undone && (ev.accusedId || ev.playerId) === pid && ev.holeId === h.id)
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));

    const hcpParts = [];
    if (displayedPreload > 0) hcpParts.push(`+${displayedPreload} Hcp angerechnet`);
    if (discardedHandicaps > 0) hcpParts.push(`+${discardedHandicaps} Hcp verfallen`);
    const newHcpEvents = myHoleEvents.filter((ev) => (Number(ev.wheelHandicapAdded) || 0) > 0).length;
    if (newHcpEvents > 0) hcpParts.push(`+${newHcpEvents} Hcp hier erhalten (für Folgeloch vorgemerkt)`);

    const isHoleInOne = Boolean(
      myScore?.locked &&
      !myScore.skipped &&
      !myScore.kulanzSkip &&
      !myScore.fullSpill &&
      !myScore.deliberateSpill &&
      !isShotHole(h.drinkCategory, h.par) &&
      Number(myScore.actualSips) === 1 &&
      Number(displayedPreload || 0) === 0
    );

    const compactEventChips = [];
    if (isHoleInOne) compactEventChips.push(`<span class="past-compact-chip is-good">⛳ Hole-in-One</span>`);
    if (myScore?.crown) compactEventChips.push(`<span class="past-compact-chip is-good">👑 Krone</span>`);
    if (Number(holeNum) === 1 && settings.dresscodeEnabled && me?.dresscodeBonus) {
      compactEventChips.push(`<span class="past-compact-chip is-good">👕 Dresscode −1</span>`);
    }
    if (hcpParts.length > 0) {
      compactEventChips.push(`<span class="past-compact-chip is-warn">⛳ ${escapeHtml(hcpParts[0])}</span>`);
    }
    myHoleEvents.slice(0, 2).forEach((ev) => {
      const pts = Number(ev.penaltyPointsAdded ?? ev.points ?? 0) || 0;
      const evLabel = String(ev.label || ev.reason || "Urteil");
      const signedPts = pts !== 0 ? fmtSigned(pts) : "";
      const ptsTxt = signedPts && !evLabel.includes(signedPts) ? ` ${signedPts}` : "";
      compactEventChips.push(`<span class="past-compact-chip is-warn">${escapeHtml(ev.emoji || "⚖️")} ${escapeHtml(evLabel)}${escapeHtml(ptsTxt)}</span>`);
    });
    if (myHoleEvents.length > 2) {
      compactEventChips.push(`<span class="past-compact-chip">+${myHoleEvents.length - 2} weitere</span>`);
    }

    if (myScore?.locked) {
      const resLabel = myScore.skipped
        ? "Skip"
        : myScore.kulanzSkip
          ? "Kulanz-Skip"
          : myScore.fullSpill
            ? "Volles Glas"
            : myScore.deliberateSpill
              ? "Umgeworfen"
              : `${myScore.actualSips} ${Number(myScore.actualSips) === 1 ? "Schluck" : "Schlücke"} · Par ${h.par}`;
      actionArea = `
        ${stepBar}
        <div class="past-compact-box">
          <div class="past-compact-top">
            <span class="text-xs text-good" style="font-weight:800;">✓ ABGESCHLOSSEN${myScore.editedByAdminAt ? " · Admin" : ""}</span>
            <span class="past-compact-score">${escapeHtml(formatScore(displayedScore))}</span>
          </div>
          <div class="past-compact-meta">
            <span>${escapeHtml(resLabel)}${displayedPreload ? ` (+${escapeHtml(String(displayedPreload))} Hcp)` : ""}</span>
            <span class="dim">Andere: Kreise oben</span>
          </div>
          ${compactEventChips.length > 0 ? `<div class="past-compact-events">${compactEventChips.join("")}</div>` : ""}
        </div>
      `;
    } else {
      const canLateCatchup = Boolean(me && !me.paused && !me.removed && !isTournamentFinished() && Number(me.joinedAt || 0) > Number(h.evaluatedAt || 0));
      if (canLateCatchup) {
        const catchupGolfBadge = getLiveStepperGolfBadge({
          actualSips: displaySips,
          previewScore,
          preload: 0,
          maxSips,
          drinkCategory: h.drinkCategory,
          par: h.par
        });
        actionArea = `
          ${stepBar}
          <div class="late-catchup-box">
            <div class="text-xs text-gold" style="font-weight:700;">Spät-Einstieg: Loch ${escapeHtml(String(holeNum))} nachholen</div>
            <div class="stepper">
              <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="-1" ${displaySips <= 0 ? "disabled" : ""} aria-label="Minus">−</button>
              <div class="stepper-display">
                <div class="stepper-sips">${escapeHtml(String(displaySips))}</div>
                <div class="stepper-score">
                  ${previewScore !== null
                    ? `Score: <strong>${escapeHtml(formatScore(previewScore))}</strong>${catchupGolfBadge}`
                    : `Schlücke wählen (Par ${escapeHtml(String(h.par))})`}
                </div>
              </div>
              <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="1" ${displaySips >= maxSips + 2 ? "disabled" : ""} aria-label="Plus">+</button>
            </div>
            <div class="grid-2">
              <button type="button" class="btn btn-danger" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="1" data-late-catchup="1">Skip (+${escapeHtml(String(calcSkipScore(h.deckel)))})</button>
              <button type="button" class="btn btn-gold" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="0" data-late-catchup="1" ${displaySips < 1 ? "disabled" : ""}>Nachholen</button>
            </div>
          </div>
        `;
      } else {
        actionArea = `
          ${stepBar}
          <div class="past-compact-box">
            <div class="past-compact-top">
              <span class="text-xs text-good" style="font-weight:800;">✓ ABGESCHLOSSEN</span>
              <span class="text-xs dim">kein Score</span>
            </div>
            <div class="past-compact-meta">
              <span>Schreibgeschützt</span>
              <span class="dim">Andere: Kreise oben</span>
            </div>
          </div>
        `;
      }
    }

    if (state.isHost && !isTournamentFinished()) {
      if (!isPastUnlocked) {
        actionArea += `
          <div class="row-between hole-past-footer">
            <span class="text-xs dim">🔒 Abgeschlossen</span>
            <div class="row" style="gap:6px;">
              <button type="button" class="btn btn-gold-outline btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(pid))}">Score korrigieren</button>
              <button type="button" class="btn btn-secondary btn-sm" data-action="unlock-past-hole" data-hole-id="${escapeHtml(String(h.id))}">Bearbeiten</button>
            </div>
          </div>
        `;
      } else {
        actionArea += `
          <div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
            <div class="row-between" style="width:100%;">
              <span class="text-xs text-gold" style="font-weight:700;">Bearbeitungsmodus aktiv</span>
              <button type="button" class="btn btn-gold-outline btn-sm" data-action="lock-past-hole">Fertig / Sperren</button>
            </div>
            <div class="text-xs dim" style="width:100%;">Tipp auf einen Kreis oben für Score &amp; Aktionen.</div>
            <button type="button" class="btn btn-gold-outline btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(pid))}">Score korrigieren</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-hole-editor" data-hole-id="${escapeHtml(h.id)}">Loch bearbeiten</button>
            ${!routeLocked ? `<button type="button" class="btn btn-secondary btn-sm" data-action="start-pin-move" data-hole-id="${escapeHtml(String(h.id))}">📍 Pin ${hasPin ? "verschieben" : "setzen"}</button>` : ""}
          </div>
        `;
      }
    }
  } else if (isFutureHole) {
    actionArea = `
      <div class="hole-future-banner">
        <strong>Zukünftiges Loch (noch nicht live)</strong>
        <span class="text-xs muted">Check-in, Schlücke, Skip und Scores sind erst aktiv, wenn dieses Loch live ist.</span>
      </div>
      ${state.isHost ? `
        <div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-hole-editor" data-hole-id="${escapeHtml(h.id)}">Loch bearbeiten</button>
          ${!routeLocked ? `<button type="button" class="btn btn-secondary btn-sm" data-action="start-pin-move" data-hole-id="${escapeHtml(String(h.id))}">📍 Pin ${hasPin ? "verschieben" : "setzen"}</button>` : ""}
          ${!routeLocked ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-hole" data-hole-id="${escapeHtml(String(h.id))}">Löschen</button>` : ""}
        </div>
      ` : ""}
    `;
  } else {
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
              : `${myScore.actualSips} ${Number(myScore.actualSips) === 1 ? "Schluck" : "Schlücke"}`;
      const missingPlayers = activePlayers.filter((p) => !h.scores?.[p.id]?.locked);
      const waitingHintHtml = !h.evaluated && missingPlayers.length > 0
        ? `<div class="waiting-players-bar"><span class="waiting-live-dot" aria-hidden="true"></span><span class="waiting-players-text">Warte noch auf <strong>${missingPlayers.map((p) => escapeHtml(p.name)).join(", ")}</strong></span></div>`
        : "";
      actionArea = `
        ${stepBar}
        <div class="kpi-box" style="border-color:rgba(52,168,116,0.4);">
          <div class="text-xs text-good" style="font-weight:700;">EINGETRAGEN &amp; GESPERRT ${myScore.crown ? "· 👑 LOCH-KRONE" : ""}</div>
          <div class="kpi-value mt-1">${escapeHtml(formatScore(displayedScore))}</div>
          <div class="kpi-label">${escapeHtml(resLabel)}${displayedPreload ? ` (inkl. +${escapeHtml(String(displayedPreload))} Handicap)` : ""}</div>
        </div>
        ${waitingHintHtml}
        ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}" data-player-id="${escapeHtml(String(pid))}">Admin: Score korrigieren</button>` : ""}
      `;
    } else if (isTournamentFinished()) {
      actionArea = `
        <div class="kpi-box">
          <div class="text-xs text-gold" style="font-weight:700;">🏆 TURNIER BEENDET (LESE-MODUS)</div>
          <div class="kpi-label mt-1">An diesem Loch wurde kein Score eingetragen.</div>
        </div>
      `;
    } else if (me?.paused) {
      actionArea = `
        <div class="kpi-box">
          <div class="text-xs text-gold" style="font-weight:700;">⏸️ AKTUELL PAUSIERT</div>
          <div class="kpi-label mt-1">Du setzt momentan aus — ein Admin kann dich jederzeit wieder aktivieren.</div>
        </div>
      `;
    } else {
      const liveGolfBadge = getLiveStepperGolfBadge({
        actualSips: displaySips,
        previewScore,
        preload: isCurrentOpenHole ? preload : 0,
        maxSips,
        drinkCategory: h.drinkCategory,
        par: h.par
      });
      const holeOrderLabel = Number(h.order ?? h.number) || 1;
      const checkInCtaLabel = holeOrderLabel === 1 ? "⛳ Einchecken & Turnier starten" : `⛳ An Loch ${holeOrderLabel} einchecken`;
      actionArea = `
        ${stepBar}
        ${preloadWarn}
        ${!isCheckedIn
          ? `<button type="button" class="btn btn-gold btn-block" data-action="check-in" data-hole-id="${escapeHtml(String(h.id))}">${escapeHtml(checkInCtaLabel)}</button>`
          : ""}
        <div class="stepper">
          <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="-1" ${!isCheckedIn || displaySips <= 0 ? "disabled" : ""} aria-label="Minus">−</button>
          <div class="stepper-display">
            <div class="stepper-sips">${escapeHtml(String(displaySips))}</div>
            <div class="stepper-score">
              ${previewScore !== null
                ? `Score: <strong>${escapeHtml(formatScore(previewScore))}</strong>${liveGolfBadge}`
                : `Schlücke wählen (Par ${escapeHtml(String(h.par))})`}
            </div>
          </div>
          <button type="button" class="stepper-btn" data-action="sip-step" data-hole-id="${escapeHtml(String(h.id))}" data-delta="1" ${!isCheckedIn || displaySips >= maxSips + 2 ? "disabled" : ""} aria-label="Plus">+</button>
        </div>
        <div class="grid-2">
          <button type="button" class="btn btn-danger" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="1" ${!isCheckedIn ? "disabled" : ""}>Skip (+${escapeHtml(String(calcSkipScore(h.deckel)))})</button>
          <button type="button" class="btn btn-gold" data-action="open-confirm-lock" data-hole-id="${escapeHtml(String(h.id))}" data-skipped="0" ${!isCheckedIn || displaySips < 1 ? "disabled" : ""}>Eintragen</button>
        </div>
      `;
    }

    const hostControls = state.isHost && !isTournamentFinished()
      ? `<div class="row-wrap mt-1" style="border-top:1px solid var(--border);padding-top:10px;">
           <button type="button" class="btn btn-gold-outline btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(h.id))}">Score korrigieren</button>
           <button type="button" class="btn btn-secondary btn-sm" data-action="open-hole-editor" data-hole-id="${escapeHtml(h.id)}">Loch bearbeiten</button>
           ${!routeLocked ? `<button type="button" class="btn btn-secondary btn-sm" data-action="start-pin-move" data-hole-id="${escapeHtml(String(h.id))}">📍 Pin ${hasPin ? "verschieben" : "setzen"}</button>` : ""}
           ${!h.evaluated && lockedCount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="force-eval-hole" data-hole-id="${escapeHtml(String(h.id))}">Auswerten (${lockedCount}/${activePlayers.length})</button>` : ""}
           ${!h.evaluated && !routeLocked ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-hole" data-hole-id="${escapeHtml(String(h.id))}">Löschen</button>` : ""}
         </div>`
      : "";

    actionArea += hostControls;
  }

  const showPager = allowedHoles.length > 1;
  const pagerLeft = showPager
    ? `<button type="button" class="icon-btn hole-head-pager-btn" data-action="prev-viewed-hole" ${viewedIdx <= 0 ? "disabled" : ""} aria-label="Vorheriges Loch">‹</button>`
    : "";
  const pagerRight = showPager
    ? `<button type="button" class="icon-btn hole-head-pager-btn" data-action="next-viewed-hole" ${viewedIdx < 0 || viewedIdx >= allowedHoles.length - 1 ? "disabled" : ""} aria-label="Nächstes Loch">›</button>`
    : "";
  const viewStateMeta = !isViewingLive
    ? ` <span class="badge ${h.evaluated ? "badge-green" : "badge-yellow"}">${h.evaluated ? "abgeschlossen" : "nicht live"}</span>${currentHole ? ` <button type="button" class="btn-link-inline hole-meta-live-btn" data-action="goto-live-hole">Live</button>` : ""}`
    : "";
  const checkInMetaBadge = isCheckedIn ? ` <span class="badge badge-green hole-checkin-badge">✓</span>` : "";

  const cursedHeadBadge = hasActiveCurse && firstActiveCurseId
    ? `<button type="button" class="hole-cursed-badge" data-action="open-card-lexicon-detail" data-card-id="${escapeHtml(firstActiveCurseId)}" title="Aktiver Fluch — tippen für Details">⚡ Verflucht</button>`
    : "";

  return `
    <div class="hole-card ${isCurrentOpenHole ? "is-current is-active" : ""} ${myScore?.locked ? "is-done" : ""} ${hasActiveCurse ? "is-cursed" : ""}" id="hole-card-${escapeHtml(String(h.id))}">
      <div class="hole-top">
        <div class="hole-head-main">
          <div class="hole-title-line">
            ${pagerLeft}
            <span class="hole-num">Loch ${escapeHtml(String(h.order ?? h.number ?? ""))}${hasPin ? " 📍" : ""}${h.isExtra ? " · Extra" : ""}${h.evaluated ? " · ✓" : ""} ·</span>
            <span class="hole-name">${escapeHtml(h.name)}</span>
            ${pagerRight}
          </div>
          <div class="hole-meta">${escapeHtml(h.category || getDrinkMeta(h.drinkCategory).label)} · Par ${escapeHtml(String(h.par))} · Deckel +${escapeHtml(String(h.deckel))} · ${lockedCount}/${activePlayers.length} fertig${checkInMetaBadge}${viewStateMeta}${h.drink ? ` · ${escapeHtml(h.drink)}` : ""}${h.drinkAlt ? ` · Alkoholfrei: ${escapeHtml(h.drinkAlt)}` : ""}</div>
        </div>
        <div class="row">
          ${cursedHeadBadge}
          <button type="button" class="icon-btn hole-drink-info" data-action="drink-info" data-cat="${escapeHtml(h.drinkCategory)}" data-hole-id="${escapeHtml(String(h.id))}" title="Punktetabelle &amp; Grundregeln" aria-label="Punktetabelle und Grundregeln">ⓘ</button>
          ${myScore?.locked ? `<span class="badge badge-green tabular">${escapeHtml(formatScore(myScoreItem?.points ?? myScore.effectiveScore))}</span>` : ""}
        </div>
      </div>
      <div class="stack mt-1">${holeOneDresscodePill}${activeEffectsHtml}${avatarsHtml}${actionArea}</div>
    </div>
  `;
}

function renderHoleTab() {
  const root = $("#view-hole");
  if (!root || !state.room) return;
  const holes = getSortedHoles(state.room);
  const settings = getSettings();
  const me = getEffectivePlayer();
  const pid = effectivePlayerId();
  const myScoreBreakdown = computePlayerScoreBreakdown(state.room, pid);
  const activePlayers = getActivePlayerEntries();
  const activeFifo = getActiveFifoList();
  const routeLocked = Boolean(state.room.meta.routeLocked);
  const standings = computeStandings(state.room);
  const shortCodes = buildPlayerShortCodes(state.room.players);
  const { currentOpenHole, allowedHoles, viewedHole, viewedIdx } = resolveViewedHoleState(holes);
  const currentHole = currentOpenHole;
  const isViewingLive = Boolean(viewedHole && currentHole && viewedHole.id === currentHole.id);
  const isCheckedInViewed = Boolean(viewedHole && viewedHole.checkIns?.[pid]);

  // 0) Admin-Live-Feed (1 dezente nicht-sticky Zeile oben, nur für Admins)
  let adminFeedLine = "";
  if (state.isHost) {
    const relevantFeed = getSortedFeedEntries("game");
    const latestOne = relevantFeed.length > 0 ? relevantFeed[relevantFeed.length - 1] : null;
    adminFeedLine = `
      <button type="button" class="card mini-feed-card" data-action="open-live-feed" aria-label="Vollständigen Live-Feed öffnen">
        <div class="mini-feed-item">
          ${latestOne
            ? `<span class="mini-feed-text">${latestOne.viaHost ? `<span class="host-tag">Host</span>` : ""}${escapeHtml(latestOne.text)}</span>
               <span class="feed-time">${formatTime(latestOne.ts)}</span>`
            : `<span class="mini-feed-text dim">Noch keine Spiel-Aktionen.</span>`}
          <span class="mini-feed-more">Verlauf ›</span>
        </div>
      </button>
    `;
  }

  // Top-Inline-Zeile: Fortschritt links + Live-Rangliste & kleiner Versammlung-Button rechts (0 px Extra-Höhe!)
  const progressText = holes.length === 0
    ? "Startbereit"
    : currentHole
      ? `Loch ${currentHole.order ?? currentHole.number ?? "?"}/${holes.length}`
      : `${holes.length}/${holes.length} fertig`;
  const topStatusBarHtml = `
    <div class="hole-head-inline-row">
      <span class="hole-top-progress">${escapeHtml(progressText)}</span>
      <div class="hole-head-inline-right">
        ${buildHeaderMiniRankingHtml(standings, pid, shortCodes)}
      </div>
    </div>
  `;

  // 1) OBEN (fix): Aktive Zusatzregeln (2-spaltig, Blau) + Tisch-Events (z. B. Prost-Steuer) kompakt inline
  const draft = state.room?.ruleDraft || null;
  const ruleDraftBanner = draft && settings.fifoMaxRules > 0
    ? `<button type="button" class="rule-draft-banner" data-action="open-rule-draft">
         <div>
           <div class="text-xs text-gold" style="font-weight:700;">📜 REGELWAHL OFFEN (Loch ${(Number(draft.sourceHoleOrder) || 0) + 1})</div>
           <div class="text-xs muted">${escapeHtml(draft.chooserName || "Lochsieger")} wählt eine Zusatzregel…</div>
         </div>
         <span class="btn btn-gold btn-sm">Öffnen</span>
       </button>`
    : "";

  const queued = state.room?.queuedRule || null;
  const queuedRuleBanner = queued && settings.fifoMaxRules > 0
    ? `<div class="queued-rule-box">
         <div class="row-between">
           <span>⏳ <strong>Wartet auf Loch ${escapeHtml(String((Number(queued.activateAfterHoleOrder) || 0) + 1))}:</strong> ${escapeHtml(getFifoRuleDisplayTitle(queued))}</span>
           ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="activate-queued-now">Jetzt aktivieren</button>` : ""}
         </div>
       </div>`
    : "";

  const tableEvents = viewedHole ? toArray(viewedHole.activeTableEvents) : [];
  const tableEventChipsHtml = tableEvents.map((ev) => {
    const canDismissEv = Boolean(viewedHole?.id && ev?.id && (ev.actorId === pid || ev.actorId === state.playerId || state.isHost));
    const shortLabel = ev.cardId === "prost_steuer"
      ? `🥂 Prost-Steuer · ${ev.actorName || "Tisch"}`
      : (ev.text || "Tisch-Event");
    const cardIdAttr = ev.cardId ? ` data-action="open-card-lexicon-detail" data-card-id="${escapeHtml(String(ev.cardId))}"` : "";
    return `
      <div class="hole-table-event-chip" title="${escapeHtml(ev.text || shortLabel)}">
        ${ev.cardId
          ? `<button type="button" class="hole-table-event-trigger"${cardIdAttr}>${escapeHtml(shortLabel)} <span aria-hidden="true">ⓘ</span></button>`
          : `<span class="hole-table-event-text">${escapeHtml(shortLabel)}</span>`}
        ${canDismissEv ? `<button type="button" class="hole-table-event-done" data-action="dismiss-table-event" data-hole-id="${escapeHtml(String(viewedHole.id))}" data-event-id="${escapeHtml(String(ev.id))}">✓ Erledigt</button>` : ""}
      </div>
    `;
  }).join("");

  const topRulesHtml = (activeFifo.length > 0 || tableEvents.length > 0)
    ? `<div class="hole-rules-panel is-blue" aria-label="Aktive Zusatzregeln">
         <div class="hole-rules-grid">
           ${activeFifo.map((item) => `
             <button type="button" class="hole-rule-chip" data-action="open-active-rule-info" data-uid="${escapeHtml(String(item.uid))}">
               <span class="hole-rule-chip-main">
                 <span class="mini-rule-dot" aria-hidden="true"></span>
                 <span class="hole-rule-chip-title">${escapeHtml(getFifoRuleDisplayTitle(item))}</span>
               </span>
               <span class="hole-rule-chip-arrow" aria-hidden="true">›</span>
             </button>
           `).join("")}
           ${tableEventChipsHtml}
         </div>
       </div>`
    : "";

  // 2) MITTE (dynamisch): Vor Check-in (kompakte Routen-Vorschau + Hier einchecken) vs. Nach Check-in (Loch-Karte)
  let middleHtml = "";
  let needsHoleLeaflet = false;

  if (holes.length === 0) {
    middleHtml = `
      <div class="card card-glass empty-state">
        <strong>Noch keine Löcher angelegt</strong>
        <p class="mt-1">${state.isHost ? "Lege eigene Löcher an, setze Pins auf der Karte oder starte mit 4 Test-Löchern." : "Warte kurz, bis der Host die Route anlegt."}</p>
        ${state.isHost ? `
          <div class="row-wrap mt-2" style="justify-content:center;">
            <button type="button" class="btn btn-primary btn-sm" data-action="open-add-hole">+ Loch anlegen</button>
            <button type="button" class="btn btn-gold btn-sm" data-action="add-test-holes">4 Test-Löcher anlegen</button>
          </div>
        ` : ""}
      </div>
    `;
  } else if (viewedHole && isViewingLive && !isTournamentFinished() && !me?.paused && !isCheckedInViewed && !viewedHole.scores?.[pid]?.locked) {
    const showPager = allowedHoles.length > 1;
    const pagerLeft = showPager
      ? `<button type="button" class="icon-btn hole-head-pager-btn" data-action="prev-viewed-hole" ${viewedIdx <= 0 ? "disabled" : ""} aria-label="Vorheriges Loch">‹</button>`
      : "";
    const pagerRight = showPager
      ? `<button type="button" class="icon-btn hole-head-pager-btn" data-action="next-viewed-hole" ${viewedIdx < 0 || viewedIdx >= allowedHoles.length - 1 ? "disabled" : ""} aria-label="Nächstes Loch">›</button>`
      : "";
    const hasPin = Number.isFinite(viewedHole.lat) && Number.isFinite(viewedHole.lng);
    const viewedOrder = Number(viewedHole.order ?? viewedHole.number) || 1;
    const isHoleOneStart = viewedOrder === 1;
    const avatarsHtml = buildHoleAvatarsHtml(viewedHole, pid, activePlayers, shortCodes, true);
    const dresscodeCount = Object.values(state.room?.players || {}).filter((p) => p && !p.removed && p.dresscodeBonus).length;
    const totalRoomPlayers = Object.values(state.room?.players || {}).filter((p) => p && !p.removed).length;
    const holeOneDresscodePill = state.isHost && settings.dresscodeEnabled && viewedOrder === 1
      ? `<button type="button" class="hole-dresscode-pill" data-action="open-dresscode-modal">
           <span>👕 Dresscode −1 (${dresscodeCount}/${totalRoomPlayers})</span>
           <span class="text-gold">Vergeben →</span>
         </button>`
      : "";
    const startWelcomeHtml = isHoleOneStart
      ? `<div class="hole-start-welcome">
           <strong>⛳ Bereit für den Abschlag? Checke ein, um zu starten!</strong>
           <span>${settings.cardsEnabled && !me?.starterCardGiven
             ? "Mit deinem ersten Check-in an Loch 1 startet die Runde und du ziehst direkt deine geheime Startkarte."
             : "Sobald du eingecheckt bist, kannst du deine Schlücke an Loch 1 zählen."}</span>
         </div>`
      : "";

    const previewMapHtml = state.mapMode === "course"
      ? buildCourseSvg(holes, viewedHole.id, pid, state.room, { currentOpenHoleId: currentOpenHole?.id || null, canSelectFuture: state.isHost })
      : (isLeafletAvailable()
          ? `<div id="leaflet-slot-hole"></div>`
          : `<div class="empty-state">Karte nicht verfügbar — bitte „Golfplatz“ nutzen.</div>`);
    if (state.mapMode === "street" && isLeafletAvailable()) needsHoleLeaflet = true;

    const preBucket = { ...(me?.activeThisHole || {}), ...(me?.pendingNextHole || {}) };
    const preEffectPills = [];
    const upcomingHcp = (Number(me?.activeThisHole?.cardHandicap) || 0) + (Number(me?.activeThisHole?.wheelHandicap) || 0) +
      (Number(me?.pendingNextHole?.cardHandicap) || 0) + (Number(me?.pendingNextHole?.wheelHandicap) || 0);
    if (preBucket.getraenkDiktator) {
      preEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="getraenk_diktator">👑 Drink-Wahl: ${escapeHtml(preBucket.getraenkDiktator.opt1)} / ${escapeHtml(preBucket.getraenkDiktator.opt2)}</button>`);
    }
    if (upcomingHcp > 0) {
      preEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="start_handicap">⛳ Vorbelastung +${escapeHtml(String(upcomingHcp))}</button>`);
    }
    if (preBucket.soloFluch) {
      preEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="solo_fluch">🎯 Solo-Regel: ${escapeHtml(preBucket.soloFluch.title)}</button>`);
    }
    if (preBucket.cardBlocked) {
      preEffectPills.push(`<button type="button" class="active-effect-pill is-warn" data-action="open-card-lexicon-detail" data-card-id="karten_sperre">🔒 Karten-Sperre</button>`);
    }
    if (preBucket.windschattenFrom?.targetName) {
      preEffectPills.push(`<button type="button" class="active-effect-pill is-buff" data-action="open-card-lexicon-detail" data-card-id="windschatten">🏎️ Windschatten: ${escapeHtml(preBucket.windschattenFrom.targetName)}</button>`);
    }
    const preEffectsHtml = preEffectPills.length
      ? `<div class="active-effects-strip">${preEffectPills.join("")}</div>`
      : "";

    middleHtml = `
      <div class="card hole-precheckin-card" id="hole-card-${escapeHtml(String(viewedHole.id))}">
        <div class="hole-precheckin-head">
          <div class="hole-head-main">
            <div class="hole-title-line">
              ${pagerLeft}
              <span class="hole-num">Loch ${escapeHtml(String(viewedHole.order ?? viewedHole.number ?? ""))}${hasPin ? " 📍" : ""}${viewedHole.isExtra ? " · Extra" : ""} ·</span>
              <span class="hole-name">${escapeHtml(viewedHole.name)}</span>
              ${pagerRight}
            </div>
            <div class="hole-meta">${escapeHtml(viewedHole.category || getDrinkMeta(viewedHole.drinkCategory).label)} · Par ${escapeHtml(String(viewedHole.par))} · Deckel +${escapeHtml(String(viewedHole.deckel))}${viewedHole.drink ? ` · ${escapeHtml(viewedHole.drink)}` : ""}${viewedHole.drinkAlt ? ` · Alkoholfrei: ${escapeHtml(viewedHole.drinkAlt)}` : ""}</div>
          </div>
          <button type="button" class="icon-btn hole-drink-info" data-action="drink-info" data-cat="${escapeHtml(viewedHole.drinkCategory)}" data-hole-id="${escapeHtml(String(viewedHole.id))}" title="Punktetabelle &amp; Grundregeln" aria-label="Punktetabelle und Grundregeln">ⓘ</button>
        </div>

        ${startWelcomeHtml}
        ${preEffectsHtml}

        <div class="map-header-row">
          <span class="section-label">${isHoleOneStart ? "Start-Route · Loch 1" : `Route zu Loch ${viewedOrder}`}</span>
          <div class="segmented cols-2 map-mode-toggle">
            <button type="button" class="seg-btn ${state.mapMode === "course" ? "active" : ""}" data-action="set-map-mode" data-mode="course">Golfplatz</button>
            <button type="button" class="seg-btn ${state.mapMode === "street" ? "active" : ""}" data-action="set-map-mode" data-mode="street">Karte</button>
          </div>
        </div>

        ${previewMapHtml}
        ${holeOneDresscodePill}
        ${avatarsHtml}

        <button type="button" class="btn btn-gold btn-block hole-precheckin-cta" data-action="check-in" data-hole-id="${escapeHtml(String(viewedHole.id))}">${isHoleOneStart ? "⛳ Einchecken & Turnier starten" : `⛳ An Loch ${viewedOrder} einchecken`}</button>
      </div>
    `;
  } else {
    const topLeader = standings[0] || null;
    const finishedNow = isTournamentFinished();
    const allDoneCard = (holes.length > 0 && !currentHole) || finishedNow
      ? `<div class="card card-gold empty-state">
           <strong>${finishedNow ? "🏆 Turnier beendet!" : "Alle Löcher abgeschlossen!"}</strong>
           ${topLeader ? `<p class="text-sm muted mt-1">${finishedNow ? "Platz 1:" : "Aktueller Platz 1:"} <strong class="text-gold">${escapeHtml(topLeader.name)}</strong> (${escapeHtml(formatScore(topLeader.totalScore))})</p>` : ""}
           <div class="row-wrap mt-2" style="justify-content:center;">
             ${finishedNow
               ? `<button type="button" class="btn btn-gold btn-sm" data-action="open-finale">🏆 Siegerehrung öffnen</button>`
               : state.isHost
                 ? `<button type="button" class="btn btn-gold btn-sm" data-action="finish-tournament">🏆 Turnier beenden &amp; Siegerehrung</button>`
                 : ""}
             <button type="button" class="btn btn-secondary btn-sm" data-action="goto-scorecard">Zum Score</button>
           </div>
         </div>`
      : "";
    const cardHtml = viewedHole
      ? renderHoleCard(viewedHole, {
          pid,
          activePlayers,
          settings,
          me,
          myScoreBreakdown,
          routeLocked,
          currentHole,
          allowedHoles,
          viewedIdx,
          isViewingLive,
          shortCodes,
          activeFifo
        })
      : "";
    middleHtml = `${allDoneCard}${cardHtml}`;
  }

  // 2b) Karten-Hinweise (Bunker-Strafe; 3-Karten-Limit öffnet sofort blockierendes Overlay!)
  const handCards = getPlayerHandCards(me);
  const pendingBunkerBanner = settings.cardsEnabled && !isTournamentFinished() && me?.pendingBunkerCard
    ? `<button type="button" class="overflow-banner is-danger" data-action="open-pending-bunker">
         <div>
           <div class="text-xs" style="font-weight:800;">🏖️ BUNKER-STRAFE (+2) GEZOGEN!</div>
           <div class="text-xs muted">Tippe hier, um dein Ziel (vor/gleichauf) auszuwählen.</div>
         </div>
         <span class="btn btn-danger-solid btn-sm">Wählen</span>
       </button>`
    : "";

  // 3) UNTEN (fix, echte Hochformat-Spielkarten im UNO-/Poker-Look + 3D-Deal-Animation + Lexikon-Pop-up)
  let bottomHandHtml = "";
  if (settings.cardsEnabled) {
    const newlyDrawnUids = new Set();
    if (!state.handCardsSeeded) {
      handCards.forEach((c) => { if (c?.uid) state.seenHandCardUids.add(String(c.uid)); });
      state.handCardsSeeded = true;
    } else {
      handCards.forEach((c) => {
        if (c?.uid && !state.seenHandCardUids.has(String(c.uid))) {
          newlyDrawnUids.add(String(c.uid));
          state.seenHandCardUids.add(String(c.uid));
        }
      });
    }
    const fanCls = handCards.length === 2 ? "has-2" : handCards.length >= 3 ? "has-3" : "has-1";
    bottomHandHtml = `
      <div class="hole-hand-bar" aria-label="Deine Handkarten">
        <div class="hole-hand-head">
          <span class="hole-hand-head-title">Deine Karten (${handCards.length}/${MAX_HAND_CARDS})</span>
          <button type="button" class="hole-hand-lexikon-btn" data-action="open-card-lexicon-modal">Lexikon ⓘ</button>
        </div>
        <div class="playing-card-fan ${fanCls}">
          ${handCards.length > 0
            ? handCards.map((c, idx) => buildMiniPlayingCardHtml(c, idx, { isNew: Boolean(c?.uid && newlyDrawnUids.has(String(c.uid))) })).join("")
            : `<button type="button" class="playing-card-empty-slot" data-action="open-card-lexicon-modal" aria-label="0 Handkarten – Karten-Lexikon öffnen">
                 <span aria-hidden="true">🃏</span>
                 <span>0 Karten</span>
               </button>`}
        </div>
      </div>
    `;
  }

  root.innerHTML = `
    ${adminFeedLine}
    ${topStatusBarHtml}
    ${pendingBunkerBanner}
    ${ruleDraftBanner}
    ${queuedRuleBanner}
    ${topRulesHtml}
    ${middleHtml}
    ${bottomHandHtml}
  `;

  if (needsHoleLeaflet) {
    const slot = $("#leaflet-slot-hole", root);
    if (slot) {
      ensureLeafletMap(slot, {
        holes,
        expandedHoleId: viewedHole?.id || null,
        currentOpenHoleId: currentOpenHole?.id || null,
        canSelectFuture: state.isHost,
        myPid: pid,
        room: state.room,
        onHoleClick: (hid) => {
          const idx = holes.findIndex((x) => x.id === hid);
          const liveIdx = currentOpenHole ? holes.findIndex((x) => x.id === currentOpenHole.id) : (holes.length - 1);
          if (!state.isHost && liveIdx !== -1 && idx > liveIdx) return;
          state.unlockedPastHoleId = null;
          state.viewedHoleId = hid;
          renderHoleTab();
        },
        onMapClick: null
      });
    }
  }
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
  const pid = effectivePlayerId();
  const routeLocked = Boolean(state.room.meta.routeLocked);
  const standings = computeStandings(state.room);
  const shortCodes = buildPlayerShortCodes(state.room.players);

  // Dezente 1-Zeilen-Aktion oben (nicht sticky)
  const relevantFeed = getSortedFeedEntries("game");
  const latestOne = relevantFeed.length > 0 ? relevantFeed[relevantFeed.length - 1] : null;
  const subtleFeedLine = `
    <button type="button" class="card mini-feed-card" data-action="open-live-feed" aria-label="Vollständigen Live-Feed öffnen">
      <div class="mini-feed-item">
        ${latestOne
          ? `<span class="mini-feed-text">${latestOne.viaHost ? `<span class="host-tag">Host</span>` : ""}${escapeHtml(latestOne.text)}</span>
             <span class="feed-time">${formatTime(latestOne.ts)}</span>`
          : `<span class="mini-feed-text dim">Noch keine Spiel-Aktionen.</span>`}
        <span class="mini-feed-more">Verlauf ›</span>
      </div>
    </button>
  `;

  // Hybrid-Karten-Card (Golfplatz-SVG / Leaflet-Straßenkarte)
  const pinHintBar = state.pinMode
    ? `<div class="pin-hint-bar">
         <span>${state.pinMode.mode === "new" ? "Tippe auf die Karte für ein neues Loch." : `Tippe auf die Karte für Loch ${escapeHtml(String(state.room.holes?.[state.pinMode.holeId]?.order ?? state.room.holes?.[state.pinMode.holeId]?.number ?? "?"))}.`}</span>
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
         <input id="map-search-input" class="input" type="text" placeholder="z. B. Meraner Straße Schluderns" value="${escapeHtml(state.mapSearchQuery)}" />
         <button type="submit" class="btn btn-secondary btn-sm">Suchen</button>
       </form>
       ${searchResultsHtml}`
    : "";

  const statusStrip = holes.length > 0 ? buildPlayerMapStatusStrip(state.room, holes, pid) : "";
  const { currentOpenHole, viewedHole } = resolveViewedHoleState(holes);

  const mapContent = state.mapMode === "course"
    ? `${buildCourseSvg(holes, viewedHole?.id || null, pid, state.room, { currentOpenHoleId: currentOpenHole?.id || null, canSelectFuture: state.isHost })}${statusStrip}`
    : (isLeafletAvailable()
        ? `<div id="leaflet-slot"></div>${pinHintBar}${streetControls}${statusStrip}`
        : `<div class="empty-state">Straßenkarte (Leaflet) konnte nicht geladen werden — Internet prüfen oder „Golfplatz“-Ansicht nutzen.</div>`);

  const hybridMapCard = `
    <div class="card map-shell">
      <div class="map-header-row">
        <span class="section-label map-header-title">Route (${holes.length} Löcher)</span>
        <div class="map-header-controls">
          <div class="segmented cols-2 map-mode-toggle">
            <button type="button" class="seg-btn ${state.mapMode === "course" ? "active" : ""}" data-action="set-map-mode" data-mode="course">Golfplatz</button>
            <button type="button" class="seg-btn ${state.mapMode === "street" ? "active" : ""}" data-action="set-map-mode" data-mode="street">Karte</button>
          </div>
          ${buildHeaderMiniRankingHtml(standings, pid, shortCodes)}
        </div>
      </div>
      ${mapContent}
    </div>
  `;

  // Admin-Schnellleiste mit klickbarem Route-Sperren-Toggle (Versammlung ist jetzt permanent im Header!)
  const mapActionBar = state.isHost
    ? `
      <div class="row-wrap">
        <button type="button" class="btn btn-primary btn-sm" data-action="open-add-hole">+ Loch anlegen</button>
        ${holes.length === 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="add-test-holes">4 Test-Löcher anlegen</button>` : `<button type="button" class="btn btn-secondary btn-sm" data-action="open-add-extra">+ Extra-Loch</button>`}
        <button type="button" class="btn btn-sm route-lock-btn ${routeLocked ? "btn-secondary" : "btn-gold-outline"}" data-action="toggle-route-lock-btn">${routeLocked ? "🔒 Route gesperrt" : "🔓 Route offen"}</button>
      </div>
    `
    : "";

  const holeEmpty = holes.length === 0
    ? `<div class="card card-glass empty-state">
         <strong>Noch keine Löcher angelegt</strong>
         ${state.isHost ? "Lege eigene Löcher an, setze Pins auf der Straßenkarte oder starte mit 4 Test-Löchern." : "Warte kurz, bis der Host die Route anlegt."}
       </div>`
    : "";

  root.innerHTML = `
    ${subtleFeedLine}
    ${(holes.length > 0 || state.isHost) ? hybridMapCard : ""}
    ${mapActionBar}
    ${holeEmpty}
  `;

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

  // Leaflet flackerfrei im Slot verankern
  if ((holes.length > 0 || state.isHost) && state.mapMode === "street") {
    const slot = $("#leaflet-slot", root);
    if (slot) {
      ensureLeafletMap(slot, {
        holes,
        expandedHoleId: viewedHole?.id || null,
        currentOpenHoleId: currentOpenHole?.id || null,
        canSelectFuture: state.isHost,
        myPid: pid,
        room: state.room,
        onHoleClick: (hid) => {
          const idx = holes.findIndex((x) => x.id === hid);
          const liveIdx = currentOpenHole ? holes.findIndex((x) => x.id === currentOpenHole.id) : (holes.length - 1);
          if (!state.isHost && liveIdx !== -1 && idx > liveIdx) return;
          state.unlockedPastHoleId = null;
          state.viewedHoleId = hid;
          state.tab = "hole";
          try { localStorage.setItem(LS_TAB, state.tab); } catch {}
          renderAll();
          window.scrollTo({ top: 0, behavior: "instant" });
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
        state.mapSearchResults = await searchMapPlaces(q, { holes: getSortedHoles(state.room) });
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
  const rows = computeStandings(state.room);

  if (!rows.length) return `<div class="empty-state">Noch keine Spieler im Raum.</div>`;

  return `
    <div class="scorecard-wrap">
      <table class="scorecard-table">
        <thead>
          <tr>
            <th class="col-player">Spieler</th>
            ${holes.map((hole) => `
              <th class="col-hole" title="${escapeHtml(String(hole.drink || hole.name || ""))}">
                L${escapeHtml(String(hole.order ?? hole.number ?? ""))}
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

function renderScorecardHoleView(holes, standings, pid, shortCodes) {
  if (!holes.length) return `<div class="empty-state">Noch keine Löcher angelegt.</div>`;
  const currentOpenHole = holes.find((h) => !h.evaluated) || holes[holes.length - 1];
  let idx = holes.findIndex((h) => h.id === state.scoreViewedHoleId);
  if (idx === -1) {
    idx = currentOpenHole ? holes.findIndex((h) => h.id === currentOpenHole.id) : 0;
    state.scoreViewedHoleId = holes[idx]?.id || null;
  }
  const hole = holes[idx];
  if (!hole) return `<div class="empty-state">Kein Loch ausgewählt.</div>`;
  const history = state.room?.court?.history || {};

  const rowsHtml = standings.map((row) => {
    const score = hole.scores?.[row.id];
    const isLocked = Boolean(score?.locked);
    const checkedIn = Boolean(hole.checkIns?.[row.id]);
    const item = row.holeItems?.find((it) => it.holeId === hole.id);
    let detailText = checkedIn ? "Eingecheckt" : "Offen";
    let ptsText = "–";
    let ptsCls = "dim";
    if (isLocked) {
      const pts = item?.points ?? score.effectiveScore;
      ptsText = formatScore(pts);
      ptsCls = pts < 0 ? "text-good" : pts > 0 ? "text-bad" : "";
      if (score.skipped) detailText = "Skip";
      else if (score.kulanzSkip) detailText = "Kulanz-Skip";
      else if (score.fullSpill) detailText = "Volles Glas verschüttet";
      else if (score.deliberateSpill) detailText = "Absichtlich umgeworfen";
      else {
        const hcp = calcEffectiveScorePreload(score, history);
        detailText = `${score.actualSips} ${Number(score.actualSips) === 1 ? "Schluck" : "Schlücke"}${hcp > 0 ? ` · +${hcp} ⛳` : ""}`;
      }
      if (score.crown) detailText += " · 👑";
    }
    return `
      <div class="score-hole-row ${row.id === pid ? "is-me" : ""}">
        <div class="score-hole-row-left" data-action="open-score-breakdown" data-player-id="${escapeHtml(String(row.id))}" role="button" tabindex="0">
          <span class="lb-short-dot">${escapeHtml(shortCodes[row.id] || getInitials(row.name))}</span>
          <div style="min-width:0;">
            <div class="text-sm" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(row.name)}</div>
            <div class="text-xs dim">${escapeHtml(detailText)}</div>
          </div>
        </div>
        <div class="score-hole-row-right">
          <strong class="tabular ${ptsCls}" style="font-size:15px;">${escapeHtml(ptsText)}</strong>
          ${state.isHost ? `<button type="button" class="btn btn-secondary btn-sm" data-action="admin-edit-score" data-hole-id="${escapeHtml(String(hole.id))}" data-player-id="${escapeHtml(String(row.id))}">Ändern</button>` : ""}
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="score-hole-pager">
      <button type="button" class="icon-btn" data-action="score-hole-prev" ${idx <= 0 ? "disabled" : ""} aria-label="Vorheriges Loch">‹</button>
      <div class="score-hole-pager-info">
        <div class="text-sm" style="font-weight:700;">Loch ${escapeHtml(String(hole.order ?? hole.number ?? ""))}: ${escapeHtml(hole.name)}</div>
        <div class="text-xs dim">${escapeHtml(hole.category || getDrinkMeta(hole.drinkCategory).label)} · Par ${escapeHtml(String(hole.par))} · Deckel +${escapeHtml(String(hole.deckel))}${hole.evaluated ? " · ✓" : ""}</div>
      </div>
      <button type="button" class="icon-btn" data-action="score-hole-next" ${idx >= holes.length - 1 ? "disabled" : ""} aria-label="Nächstes Loch">›</button>
    </div>
    <div class="stack-sm">${rowsHtml || `<div class="empty-state">Noch keine Spieler im Raum.</div>`}</div>
  `;
}

function renderScorecardTab() {
  const root = $("#view-scorecard");
  const previousScorecardWrap = $(".scorecard-wrap", root);
  const scorecardScrollLeft = previousScorecardWrap?.scrollLeft || 0;
  const standings = computeStandings(state.room);
  const holes = getSortedHoles(state.room);
  const pid = effectivePlayerId();
  const shortCodes = buildPlayerShortCodes(state.room.players);
  const meRow = standings.find((row) => row.id === pid);
  const viewMode = ["ranking", "hole", "table"].includes(state.scoreTabView) ? state.scoreTabView : "ranking";

  const kpis = meRow
    ? `<div class="kpi-grid">
         <div class="kpi-box"><div class="kpi-value text-gold">${meRow.rank ?? "–"}</div><div class="kpi-label">Dein Platz</div></div>
         <div class="kpi-box"><div class="kpi-value ${meRow.totalScore < 0 ? "text-good" : meRow.totalScore > 0 ? "text-bad" : ""}">${formatScore(meRow.totalScore)}</div><div class="kpi-label">Gesamt</div></div>
         <div class="kpi-box"><div class="kpi-value">${escapeHtml(String(meRow.crowns || 0))}</div><div class="kpi-label">Kronen</div></div>
       </div>`
    : "";

  const viewSwitchHtml = `
    <div class="segmented cols-3" role="tablist" aria-label="Score-Ansicht">
      <button type="button" class="seg-btn ${viewMode === "ranking" ? "active" : ""}" role="tab" aria-selected="${viewMode === "ranking" ? "true" : "false"}" data-action="set-score-view" data-view="ranking">Rangliste</button>
      <button type="button" class="seg-btn ${viewMode === "hole" ? "active" : ""}" role="tab" aria-selected="${viewMode === "hole" ? "true" : "false"}" data-action="set-score-view" data-view="hole">Loch</button>
      <button type="button" class="seg-btn ${viewMode === "table" ? "active" : ""}" role="tab" aria-selected="${viewMode === "table" ? "true" : "false"}" data-action="set-score-view" data-view="table">Tabelle</button>
    </div>
  `;

  let bodyCardHtml = "";
  if (viewMode === "ranking") {
    const leaderboard = standings.map((row) => {
      let tag = "";
      if (isSwitched()) {
        if (row.id === pid) tag = `<span class="text-xs text-gold">(aktiv)</span>`;
        else if (row.id === state.playerId) tag = `<span class="text-xs dim">(Host)</span>`;
      } else if (row.id === state.playerId) {
        tag = `<span class="text-xs dim">(du)</span>`;
      }
      const rankCls = row.rank === 1 ? "is-rank-1" : row.rank === 2 ? "is-rank-2" : row.rank === 3 ? "is-rank-3" : "";
      return `
        <div class="lb-row ${row.id === pid ? "is-me" : ""} ${row.rank === 1 ? "rank-1" : ""} ${row.paused ? "is-paused" : ""}"
             data-action="open-score-breakdown" data-player-id="${escapeHtml(String(row.id))}"
             role="button" tabindex="0" aria-label="Einzelrechnung von ${escapeHtml(row.name)} öffnen">
          <div class="lb-rank">${row.rank ?? "–"}</div>
          <span class="lb-short-dot ${rankCls}">${escapeHtml(shortCodes[row.id] || getInitials(row.name))}</span>
          <div class="lb-main">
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

    bodyCardHtml = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Rangliste</h2>
            <p class="card-subtitle">Tipp auf einen Spieler öffnet die Einzelrechnung</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-action="drink-info">ⓘ Getränke</button>
        </div>
        <div class="lb-list">${leaderboard || `<div class="empty-state">Noch keine Spieler im Raum.</div>`}</div>
      </div>
    `;
  } else if (viewMode === "hole") {
    bodyCardHtml = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Loch-Wertung</h2>
            <p class="card-subtitle">Alle Spieler eines Lochs auf einen Blick</p>
          </div>
        </div>
        ${renderScorecardHoleView(holes, standings, pid, shortCodes)}
      </div>
    `;
  } else {
    bodyCardHtml = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Scorecard-Tabelle</h2>
            <p class="card-subtitle">Löcher, Urteile, Handicap und Boni im Detail</p>
          </div>
        </div>
        ${renderScorecardBreakdownTable()}
      </div>
    `;
  }

  root.innerHTML = `
    ${kpis}
    ${viewSwitchHtml}
    ${bodyCardHtml}
  `;
  const nextScorecardWrap = $(".scorecard-wrap", root);
  if (nextScorecardWrap) nextScorecardWrap.scrollLeft = scorecardScrollLeft;
}

function renderCardsTab() {
  const root = $("#view-cards");
  if (!root || !state.room) return;
  const settings = getSettings();
  const me = getEffectivePlayer();
  const handCards = getPlayerHandCards(me);
  const filter = state.cardLexiconFilter || "all";
  const enabledCount = CARDS.filter((c) => isCardEnabled(settings, c.id)).length;

  const filters = [
    ["all", `Alle (${CARDS.length})`],
    ["p1", "Pool 1"],
    ["p2", "Pool 2"],
    ["p3", "Pool 3"],
    ["bomb", "Zeitbombe"]
  ];

  const visibleCards = CARDS.filter((c) => filter === "all" || c.poolGroup === filter);
  const lexiconHtml = visibleCards.map((c) => {
    const enabled = isCardEnabled(settings, c.id);
    const lockedBySetting = (c.requiresCaddySwap && !settings.caddySwapEnabled) || (c.id === "zeitbombe" && !settings.timeBombEnabled);
    const toggleHtml = state.isHost
      ? `<button type="button"
                 class="rule-pool-switch ${enabled ? "is-on" : ""}"
                 role="switch"
                 aria-checked="${enabled ? "true" : "false"}"
                 aria-label="${escapeHtml(c.title)}: ${enabled ? "im Karten-Pool aktiv" : "aus dem Karten-Pool deaktiviert"}"
                 data-action="toggle-card-enabled"
                 data-card-id="${escapeHtml(c.id)}">
           <span class="rule-pool-switch-track" aria-hidden="true"><span class="rule-pool-switch-thumb"></span></span>
         </button>`
      : "";
    return `
      <div class="card-lexicon-item ${!enabled || lockedBySetting ? "is-disabled" : ""}">
        <div class="card-lexicon-main">
          <div class="row" style="flex-wrap:wrap;gap:6px;">
            <strong class="text-sm">${escapeHtml(c.icon)} ${escapeHtml(c.title)}</strong>
            <span class="playing-card-mini-tag">${escapeHtml(getCardThemeTag(c))}</span>
            <span class="text-xs dim">${escapeHtml(CARD_POOL_LABELS[c.poolGroup] || "")}</span>
            ${lockedBySetting ? `<span class="badge">Per Schalter aus</span>` : (!state.isHost && !enabled ? `<span class="badge">Aus</span>` : "")}
          </div>
          <div class="text-xs muted mt-1">${escapeHtml(c.short)}</div>
          <details class="card-detail-toggle mt-1">
            <summary>Genaue Regel ▾</summary>
            <p>${escapeHtml(c.detail)}</p>
          </details>
        </div>
        ${toggleHtml}
      </div>
    `;
  }).join("");

  root.innerHTML = `
    <div class="row-between">
      <button type="button" class="btn btn-secondary btn-sm" data-action="goto-hole">← Zurück zum Loch</button>
      <span class="badge ${settings.cardsEnabled ? "badge-gold" : ""}">${settings.cardsEnabled ? `Karten an · ${enabledCount}/${CARDS.length}` : "Kartendeck aus"}</span>
    </div>

    ${settings.cardsEnabled ? `
      <div class="card card-gold">
        <div class="card-header">
          <div>
            <h2 class="card-title">Deine Handkarten (${handCards.length}/${MAX_HAND_CARDS})</h2>
            <p class="card-subtitle">${me?.playedCardThisHole ? "Du hast an diesem Loch bereits 1 aktive Karte gespielt." : "Max. 1 aktive Karte pro Loch · Konter zählen nicht dazu."}</p>
          </div>
        </div>
        ${me?.pendingBunkerCard ? `<button type="button" class="overflow-banner is-danger mb-2" data-action="open-pending-bunker"><span>🏖️ Bunker-Strafe (+2) wartet auf Zielwahl!</span><span class="btn btn-danger-solid btn-sm">Wählen</span></button>` : ""}
        ${handCards.length > MAX_HAND_CARDS ? `<button type="button" class="overflow-banner mb-2" data-action="open-hand-overflow"><span>🃏 Hand voll (${handCards.length}/${MAX_HAND_CARDS}) — Karte wählen!</span><span class="btn btn-gold btn-sm">Wählen</span></button>` : ""}
        ${handCards.length > 0
          ? `<div class="hole-hand-grid">${handCards.map((c, idx) => buildMiniPlayingCardHtml(c, idx)).join("")}</div>`
          : `<div class="empty-state" style="padding:12px;">Noch keine Karten auf der Hand. Beim 1. Check-in gibt es deine Startkarte.</div>`}
      </div>
    ` : ""}

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">ⓘ Karten-Lexikon${state.isHost ? " &amp; Pool" : ""}</h2>
          <p class="card-subtitle">${state.isHost ? "Einzelne Karten per Schalter an-/abschalten" : "Alle Power-Up-Karten &amp; Pools im Überblick"}</p>
        </div>
      </div>
      <div class="feed-filter-bar mb-2">
        ${filters.map(([key, label]) => `
          <button type="button" class="feed-filter-chip ${filter === key ? "is-active" : ""}" data-action="set-card-lexicon-filter" data-filter="${key}">${escapeHtml(label)}</button>
        `).join("")}
      </div>
      <div class="stack-sm">${lexiconHtml}</div>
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
          const displayDef = def || {
            title: `Frühere Regel (${String(entry.ruleId || "unbekannt")})`,
            category: "behavior",
            isLanguage: false,
            short: "Diese Zusatzregel stammt aus einer älteren Pool-Version.",
            detail: "Sie bleibt in diesem Raum sichtbar, ist aber nicht mehr im aktuellen Regelpool."
          };
          const ruleDef = displayDef;
        let extra = "";
          if (ruleDef.special === "tabu") {
          const words = toArray(entry.tabuWords);
          extra = `
            <div class="tabu-chip-row">${words.map((w) => `<span class="tabu-chip">🚫 ${escapeHtml(w)}</span>`).join("")}</div>
            ${canEditTabu ? `<div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-reroll" data-uid="${escapeHtml(String(entry.uid))}">Neu würfeln</button><button type="button" class="btn btn-secondary btn-sm" data-action="tabu-edit" data-uid="${escapeHtml(String(entry.uid))}">Anpassen</button></div>` : ""}
          `;
        } else if (ruleDef.special === "thumb") {
          const masterName = state.room.players?.[entry.thumbMasterId]?.name || "?";
          const master = state.room.players?.[entry.thumbMasterId];
          const holderInactive = !master || master.removed || master.paused;
          const masterWarn = holderInactive ? " (inaktiv — bitte weitergeben)" : "";
          const canHandoverThumb = state.isHost || effectivePlayerId() === entry.thumbMasterId || holderInactive;
          extra = `
            <div class="thumb-box">
              <span>👍 Aktueller Master: <strong>${escapeHtml(masterName)}</strong>${escapeHtml(masterWarn)}</span>
              ${canHandoverThumb ? `
                <div class="row-wrap">
                  <button type="button" class="btn btn-secondary btn-sm" data-action="thumb-rotate" data-uid="${escapeHtml(String(entry.uid))}">Weitergeben</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-action="handover-role" data-role-uid="${escapeHtml(String(entry.uid))}" data-holder-id="${escapeHtml(String(entry.thumbMasterId || ""))}" data-role-label="Daumen-Master">Gezielt übergeben</button>
                </div>
              ` : ""}
            </div>
          `;
        } else if (ruleDef.special === "buddies") {
          const groups = toArray(entry.buddyGroups);
          extra = `
            <div class="buddy-grid">
              ${groups.map((grp) => {
                const names = toArray(grp).map((id) => state.room.players?.[id]?.name).filter(Boolean);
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
                <span class="rule-cat-pill ${ruleDef.isLanguage ? "is-lang" : ""}">${escapeHtml(getFifoCategoryLabel(ruleDef.category))}</span>
              </div>
              ${state.isHost ? `<button type="button" class="btn btn-ghost btn-sm text-bad fifo-remove" data-action="fifo-remove" data-uid="${escapeHtml(String(entry.uid))}">Entfernen</button>` : ""}
            </div>
            <div class="card-title">${escapeHtml(getFifoRuleDisplayTitle(entry))}</div>
            <div class="text-xs muted">${escapeHtml(ruleDef.short)} ${escapeHtml(ruleDef.detail)}</div>
            ${extra}
          </div>
        `;
      }).join("")
    : `<div class="empty-state" style="padding:14px;">Aktuell keine FIFO-Zusatzregel aktiv.${state.isHost && maxSlots > 0 ? " Zieh oben eine Regel für eure Runde!" : ""}</div>`;

  const enabledRulesCount = FIFO_RULES.filter((r) => isRuleEnabled(settings, r.id)).length;

  // Regelpool-Liste (aufklappbar)
  const poolHtml = state.showAllFifoPool
    ? `${state.isHost ? `<div class="rule-pool-legend">Schalter = Zufalls-Pool · + Ins Spiel = sofort aktivieren · Optionen… = sperren/entfernen</div>` : ""}
       <div class="stack-sm mt-2">
         ${FIFO_RULES.map((r) => {
           const activeSlotIdx = activeFifo.findIndex((x) => x.ruleId === r.id);
           const isAct = activeSlotIdx !== -1;
           const isQueued = state.room?.queuedRule?.ruleId === r.id;
           const enabled = isRuleEnabled(settings, r.id);
           const statusBadge = isAct
             ? `<span class="rule-state-pill is-in-game"><i class="rule-state-dot" aria-hidden="true"></i>Im Spiel${maxSlots > 0 ? ` · ${activeSlotIdx + 1}/${maxSlots}` : ""}</span>`
             : isQueued
               ? `<span class="rule-state-pill is-waiting">⏳ Wartet</span>`
               : (!state.isHost && !enabled ? `<span class="badge">Aus</span>` : "");

           const toggleHtml = state.isHost
             ? `<button type="button"
                        class="rule-pool-switch ${enabled ? "is-on" : ""}"
                        role="switch"
                        aria-checked="${enabled ? "true" : "false"}"
                        aria-label="${escapeHtml(r.title)}: ${enabled ? "im Zufalls-Pool erlaubt" : "aus dem Pool gesperrt"}"
                        data-action="toggle-rule-enabled"
                        data-rule-id="${escapeHtml(r.id)}">
                  <span class="rule-pool-switch-track" aria-hidden="true"><span class="rule-pool-switch-thumb"></span></span>
                </button>`
             : "";

           const actionBtnHtml = state.isHost && enabled
             ? (isAct || isQueued)
               ? `<button type="button" class="btn btn-secondary btn-sm rule-pool-action-btn" data-action="rule-pool-options" data-rule-id="${escapeHtml(String(r.id))}">Optionen…</button>`
               : maxSlots > 0
                 ? `<button type="button" class="btn btn-gold-outline btn-sm rule-pool-action-btn" data-action="fifo-activate-manual" data-rule-id="${escapeHtml(String(r.id))}">+ Ins Spiel</button>`
                 : ""
             : "";

           return `
             <div class="rule-pool-item ${isAct ? "is-active" : ""} ${!enabled ? "is-disabled" : ""}">
               <div class="rule-pool-info">
                 <div class="row" style="flex-wrap:wrap;gap:5px;">
                   <strong class="text-sm">${escapeHtml(r.title)}</strong>
                   <span class="rule-cat-pill ${r.isLanguage ? "is-lang" : ""}">${escapeHtml(getFifoCategoryLabel(r.category))}</span>
                   ${statusBadge}
                 </div>
                 <div class="text-xs dim mt-1">${escapeHtml(r.short)}</div>
               </div>
               ${state.isHost ? `
                 <div class="rule-pool-controls">
                   ${toggleHtml}
                   ${actionBtnHtml}
                 </div>
               ` : ""}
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
          <p class="card-subtitle">Regel-Pool (${enabledRulesCount}/${FIFO_RULES.length} aktiv)</p>
        </div>
        ${state.isHost && maxSlots > 0 ? `<button type="button" class="btn btn-gold btn-sm" data-action="draw-fifo-rule">🎲 Ziehen</button>` : ""}
        ${state.isHost && state.room?.queuedRule ? `<button type="button" class="btn btn-secondary btn-sm" data-action="activate-queued-now">Jetzt aktivieren</button>` : ""}
      </div>
      <div class="stack-sm">${activeCardsHtml}</div>
      <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="toggle-fifo-pool">
        ${state.showAllFifoPool ? `${FIFO_RULES.length} Regeln ausblenden ▲` : `Alle ${FIFO_RULES.length} Regeln anzeigen ▼`}
      </button>
      ${poolHtml}
    </div>
  `;

  // Gerichts-Historie (max. 3 in der Kartenansicht, alle im Modal)
  const allCourtHistory = Object.entries(state.room.court?.history || {})
    .map(([id, h]) => ({ id, ...(h || {}) }))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const courtHistory = allCourtHistory.slice(0, 3);

  const historyCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Gerichts-Historie</h2>
          <p class="card-subtitle">${state.isHost ? "Mit Admin-Undo/Redo bei Fehlurteilen" : "Zuletzt gefällte Urteile"}</p>
        </div>
      </div>
      <div class="stack-sm">
        ${buildCourtHistoryRowsHtml(courtHistory)}
      </div>
      ${allCourtHistory.length > 3
        ? `<button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="open-court-history-modal">
             Alle anzeigen (${allCourtHistory.length}) →
           </button>`
        : ""}
    </div>
  `;

  const enabledCardsCount = CARDS.filter((c) => isCardEnabled(settings, c.id)).length;
  const cardsLexiconCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🃏 Karten-Lexikon${state.isHost ? " &amp; Pool" : ""}</h2>
          <p class="card-subtitle">${settings.cardsEnabled ? `Karten-Pool (${enabledCardsCount}/${CARDS.length} aktiv)` : "Kartendeck ist derzeit deaktiviert"}</p>
        </div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm btn-block" data-action="toggle-cards-pool-in-rules">
        ${state.showAllCardsPool ? `${CARDS.length} Karten ausblenden ▲` : `Alle ${CARDS.length} Karten anzeigen ▼`}
      </button>
      ${state.showAllCardsPool ? `<div class="mt-2">${buildCardLexiconInnerHtml(settings, state.cardLexiconFilter || "all")}</div>` : ""}
    </div>
  `;

  const basicRulesHtml = renderBasicRulesListHtml();

  const filteredFeed = getSortedFeedEntries(liveFeedFilter);

  root.innerHTML = `
    ${fifoBoardCard}
    ${cardsLexiconCard}
    ${historyCard}
    <button type="button" class="btn btn-secondary btn-block" data-action="open-live-feed">
      📜 Live-Verlauf öffnen (${filteredFeed.length})
    </button>

    <div class="card">
      <h2 class="card-title mb-2">Die 6 festen Grundregeln</h2>
      <div>${basicRulesHtml}</div>
    </div>

    <div class="row-wrap">
      <button type="button" class="btn btn-secondary flex-1" data-action="open-room-info">Raum &amp; Backup-Link</button>
      <button type="button" class="btn btn-danger" data-action="logout-local">Abmelden</button>
    </div>
  `;
}

function renderAdminTab() {
  const root = $("#view-admin");
  if (!root || !state.room) return;
  if (!state.isHost) {
    root.innerHTML = `<div class="card empty-state">Dieser Bereich ist nur für Admins sichtbar.</div>`;
    return;
  }

  const settings = getSettings();
  const activeCase = state.room?.court?.activeCase || null;
  const hasOpenCase = Boolean(activeCase && ["pending", "spinning"].includes(activeCase.status));
  const filteredFeed = getSortedFeedEntries(liveFeedFilter);
  const feedHtml = buildFeedListHtml(filteredFeed.slice(-3).reverse());

  const allPlayers = Object.entries(state.room.players || {})
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => !p.removed);
  const removedPlayers = Object.entries(state.room.players || {})
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => p.removed);
  const dresscodeActiveCount = allPlayers.filter((p) => p.dresscodeBonus).length;

  const finished = isTournamentFinished();
  // 1) Schnellaktionen / Strafen, Korrektur & Turnier-Abschluss
  const quickCard = `
    <div class="card card-gold">
      <div class="card-header">
        <div>
          <h2 class="card-title text-gold">Schnellaktionen</h2>
          <p class="card-subtitle">${finished ? "Turnier beendet (Lese-Modus aktiv)" : "Strafen, Korrekturen & Gericht"}</p>
        </div>
      </div>
      <div class="admin-quick-grid">
        ${!finished && settings.fixPenaltiesEnabled
          ? `<button type="button" class="admin-quick-btn is-gold" data-action="open-fixed-penalty">
               <span>🧾 Fix-Strafe buchen</span>
               <small>Kein Glücksrad</small>
             </button>`
          : ""}
        ${!finished
          ? `<button type="button" class="admin-quick-btn is-gold" data-action="open-admin-score-picker">
               <span>✏️ Score korrigieren</span>
               <small>Spieler &amp; Loch wählen</small>
             </button>`
          : ""}
        <button type="button" class="admin-quick-btn" data-action="open-gathering-modal">
          <span>📣 Versammlung</span>
          <small>Alle zusammenrufen</small>
        </button>
        ${!finished
          ? (hasOpenCase
              ? `<button type="button" class="admin-quick-btn is-danger" data-action="open-petz">
                   <span>⚖️ Offener Fall</span>
                   <small>Öffnen / entscheiden</small>
                 </button>`
              : `<button type="button" class="admin-quick-btn" data-action="open-petz">
                   <span>⚖️ Gericht / Petzen</span>
                   <small>Neuen Fall starten</small>
                 </button>`)
          : `<button type="button" class="admin-quick-btn is-gold" data-action="open-finale">
               <span>🏆 Siegerehrung</span>
               <small>Podium &amp; Awards öffnen</small>
             </button>`}
      </div>
      ${!finished && hasOpenCase ? `
        <button type="button" class="btn btn-danger btn-sm btn-block mt-2" data-action="court-cancel">Offenen Gerichts-Fall abbrechen (für alle)</button>
      ` : ""}
      <div class="mt-2">
        ${finished
          ? `<button type="button" class="btn btn-danger btn-sm btn-block" data-action="reopen-tournament">🔓 Turnier wieder öffnen</button>`
          : `<button type="button" class="btn btn-gold btn-sm btn-block" data-action="finish-tournament">🏆 Turnier beenden &amp; Siegerehrung</button>`}
      </div>
    </div>
  `;

  // 2) Live-Feed
  const feedCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live-Feed</h2>
          <p class="card-subtitle">Neueste Ereignisse oben</p>
        </div>
      </div>
      <div class="feed-list">${feedHtml}</div>
      ${filteredFeed.length > 3
        ? `<button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="open-live-feed">
             Alle anzeigen (${filteredFeed.length}) →
           </button>`
        : ""}
    </div>
  `;

  // 3) Spieler & Admins (einklappbar, gleichberechtigte Admins)
  const playerManageRows = allPlayers.map((p) => {
    const canManageStatus = canManagePlayerStatus(p.id);
    const canRemove = canRemovePlayer(p.id);
    const isPlayerAdmin = p.isAdmin === true || (p.id === state.room.meta.hostPlayerId && p.isAdmin !== false);
    return `
      <div class="card" style="padding:11px;background:var(--bg-soft);">
        <div class="row-between">
          <div>
            <strong>${escapeHtml(p.name)}</strong> ${isPlayerAdmin ? `<span class="badge badge-gold">Admin</span>` : ""}
            <div class="text-xs dim">${p.paused ? "Pausiert" : "Aktiv"}${p.isNonAlcoholic ? " · Alkoholfrei" : ""}${p.yellowCard ? " · 🟡 Gelb" : ""}</div>
          </div>
          ${p.id === state.playerId
            ? `<span class="text-xs dim">Du</span>`
            : `<button type="button" class="btn btn-sm ${state.actingPlayerId === p.id ? "btn-gold" : "btn-secondary"}" data-action="switch-player" data-player-id="${escapeHtml(String(p.id))}">
                 ${state.actingPlayerId === p.id ? "Aktiv" : "Als spielen"}
               </button>`}
        </div>
        <div class="row-wrap mt-2">
          <button type="button" class="btn btn-sm btn-secondary" data-action="open-player-cleanup" data-player-id="${escapeHtml(String(p.id))}">Bereinigen</button>
          ${p.id !== state.playerId
            ? `<button type="button" class="btn btn-sm ${isPlayerAdmin ? "btn-danger" : "btn-gold"}" data-action="toggle-player-admin" data-player-id="${escapeHtml(String(p.id))}" data-grant="${isPlayerAdmin ? "0" : "1"}">${isPlayerAdmin ? "Admin nehmen" : "Admin geben"}</button>`
            : ""}
          ${settings.dresscodeEnabled ? `
            <button type="button" class="btn btn-sm ${p.dresscodeBonus ? "btn-dresscode-active" : "btn-secondary"}" data-action="toggle-dresscode" data-player-id="${escapeHtml(String(p.id))}">
              ${p.dresscodeBonus ? "✓ Dresscode −1" : "Dresscode −1"}
            </button>` : ""}
          ${canManageStatus ? `
            <button type="button" class="btn btn-sm btn-secondary" data-action="toggle-pause" data-player-id="${escapeHtml(String(p.id))}">
              ${p.paused ? "Reaktivieren" : "Pausieren"}
            </button>` : ""}
          ${canRemove ? `
            <button type="button" class="btn btn-sm btn-danger" data-action="remove-player" data-player-id="${escapeHtml(String(p.id))}">Entfernen</button>` : ""}
        </div>
      </div>
    `;
  }).join("");

  const playersCard = `
    <div class="card">
      <button type="button" class="admin-players-toggle" data-action="toggle-admin-players" aria-expanded="${state.adminPlayersExpanded ? "true" : "false"}">
        <span>Spieler &amp; Admins (${allPlayers.length})</span>
        <span>${state.adminPlayersExpanded ? "▲" : "▼"}</span>
      </button>
      ${state.adminPlayersExpanded ? `
        <div class="stack-sm mt-2">${playerManageRows}</div>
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
      ` : ""}
      <button type="button" class="btn btn-secondary btn-sm btn-block mt-2" data-action="relinquish-own-admin">Admin-Modus beenden</button>
    </div>
  `;

  // 4) Einstellungen & Route
  const settingsCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Einstellungen &amp; Route</h2>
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
      ${settings.cardsEnabled ? `
        <button type="button" class="btn btn-secondary btn-sm btn-block mt-1 mb-2" data-action="goto-cards">🃏 Karten-Pool &amp; Lexikon verwalten (${CARDS.filter((c) => isCardEnabled(settings, c.id)).length}/${CARDS.length})</button>
      ` : ""}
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
      ${settings.dresscodeEnabled ? `
        <button type="button" class="btn btn-secondary btn-block mt-2" data-action="open-dresscode-modal">
          Dresscode vergeben (${dresscodeActiveCount}/${allPlayers.length})
        </button>` : ""}
      <div class="switch-row">
        <div class="switch-label"><strong>Fix-Strafen-Menü</strong><small>Verschütten / Klo / Zu spät am Loch</small></div>
        <label class="switch"><input type="checkbox" data-setting-toggle="fixPenaltiesEnabled" ${settings.fixPenaltiesEnabled ? "checked" : ""} /><span class="switch-slider"></span></label>
      </div>
      <div class="switch-row">
        <div class="switch-label"><strong>Route sperren</strong><small>Sperrt Löschen &amp; Verschieben von Pins</small></div>
        <label class="switch"><input type="checkbox" id="toggle-route-lock" ${state.room.meta.routeLocked ? "checked" : ""} /><span class="switch-slider"></span></label>
      </div>
    </div>
  `;

  root.innerHTML = `
    ${quickCard}
    ${feedCard}
    ${playersCard}
    ${settingsCard}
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
  window.addEventListener("resize", updateMiniFeedStickyOffset);
  window.addEventListener("orientationchange", updateMiniFeedStickyOffset);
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
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.id !== "in-game-pin-panel") return;
    const btn = event.submitter || form.querySelector("button[type='submit']");
    void runSafeAction(btn, () => handleInGameHostPinUnlock(event), "Host-Freischaltung fehlgeschlagen.");
  });

  $("#btn-room-info").addEventListener("click", openRoomInfoModal);
  $("#btn-drink-info").addEventListener("click", () => openHeaderInfoModal("drinks"));
  $("#btn-exit-switch").addEventListener("click", () => {
    state.actingPlayerId = null;
    renderAll();
    syncHandOverflowOverlay();
    syncCardChallengeOverlay();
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

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      // Blockierende Overlays (Bestätigung, Konter-Pop-up, 3-Karten-Limit) bleiben geschützt!
      if (document.getElementById("confirm-overlay")) return;
      const challengeRoot = $("#card-challenge-root");
      if (challengeRoot && !challengeRoot.classList.contains("hidden")) return;
      const overflowRoot = $("#hand-overflow-root");
      if (overflowRoot && !overflowRoot.classList.contains("hidden")) return;
      const courtRoot = $("#court-modal-root");
      if (courtRoot && !courtRoot.classList.contains("hidden")) return;
      const draftRoot = $("#rule-draft-root");
      if (draftRoot && !draftRoot.classList.contains("hidden")) return;
      const gatheringRoot = $("#gathering-modal-root");
      if (gatheringRoot && !gatheringRoot.classList.contains("hidden")) return;
      const finaleRoot = $("#finale-modal-root");
      if (finaleRoot && !finaleRoot.classList.contains("hidden")) {
        state.finaleOpenManual = false;
        state.dismissedFinaleAt = state.room?.meta?.finishedAt || "finished";
        hideFinaleOverlay();
        return;
      }
      const modalRoot = $("#modal-root");
      if (modalRoot && !modalRoot.classList.contains("hidden") && activeModalCloseable) {
        closeModal();
      }
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const actionable = target.closest('[role="button"][data-action="open-score-breakdown"]');
    if (!actionable || target.matches("input, textarea, select, button")) return;
    event.preventDefault();
    actionable.click();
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
        if (!loadPendingRejoin() && !activePendingRejoin && !rejoinPendingActive) renderRejoinJoinUI();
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
        if (isTournamentFinished()) {
          showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
          return;
        }
        const activeCase = state.room?.court?.activeCase || null;
        const isOpenCase = Boolean(activeCase && activeCase.caseId && ["pending", "spinning"].includes(activeCase.status));
        if (!isOpenCase) {
          if (getSettings().petzMode === "off") {
            showToast("Petzen ist in diesem Raum deaktiviert.", "error");
            return;
          }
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
    if (action === "toggle-in-game-pin-form") {
      const panel = $("#in-game-pin-panel");
      if (!panel) return;
      const opening = panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !opening);
      el.setAttribute("aria-expanded", opening ? "true" : "false");
      setInGamePinError("");
      if (opening) $("#in-game-host-pin")?.focus();
      return;
    }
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
      if (isTournamentFinished()) {
        showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
        return;
      }
      return openFixedPenaltyModal(getCourtModalDependencies());
    }
    if (action === "open-admin-score-picker" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Korrigieren im Admin-Tab wieder öffnen.", "error");
      return openAdminEditScoreModal(state.viewedHoleId || null, null);
    }
    if (action === "open-gathering-modal") {
      return openGatheringModal();
    }
    if (action === "dismiss-gathering") {
      const gid = el.dataset.gatheringId || state.room?.gathering?.id || null;
      if (gid) setDismissedGatheringKey(state.roomCode, gid);
      hideGatheringOverlay();
      return;
    }
    if (action === "finish-tournament" && state.isHost) {
      return runSafeAction(el, () => finishTournament(), "Turnier konnte nicht beendet werden.");
    }
    if (action === "reopen-tournament" && state.isHost) {
      return runSafeAction(el, () => reopenTournament(), "Turnier konnte nicht wieder geöffnet werden.");
    }
    if (action === "open-finale") {
      state.finaleOpenManual = true;
      state.renderedFinaleKey = null;
      syncFinaleOverlay();
      return;
    }
    if (action === "close-finale") {
      state.finaleOpenManual = false;
      state.dismissedFinaleAt = state.room?.meta?.finishedAt || "finished";
      hideFinaleOverlay();
      return;
    }
    if (action === "share-finale") {
      return shareFinaleResult();
    }
    if (action === "finale-set-duel") {
      state.stechenDuelType = el.dataset.duel || "ex_duell";
      state.renderedFinaleKey = null;
      syncFinaleOverlay();
      return;
    }
    if (action === "finale-resolve-stechen-winner" && state.isHost) {
      const tieKey = el.dataset.tieKey;
      const winnerId = el.dataset.winnerId;
      const activeTie = findUnresolvedFinaleTies(state.room).find((t) => t.tieKey === tieKey);
      if (!activeTie || !winnerId) return;
      const winnerName = state.room?.players?.[winnerId]?.name || "Spieler";
      const ok = await confirmAction({
        title: "Stechen-Sieger bestätigen?",
        message: `„${winnerName}“ als Sieger dieses Live-Stechens festlegen? Das Podium wird sofort für alle angezeigt.`,
        confirmText: `🏆 ${winnerName} bestätigen`,
        cancelText: "Abbrechen"
      });
      if (!ok || !state.isHost) return;
      const orderedIds = [
        winnerId,
        ...activeTie.members.map((m) => m.id).filter((id) => id !== winnerId)
      ];
      return runSafeAction(
        el,
        () => resolveFinaleStechen(tieKey, orderedIds, state.stechenDuelType),
        "Stechen konnte nicht gespeichert werden."
      );
    }
    if (action === "finale-stechen-add-rank" && state.isHost) {
      const tieKey = el.dataset.tieKey;
      const pickId = el.dataset.playerId;
      if (!tieKey || !pickId) return;
      if (state.stechenDraftTieKey !== tieKey) {
        state.stechenDraftTieKey = tieKey;
        state.stechenDraftIds = [];
      }
      if (!state.stechenDraftIds.includes(pickId)) {
        state.stechenDraftIds = [...state.stechenDraftIds, pickId];
      }
      state.renderedFinaleKey = null;
      syncFinaleOverlay();
      return;
    }
    if (action === "finale-stechen-reset" && state.isHost) {
      state.stechenDraftIds = [];
      state.renderedFinaleKey = null;
      syncFinaleOverlay();
      return;
    }
    if (action === "finale-stechen-commit" && state.isHost) {
      const tieKey = el.dataset.tieKey;
      const activeTie = findUnresolvedFinaleTies(state.room).find((t) => t.tieKey === tieKey);
      if (!activeTie || state.stechenDraftIds.length !== activeTie.members.length) return;
      return runSafeAction(
        el,
        () => resolveFinaleStechen(tieKey, [...state.stechenDraftIds], state.stechenDuelType),
        "Stechen konnte nicht gespeichert werden."
      );
    }
    if (action === "dismiss-table-event") {
      return runSafeAction(
        el,
        () => dismissTableEvent(el.dataset.holeId, el.dataset.eventId),
        "Hinweis konnte nicht entfernt werden."
      );
    }
    if (action === "relinquish-own-admin" && state.isHost) {
      return runSafeAction(el, () => relinquishOwnAdmin(), "Admin-Modus konnte nicht beendet werden.");
    }
    if (action === "open-hole-editor" && state.isHost) {
      const holeId = el.dataset.holeId;
      const hole = holeId ? { id: holeId, ...(state.room?.holes?.[holeId] || {}) } : null;
      if (hole) return openHoleEditorModal(hole);
      return;
    }
    if (action === "handover-role") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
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
              const currentRule = toArray(roleSnap.val())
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
                const list = toArray(current).map((item) => ({ ...item }));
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
    if (action === "drink-info") {
      e.stopPropagation();
      const hid = el.dataset.holeId || null;
      const hole = hid ? state.room?.holes?.[hid] : null;
      const holeCtx = hole
        ? {
            holeId: hid,
            drinkCategory: hole.drinkCategory || el.dataset.cat || "normal",
            par: hole.par,
            deckel: hole.deckel ?? hole.cap,
            label: hole.drink || hole.category || getDrinkMeta(hole.drinkCategory).label
          }
        : null;
      return openDrinkInfoModal(el.dataset.cat || null, holeCtx, "current");
    }
    if (action === "switch-hole-info-tab") {
      const hid = el.dataset.holeId || null;
      const hole = hid ? state.room?.holes?.[hid] : null;
      const holeCtx = hole
        ? {
            holeId: hid,
            drinkCategory: hole.drinkCategory || el.dataset.cat || "normal",
            par: hole.par,
            deckel: hole.deckel ?? hole.cap,
            label: hole.drink || hole.category || getDrinkMeta(hole.drinkCategory).label
          }
        : null;
      return openDrinkInfoModal(el.dataset.cat || null, holeCtx, el.dataset.tab || "current");
    }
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
      const dismissKey = getCourtDismissKey(activeCase);
      if (activeCase?.status === "resolved" && dismissKey) {
        setPersistedDismissedCourtKey(state.roomCode, dismissKey);
      } else if (dismissKey) {
        state.dismissedCaseId = dismissKey;
      }
      hideCourtOverlay();
      if (activeCase && ["pending", "spinning"].includes(activeCase.status)) {
        showToast("Läuft weiter — über „Petzen“ jederzeit öffnen.");
      }
      return;
    }
    if (action === "court-respin" && state.isHost) {
      await runSafeAction(el, () => respinResolvedCourtCase(), "Erneutes Freigeben fehlgeschlagen.");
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
      const activeCase = state.room?.court?.activeCase;
      const cid = activeCase?.caseId;
      const dismissKey = getCourtDismissKey(activeCase);
      await runSafeAction(el, async () => {
        if (state.isHost && cid) {
          const cleared = await clearActiveCourtCase(cid);
          if (!cleared) {
            showToast("Der Gerichts-Fall wurde inzwischen geändert.", "error");
            return false;
          }
        }
        state.courtOpenManual = false;
        if (dismissKey) setPersistedDismissedCourtKey(state.roomCode, dismissKey);
        hideCourtOverlay();
      }, "Gerichts-Fall konnte nicht geschlossen werden.");
      return;
    }
    if (action === "court-history-toggle" && state.isHost) {
      await runSafeAction(
        el,
        () => toggleHistoryEntryUndo(el.dataset.historyId, el.dataset.shouldUndo === "true"),
        "Undo/Redo konnte nicht gespeichert werden."
      );
      return;
    }
    if (action === "open-court-history-modal") {
      openCourtHistoryModal();
      return;
    }

    // Hybrid-Karte & Pinning
    if (action === "set-map-mode") {
      state.mapMode = el.dataset.mode === "street" ? "street" : "course";
      try { localStorage.setItem(LS_MAP_MODE, state.mapMode); } catch {}
      state.pinMode = null;
      renderActiveGameTab();
      const hasAnyPin = getSortedHoles(state.room).some((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
      if (state.mapMode === "street" && !hasAnyPin && !getLastKnownLocation() && !hasAttemptedAutoLocate()) {
        runMapLocate({ silent: true });
      }
      return;
    }
    if (action === "toggle-route-lock-btn" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const currentlyLocked = Boolean(state.room?.meta?.routeLocked);
      const nextLocked = !currentlyLocked;
      const ok = await confirmAction({
        title: nextLocked ? "Route sperren?" : "Route entsperren?",
        message: nextLocked
          ? "Löschen und Verschieben von Loch-Pins wird gesperrt. Neue Extra-Löcher bleiben weiterhin möglich."
          : "Löschen und Verschieben von Loch-Pins wird wieder freigegeben.",
        confirmText: nextLocked ? "Sperren" : "Entsperren",
        cancelText: "Abbrechen"
      });
      if (!ok || !state.isHost) return;
      const saved = await runSafeAction(el, async () => {
        await fb.update(roomRef("meta"), { routeLocked: nextLocked });
      }, "Routenstatus konnte nicht gespeichert werden.");
      if (saved) {
        if (nextLocked) {
          state.pinMode = null;
          setLeafletPinningClass(false);
        }
        await addFeedAfterCommit("admin", `Route ${nextLocked ? "gesperrt" : "entsperrt"}.`, true);
      }
      return;
    }
    if (action === "open-hand-card") {
      return openHandCardModal(Number(el.dataset.cardIndex) || 0);
    }
    if (action === "open-cards-sheet") {
      return openCardsSheetModal();
    }
    if (action === "open-hand-overflow") {
      return openHandOverflowModal();
    }
    if (action === "open-pending-bunker") {
      return openPendingBunkerModal();
    }
    if (action === "dismiss-pending-bunker") {
      const pid = effectivePlayerId();
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${pid}`), { pendingBunkerCard: null });
        closeModal();
      }, "Konnte nicht entfernt werden.");
      return;
    }
    if (action === "open-card-lexicon-modal") {
      return openCardLexiconModal();
    }
    if (action === "toggle-cards-pool-in-rules") {
      state.showAllCardsPool = !state.showAllCardsPool;
      renderRulesTab();
      return;
    }
    if (action === "play-card-direct") {
      const uid = el.dataset.cardUid;
      closeModal();
      return openPlayCardFlow(uid);
    }
    if (action === "play-card-from-overflow") {
      const uid = el.dataset.cardUid;
      const meNow = getEffectivePlayer();
      const cardObj = getPlayerHandCards(meNow).find((c) => c && String(c.uid) === String(uid));
      const isAsyncReroll = Boolean(cardObj?.cardId === "reroll" && state.room?.ruleDraft);
      state.overflowPlayFlowActive = true;
      hideHandOverflowOverlay();
      openPlayCardFlow(uid);
      if (!isAsyncReroll) {
        const modalOpen = Boolean($("#modal-root") && !$("#modal-root").classList.contains("hidden"));
        const confirmOpen = Boolean(document.getElementById("confirm-overlay"));
        if (!modalOpen && !confirmOpen) {
          state.overflowPlayFlowActive = false;
          syncHandOverflowOverlay();
        }
      }
      return;
    }
    if (action === "discard-hand-card") {
      const uid = el.dataset.cardUid;
      const ok = await runSafeAction(el, () => discardHandCard(uid), "Karte konnte nicht abgeworfen werden.");
      if (ok) {
        state.overflowPlayFlowActive = false;
        syncHandOverflowOverlay();
      }
      return;
    }
    if (action === "respond-card-challenge") {
      return runSafeAction(
        el,
        () => respondToCardChallenge(el.dataset.challengeId, el.dataset.mode || "accept"),
        "Reaktion konnte nicht gespeichert werden."
      );
    }
    if (action === "blind-card-pick") {
      return runSafeAction(
        el,
        () => applyBlindCardDiscard(el.dataset.historyId, el.dataset.playerId, el.dataset.caseId, Number(el.dataset.pickIdx) || 0),
        "Karte konnte nicht abgelegt werden."
      );
    }
    if (action === "toggle-card-enabled" && state.isHost) {
      return toggleCardEnabled(el.dataset.cardId, el);
    }
    if (action === "set-card-lexicon-filter") {
      state.cardLexiconFilter = el.dataset.filter || "all";
      refreshCardLexiconModalIfOpen();
      if (state.tab === "cards") renderCardsTab();
      if (state.tab === "rules") renderRulesTab();
      return;
    }
    if (action === "open-card-lexicon-detail") {
      const def = getCardDef(el.dataset.cardId);
      if (!def) return;
      return openItemInfoModal({
        title: `${def.icon} ${def.title}`,
        badges: [{ text: getCardThemeTag(def), className: "badge badge-gold" }],
        description: `${def.short} ${def.detail}`.trim(),
        footerExtraHtml: `<button type="button" class="btn btn-gold-outline" data-action="open-card-lexicon-modal">Alle Karten →</button>`
      });
    }
    if (action === "goto-cards") {
      state.tab = "cards";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "goto-cards-from-modal") {
      closeModal();
      state.tab = "cards";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "goto-rules-from-modal") {
      closeModal();
      state.tab = "rules";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "goto-hole") {
      state.tab = "hole";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "select-map-hole") {
      const hid = el.dataset.holeId;
      const holes = getSortedHoles(state.room);
      const { currentOpenIdx } = resolveViewedHoleState(holes);
      const targetIdx = holes.findIndex((h) => h.id === hid);
      if (targetIdx === -1) return;
      if (!state.isHost && currentOpenIdx >= 0 && targetIdx > currentOpenIdx) return;
      state.viewedHoleId = hid;
      state.unlockedPastHoleId = null;
      if (state.tab !== "hole") {
        state.tab = "hole";
        try { localStorage.setItem(LS_TAB, state.tab); } catch {}
        renderAll();
        window.scrollTo({ top: 0, behavior: "instant" });
      } else {
        renderHoleTab();
      }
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
      state.tab = "route";
      state.mapMode = "street";
      state.pinMode = { mode: "new" };
      renderAll();
      showToast("Tippe jetzt auf die Karte");
      return;
    }
    if (action === "start-pin-move" && state.isHost) {
      state.tab = "route";
      state.mapMode = "street";
      state.pinMode = { mode: "move", holeId: el.dataset.holeId };
      renderAll();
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
    if (action === "open-add-hole") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      return openAddHoleModal(false);
    }
    if (action === "open-add-extra") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      return openAddHoleModal(true);
    }
    if (action === "add-test-holes") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      return runSafeAction(el, () => addTestHoles(), "Test-Löcher konnten nicht angelegt werden.");
    }
    if (action === "delete-hole") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const holeId = el.dataset.holeId;
      return runSafeAction(el, () => deleteHole(holeId), "Loch konnte nicht gelöscht werden.");
    }
    if (action === "prev-viewed-hole" || action === "next-viewed-hole") {
      const holes = getSortedHoles(state.room);
      const { allowedHoles, viewedIdx } = resolveViewedHoleState(holes);
      const nextIdx = action === "prev-viewed-hole" ? viewedIdx - 1 : viewedIdx + 1;
      if (nextIdx >= 0 && nextIdx < allowedHoles.length) {
        state.viewedHoleId = allowedHoles[nextIdx].id;
        state.unlockedPastHoleId = null;
        renderActiveGameTab();
      }
      return;
    }
    if (action === "goto-live-hole") {
      const holes = getSortedHoles(state.room);
      const { currentOpenHole } = resolveViewedHoleState(holes);
      if (currentOpenHole) {
        state.viewedHoleId = currentOpenHole.id;
        state.unlockedPastHoleId = null;
        renderActiveGameTab();
      }
      return;
    }
    if (action === "unlock-past-hole" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const hid = el.dataset.holeId;
      const h = state.room?.holes?.[hid];
      if (!h || !h.evaluated) return;
      const ok = await confirmAction({
        title: `Loch ${h.order ?? h.number} nachträglich bearbeiten?`,
        message: `Loch ${h.order ?? h.number} nachträglich bearbeiten? Änderungen können Gesamtpunkte und spätere Handicaps beeinflussen.`,
        confirmText: "Bearbeiten",
        cancelText: "Abbrechen"
      });
      if (!ok) return;
      state.unlockedPastHoleId = hid;
      renderActiveGameTab();
      return;
    }
    if (action === "lock-past-hole" && state.isHost) {
      state.unlockedPastHoleId = null;
      renderActiveGameTab();
      return;
    }
    if (action === "check-in") {
      return runSafeAction(el, () => checkInHole(el.dataset.holeId), "Check-in fehlgeschlagen.");
    }
    if (action === "goto-rules") {
      state.tab = "rules";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "goto-scorecard") {
      state.tab = "scorecard";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "open-active-rule-info") {
      return openActiveRuleInfoModal(el.dataset.uid);
    }
    if (action === "open-hole-player-status") {
      const holeId = el.dataset.holeId;
      const rawHole = holeId ? state.room?.holes?.[holeId] : null;
      const hole = rawHole ? { id: holeId, ...rawHole } : null;
      const player = state.room?.players?.[el.dataset.playerId];
      const targetPid = el.dataset.playerId;
      if (!hole || !player) return;
      const holes = getSortedHoles(state.room);
      const openHole = holes.find((x) => !x.evaluated) || null;
      const isOpenHole = Boolean(openHole && openHole.id === hole.id);
      const isPastHole = Boolean(hole.evaluated);
      const isFutureHole = !isPastHole && !isOpenHole;
      const finishedReadOnly = isTournamentFinished();
      const canEditScoreHere = state.isHost && !finishedReadOnly && (isOpenHole || isPastHole);

      const score = hole.scores?.[targetPid];
      const isLocked = Boolean(score?.locked);
      const isSkipped = Boolean(isLocked && (score?.skipped || score?.kulanzSkip || score?.fullSpill || score?.deliberateSpill));
      const checkedIn = Boolean(hole.checkIns?.[targetPid]);
      const statusLabel = player.paused
        ? "Pausiert"
        : score?.kulanzSkip
          ? "Kulanz-Skip"
          : score?.deliberateSpill
            ? `Absichtlich umgeworfen (${formatScore(score?.effectiveScore)})`
            : score?.fullSpill
              ? `Volles Glas verschüttet (${formatScore(score?.effectiveScore)})`
              : isSkipped
                ? `Skip (${formatScore(score?.effectiveScore)})`
            : isLocked
              ? `Fertig: ${score.actualSips} ${Number(score.actualSips) === 1 ? "Schluck" : "Schlücke"}`
              : checkedIn
                ? "Eingecheckt"
                : "Noch nicht da";
      const statusBadgeCls = player.paused
        ? "badge"
        : isLocked
          ? "badge badge-green"
          : checkedIn
            ? "badge badge-blue"
            : "badge badge-yellow";
      const handicap = isLocked
        ? (isSkipped ? 0 : calcEffectiveScorePreload(score, state.room?.court?.history))
        : (isOpenHole ? getHolePreload(player) : 0);
      const liveScore = isLocked
        ? (computePlayerScoreBreakdown(state.room, targetPid).holeItems.find((item) => item.holeId === hole.id)?.points ?? score.effectiveScore)
        : null;
      const isCardBlocked = Boolean(isOpenHole && player.activeThisHole?.cardBlocked);

      const holeEvents = Object.values(state.room?.court?.history || {})
        .filter((ev) => ev && !ev.undone && (ev.accusedId || ev.playerId) === targetPid && ev.holeId === hole.id);
      const shortCodes = buildPlayerShortCodes(state.room?.players);
      const code = shortCodes[targetPid] || getInitials(player.name);
      const settings = getSettings();
      const canManageAdminTarget = Boolean(state.isHost);
      const canSwitchTo = state.isHost && targetPid !== state.playerId;
      const canPetzHere = !finishedReadOnly && !player.paused && settings.petzMode !== "off" && (state.isHost || (isOpenHole && targetPid !== effectivePlayerId()));

      const actionButtons = [];
      if (canEditScoreHere) {
        actionButtons.push(`<button type="button" class="btn btn-gold btn-sm" data-action="player-sheet-edit-score" data-hole-id="${escapeHtml(String(hole.id))}" data-player-id="${escapeHtml(String(targetPid))}">${isLocked ? "Score korrigieren" : "Score setzen"}</button>`);
      }
      if (canPetzHere) {
        actionButtons.push(`<button type="button" class="btn btn-danger btn-sm" data-action="player-sheet-report" data-player-id="${escapeHtml(String(targetPid))}">Verstoß melden / Petzen</button>`);
      }
      if (state.isHost && !finishedReadOnly && settings.fixPenaltiesEnabled) {
        actionButtons.push(`<button type="button" class="btn btn-secondary btn-sm" data-action="player-sheet-fixed" data-player-id="${escapeHtml(String(targetPid))}">Fix-Strafe buchen</button>`);
      }
      if (state.isHost && !finishedReadOnly && settings.dresscodeEnabled && Number(hole.order ?? hole.number) === 1 && canManageAdminTarget) {
        actionButtons.push(`<button type="button" class="btn btn-sm ${player.dresscodeBonus ? "btn-dresscode-active" : "btn-secondary"}" data-action="player-sheet-dresscode" data-player-id="${escapeHtml(String(targetPid))}">${player.dresscodeBonus ? "✓ Dresscode −1" : "Dresscode −1"}</button>`);
      }
      if (canSwitchTo) {
        actionButtons.push(`<button type="button" class="btn btn-secondary btn-sm" data-action="player-sheet-switch" data-player-id="${escapeHtml(String(targetPid))}">${state.actingPlayerId === targetPid ? "Zurück zu dir" : `Als ${escapeHtml(player.name)} spielen`}</button>`);
      }

      const infoRows = [];
      if (isLocked) {
        infoRows.push(`Score: <strong>${escapeHtml(formatScore(liveScore))}</strong> (Par ${escapeHtml(String(hole.par))})`);
      } else {
        infoRows.push(checkedIn ? "Am Loch eingecheckt, trägt noch ein." : "Unterwegs zu diesem Loch.");
      }
      if (handicap > 0) infoRows.push(`⛳ +${handicap} Handicap aktiv`);
      if (isCardBlocked) infoRows.push("🔒 Karten-Sperre aktiv");
      if (holeEvents.length > 0) {
        infoRows.push(`Urteile/Strafen hier: ${holeEvents.map((ev) => `${escapeHtml(ev.emoji || "⚖️")} ${escapeHtml(ev.label || ev.reason || "")}`).join(", ")}`);
      }
      if (isFutureHole && state.isHost) {
        infoRows.push("Zukünftiges Loch — Score-Eingabe erst aktiv, wenn live.");
      }

      openModal({
        title: `${player.name || "Spieler"} · Loch ${hole.order ?? hole.number}`,
        bodyHtml: `
          <div class="player-sheet-head">
            <span class="lb-short-dot">${escapeHtml(code)}</span>
            <div class="player-sheet-meta">
              <div class="row-wrap">
                <strong>${escapeHtml(player.name || "Spieler")}</strong>
                <span class="${statusBadgeCls}">${escapeHtml(statusLabel)}</span>
              </div>
              <div class="text-xs muted mt-1">${infoRows.map((line) => `<div>${line}</div>`).join("")}</div>
            </div>
          </div>
          ${actionButtons.length > 0 ? `<div class="player-sheet-actions">${actionButtons.join("")}</div>` : ""}
        `,
        footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
      });
      return;
    }
    if (action === "player-sheet-edit-score" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Korrigieren im Admin-Tab wieder öffnen.", "error");
      const hid = el.dataset.holeId;
      const tpid = el.dataset.playerId;
      closeModal();
      return openAdminEditScoreModal(hid, tpid);
    }
    if (action === "player-sheet-report") {
      if (isTournamentFinished()) return showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
      const tpid = el.dataset.playerId;
      closeModal();
      const activeCase = state.room?.court?.activeCase;
      if (activeCase && ["pending", "spinning"].includes(activeCase.status)) {
        state.courtOpenManual = true;
        state.dismissedCaseId = null;
        syncCourtOverlay();
        return;
      }
      if (getSettings().petzMode === "off") {
        showToast("Petzen ist in diesem Raum deaktiviert.", "error");
        return;
      }
      return openReportViolationModal({ ...getCourtModalDependencies(), preselectedPlayerId: tpid });
    }
    if (action === "player-sheet-fixed" && state.isHost) {
      if (isTournamentFinished()) return showToast("Das Turnier ist bereits beendet (nur noch Lese-Modus).", "error");
      if (!getSettings().fixPenaltiesEnabled) {
        return showToast("Fix-Strafen sind in diesem Raum deaktiviert.", "error");
      }
      const tpid = el.dataset.playerId;
      closeModal();
      return openFixedPenaltyModal({ ...getCourtModalDependencies(), preselectedPlayerId: tpid });
    }
    if (action === "skip-disabled-rule-draft") {
      const draftId = el.dataset.draftId;
      const draft = state.room?.ruleDraft;
      if (!draft || draft.draftId !== draftId) return;
      const canChoose = state.isHost || state.playerId === draft.chooserId || effectivePlayerId() === draft.chooserId;
      if (!canChoose) return showToast("Nur der Lochsieger oder ein Admin darf hier überspringen.", "error");
      await runSafeAction(el, async () => {
        let failure = null;
        const tx = await fb.runTransaction(roomRef(), (curr) => {
          failure = null;
          const currDraft = curr?.ruleDraft;
          if (!curr || !currDraft || currDraft.draftId !== draftId) {
            failure = "stale";
            return;
          }
          const txCanChoose = state.isHost ||
            state.playerId === currDraft.chooserId ||
            effectivePlayerId() === currDraft.chooserId;
          if (!txCanChoose) {
            failure = "permission";
            return;
          }
          const txOptions = toArray(currDraft.options);
          const allDisabled = txOptions.length > 0 && txOptions.every((o) => !isRuleEnabled(curr.settings, o.id));
          if (!allDisabled) {
            failure = "still_enabled";
            return;
          }
          curr.ruleDraft = null;
          return curr;
        });
        if (tx.committed) {
          hideRuleDraftOverlay();
          await addFeedAfterCommit("rule", "Regelwahl übersprungen (alle gezogenen Regeln waren deaktiviert).", state.isHost);
          showToast("Regelwahl übersprungen");
        } else if (failure === "permission") {
          showToast("Nur der Lochsieger oder ein Admin darf hier überspringen.", "error");
        } else if (failure === "still_enabled") {
          showToast("Mindestens eine Regel ist inzwischen wieder aktiv.", "error");
        }
      }, "Regelwahl konnte nicht übersprungen werden.");
      return;
    }
    if (action === "player-sheet-dresscode" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const tpid = el.dataset.playerId;
      const p = state.room?.players?.[tpid];
      if (!p) return showToast("Spieler nicht gefunden.", "error");
      const next = !p.dresscodeBonus;
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${tpid}`), { dresscodeBonus: next });
        await addFeedAfterCommit("admin", `Dresscode-Bonus (−1) für ${p.name}: ${next ? "aktiviert" : "entfernt"}.`, true);
        el.className = `btn btn-sm ${next ? "btn-dresscode-active" : "btn-secondary"}`;
        el.textContent = next ? "✓ Dresscode −1" : "Dresscode −1";
      }, "Dresscode-Bonus konnte nicht geändert werden.");
      return;
    }
    if (action === "player-sheet-switch" && state.isHost) {
      const tpid = el.dataset.playerId;
      const targetPlayer = state.room?.players?.[tpid];
      state.actingPlayerId = state.actingPlayerId === tpid ? null : tpid;
      closeModal();
      renderAll();
      syncHandOverflowOverlay();
      syncCardChallengeOverlay();
      if (state.actingPlayerId) {
        triggerFeedback("gold");
        showToast(`Du spielst jetzt als ${targetPlayer?.name || "Spieler"}`, "success");
      }
      return;
    }
    if (action === "switch-header-info-tab") {
      return openHeaderInfoModal(el.dataset.tab);
    }
    if (action === "open-live-ranking-modal") {
      return openLiveRankingModal();
    }
    if (action === "goto-scorecard-from-modal") {
      closeModal();
      state.tab = "scorecard";
      try { localStorage.setItem(LS_TAB, state.tab); } catch {}
      renderAll();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (action === "set-score-view") {
      const view = el.dataset.view;
      state.scoreTabView = ["ranking", "hole", "table"].includes(view) ? view : "ranking";
      renderScorecardTab();
      return;
    }
    if (action === "score-hole-prev" || action === "score-hole-next") {
      const holes = getSortedHoles(state.room);
      if (!holes.length) return;
      const curIdx = holes.findIndex((h) => h.id === state.scoreViewedHoleId);
      const baseIdx = curIdx === -1 ? 0 : curIdx;
      const nextIdx = action === "score-hole-prev" ? baseIdx - 1 : baseIdx + 1;
      if (nextIdx >= 0 && nextIdx < holes.length) {
        state.scoreViewedHoleId = holes[nextIdx].id;
        renderScorecardTab();
      }
      return;
    }
    if (action === "open-rule-draft") {
      state.dismissedRuleDraftId = null;
      state.ruleDraftOpenManual = true;
      syncRuleDraftOverlay();
      return;
    }
    if (action === "dismiss-rule-draft") {
      state.dismissedRuleDraftId = state.room?.ruleDraft?.draftId || null;
      state.ruleDraftOpenManual = false;
      hideRuleDraftOverlay();
      return;
    }
    if (action === "select-rule-draft-option") {
      const optId = el.dataset.optionId;
      const draft = state.room?.ruleDraft;
      const opt = toArray(draft?.options).find((o) => o.id === optId);
      if (!draft || !opt) return;
      if (!isRuleEnabled(getSettings(), opt.id)) {
        return showToast("Diese Regel wurde inzwischen deaktiviert.", "error");
      }
      if (opt.needsInput || opt.isCustom || opt.special === "tabu") {
        state.selectedRuleDraftOptionId = opt.id;
        state.ruleDraftInput = opt.special === "tabu" ? pickRandomTabuWords().join(", ") : "";
        syncRuleDraftOverlay();
        return;
      }
      return runSafeAction(el, () => pickRuleDraft(draft.draftId, opt.id), "Regelwahl fehlgeschlagen.");
    }
    if (action === "pick-rule-draft-tabu-preset") {
      const preset = TABU_PRESETS[Number(el.dataset.presetIdx)];
      if (!preset) return;
      const val = preset.join(", ");
      state.ruleDraftInput = val;
      const inputEl = $("#rule-draft-input");
      if (inputEl) inputEl.value = val;
      const hint = $("#rule-draft-tabu-hint");
      if (hint) hint.classList.add("hidden");
      return;
    }
    if (action === "confirm-rule-draft") {
      if (!isRuleEnabled(getSettings(), el.dataset.optionId)) {
        state.selectedRuleDraftOptionId = null;
        state.ruleDraftInput = "";
        syncRuleDraftOverlay();
        return showToast("Diese Regel wurde inzwischen vom Admin deaktiviert.", "error");
      }
      const inputVal = $("#rule-draft-input")?.value ?? state.ruleDraftInput;
      return runSafeAction(el, () => pickRuleDraft(el.dataset.draftId, el.dataset.optionId, inputVal), "Regelwahl fehlgeschlagen.");
    }
    if (action === "blind-card-no-card") {
      return runSafeAction(el, () => applyBlindCardFallbackPenalty(el.dataset.historyId, el.dataset.playerId, el.dataset.caseId), "Strafpunkt konnte nicht gebucht werden.");
    }

    if (action === "sip-step") {
      const hid = el.dataset.holeId;
      const delta = Number(el.dataset.delta);
      const curr = getDraftSips(hid) ?? 0;
      setDraftSips(hid, Math.max(0, curr + delta));
      renderActiveGameTab();
      return;
    }

    if (action === "open-confirm-lock") {
      const hid = el.dataset.holeId;
      const skipped = el.dataset.skipped === "1";
      const isLateCatchup = el.dataset.lateCatchup === "1";
      const sips = getDraftSips(hid) ?? 0;
      if (!skipped && sips < 1) return showToast("Mind. 1 Schluck wählen.", "error");
      return openConfirmLockModal(hid, { actualSips: sips, skipped, isLateCatchup });
    }

    if (action === "confirm-lock-score") {
      const hid = el.dataset.holeId;
      const skipped = el.dataset.skipped === "1";
      const isLateCatchup = el.dataset.lateCatchup === "1";
      const sips = Number(el.dataset.sips) || 0;
      const savePromise = runSafeAction(el, () => lockScore(hid, { actualSips: sips, skipped, isLateCatchup }), "Score konnte nicht gespeichert werden.");
      if (state.online === false) {
        closeModal();
        void savePromise;
      } else if (await savePromise) closeModal();
      return;
    }

    if (action === "force-eval-hole") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      return runSafeAction(el, () => evaluateHoleIfReady(el.dataset.holeId, true), "Loch konnte nicht ausgewertet werden.");
    }
    if (action === "admin-edit-score" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Korrigieren im Admin-Tab wieder öffnen.", "error");
      return openAdminEditScoreModal(el.dataset.holeId || null, el.dataset.playerId || null);
    }

    // FIFO-Regelboard
    if (action === "activate-queued-now" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      return runSafeAction(el, () => activateQueuedRuleIfDue(null, { forceNow: true }), "Konnte wartende Regel nicht aktivieren.");
    }

    if (action === "draw-fifo-rule") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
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
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      if (!state.isHost && effectivePlayerId() !== getLatestRuleChooserId()) {
        return showToast("Nur Loch-Boss oder Host darf überspringen.", "error");
      }
      return skipHoleRuleStep(el.dataset.holeId);
    }
    if (action === "fifo-activate-manual" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      return activateFifoRule({ manualRuleId: el.dataset.ruleId, holeId: null });
    }
    if (action === "toggle-rule-enabled" && state.isHost) {
      return toggleRuleEnabled(el.dataset.ruleId, el);
    }
    if (action === "rule-pool-options" && state.isHost) {
      return toggleRuleEnabled(el.dataset.ruleId, el);
    }
    if (action === "fifo-remove" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      return removeFifoRule(el.dataset.uid);
    }
    if (action === "toggle-fifo-pool") {
      state.showAllFifoPool = !state.showAllFifoPool;
      renderRulesTab();
      return;
    }
    if (action === "thumb-rotate") {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      const rule = getActiveFifoList().find((item) => item.uid === el.dataset.uid);
      if (!rule) return;
      const holder = rule.thumbMasterId ? state.room.players?.[rule.thumbMasterId] : null;
      const inactive = !holder || holder.removed || holder.paused;
      if (!state.isHost && effectivePlayerId() !== rule.thumbMasterId && !inactive) {
        return showToast("Nur der aktuelle Daumen-Master oder Host darf weitergeben.", "error");
      }
      return rotateThumbMaster(el.dataset.uid);
    }
    if (action === "buddies-reroll" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      return rerollBuddyPairs(el.dataset.uid);
    }
    if (action === "tabu-reroll" && (state.isHost || effectivePlayerId() === getLatestRuleChooserId())) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      return rerollTabuWords(el.dataset.uid);
    }
    if (action === "tabu-edit" && (state.isHost || effectivePlayerId() === getLatestRuleChooserId())) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet (Lese-Modus).", "error");
      const item = getActiveFifoList().find((x) => x.uid === el.dataset.uid);
      return openTabuEditModal(el.dataset.uid, item?.tabuWords || []);
    }

    // Admin Spieler-Verwaltung & Switch
    if (action === "toggle-player-admin") {
      if (!state.isHost) {
        return showToast("Nur ein Admin darf Admin-Rechte verwalten.", "error");
      }
      return setPlayerAdmin(el.dataset.playerId, el.dataset.grant === "1");
    }
    if (action === "open-player-cleanup" && state.isHost) {
      return openPlayerCleanupModal(el.dataset.playerId);
    }
    if (action === "restore-player" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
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
      if (!state.room?.players?.[targetId] || state.room.players[targetId].removed) return;
      state.actingPlayerId = state.actingPlayerId === targetId ? null : targetId;
      renderAll();
      syncHandOverflowOverlay();
      syncCardChallengeOverlay();
      if (state.actingPlayerId) {
        const name = state.room.players?.[targetId]?.name || "Spieler";
        triggerFeedback("gold");
        showToast(`Du spielst jetzt als ${name}`, "success");
      }
      return;
    }
    if (action === "toggle-admin-players" && state.isHost) {
      state.adminPlayersExpanded = !state.adminPlayersExpanded;
      renderAdminTab();
      return;
    }
    if (action === "open-dresscode-modal" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      openDresscodeChecklistModal();
      return;
    }
    if (action === "toggle-dresscode" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p) return;
      const next = !p.dresscodeBonus;
      await runSafeAction(el, async () => {
        await fb.update(roomRef(`players/${pid}`), { dresscodeBonus: next });
        await addFeedAfterCommit("admin", `Dresscode-Bonus (−1) für ${p.name}: ${next ? "aktiviert" : "entfernt"}.`, true);
      }, "Dresscode-Bonus konnte nicht geändert werden.");
      return;
    }
    if (action === "toggle-pause" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p || !canManagePlayerStatus(pid)) {
        return showToast("Dieser Spieler kann nicht pausiert werden.", "error");
      }
      const next = !p.paused;
      await runSafeAction(el, async () => {
        const updates = { [`players/${pid}/paused`]: next };
        if (next) {
          for (const [cid, ch] of Object.entries(state.room?.cardChallenges || {})) {
            if (ch && ch.status === "pending" && ch.targetId === pid) {
              updates[`cardChallenges/${cid}`] = null;
            }
          }
        }
        await fb.update(roomRef(), updates);
        await addFeed("admin", `${p.name} wurde ${next ? "pausiert" : "reaktiviert"}.`, true);
        if (next && !isTournamentFinished()) {
          const openHole = getSortedHoles(state.room).find((x) => !x.evaluated) || null;
          if (openHole) await evaluateHoleIfReady(openHole.id, false);
        }
      }, "Spielerstatus konnte nicht geändert werden.");
      return;
    }
    if (action === "remove-player" && state.isHost) {
      if (isTournamentFinished()) return showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
      const pid = el.dataset.playerId;
      const p = state.room.players?.[pid];
      if (!p || !canRemovePlayer(pid)) {
        return showToast("Dieser Spieler darf nicht durch dich entfernt werden.", "error");
      }
      const confirmed = await confirmCriticalAction({
        title: `${p.name} entfernen?`,
        message: `„${p.name}“ wird aus der aktiven Turnier-Wertung entfernt.`,
        secondTitle: "Spieler wirklich entfernen?",
        secondMessage: `Bist du sicher, dass „${p.name}“ aus der laufenden Runde entfernt werden soll?`,
        confirmText: "Endgültig entfernen"
      });
      if (!confirmed) return;
      if (!state.isHost || !canRemovePlayer(pid)) {
        showToast("Admin-Rechte oder Berechtigung fehlen.", "error");
        return;
      }
      await runSafeAction(el, async () => {
        const updates = {
          [`players/${pid}/removed`]: true,
          [`players/${pid}/paused`]: true,
          [`players/${pid}/isAdmin`]: false,
          [`players/${pid}/backupToken`]: null,
          [`players/${pid}/activeDeviceToken`]: null,
          [`players/${pid}/pendingBunkerCard`]: null
        };
        for (const [cid, ch] of Object.entries(state.room?.cardChallenges || {})) {
          if (ch && ch.status === "pending" && ch.targetId === pid) {
            updates[`cardChallenges/${cid}`] = null;
          }
        }
        await fb.update(roomRef(), updates);
        if (state.actingPlayerId === pid) state.actingPlayerId = null;
        await addFeed("admin", `${p.name} wurde vom Host entfernt.`, true);
        if (!isTournamentFinished()) {
          const openHole = getSortedHoles(state.room).find((x) => !x.evaluated) || null;
          if (openHole) await evaluateHoleIfReady(openHole.id, false);
        }
      }, "Spieler konnte nicht entfernt werden.");
      return;
    }
  });

  document.addEventListener("change", async (e) => {
    if (!(e.target instanceof Element)) return;
    const t = e.target;
    if (!state.isHost || isTournamentFinished()) {
      const lockMsg = !state.isHost ? "Admin-Rechte fehlen." : "Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.";
      if (t.dataset.action === "toggle-dresscode-checkbox") {
        const pid = t.dataset.playerId;
        t.checked = Boolean(state.room?.players?.[pid]?.dresscodeBonus);
        return showToast(lockMsg, "error");
      }
      if (t.dataset.setting === "fifoMaxRules") {
        t.value = String(state.room?.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules);
        if (isTournamentFinished()) showToast(lockMsg, "error");
      } else if (t.dataset.setting === "petzMode") {
        t.value = state.room?.settings?.petzMode ?? DEFAULT_SETTINGS.petzMode;
        if (isTournamentFinished()) showToast(lockMsg, "error");
      } else if (t.dataset.settingToggle) {
        const key = t.dataset.settingToggle;
        t.checked = Boolean(state.room?.settings?.[key] ?? DEFAULT_SETTINGS[key]);
        if (isTournamentFinished()) showToast(lockMsg, "error");
      } else if (t.id === "toggle-route-lock") {
        t.checked = Boolean(state.room?.meta?.routeLocked);
        if (isTournamentFinished()) showToast(lockMsg, "error");
      }
      return;
    }
    if (t.dataset.action === "toggle-dresscode-checkbox") {
      const pid = t.dataset.playerId;
      const p = state.room?.players?.[pid];
      if (!p || p.removed) {
        t.checked = Boolean(p?.dresscodeBonus);
        return;
      }
      const next = Boolean(t.checked);
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef(`players/${pid}`), { dresscodeBonus: next });
        await addFeedAfterCommit("admin", `Dresscode-Bonus (−1) für ${p.name}: ${next ? "aktiviert" : "entfernt"}.`, true);
      }, "Dresscode-Bonus konnte nicht geändert werden.");
      if (!saved) t.checked = Boolean(p.dresscodeBonus);
      return;
    }
    if (t.dataset.setting === "fifoMaxRules") {
      const newLimit = Number(t.value);
      let latestRoom;
      try {
        latestRoom = (await fb.get(roomRef())).val();
      } catch (error) {
        t.value = String(state.room?.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules);
        showToast("Aktive FIFO-Regeln konnten nicht geprüft werden.", "error");
        return;
      }
      const oldLimit = Number(latestRoom?.settings?.fifoMaxRules ?? DEFAULT_SETTINGS.fifoMaxRules);
      const currentActive = toArray(latestRoom?.fifo?.active);
      if (newLimit === 0 && (latestRoom?.ruleDraft || latestRoom?.queuedRule || currentActive.length > 0)) {
        const ok = await confirmCriticalAction({
          title: "Zusatzregeln ausschalten?",
          message: "Offene Regelwahl, wartende Regel und aktive FIFO-Regeln werden entfernt.",
          secondTitle: "Zusatzregeln wirklich komplett ausschalten?",
          secondMessage: "Alle aktuell aktiven und wartenden Zusatzregeln werden sofort gelöscht.",
          confirmText: "Endgültig ausschalten"
        });
        if (!ok) {
          t.value = String(oldLimit);
          return;
        }
        if (!state.isHost) {
          t.value = String(oldLimit);
          showToast("Admin-Rechte fehlen.", "error");
          return;
        }
        const saved = await runSafeAction(t, async () => {
          const tx = await fb.runTransaction(roomRef(), (curr) => {
            if (!curr) return curr;
            curr.settings = curr.settings || {};
            curr.settings.fifoMaxRules = 0;
            curr.ruleDraft = null;
            curr.queuedRule = null;
            curr.fifo = { ...(curr.fifo || {}), active: [] };
            return curr;
          });
          if (!tx.committed) throw new Error("FIFO-Einstellung konnte nicht gespeichert werden.");
        }, "FIFO-Einstellung konnte nicht gespeichert werden.");
        if (!saved) {
          t.value = String(oldLimit);
        } else {
          hideRuleDraftOverlay();
          await addFeedAfterCommit("admin", "Zusatzregeln ausgeschaltet (offene Regelwahl, wartende und aktive Regeln entfernt).", true);
        }
        return;
      }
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
        let removedCount = 0;
        let rulesChanged = false;
        const confirmedRuleIds = currentActive.map((rule) => rule.uid);
        const saved = await runSafeAction(t, async () => {
          const tx = await fb.runTransaction(roomRef(), (curr) => {
            if (!curr) return curr;
            const activeRules = toArray(curr.fifo?.active);
            if (activeRules.map((rule) => rule.uid).join("|") !== confirmedRuleIds.join("|")) {
              rulesChanged = true;
              return;
            }
            if (activeRules.length > newLimit) {
              removedCount = activeRules.length - newLimit;
              curr.fifo = curr.fifo || {};
              curr.fifo.active = newLimit === 0 ? [] : activeRules.slice(-newLimit);
            }
            curr.settings = curr.settings || {};
            curr.settings.fifoMaxRules = newLimit;
            return curr;
          });
          if (!tx.committed) throw new Error(
            rulesChanged ? "FIFO-Regeln wurden inzwischen geändert. Bitte erneut versuchen." : "FIFO-Einstellung konnte nicht gespeichert werden."
          );
        }, "FIFO-Einstellung konnte nicht gespeichert werden.");
        if (!saved) t.value = String(oldLimit);
        else await addFeedAfterCommit("admin", `FIFO-Regel-Limit auf ${newLimit} gesenkt (${removedCount} älteste entfernt).`, true);
        return;
      }
      const saved = await runSafeAction(t, async () => {
        await fb.update(roomRef("settings"), { fifoMaxRules: newLimit });
      }, "FIFO-Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.value = String(oldLimit);
      else await addFeedAfterCommit("admin", `FIFO-Regel-Limit geändert auf: ${newLimit}.`, true);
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
      }, "Petz-Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.value = oldValue;
      else await addFeedAfterCommit("admin", `Petz-Modus geändert auf: ${newValue}.`, true);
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
      }, "Einstellung konnte nicht gespeichert werden.");
      if (!saved) t.checked = oldValue;
      else await addFeedAfterCommit("admin", `Einstellung ${key}: ${newValue ? "an" : "aus"}.`, true);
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
      }, "Routenstatus konnte nicht gespeichert werden.");
      if (!saved) t.checked = oldValue;
      else await addFeedAfterCommit("admin", `Route ${newValue ? "gesperrt" : "entsperrt"}.`, true);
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
  if (
    "serviceWorker" in navigator &&
    (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  ) {
    const registerSw = () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    };
    if (document.readyState === "complete") {
      registerSw();
    } else {
      window.addEventListener("load", registerSw, { once: true });
    }
  }
  renderRejoinJoinUI();
  $("#create-code").value = generateRoomCode();

  try {
    const savedTab = localStorage.getItem(LS_TAB);
    if (savedTab && ["hole", "route", "scorecard", "cards", "rules", "admin"].includes(savedTab)) state.tab = savedTab;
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

  const existingSession = readJson(LS_SESSION, null);
  if (urlRoom && urlPlayer) {
    if (!urlToken && existingSession?.roomCode === urlRoom && existingSession?.playerId &&
        (existingSession.playerId === urlPlayer || isRoomHost(urlRoom, existingSession.playerId))) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("player");
      cleanUrl.searchParams.delete("token");
      window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
    } else {
    if (!/^[A-Za-z0-9_-]+$/.test(urlPlayer)) {
      await redirectBackupLinkToRejoin(urlRoom, urlPlayer);
      return;
    }
    try {
      const roomSnap = await fb.get(fb.ref(fb.db, `rooms/${urlRoom}`));
      const room = roomSnap.val();
      const roomMeta = room?.meta;
      const player = room?.players?.[urlPlayer];
      const tokenIsValid = Boolean(player && urlToken && player.backupToken && player.backupToken === urlToken);
      if (!roomMeta || !tokenIsValid) {
        await redirectBackupLinkToRejoin(urlRoom, urlPlayer);
        return;
      }
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("player");
      cleanUrl.searchParams.delete("token");
      window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
      if (player.removed) {
        setAuthError("Dieses Spielerprofil wurde entfernt. Bitte den Host um Wiederherstellung bitten.");
        return;
      }
      if (urlPlayer === roomMeta.hostPlayerId) {
        $("#host-code").value = urlRoom;
        $("[data-auth-tab='host']")?.click();
        showToast("Backup-Link des Haupt-Hosts: Bitte mit der Admin-PIN anmelden.", "error");
        return;
      }
      if (player.isAdmin) {
        await redirectBackupLinkToRejoin(
          urlRoom,
          urlPlayer,
          "Co-Admin-Gerätewechsel bitte über eine Freigabe oder die Admin-PIN durchführen."
        );
        return;
      }
      await fb.update(fb.ref(fb.db, `rooms/${urlRoom}/players/${urlPlayer}`), {
        activeDeviceToken: getDeviceToken()
      });
      state.playerId = urlPlayer;
      state.isPinHost = false;
      state.backupLinkSession = true;
      syncHostStatus({ announce: false });
      await subscribeRoom(urlRoom);
      showToast("Profil per Backup-Link wiederhergestellt", "success");
      return;
    } catch (error) {
      console.error("Backup-Link konnte nicht geprüft werden:", error);
      showToast("Backup-Link konnte nicht geprüft werden. Verbindung prüfen.", "error");
      return;
    }
    }
  }

  if (urlRoom) $("#join-code").value = urlRoom;

  const session = readJson(LS_SESSION, null);
  if (session?.roomCode && session?.playerId && (!urlRoom || urlRoom === session.roomCode)) {
    state.playerId = session.playerId;
    state.isPinHost = false;
    state.backupLinkSession = Boolean(session.backupLinkSession);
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

function showRuleDisableChoiceModal(ruleTitle, { isActiveNow = false, activeSlot = 1, maxSlots = 2, isQueuedNow = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(choice);
    };
    const stateDesc = isActiveNow
      ? `Diese Regel ist aktuell <strong>im Spiel</strong>${maxSlots > 0 ? ` (Slot ${escapeHtml(String(activeSlot))}/${escapeHtml(String(maxSlots))})` : ""}. Wie möchtest du vorgehen?`
      : isQueuedNow
        ? "Diese Regel <strong>wartet auf Aktivierung</strong>. Wie möchtest du vorgehen?"
        : "Diese Regel ist aktuell aktiv. Wie möchtest du vorgehen?";
    openModal({
      title: `„${ruleTitle}“ deaktivieren`,
      onClose: () => finish("cancel"),
      bodyHtml: `
        <p class="text-sm muted">${stateDesc}</p>
        <div class="rule-choice-stack">
          <button type="button" class="btn btn-secondary rule-choice-btn" id="rdc-future">
            <strong>Nur künftig sperren</strong>
            <span>Bleibt jetzt aktiv, wird nicht mehr gezogen</span>
          </button>
          <button type="button" class="btn btn-danger rule-choice-btn" id="rdc-remove">
            <strong>Sofort entfernen &amp; sperren</strong>
            <span>Sofort beenden &amp; aus dem Pool nehmen</span>
          </button>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" id="rdc-cancel">Abbrechen</button>`,
      onMount: (root) => {
        $("#rdc-cancel", root)?.addEventListener("click", () => finish("cancel"));
        $("#rdc-future", root)?.addEventListener("click", () => finish("future_only"));
        $("#rdc-remove", root)?.addEventListener("click", () => finish("remove_and_disable"));
      }
    });
  });
}

async function toggleRuleEnabled(ruleId, triggerBtn = null) {
  if (!state.isHost) {
    showToast("Nur ein Admin darf Regeln schalten.", "error");
    return false;
  }
  if (isTournamentFinished()) {
    showToast("Turnier ist beendet — zum Ändern im Admin-Tab wieder öffnen.", "error");
    return false;
  }
  const def = getFifoRule(ruleId);
  if (!def) return false;
  const settings = getSettings();
  const currentlyEnabled = isRuleEnabled(settings, ruleId);
  const nextEnabled = !currentlyEnabled;

  let removeActiveToo = false;
  if (!nextEnabled) {
    const activeList = getActiveFifoList();
    const activeIdx = activeList.findIndex((r) => r.ruleId === ruleId);
    const isActiveNow = activeIdx !== -1;
    const isQueuedNow = state.room?.queuedRule?.ruleId === ruleId;
    if (isActiveNow || isQueuedNow) {
      const choice = await showRuleDisableChoiceModal(def.title, {
        isActiveNow,
        activeSlot: activeIdx + 1,
        maxSlots: Number(settings.fifoMaxRules) || 0,
        isQueuedNow
      });
      if (choice === "cancel") return false;
      removeActiveToo = choice === "remove_and_disable";
    }
  }

  const prevDisabledMap = { ...(state.room?.settings?.disabledRuleIds || {}) };
  return runSafeAction(triggerBtn, async () => {
    try {
      const tx = await fb.runTransaction(roomRef(), (curr) => {
        if (!curr) return curr;
        curr.settings = curr.settings || {};
        curr.settings.disabledRuleIds = curr.settings.disabledRuleIds || {};
        if (nextEnabled) {
          delete curr.settings.disabledRuleIds[ruleId];
        } else {
          curr.settings.disabledRuleIds[ruleId] = true;
        }
        if (removeActiveToo) {
          const activeList = toArray(curr.fifo?.active);
          curr.fifo = { ...(curr.fifo || {}), active: activeList.filter((r) => r.ruleId !== ruleId) };
          if (curr.queuedRule?.ruleId === ruleId) curr.queuedRule = null;
        }
        return curr;
      });
      if (!tx.committed) throw new Error("Regel-Status konnte nicht gespeichert werden.");
      await addFeedAfterCommit(
        "rule",
        nextEnabled
          ? `Regel im Pool wieder aktiviert: „${def.title}“.`
          : `Regel im Pool deaktiviert: „${def.title}“${removeActiveToo ? " (sofort entfernt)" : ""}.`,
        true
      );
      showToast(nextEnabled ? `Aktiv: ${def.title}` : `Aus: ${def.title}`, "success");
      return true;
    } catch (error) {
      // Rollback des lokalen Zustands bei Fehler
      if (state.room?.settings) state.room.settings.disabledRuleIds = prevDisabledMap;
      renderAll();
      throw error;
    }
  }, "Regel-Status konnte nicht gespeichert werden.");
}
