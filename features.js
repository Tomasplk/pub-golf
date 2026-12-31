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
  MAX_VIOLATIONS_PER_RULE_PER_HOLE,
  cryptoPick,
  cryptoRandInt,
  getDrinkMeta,
  getCurrentRuleHoleId,
  countPlayerRuleViolationsAtHole,
  isRuleEnabled,
  getFifoRuleDisplayTitle,
  getInitials,
  buildPlayerShortCodes,
  escapeHtml,
  toArray
} from "./data.js?v=20261231m";

function syncConfirmBodyModalLock() {
  const isOpen = (id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains("hidden"));
  };
  const anyOpen = isOpen("modal-root") || isOpen("court-modal-root") || isOpen("rule-draft-root") || isOpen("gathering-modal-root") || isOpen("finale-modal-root") || isOpen("hand-overflow-root") || isOpen("card-challenge-root") || Boolean(document.getElementById("confirm-overlay"));
  document.body.classList.toggle("modal-open", anyOpen);
}

let activeConfirmResolve = null;

export function closeConfirmOverlay(result = false) {
  const el = document.getElementById("confirm-overlay");
  if (el) el.remove();
  syncConfirmBodyModalLock();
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
    syncConfirmBodyModalLock();
    const focusTarget = overlay.querySelector(danger ? '[data-confirm="no"]' : '[data-confirm="yes"]');
    if (focusTarget) focusTarget.focus();
  });
}

export async function confirmCriticalAction({
  title = "Kritische Aktion",
  message = "Möchtest du diese Aktion wirklich ausführen?",
  secondTitle = "Wirklich sicher?",
  secondMessage = "Bitte bestätige ein zweites Mal, um diese Aktion endgültig auszuführen.",
  confirmText = "Endgültig ausführen",
  cancelText = "Abbrechen"
} = {}) {
  const step1 = await confirmAction({
    title,
    message,
    confirmText: "Weiter…",
    cancelText,
    danger: true
  });
  if (!step1) return false;
  return confirmAction({
    title: secondTitle,
    message: secondMessage,
    confirmText,
    cancelText,
    danger: true
  });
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

  const candidates = getRoomPlayersArray(room).filter((player) => !player.removed && !player.paused && !excludeIds.includes(player.id));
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
          <button type="button" class="player-pick-btn" data-pick-player-id="${escapeHtml(String(player.id))}">
            <span style="display:flex;align-items:center;gap:10px;">
              <span class="player-pick-avatar">${escapeHtml(getInitials(player.name))}</span>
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
  const activeRules = Array.isArray(activeRulesRaw) ? activeRulesRaw : Object.values(activeRulesRaw);

  const seenKeys = new Set();
  const activeItems = activeRules
    .filter(Boolean)
    .map((rule, idx) => {
      const ruleId = rule.ruleId || rule.id;
      const definition = FIFO_RULES.find((item) => item.id === ruleId) || null;
      const baseId = definition?.id || ruleId || "legacy";
      let instanceKey = null;
      if (definition?.repeatable) {
        const tabuArr = toArray(rule.tabuWords);
        const textFallback = tabuArr.length > 0
          ? tabuArr.map((w) => String(w || "").trim().toLowerCase()).filter(Boolean).sort().join(",")
          : String(rule.customText || "").trim().toLowerCase().replace(/\s+/g, " ");
        instanceKey = rule.uid || textFallback || String(idx);
      }
      const key = instanceKey ? `fifo:${baseId}:${instanceKey}` : `fifo:${baseId}`;
      if (seenKeys.has(key)) return null;
      seenKeys.add(key);
      return {
        value: instanceKey ? `active:${baseId}:${instanceKey}` : `active:${baseId}`,
        label: getFifoRuleDisplayTitle(rule),
        ruleKey: key,
        kind: "wheel",
        requiresNote: false
      };
    })
    .filter(Boolean);

  const presetItems = WHEEL_VIOLATION_PRESETS.map((violation) => ({
    value: `preset:${violation.id}`,
    ruleKey: `preset:${violation.id}`,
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
  showToast,
  runSafeAction,
  hasActiveYellowCard,
  bookCourtHistoryEntry,
  triggerWheelCourtCase,
  preselectedPlayerId = null
} = {}) {
  if (
    !state ||
    typeof getRoomPlayersArray !== "function" ||
    typeof openModal !== "function" ||
    typeof closeModal !== "function" ||
    typeof runSafeAction !== "function" ||
    typeof hasActiveYellowCard !== "function" ||
    typeof bookCourtHistoryEntry !== "function" ||
    typeof triggerWheelCourtCase !== "function"
  ) {
    throw new TypeError("openReportViolationModal benötigt die App-Abhängigkeiten.");
  }

  const players = getRoomPlayersArray().filter((player) => !player.removed && !player.paused);
  const directOnly = state.room?.settings?.petzMode === "direct_only";
  if (state.room?.settings?.petzMode === "off") {
    showToast?.("Petzen ist in diesem Raum deaktiviert.", "error");
    return;
  }
  if (!players.length) {
    openModal({
      title: directOnly ? "Verstoß melden (Direkt-Entscheidung)" : "Verstoß melden (Glücksrad)",
      bodyHtml: `<div class="empty-state">Aktuell keine aktiven Spieler verfügbar.</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
    });
    return;
  }


  const { activeItems, presetItems } = getWheelViolationOptions(state);
  const allItems = [...activeItems, ...presetItems];
  const playerOptions = players
    .map((player) => `<option value="${escapeHtml(player.id)}" ${preselectedPlayerId && player.id === preselectedPlayerId ? "selected" : ""}>${escapeHtml(player.name)}${hasActiveYellowCard(player.id) ? " (🟡 Gelbe Karte)" : ""}</option>`)
    .join("");

  const activeGroup = activeItems.length
    ? `    <optgroup label="Aktive Zusatzregeln (${directOnly ? "Direkt-Entscheidung" : "Glücksrad"})">
         ${activeItems.map((item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`).join("")}
       </optgroup>`
    : "";
  const presetGroup = `
    <optgroup label="Allgemeine Verstöße (${directOnly ? "Direkt-Entscheidung" : "Glücksrad"})">
      ${presetItems.map((item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`).join("")}
    </optgroup>
  `;

  openModal({
    title: directOnly ? "Verstoß melden (Direkt-Entscheidung)" : "Verstoß melden (Glücksrad)",
    bodyHtml: `
      <div class="text-xs dim" style="margin-bottom:10px;">
        Hier stehen nur Verstöße für ${directOnly ? "die Direkt-Entscheidung des Hosts" : "das Glücksrad"} (Limit: <strong>max. ${MAX_VIOLATIONS_PER_RULE_PER_HOLE}× pro Spieler, Regel &amp; Loch</strong>).
        ${directOnly
          ? "Im Direkt-Modus werden keine neuen Gelben Karten gezogen."
          : "1. Gelbe Karte = Verwarnung (0 Pkt). Erst eine 2. Gelbe Karte auf dem Glücksrad gibt +2 Pkt und setzt die Verwarnung zurück."}
        Fix-Strafen liegen im separaten Admin-Menü.
      </div>
      <label class="field-label" for="report-player">Wen hat's erwischt?</label>
      <select id="report-player" class="input">${playerOptions}</select>

      <label class="field-label" for="report-reason" style="margin-top:10px;">Welcher Verstoß?</label>
      <select id="report-reason" class="input">${activeGroup}${presetGroup}</select>

      <div id="report-note-wrap" style="display:none;margin-top:10px;">
        <label class="field-label" for="report-note">Kurze Beschreibung (optional)</label>
        <input id="report-note" type="text" class="input" maxlength="80" placeholder="Optional: kurz beschreiben (sonst am Tisch klären)" />
      </div>

      <div id="report-limit-box" class="report-status-box mt-2"></div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="report-submit-btn" class="btn btn-danger-solid">${directOnly ? "Meldung senden" : "Alarm auslösen"}</button>
    `
  });

  const playerEl = document.getElementById("report-player");
  const reasonEl = document.getElementById("report-reason");
  const noteWrap = document.getElementById("report-note-wrap");
  const noteEl = document.getElementById("report-note");
  const limitBox = document.getElementById("report-limit-box");
  const submitBtn = document.getElementById("report-submit-btn");
  const getSelectionState = () => {
    const holeId = getCurrentRuleHoleId(state.room);
    const target = players.find((player) => player.id === playerEl?.value) || null;
    const picked = allItems.find((item) => item.value === reasonEl?.value) || null;
    const note = noteEl?.value?.trim() || "";
    const effectiveRuleKey = picked?.requiresNote
      ? (note ? `custom:${note.toLowerCase().replace(/\s+/g, " ")}` : "preset:other_wheel")
      : (picked?.ruleKey || null);
    const count = target && effectiveRuleKey
      ? countPlayerRuleViolationsAtHole(state.room, target.id, effectiveRuleKey, holeId)
      : 0;
    const limitReached = Boolean(effectiveRuleKey && count >= MAX_VIOLATIONS_PER_RULE_PER_HOLE);
    const missingNote = false;
    const yellowActive = target ? hasActiveYellowCard(target.id) : false;
    return { target, picked, note, effectiveRuleKey, count, limitReached, missingNote, yellowActive, holeId };
  };

  const syncReportState = () => {
    const sel = getSelectionState();
    const curHole = sel.holeId ? state.room?.holes?.[sel.holeId] : null;
    const dynHoleLabel = curHole
      ? `Loch ${curHole.order ?? curHole.number}: ${curHole.name}`
      : "Vor Turnierstart";
    if (noteWrap) noteWrap.style.display = sel.picked?.requiresNote ? "block" : "none";
    if (limitBox) {
      limitBox.classList.remove("is-limit", "is-yellow");
      if (sel.limitReached) {
        limitBox.classList.add("is-limit");
        limitBox.innerHTML = `<strong>Limit erreicht (${sel.count}/${MAX_VIOLATIONS_PER_RULE_PER_HOLE})</strong> · ${escapeHtml(dynHoleLabel)}: Dieser Spieler darf für diese Regel hier nicht erneut bestraft werden.`;
      } else if (sel.missingNote) {
        limitBox.textContent = "Bitte gib eine kurze Beschreibung für den sonstigen Verstoß ein.";
      } else if (sel.yellowActive) {
        limitBox.classList.add("is-yellow");
        limitBox.innerHTML = `🟡 1. Gelbe Karte aktiv · Dreht normal weiter (2. Gelbe = +2 Pkt) · ${escapeHtml(dynHoleLabel)} (${sel.count}/${MAX_VIOLATIONS_PER_RULE_PER_HOLE})`;
      } else {
        limitBox.textContent = `${dynHoleLabel} · Verstöße für diese Regel: ${sel.count}/${MAX_VIOLATIONS_PER_RULE_PER_HOLE}`;
      }
    }
    if (submitBtn) {
      submitBtn.disabled = !sel.target || !sel.picked || sel.limitReached || sel.missingNote;
      submitBtn.textContent = directOnly ? "Meldung senden" : "Alarm auslösen";
    }
  };

  playerEl?.addEventListener("change", syncReportState);
  reasonEl?.addEventListener("change", syncReportState);
  noteEl?.addEventListener("input", syncReportState);
  syncReportState();

  submitBtn?.addEventListener("click", async () => {
    const sel = getSelectionState();
    if (!sel.target || !sel.picked || sel.limitReached || sel.missingNote) return;

    const label = sel.picked.requiresNote ? (sel.note || "Sonstiger Verstoß") : sel.picked.label;
    const confirmed = await confirmAction({
      title: directOnly ? "Verstoß melden?" : "Gerichts-Alarm starten?",
      message: directOnly
        ? `„${label}“ gegen ${sel.target.name} an den Host zur Entscheidung melden (${sel.count + 1}/${MAX_VIOLATIONS_PER_RULE_PER_HOLE} an diesem Loch)?`
        : `Willst du „${label}“ gegen ${sel.target.name} melden (${sel.count + 1}/${MAX_VIOLATIONS_PER_RULE_PER_HOLE} an diesem Loch) und das Glücksrad auslösen?`,
      confirmText: directOnly ? "Meldung senden" : "Alarm auslösen",
      cancelText: "Abbrechen",
      danger: true
    });
    if (!confirmed) return;

    const latestSel = getSelectionState();
    if (!latestSel.target || !latestSel.picked) {
      syncReportState();
      return;
    }
    if (latestSel.effectiveRuleKey && latestSel.count >= MAX_VIOLATIONS_PER_RULE_PER_HOLE) {
      showToast?.("2×-Limit für diese Regel an diesem Loch inzwischen erreicht.", "error");
      syncReportState();
      return;
    }
    const latestLabel = latestSel.picked.requiresNote ? (latestSel.note || "Sonstiger Verstoß") : latestSel.picked.label;

    if (state.online === false) {
      showToast?.("Keine Verbindung – Verstoß konnte nicht gesendet werden.", "error");
      return;
    }
    const saved = await runSafeAction(submitBtn, async () => {
      return await triggerWheelCourtCase({
        targetId: latestSel.target.id,
        targetName: latestSel.target.name,
        reason: latestLabel,
        kind: "wheel",
        ruleKey: latestSel.effectiveRuleKey,
        holeId: latestSel.holeId
      });
    }, "Verstoß konnte nicht gespeichert werden. Bitte erneut versuchen.",
    (error) => showToast?.(error?.message || "Verstoß konnte nicht gespeichert werden.", "error"));
    if (saved) closeModal();
  });
}

export function openFixedPenaltyModal({
  state,
  getRoomPlayersArray,
  openModal,
  closeModal,
  showToast,
  runSafeAction,
  bookCourtHistoryEntry,
  preselectedPlayerId = null
} = {}) {
  if (
    typeof getRoomPlayersArray !== "function" ||
    typeof openModal !== "function" ||
    typeof closeModal !== "function" ||
    typeof runSafeAction !== "function" ||
    typeof bookCourtHistoryEntry !== "function"
  ) {
    throw new TypeError("openFixedPenaltyModal benötigt die App-Abhängigkeiten.");
  }

  const players = getRoomPlayersArray().filter((player) => !player.removed);
  const directOnly = state?.room?.settings?.petzMode === "direct_only";
  if (state?.room?.settings?.fixPenaltiesEnabled === false) {
    showToast?.("Fix-Strafen sind in diesem Raum deaktiviert.", "error");
    return;
  }
  if (!players.length) {
    openModal({
      title: directOnly ? "Fix-Strafe buchen (direkt)" : "Fix-Strafe buchen (kein Rad)",
      bodyHtml: `<div class="empty-state">Aktuell keine Spieler verfügbar.</div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-action="close-modal">Schließen</button>`
    });
    return;
  }
  openModal({
    title: directOnly ? "Fix-Strafe buchen (direkt)" : "Fix-Strafe buchen (kein Rad)",
    bodyHtml: `
      <div class="text-xs dim" style="margin-bottom:12px;">
        Wird direkt ${directOnly ? "ohne Alarm" : "ohne Alarm und ohne Glücksrad"} in der Gerichts-Historie verbucht.
        <br />Hinweis: Volles Glas verschüttet (Deckel + 3), absichtlich umgeworfen (Deckel + 3) und Kulanz-Skip (Deckel) ersetzen den Loch-Score — das setzt du über einen Tipp auf den <strong>Spieler-Kreis am Loch → „Score setzen / korrigieren“</strong>.
      </div>
      <label class="field-label" for="fixed-player">Spieler</label>
      <select id="fixed-player" class="input">
        ${players.map((player) => `<option value="${escapeHtml(player.id)}" ${preselectedPlayerId && player.id === preselectedPlayerId ? "selected" : ""}>${escapeHtml(player.name)}${player.paused ? " (pausiert)" : ""}</option>`).join("")}
      </select>

      <label class="field-label" for="fixed-type" style="margin-top:10px;">Fix-Strafe</label>
      <select id="fixed-type" class="input">
        ${FIXED_PENALTIES.map((penalty) => `
          <option value="${escapeHtml(penalty.id)}">${escapeHtml(penalty.label)} (+${penalty.points} Pkt)</option>
        `).join("")}
      </select>
      <div id="fixed-shield-box" class="report-status-box mt-2" style="display:none;"></div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-action="close-modal">Abbrechen</button>
      <button type="button" id="fixed-submit-btn" class="btn btn-gold">Strafe einloggen</button>
    `
  });

  const getSpillShieldInfo = (player, penaltyId) => {
    if (!player || !["spill_1", "spill_2"].includes(penaltyId)) return null;
    const isSmallSpill = penaltyId === "spill_1";
    if (player.activeThisHole?.fehltrittRetter) return { type: "fehltritt_active", label: "🧻 Fehltritt-Retter (aktiv)" };
    if (isSmallSpill && player.activeThisHole?.mulliganManual) return { type: "mulligan_active", label: "🛡️ Mulligan (aktiv)" };
    const cards = toArray(player.handCards);
    if (cards.some((c) => c?.cardId === "fehltritt_retter")) return { type: "fehltritt_hand", label: "🧻 Fehltritt-Retter (auf der Hand)" };
    if (isSmallSpill && cards.some((c) => c?.cardId === "mulligan")) return { type: "mulligan_hand", label: "🛡️ Mulligan (auf der Hand)" };
    return null;
  };

  const playerSel = document.getElementById("fixed-player");
  const typeSel = document.getElementById("fixed-type");
  const shieldBox = document.getElementById("fixed-shield-box");
  const submitBtnEl = document.getElementById("fixed-submit-btn");

  const syncFixedShieldBox = () => {
    const target = players.find((p) => p.id === playerSel?.value);
    const shield = getSpillShieldInfo(target, typeSel?.value);
    if (!shieldBox) return;
    if (shield) {
      shieldBox.style.display = "block";
      shieldBox.classList.add("is-yellow");
      const autoActive = shield.type.endsWith("_active");
      shieldBox.innerHTML = autoActive
        ? `<strong>${escapeHtml(shield.label)}</strong>: Verschütten wird automatisch neutralisiert (0 Pkt, Schutz wird verbraucht).`
        : `<strong>${escapeHtml(shield.label)}</strong> vorhanden: Beim Einloggen kannst du den Schutz direkt anwenden (0 Pkt) oder normal buchen.`;
      if (submitBtnEl) submitBtnEl.textContent = autoActive ? "Mit Schutz verbuchen (0 Pkt)" : "Strafe prüfen…";
    } else {
      shieldBox.style.display = "none";
      shieldBox.classList.remove("is-yellow");
      if (submitBtnEl) submitBtnEl.textContent = "Strafe einloggen";
    }
  };
  playerSel?.addEventListener("change", syncFixedShieldBox);
  typeSel?.addEventListener("change", syncFixedShieldBox);
  syncFixedShieldBox();

  submitBtnEl?.addEventListener("click", async () => {
    const targetId = playerSel?.value;
    const penaltyId = typeSel?.value;
    const target = players.find((player) => player.id === targetId);
    const penalty = FIXED_PENALTIES.find((item) => item.id === penaltyId);
    if (!target || !penalty) return;

    const shield = getSpillShieldInfo(target, penalty.id);
    let useSpillShield = false;
    if (shield?.type.endsWith("_active")) {
      const confirmed = await confirmAction({
        title: "Verschütten durch Schutz neutralisieren?",
        message: `${target.name} hat ${shield.label} aktiv — „${penalty.label}“ wird auf 0 Punkte neutralisiert und der Schutz verbraucht.`,
        confirmText: "Ja, mit 0 Pkt verbuchen",
        cancelText: "Abbrechen"
      });
      if (!confirmed) return;
      useSpillShield = true;
    } else if (shield?.type.endsWith("_hand")) {
      const wantShield = await confirmAction({
        title: "Schutzkarte gegen Verschütten einsetzen?",
        message: `${target.name} hat ${shield.label}. Soll diese Karte jetzt verbraucht werden, um „${penalty.label}“ (+${penalty.points}) auf 0 Punkte zu neutralisieren?`,
        confirmText: "Ja, Karte nutzen (0 Pkt)",
        cancelText: "Nein, normal +Pkt buchen"
      });
      if (wantShield) {
        useSpillShield = true;
      } else {
        const confirmedNormal = await confirmAction({
          title: "Fix-Strafe ohne Schutz einloggen",
          message: `${target.name}: „${penalty.label}“ (+${penalty.points} Punkt${penalty.points === 1 ? "" : "e"}${directOnly ? "" : ", kein Rad"}) verbindlich verbuchen?`,
          confirmText: "Ja, verbuchen",
          cancelText: "Abbrechen"
        });
        if (!confirmedNormal) return;
      }
    } else {
      const confirmed = await confirmAction({
        title: "Fix-Strafe einloggen",
        message: `${target.name}: „${penalty.label}“ (+${penalty.points} Punkt${penalty.points === 1 ? "" : "e"}${directOnly ? "" : ", kein Rad"}) verbindlich verbuchen?`,
        confirmText: "Ja, verbuchen",
        cancelText: "Abbrechen"
      });
      if (!confirmed) return;
    }

    if (state?.online === false) {
      showToast?.("Keine Verbindung – Fix-Strafe konnte nicht gespeichert werden.", "error");
      return;
    }
    const submitHoleId = state?.room ? getCurrentRuleHoleId(state.room) : "pre_game";
    const saved = await runSafeAction(submitBtnEl, () => bookCourtHistoryEntry({
        playerId: target.id,
        playerName: target.name,
        reason: penalty.label,
        kind: "fixed",
        points: penalty.points,
        handicap: penalty.handicap || 0,
        ruleKey: `fixed:${penalty.id}`,
        holeId: submitHoleId,
        useSpillShield
      }), "Fix-Strafe konnte nicht gespeichert werden. Bitte erneut versuchen.",
      (error) => showToast?.(error?.message || "Fix-Strafe konnte nicht gespeichert werden.", "error"));
    if (saved) closeModal();
  });
}

/* =========================================================
   3-SCHRITTE-FLOW LEISTE (Check-in -> Trinken -> Auswerten)
========================================================= */
export function renderStepBar({ checkedIn, locked, evaluated }) {
  const steps = [
    { key: "checkin", num: 1, label: "Check-in", done: Boolean(checkedIn) },
    { key: "drink", num: 2, label: "Trinken", done: Boolean(locked) },
    { key: "eval", num: 3, label: "Auswerten", done: Boolean(evaluated) }
  ];

  const progress = evaluated ? 1 : locked ? 1 : checkedIn ? 0.5 : 0;

  // Erster offener Schritt gilt als aktiv
  let activeAssigned = false;
  const html = steps
    .map((s) => {
      let cls = "step-node";
      if (s.done) {
        cls += " is-done";
      } else if (!activeAssigned && !evaluated) {
        cls += " is-active";
        activeAssigned = true;
      } else {
        cls += " is-upcoming";
      }
      const dot = s.done ? "✓" : String(s.num);
      const inner = `<span class="step-dot" aria-hidden="true">${dot}</span><span class="step-label">${escapeHtml(s.label)}</span>`;
      return `<div class="${cls}">${inner}</div>`;
    })
    .join("");

  return `<div class="step-bar${evaluated ? " is-evaluated" : ""}" style="--step-progress:${progress};" aria-label="Ablauf am Loch">${html}</div>`;
}

/* =========================================================
   SPIELER-POSITIONEN (FÜR BEIDE KARTEN + STATUSLEISTE)
========================================================= */
export function computePlayerMapPositions(room, holes = []) {
  const playersMap = room?.players || {};
  const shortCodes = buildPlayerShortCodes(playersMap);
  const activePlayers = Object.entries(playersMap)
    .filter(([, p]) => p && !p.removed && !p.paused)
    .map(([id, p]) => ({ id, ...p }));

  const holeClusters = new Map();
  const transitClusters = new Map();
  const beforeStart = [];

  const currentOpenHole = holes.find((h) => !h.evaluated) || null;
  const notCheckedInCurrent = [];

  for (const p of activePlayers) {
    let latestIdx = -1;
    let latestLocked = false;
    for (let i = 0; i < holes.length; i += 1) {
      const h = holes[i];
      const hasCheckIn = Boolean(h.checkIns?.[p.id]);
      const sc = h.scores?.[p.id];
      const hasLocked = Boolean(sc && typeof sc === "object" && sc.locked !== false);
      if (hasCheckIn || hasLocked) {
        latestIdx = i;
        latestLocked = hasLocked;
      }
    }

    const baseInfo = {
      id: p.id,
      name: p.name || "Spieler",
      initials: shortCodes[p.id] || getInitials(p.name)
    };

    if (currentOpenHole) {
      const curSc = currentOpenHole.scores?.[p.id];
      const checkedCurrent = Boolean(
        currentOpenHole.checkIns?.[p.id] || (curSc && typeof curSc === "object" && curSc.locked !== false)
      );
      if (!checkedCurrent) {
        let statusLabel = "noch nicht gestartet";
        if (latestIdx >= 0) {
          const lh = holes[latestIdx];
          if (lh.evaluated && latestIdx < holes.length - 1) {
            statusLabel = `unterwegs → L${holes[latestIdx + 1].order ?? holes[latestIdx + 1].number ?? ""}`;
          } else {
            statusLabel = `noch an L${lh.order ?? lh.number ?? ""}`;
          }
        }
        notCheckedInCurrent.push({ ...baseInfo, statusLabel });
      }
    }

    if (latestIdx === -1) {
      beforeStart.push({ ...baseInfo, status: "before_start" });
      continue;
    }

    const h = holes[latestIdx];
    const hasNext = latestIdx < holes.length - 1;

    if (h.evaluated && hasNext) {
      const nextHole = holes[latestIdx + 1];
      const key = `${h.id}__${nextHole.id}`;
      if (!transitClusters.has(key)) {
        transitClusters.set(key, { fromIdx: latestIdx, toIdx: latestIdx + 1, fromHole: h, toHole: nextHole, players: [] });
      }
      transitClusters.get(key).players.push({ ...baseInfo, status: "transit" });
    } else {
      if (!holeClusters.has(h.id)) {
        holeClusters.set(h.id, { holeIdx: latestIdx, hole: h, players: [] });
      }
      holeClusters.get(h.id).players.push({
        ...baseInfo,
        status: latestLocked ? "locked" : h.evaluated ? "done" : "checked_in"
      });
    }
  }

  return {
    holeClusters,
    transitClusters: Array.from(transitClusters.values()),
    beforeStart,
    currentOpenHole,
    notCheckedInCurrent
  };
}

export function buildPlayerMapStatusStrip(room, holes, myPid) {
  if (!holes || holes.length === 0) return "";
  const pos = computePlayerMapPositions(room, holes);
  const current = pos.currentOpenHole;
  if (!current) return "";

  const atCurrent = pos.holeClusters.get(current.id)?.players || [];
  const inTransit = pos.transitClusters.flatMap((t) =>
    t.players.map((p) => ({ ...p, toOrder: t.toHole.order ?? t.toHole.number ?? "" }))
  );

  const renderName = (p, extra = "") => {
    const isMe = p.id === myPid;
    const mark = p.status === "locked" ? " ✓" : "";
    return `<span class="map-status-pill ${p.status === "locked" ? "is-locked" : p.status === "transit" ? "is-transit" : p.status === "pending" ? "is-pending" : "is-checked"} ${isMe ? "is-me" : ""}">${escapeHtml(p.name)}${mark}${extra ? ` ${escapeHtml(extra)}` : ""}</span>`;
  };
  const currentNum = current.order ?? current.number ?? "";

  return `
    <div class="map-status-strip">
      <div class="map-status-group">
        <span class="map-status-label">📍 L${escapeHtml(String(currentNum))} eingecheckt (${atCurrent.length}):</span>
        <div class="map-status-pills">
          ${atCurrent.length ? atCurrent.map((p) => renderName(p)).join("") : `<span class="text-xs dim">noch niemand</span>`}
        </div>
      </div>
      ${inTransit.length ? `
        <div class="map-status-group">
          <span class="map-status-label">🚶 Unterwegs (${inTransit.length}):</span>
          <div class="map-status-pills">
            ${inTransit.map((p) => renderName(p, `→ L${p.toOrder}`)).join("")}
          </div>
        </div>
      ` : ""}
      ${pos.notCheckedInCurrent.length ? `
        <div class="map-status-group">
          <span class="map-status-label">⏳ Noch offen für L${escapeHtml(String(currentNum))} (${pos.notCheckedInCurrent.length}):</span>
          <div class="map-status-pills">
            ${pos.notCheckedInCurrent.map((p) => renderName({ ...p, status: "pending" })).join("")}
          </div>
        </div>
      ` : ""}
      <div class="map-legend">
        <span><i class="legend-dot is-checked"></i>Eingecheckt</span>
        <span><i class="legend-dot is-locked"></i>Score fertig</span>
        <span><i class="legend-dot is-transit"></i>Unterwegs</span>
      </div>
    </div>
  `;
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
      ${opts.isViewed
        ? `<ellipse cx="16" cy="46" rx="14.5" ry="5.5" fill="none" stroke="#f3dd92" stroke-width="1.3" stroke-dasharray="3 2.5" />`
        : ""}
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

function renderSvgAvatarCluster(x, y, players, myPid, { align = "center", isTransit = false } = {}) {
  if (!players || players.length === 0) return "";
  const maxVisible = 3;
  const shown = players.slice(0, maxVisible);
  const overflow = players.length - shown.length;
  const step = 15;
  const totalCount = shown.length + (overflow > 0 ? 1 : 0);
  const totalW = (totalCount - 1) * step;
  const startX = align === "center" ? x - totalW / 2 : x;
  const tooltip = players.map((p) =>
    `${p.name} (${p.status === "locked" ? "Score fertig" : p.status === "transit" ? "unterwegs" : "eingecheckt"})`
  ).join(", ");

  const circles = shown.map((p, idx) => {
    const cx = startX + idx * step;
    const isMe = p.id === myPid;
    const fill = p.status === "locked"
      ? "#1f9d68"
      : isTransit
        ? "#b88f23"
        : "#236c9e";
    const stroke = isMe ? "#ffffff" : "#08110c";
    return `
      <g>
        <circle cx="${cx}" cy="${y}" r="9.5" fill="${fill}" stroke="${stroke}" stroke-width="${isMe ? "2.3" : "1.5"}" />
        <text x="${cx}" y="${y + 3.2}" text-anchor="middle" fill="#f8fbf9" font-size="7.5" font-weight="800" font-family="system-ui, -apple-system, sans-serif">${escapeHtml(p.initials)}</text>
      </g>
    `;
  }).join("");

  const moreBadge = overflow > 0
    ? `<g>
         <circle cx="${startX + shown.length * step}" cy="${y}" r="9.5" fill="#182b22" stroke="#d4af37" stroke-width="1.4" />
         <text x="${startX + shown.length * step}" y="${y + 3.2}" text-anchor="middle" fill="#f3dd92" font-size="7.5" font-weight="800" font-family="system-ui, -apple-system, sans-serif">+${overflow}</text>
       </g>`
    : "";

  const pillBg = isTransit
    ? `<rect x="${startX - 13}" y="${y - 13}" width="${totalW + 26}" height="26" rx="13" fill="rgba(16,28,22,0.9)" stroke="#d4af37" stroke-width="1.2" stroke-dasharray="3 2" />`
    : "";

  return `<g class="course-avatar-group"><title>${escapeHtml(tooltip)}</title>${pillBg}${circles}${moreBadge}</g>`;
}

export function buildCourseSvg(holes, viewedHoleId, myPid, room = null, opts = {}) {
  if (!holes || holes.length === 0) {
    return `<div class="empty-state" style="padding:18px;">Lege Löcher an oder wechsle auf „Karte“, um Pins zu setzen.</div>`;
  }
  const currentOpenHoleId = opts.currentOpenHoleId ?? (holes.find((h) => !h.evaluated)?.id || null);
  const currentOpenIdx = currentOpenHoleId ? holes.findIndex((h) => h.id === currentOpenHoleId) : -1;
  const canSelectFuture = opts.canSelectFuture !== false;

  const pos = computePlayerMapPositions(room, holes);
  const width = 600;
  const padX = 62;
  const count = holes.length;
  const rowHeight = count > 6 ? 98 : 104;
  const rows = Math.ceil(count / 4);
  const height = Math.max(148, rows * rowHeight + 40);
  const usableW = width - padX * 2;
  const stepX = usableW / 3;

  const points = holes.map((h, i) => {
    const row = Math.floor(i / 4);
    const colRaw = i % 4;
    const rowStart = row * 4;
    const colsInRow = Math.min(4, count - rowStart);
    const rowWidth = (colsInRow - 1) * stepX;
    const rowStartX = (width - rowWidth) / 2;
    const col = row % 2 === 0 ? colRaw : (colsInRow - 1) - colRaw;
    const x = colsInRow === 1 ? width / 2 : rowStartX + col * stepX;
    const wave = row % 2 === 0 ? (colRaw % 2 === 0 ? -9 : 11) : (colRaw % 2 === 0 ? 11 : -9);
    const y = 74 + row * rowHeight + wave;
    return { x, y, hole: h };
  });

  let pathD = `M ${points[0].x} ${points[0].y}`;
  const midpoints = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const isRowWrap = Math.abs(prev.x - curr.x) < 1;
    const cx = isRowWrap ? prev.x + (prev.x > width / 2 ? 36 : -36) : (prev.x + curr.x) / 2;
    const cy = isRowWrap ? (prev.y + curr.y) / 2 : prev.y - 18;
    pathD += ` Q ${cx} ${cy}, ${curr.x} ${curr.y}`;
    // Exakter Mittelpunkt der quadratischen Bézierkurve B(0.5)
    midpoints.push({
      x: 0.25 * prev.x + 0.5 * cx + 0.25 * curr.x,
      y: 0.25 * prev.y + 0.5 * cy + 0.25 * curr.y
    });
  }

  const nodesSvg = points
    .map(({ x, y, hole }, idx) => {
      const isLive = hole.id === currentOpenHoleId;
      const isViewed = hole.id === viewedHoleId;
      const isFuture = currentOpenIdx !== -1 && idx > currentOpenIdx;
      const isLockedForUser = !canSelectFuture && isFuture;
      const hasPin = Number.isFinite(hole.lat) && Number.isFinite(hole.lng);
      const safeName = String(hole.name || "Loch");
      const shortName = safeName.length > 13 ? `${safeName.slice(0, 12)}…` : safeName;
      const categoryLabel = hole.category || getDrinkMeta(hole.drinkCategory).label;
      const status = hole.evaluated ? "done" : isLive ? "active" : "upcoming";
      const flag = buildGolfFlagSvg(hole.order ?? hole.number ?? "", status, {
        isCurrentPlayer: Boolean(hole.checkIns?.[myPid]),
        isViewed
      });
      const atHole = pos.holeClusters.get(hole.id)?.players || [];
      const avatars = renderSvgAvatarCluster(x, y - 50, atHole, myPid, { align: "center" });

      return `
        <g class="course-node${isViewed ? " is-viewed" : ""}${isLockedForUser ? " is-locked-future" : ""}" ${isLockedForUser ? `aria-disabled="true"` : `data-action="select-map-hole" data-hole-id="${escapeHtml(String(hole.id))}"`}>
          <g transform="translate(${x - 16} ${y - 46})">${flag}</g>
          ${hasPin ? `<circle cx="${x + 22}" cy="${y - 37}" r="4.5" fill="#48a9ff" stroke="#08110c" stroke-width="1.5" />` : ""}
          ${avatars}
          <text x="${x}" y="${y + 18}" text-anchor="middle" fill="#dce7e1" font-size="11" font-weight="600">${escapeHtml(shortName)}</text>
          <text x="${x}" y="${y + 31}" text-anchor="middle" fill="#7c9186" font-size="10">${escapeHtml(categoryLabel)} · P${escapeHtml(String(hole.par))}</text>
        </g>
      `;
    })
    .join("");

  const transitSvg = pos.transitClusters.map((tr) => {
    const mp = midpoints[tr.fromIdx];
    if (!mp) return "";
    return renderSvgAvatarCluster(mp.x, mp.y, tr.players, myPid, { align: "center", isTransit: true });
  }).join("");

  return `
    <div class="course-svg-wrap">
      <svg class="course-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Golfplatz-Route">
        <path d="${pathD}" fill="none" stroke="rgba(52,168,116,0.22)" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${pathD}" fill="none" stroke="rgba(212,175,55,0.55)" stroke-width="2.5" stroke-dasharray="6 7" stroke-linecap="round" />
        ${nodesSvg}
        ${transitSvg}
      </svg>
    </div>
  `;
}

/* =========================================================
   LEAFLET / OPENSTREETMAP CONTROLLER (FLACKERFREI, OHNE MÜNCHEN-ZWANG)
========================================================= */
const LS_LAST_LOC = "pg_last_location_v1";
const LAST_LOC_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let leafletMap = null;
let leafletContainer = null;
let markersLayer = null;
let playersLayer = null;
const playerMarkers = new Map();
const holeMarkers = new Map();
let routePolyline = null;
let gpsMarker = null;
let currentPinHandler = null;
let currentHoleClickHandler = null;
let hasAutoFitted = false;
let attemptedAutoLocate = false;
let invalidateSizeTimer = null;
let leafletSessionGeneration = 0;
const mapPlaceSearchCache = new Map();
const inFlightMapPlaceSearches = new Map();
const MAP_PLACE_CACHE_TTL_MS = 5 * 60 * 1000;
let lastMapPlaceRequestAt = 0;

export function getLastKnownLocation() {
  try {
    const raw = localStorage.getItem(LS_LAST_LOC);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - (Number(parsed?.ts) || 0) > LAST_LOC_MAX_AGE_MS) return null;
    if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lng)) return parsed;
    return null;
  } catch {
    return null;
  }
}

function saveLastKnownLocation(lat, lng) {
  try {
    localStorage.setItem(LS_LAST_LOC, JSON.stringify({ lat, lng, ts: Date.now() }));
  } catch {}
}

export function hasAttemptedAutoLocate() {
  return attemptedAutoLocate;
}

export function markAutoLocateAttempted() {
  attemptedAutoLocate = true;
}

export function getLeafletSessionGeneration() {
  return leafletSessionGeneration;
}

export function resetLeafletSession() {
  leafletSessionGeneration += 1;
  if (invalidateSizeTimer) {
    clearTimeout(invalidateSizeTimer);
    invalidateSizeTimer = null;
  }
  if (leafletMap) {
    leafletMap.remove();
    leafletMap = null;
  }
  leafletContainer = null;
  markersLayer = null;
  playersLayer = null;
  playerMarkers.clear();
  holeMarkers.clear();
  routePolyline = null;
  gpsMarker = null;
  currentPinHandler = null;
  currentHoleClickHandler = null;
  hasAutoFitted = false;
  attemptedAutoLocate = false;
}

function createGolfMapIcon(L, holeNumber, status, isCurrentPlayer = false, isViewed = false) {
  return L.divIcon({
    className: "golf-leaflet-flag",
    html: buildGolfFlagSvg(holeNumber, status, { size: "map", isCurrentPlayer, isViewed }),
    iconSize: [36, 44],
    iconAnchor: [13, 37],
    popupAnchor: [4, -34]
  });
}

function createPlayerClusterIcon(L, players, myPid, isTransit = false) {
  const shown = players.slice(0, 3);
  const overflow = players.length - shown.length;
  const dots = shown.map((p) => {
    const cls = p.status === "locked" ? "is-locked" : isTransit ? "is-transit" : p.status === "before_start" ? "is-pending" : "is-checked";
    const meCls = p.id === myPid ? "is-me" : "";
    return `<span class="pg-avatar-dot ${cls} ${meCls}">${escapeHtml(p.initials)}</span>`;
  }).join("");
  const more = overflow > 0 ? `<span class="pg-avatar-dot is-more">+${overflow}</span>` : "";
  const count = shown.length + (overflow > 0 ? 1 : 0);
  const width = Math.max(26, count * 18 + 14);
  return L.divIcon({
    className: "pg-player-cluster-wrap",
    html: `<div class="pg-player-cluster ${isTransit ? "is-transit" : ""}">${dots}${more}</div>`,
    iconSize: [width, 26],
    iconAnchor: [width / 2, 13]
  });
}

export function isLeafletAvailable() {
  return typeof window !== "undefined" && typeof window.L !== "undefined";
}

export function ensureLeafletMap(slotEl, { holes, expandedHoleId, currentOpenHoleId = null, canSelectFuture = true, myPid, room = null, onHoleClick, onMapClick }) {
  if (!isLeafletAvailable() || !slotEl) return false;
  const L = window.L;
  currentPinHandler = onMapClick;
  currentHoleClickHandler = onHoleClick;

  if (!leafletContainer) {
    leafletContainer = document.createElement("div");
    leafletContainer.className = "leaflet-map-box";
  }

  if (leafletContainer.parentNode !== slotEl) {
    slotEl.innerHTML = "";
    slotEl.appendChild(leafletContainer);
  }

  if (!leafletMap) {
    const firstPin = holes.find((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
    const lastLoc = getLastKnownLocation();
    const center = firstPin
      ? [firstPin.lat, firstPin.lng]
      : lastLoc
        ? [lastLoc.lat, lastLoc.lng]
        : [48.5, 11.0];
    const zoom = firstPin ? 15 : lastLoc ? 15 : 5;

    leafletMap = L.map(leafletContainer, {
      center,
      zoom,
      zoomControl: true
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap"
    }).addTo(leafletMap);

    markersLayer = L.layerGroup().addTo(leafletMap);
    playersLayer = L.layerGroup().addTo(leafletMap);

    leafletMap.on("click", (ev) => {
      if (typeof currentPinHandler === "function") {
        currentPinHandler(ev.latlng.lat, ev.latlng.lng);
      }
    });
    hasAutoFitted = Boolean(firstPin);
  }

  // Marker-Layer aktualisieren (ohne Karte neu aufzubauen)
  const coords = [];
  const desiredHoleMarkers = new Set();

  const liveHoleId = currentOpenHoleId ?? (holes.find((h) => !h.evaluated)?.id || null);
  const liveHoleIdx = liveHoleId ? holes.findIndex((h) => h.id === liveHoleId) : -1;

  holes.forEach((h, idx) => {
    if (!Number.isFinite(h.lat) || !Number.isFinite(h.lng)) return;
    desiredHoleMarkers.add(h.id);
    coords.push([h.lat, h.lng]);
    const isFuture = liveHoleIdx !== -1 && idx > liveHoleIdx;
    const isLockedForUser = !canSelectFuture && isFuture;
    const status = h.evaluated ? "done" : h.id === liveHoleId ? "active" : "upcoming";
    const icon = createGolfMapIcon(
      L,
      h.order ?? h.number ?? "",
      status,
      Boolean(myPid && h.checkIns?.[myPid]),
      h.id === expandedHoleId
    );
    let record = holeMarkers.get(h.id);
    const holeNum = h.order ?? h.number ?? "";
    const tooltip = isLockedForUser
      ? `Loch ${escapeHtml(String(holeNum))}: ${escapeHtml(h.name)} (noch nicht live)`
      : `Loch ${escapeHtml(String(holeNum))}: ${escapeHtml(h.name)}`;
    const iconSignature = `${icon.options.html}|${icon.options.iconSize.join(",")}|${isLockedForUser}`;
    if (!record) {
      const marker = L.marker([h.lat, h.lng], { icon, interactive: true, opacity: isLockedForUser ? 0.48 : 1 }).addTo(markersLayer);
      marker.bindTooltip(tooltip, { direction: "top", offset: [0, -14] });
      marker.on("click", () => {
        const currentRec = holeMarkers.get(h.id);
        if (currentRec?.isLockedForUser) return;
        if (typeof currentHoleClickHandler === "function") currentHoleClickHandler(h.id);
      });
      holeMarkers.set(h.id, { marker, iconSignature, tooltip, isLockedForUser });
    } else {
      const marker = record.marker;
      marker.setLatLng([h.lat, h.lng]);
      marker.setOpacity(isLockedForUser ? 0.48 : 1);
      record.isLockedForUser = isLockedForUser;
      if (record.iconSignature !== iconSignature) {
        marker.setIcon(icon);
        record.iconSignature = iconSignature;
      }
      if (record.tooltip !== tooltip) {
        marker.setTooltipContent(tooltip);
        record.tooltip = tooltip;
      }
    }
  });

  for (const [id, record] of holeMarkers) {
    if (desiredHoleMarkers.has(id)) continue;
    markersLayer.removeLayer(record.marker);
    holeMarkers.delete(id);
  }

  if (coords.length >= 2) {
    if (!routePolyline) {
      routePolyline = L.polyline(coords, {
        color: "#d4af37",
        weight: 3,
        opacity: 0.78,
        dashArray: "7 8"
      }).addTo(markersLayer);
    } else {
      routePolyline.setLatLngs(coords);
    }
  } else if (routePolyline) {
    markersLayer.removeLayer(routePolyline);
    routePolyline = null;
  }

  // Spieler-Positionen auf OSM-Karte zeichnen
  const desiredPlayerMarkers = new Map();
  const setPlayerMarker = (key, { lat, lng, icon, popupHtml, tooltipHtml, zIndexOffset }) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    desiredPlayerMarkers.set(key, true);
    const iconSignature = `${icon.options.html}|${icon.options.iconSize.join(",")}`;
    let record = playerMarkers.get(key);
    if (!record) {
      const marker = L.marker([lat, lng], { icon, zIndexOffset }).addTo(playersLayer);
      marker.bindPopup(popupHtml);
      marker.bindTooltip(tooltipHtml, {
        direction: key.startsWith("transit:") ? "top" : "bottom",
        offset: key.startsWith("transit:") ? [0, -14] : [0, 14]
      });
      record = { marker, popupHtml, tooltipHtml, iconSignature };
      playerMarkers.set(key, record);
      return;
    }

    record.marker.setLatLng([lat, lng]);
    if (record.iconSignature !== iconSignature) {
      record.marker.setIcon(icon);
      record.iconSignature = iconSignature;
    }
    if (record.popupHtml !== popupHtml) record.marker.setPopupContent(popupHtml);
    if (record.tooltipHtml !== tooltipHtml) record.marker.setTooltipContent(tooltipHtml);
    record.popupHtml = popupHtml;
    record.tooltipHtml = tooltipHtml;
  };

  if (room && holes.length > 0) {
    const pos = computePlayerMapPositions(room, holes);

    pos.holeClusters.forEach(({ hole, players }) => {
      if (!Number.isFinite(hole.lat) || !Number.isFinite(hole.lng) || !players.length) return;
      const icon = createPlayerClusterIcon(L, players, myPid, false);
      const listHtml = players.map((p) =>
        `<div><strong>${escapeHtml(p.name)}</strong> · ${p.status === "locked" ? "Score ✓" : p.status === "done" ? "fertig" : "eingecheckt"}</div>`
      ).join("");
      setPlayerMarker(`hole:${hole.id}`, {
        lat: hole.lat,
        lng: hole.lng,
        icon,
        popupHtml: `<div style="font-size:12px;"><strong>Loch ${escapeHtml(String(hole.order ?? hole.number ?? ""))}: ${escapeHtml(hole.name)}</strong>${listHtml}</div>`,
        tooltipHtml: players.map((p) => escapeHtml(p.name)).join(", "),
        zIndexOffset: 500
      });
    });

    pos.transitClusters.forEach(({ fromHole, toHole, players }) => {
      if (!players.length) return;
      const fromPinned = Number.isFinite(fromHole.lat) && Number.isFinite(fromHole.lng);
      const toPinned = Number.isFinite(toHole.lat) && Number.isFinite(toHole.lng);
      if (!fromPinned && !toPinned) return;
      const lat = fromPinned && toPinned
        ? (fromHole.lat + toHole.lat) / 2
        : fromPinned
          ? fromHole.lat + 0.00035
          : toHole.lat - 0.00035;
      const lng = fromPinned && toPinned
        ? (fromHole.lng + toHole.lng) / 2
        : fromPinned
          ? fromHole.lng + 0.00045
          : toHole.lng - 0.00045;
      const icon = createPlayerClusterIcon(L, players, myPid, true);
      const listHtml = players.map((p) => `<div><strong>${escapeHtml(p.name)}</strong></div>`).join("");
      setPlayerMarker(`transit:${fromHole.id}:${toHole.id}`, {
        lat,
        lng,
        icon,
        popupHtml: `<div style="font-size:12px;"><strong>🚶 Unterwegs → Loch ${escapeHtml(String(toHole.order ?? toHole.number ?? ""))}</strong>${listHtml}</div>`,
        tooltipHtml: `Unterwegs → L${escapeHtml(String(toHole.order ?? toHole.number ?? ""))}: ${players.map((p) => escapeHtml(p.name)).join(", ")}`,
        zIndexOffset: 550
      });
    });
  }

  for (const [key, record] of playerMarkers) {
    if (desiredPlayerMarkers.has(key)) continue;
    playersLayer.removeLayer(record.marker);
    playerMarkers.delete(key);
  }

  // Wenn ein gespeicherter GPS-Punkt existiert, blauen Punkt anzeigen
  const savedLoc = getLastKnownLocation();
  if (savedLoc && !gpsMarker) {
    gpsMarker = L.marker([savedLoc.lat, savedLoc.lng], {
      icon: L.divIcon({
        className: "",
        html: `<div class="pg-gps-dot"></div>`,
        iconSize: [14, 14],
        iconAnchor: [7, 7]
      })
    }).addTo(leafletMap);
  }

  if (!hasAutoFitted && coords.length > 0) {
    hasAutoFitted = true;
    if (coords.length === 1) leafletMap.setView(coords[0], 16);
    else leafletMap.fitBounds(coords, { padding: [40, 40] });
  }

  if (invalidateSizeTimer) clearTimeout(invalidateSizeTimer);
  invalidateSizeTimer = setTimeout(() => {
    invalidateSizeTimer = null;
    if (leafletMap) leafletMap.invalidateSize();
  }, 60);

  return true;
}

export function focusMapCoords(lat, lng, zoom = 16) {
  if (!leafletMap || !isLeafletAvailable()) return false;
  leafletMap.setView([lat, lng], zoom);
  return true;
}

export function setLeafletPinningClass(active) {
  if (leafletContainer) leafletContainer.classList.toggle("is-pinning", Boolean(active));
}

export function fitLeafletToHoles(holes) {
  if (!leafletMap || !isLeafletAvailable()) return false;
  const coords = holes
    .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng))
    .map((h) => [h.lat, h.lng]);
  if (coords.length === 0) {
    const loc = getLastKnownLocation();
    if (loc) {
      leafletMap.setView([loc.lat, loc.lng], 15);
      return true;
    }
    return false;
  }
  if (coords.length === 1) leafletMap.setView(coords[0], 16);
  else leafletMap.fitBounds(coords, { padding: [40, 40] });
  return true;
}

export function locateUserOnMap(onResult, onError) {
  const generation = leafletSessionGeneration;
  const isCurrentSession = () => generation === leafletSessionGeneration;
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  if (!window.isSecureContext && !isLocalhost) {
    if (isCurrentSession()) onError?.("Standort braucht HTTPS (oder localhost). Nutze sonst die Ortssuche.");
    return;
  }
  if (!navigator.geolocation) {
    if (isCurrentSession()) onError?.("Standort wird auf diesem Gerät nicht unterstützt. Nutze die Ortssuche.");
    return;
  }

  const handleSuccess = (pos) => {
    if (!isCurrentSession()) return;
    const { latitude, longitude } = pos.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      onError?.("Standortdaten sind ungültig. Nutze sonst die Ortssuche.");
      return;
    }
    saveLastKnownLocation(latitude, longitude);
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
  };

  const formatGeoError = (err) => {
    if (err?.code === 1) return "Standortfreigabe blockiert. Bitte in den Browser-Einstellungen erlauben oder Ort suchen.";
    if (err?.code === 2) return "Position aktuell nicht verfügbar. Nutze sonst die Ortssuche.";
    if (err?.code === 3) return "GPS-Zeitüberschreitung. Nochmal testen oder Ort suchen.";
    return "Standort konnte nicht bestimmt werden.";
  };

  navigator.geolocation.getCurrentPosition(
    handleSuccess,
    (err) => {
      if (!isCurrentSession()) return;
      if (err?.code === 2 || err?.code === 3) {
        // Fallback ohne High-Accuracy (schneller in Innenräumen / am Desktop)
        navigator.geolocation.getCurrentPosition(
          handleSuccess,
          (err2) => {
            if (isCurrentSession()) onError?.(formatGeoError(err2));
          },
          { enableHighAccuracy: false, timeout: 9000, maximumAge: 120000 }
        );
        return;
      }
      if (isCurrentSession()) onError?.(formatGeoError(err));
    },
    { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }
  );
}

function getSearchReferenceArea(holes = []) {
  if (leafletMap) {
    const b = leafletMap.getBounds();
    const c = leafletMap.getCenter();
    if (b && c) {
      return {
        viewbox: `${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)},${b.getSouth().toFixed(4)}`,
        center: { lat: c.lat, lng: c.lng },
        cacheKeyPart: `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`
      };
    }
  }
  const pinned = (Array.isArray(holes) ? holes : []).filter((h) => Number.isFinite(h?.lat) && Number.isFinite(h?.lng));
  if (pinned.length > 0) {
    const lats = pinned.map((h) => h.lat);
    const lngs = pinned.map((h) => h.lng);
    const cLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const cLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    const west = (Math.min(...lngs) - 0.18).toFixed(4);
    const east = (Math.max(...lngs) + 0.18).toFixed(4);
    const south = (Math.min(...lats) - 0.14).toFixed(4);
    const north = (Math.max(...lats) + 0.14).toFixed(4);
    return {
      viewbox: `${west},${north},${east},${south}`,
      center: { lat: cLat, lng: cLng },
      cacheKeyPart: `${cLat.toFixed(2)},${cLng.toFixed(2)}`
    };
  }
  const lastLoc = getLastKnownLocation();
  if (lastLoc) {
    return {
      viewbox: `${(lastLoc.lng - 0.25).toFixed(4)},${(lastLoc.lat + 0.18).toFixed(4)},${(lastLoc.lng + 0.25).toFixed(4)},${(lastLoc.lat - 0.18).toFixed(4)}`,
      center: { lat: lastLoc.lat, lng: lastLoc.lng },
      cacheKeyPart: `${lastLoc.lat.toFixed(2)},${lastLoc.lng.toFixed(2)}`
    };
  }
  return {
    viewbox: "10.3500,46.7800,10.9500,46.5500",
    center: { lat: 46.66, lng: 10.65 },
    cacheKeyPart: "46.66,10.65"
  };
}

function approxDistanceSq(lat1, lng1, lat2, lng2) {
  const dLat = lat1 - lat2;
  const dLng = (lng1 - lng2) * Math.cos((lat1 * Math.PI) / 180);
  return dLat * dLat + dLng * dLng;
}

export async function searchMapPlaces(query, opts = {}) {
  const clean = String(query || "").trim();
  if (clean.length < 2) return [];
  const countryCodes = "it,at";
  const refArea = getSearchReferenceArea(opts?.holes);
  const key = `${clean.toLocaleLowerCase("de")}|${countryCodes}|${refArea.cacheKeyPart}`;
  const cached = mapPlaceSearchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (inFlightMapPlaceSearches.has(key)) return inFlightMapPlaceSearches.get(key);

  const searchPromise = (async () => {
    const now = Date.now();
    const scheduledAt = Math.max(now, lastMapPlaceRequestAt + 1200);
    lastMapPlaceRequestAt = scheduledAt;
    const waitMs = scheduledAt - now;
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=12&bounded=0&countrycodes=${countryCodes}&accept-language=de,it&viewbox=${encodeURIComponent(refArea.viewbox)}&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error("Ortssuche fehlgeschlagen");
    const data = await res.json();
    const results = (Array.isArray(data) ? data : []).map((item) => ({
      label: String(item.display_name || clean).split(",").slice(0, 3).join(","),
      lat: Number(item.lat),
      lng: Number(item.lon)
    }))
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng))
      .sort((a, b) =>
        approxDistanceSq(a.lat, a.lng, refArea.center.lat, refArea.center.lng) -
        approxDistanceSq(b.lat, b.lng, refArea.center.lat, refArea.center.lng)
      );
    mapPlaceSearchCache.set(key, { results, expiresAt: Date.now() + MAP_PLACE_CACHE_TTL_MS });
    if (mapPlaceSearchCache.size > 20) {
      mapPlaceSearchCache.delete(mapPlaceSearchCache.keys().next().value);
    }
    return results;
  })();
  inFlightMapPlaceSearches.set(key, searchPromise);
  try {
    return await searchPromise;
  } finally {
    inFlightMapPlaceSearches.delete(key);
  }
}

/* =========================================================
   FIFO-REGEL-AUSWAHLLOGIK (OHNE SPRACHREGEL-LIMIT)
========================================================= */
export function pickNextFifoRule(activeRules = [], maxSlots = 2, settings = null, queuedRule = null) {
  if (maxSlots <= 0) return { error: "FIFO-Regeln sind im Setup auf 0 (Aus) gestellt." };

  const current = Array.isArray(activeRules) ? activeRules : Object.values(activeRules || {});
  const currentIds = new Set([
    ...current.map((r) => r?.ruleId),
    queuedRule?.ruleId
  ].filter(Boolean));

  const candidates = FIFO_RULES.filter(
    (r) => isRuleEnabled(settings, r.id) && !r.isCustom && !r.needsInput && (r.repeatable || !currentIds.has(r.id))
  );
  const chosen = cryptoPick(candidates);
  if (!chosen) return { error: "Keine aktiven Zusatzregeln im Pool verfügbar." };
  return { rule: chosen };
}

export function canAddManualFifoRule(ruleId, activeRules = [], maxSlots = 2, settings = null, queuedRule = null) {
  if (maxSlots <= 0) return { ok: false, reason: "FIFO-Regeln sind im Setup auf 0 (Aus) gestellt." };
  const def = FIFO_RULES.find((r) => r.id === ruleId);
  if (!def) return { ok: false, reason: "Regel nicht gefunden." };
  if (!isRuleEnabled(settings, ruleId)) return { ok: false, reason: "Diese Regel ist aktuell im Pool deaktiviert." };

  const current = Array.isArray(activeRules) ? activeRules : Object.values(activeRules || {});
  if (!def.repeatable && (current.some((r) => r?.ruleId === ruleId) || queuedRule?.ruleId === ruleId)) {
    return { ok: false, reason: "Diese Regel ist bereits aktiv oder wartet." };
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
   12-FELDER-GLÜCKSRAD (CLEANES SVG + LIVE-ZITTER-MATHEMATIK)
   Slice i liegt bei [i*30° - 90°, (i+1)*30° - 90°] (ab 12 Uhr im Uhrzeigersinn)
========================================================= */
export const WHEEL_SPIN_DURATION_MS = 6200;
export const WHEEL_HOLD_MS = 650;

export function wheelEaseSuspense(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 2.8);
}

export function buildWheelSvg() {
  const size = 300;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 144;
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

    const midClockDeg = i * step + step / 2;
    const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    return `
      <g class="wheel-slice-g" data-slice-idx="${i}">
        <path d="${d}" fill="${s.color}" stroke="rgba(9,16,13,0.9)" stroke-width="1.8" />
        <g transform="rotate(${midClockDeg}, ${cx}, ${cy})">
          <text x="${cx}" y="${cy - 98}" text-anchor="middle" font-size="18">${s.emoji}</text>
          <text x="${cx}" y="${cy - 75}" text-anchor="middle" fill="#f7faf8" font-size="10.5" font-weight="800" letter-spacing="0.03em">${escapeHtml(s.short)}</text>
        </g>
      </g>
    `;
  }).join("");

  const rimLightsHtml = Array.from({ length: 24 }, (_, i) => {
    const rad = ((i * 15 - 90) * Math.PI) / 180;
    const lx = cx + (outerR - 4.2) * Math.cos(rad);
    const ly = cy + (outerR - 4.2) * Math.sin(rad);
    const isMajor = i % 2 === 0;
    return `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="${isMajor ? "2.4" : "1.5"}" fill="${isMajor ? "#fff3c4" : "#d8b44e"}" opacity="${isMajor ? "0.95" : "0.65"}" />`;
  }).join("");

  const pegsHtml = WHEEL_SLICES.map((_, i) => {
    const rad = ((i * step - 90) * Math.PI) / 180;
    const px = cx + (r + 1.5) * Math.cos(rad);
    const py = cy + (r + 1.5) * Math.sin(rad);
    return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.4" fill="#f6df96" stroke="#161205" stroke-width="1.1" />`;
  }).join("");

  return `
    <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="12-Felder-Glücksrad">
      <defs>
        <linearGradient id="pgWheelBrass" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#f6df96" />
          <stop offset="48%" stop-color="#c99b32" />
          <stop offset="100%" stop-color="#87631b" />
        </linearGradient>
        <radialGradient id="pgWheelSheen" cx="50%" cy="42%" r="58%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.16)" />
          <stop offset="72%" stop-color="rgba(255,255,255,0)" />
          <stop offset="100%" stop-color="rgba(0,0,0,0.34)" />
        </radialGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${outerR + 3}" fill="#0d1712" stroke="url(#pgWheelBrass)" stroke-width="4.2" />
      <circle cx="${cx}" cy="${cy}" r="${outerR - 8}" fill="#14221c" stroke="rgba(246,223,150,0.35)" stroke-width="1.2" />
      ${rimLightsHtml}
      ${slicesHtml}
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#pgWheelSheen)" pointer-events="none" />
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(246,223,150,0.58)" stroke-width="1.6" />
      ${pegsHtml}
    </svg>
  `;
}

export function computeWheelSpinTarget() {
  const targetSliceIdx = cryptoRandInt(0, WHEEL_SLICES.length - 1);
  const step = 360 / WHEEL_SLICES.length; // 30°
  // Fair (exakt 1/12 pro Feld), ~45% landen spannend knapp vor der Feldkante
  const isCliffhanger = cryptoRandInt(0, 99) < 45;
  let jitter;
  if (isCliffhanger) {
    const side = cryptoRandInt(0, 1) === 0 ? -1 : 1;
    jitter = side * (cryptoRandInt(105, 132) / 10); // ±10.5°..±13.2° (≥1.8° Abstand)
  } else {
    jitter = cryptoRandInt(-80, 80) / 10; // ±8.0°
  }
  const centerClock = targetSliceIdx * step + step / 2;
  const landingOffset = (360 - centerClock + jitter + 360) % 360;
  const fullTurns = 360 * cryptoRandInt(5, 7);
  return {
    targetSliceIdx,
    slice: WHEEL_SLICES[targetSliceIdx],
    targetRotation: fullTurns + landingOffset,
    isCliffhanger
  };
}