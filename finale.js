/* =========================================================
   PUB GOLF — Runden-Ende, Live-Stechen & Siegerehrung
   Eigenständiges Finale-Modul (?v=20261231m)
   Ausschließlich crypto.getRandomValues (kein Math.random)
========================================================= */
import {
  DEFAULT_SETTINGS,
  computeStandings,
  isGenuineCourtEntry,
  getSortedHoles,
  formatScore,
  escapeHtml,
  cryptoRandInt,
  toArray
} from "./data.js?v=20261231m";

const FINALE_SVGS = {
  trophy: `<svg class="ui-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
  loch_koenig: `<svg class="ui-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 7 4 11h12l4-11-5 4-5-7-5 7-5-4Z"/><path d="M6 21h12"/></svg>`,
  engel: `<svg class="ui-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>`,
  stammgast: `<svg class="ui-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>`,
  karten_terrorist: `<svg class="ui-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`
};

export const STECHEN_DUEL_TYPES = [
  { id: "ex_duell", label: "🍺 Ex-Duell" },
  { id: "ssp", label: "✊ Schere-Stein-Papier" },
  { id: "wuerfel", label: "🎲 Würfel / Münzwurf" }
];

function joinNames(names) {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] || "";
  if (list.length === 2) return `${list[0]} & ${list[1]}`;
  return `${list.slice(0, -1).join(", ")} & ${list[list.length - 1]}`;
}

/**
 * Findet alle ungelösten echten Gleichstände (nach allen 5 Tie-Breakern),
 * die das Podium (Platz 1–3) ODER die Rote Laterne (letzter aktiver Platz) betreffen.
 */
export function findUnresolvedFinaleTies(room) {
  const standings = computeStandings(room);
  const active = standings.filter((r) => !r.paused && !r.removed);
  if (active.length < 2) return [];

  const tieBreakers = room?.finale?.tieBreakers || {};
  const byKey = new Map();
  active.forEach((row, idx) => {
    const pos = idx + 1;
    const key = row.tieKey;
    if (!byKey.has(key)) {
      byKey.set(key, {
        tieKey: key,
        startPos: pos,
        endPos: pos,
        members: []
      });
    }
    const grp = byKey.get(key);
    grp.endPos = pos;
    grp.members.push(row);
  });

  const unresolved = [];
  const lastActivePos = active.length;
  for (const grp of byKey.values()) {
    if (grp.members.length < 2) continue;
    const savedOrder = toArray(tieBreakers[grp.tieKey]?.orderedIds);
    const allCovered = grp.members.every((m) => savedOrder.includes(m.id));
    if (allCovered) continue;

    const isPodium = grp.startPos <= 3;
    const isRedLantern = grp.endPos === lastActivePos;
    if (!isPodium && !isRedLantern) continue;

    let label = "";
    if (isPodium && isRedLantern) {
      label = grp.startPos === 1
        ? "Gleichstand um Platz 1 & Rote Laterne"
        : `Gleichstand um Platz ${grp.startPos} & Rote Laterne`;
    } else if (isPodium) {
      label = grp.startPos === 1
        ? "Gleichstand um Platz 1"
        : grp.startPos === 2
          ? "Gleichstand um Platz 2"
          : "Gleichstand um Platz 3 (Bronze)";
    } else {
      label = "Gleichstand um die Rote Laterne";
    }

    unresolved.push({
      tieKey: grp.tieKey,
      startPos: grp.startPos,
      endPos: grp.endPos,
      isPodium,
      isRedLantern,
      label,
      members: grp.members
    });
  }

  return unresolved;
}

/**
 * Berechnet Podium, Rote Laterne, alle 4 Haupt-Awards und kompakte End-Stats.
 */
export function computeFinaleData(room) {
  const standings = computeStandings(room);
  const active = standings.filter((r) => !r.paused && !r.removed);
  const paused = standings.filter((r) => r.paused && !r.removed);
  const unresolvedTies = findUnresolvedFinaleTies(room);
  const holes = getSortedHoles(room);
  const settings = { ...DEFAULT_SETTINGS, ...(room?.settings || {}) };

  const podium = active.slice(0, Math.min(3, active.length));
  const redLantern = active.length >= 2 ? active[active.length - 1] : null;

  // 1) Loch-König (meiste Loch-Kronen, nur wenn > 0)
  const maxCrowns = active.reduce((max, r) => Math.max(max, Number(r.crowns) || 0), 0);
  const crownWinners = maxCrowns > 0
    ? active.filter((r) => (Number(r.crowns) || 0) === maxCrowns)
    : [];

  // 2) Engel des Abends (0 echte Gerichtsurteile)
  const angelWinners = active.filter((r) => (Number(r.courtCount) || 0) === 0);

  // 3) Stammgast vor Gericht (meiste echte Gerichtsurteile; bei Gleichstand meiste Gerichts-Strafpunkte; nur wenn > 0)
  const maxCourtCount = active.reduce((max, r) => Math.max(max, Number(r.courtCount) || 0), 0);
  let courtRegularWinners = [];
  if (maxCourtCount > 0) {
    const topByCount = active.filter((r) => (Number(r.courtCount) || 0) === maxCourtCount);
    const maxCourtPts = topByCount.reduce((max, r) => Math.max(max, Number(r.courtPenaltyPoints) || 0), 0);
    courtRegularWinners = topByCount.filter((r) => (Number(r.courtPenaltyPoints) || 0) === maxCourtPts);
  }

  // 4) Karten-Terrorist (meiste ausgespielte Fluch-/Angriffskarten, nur wenn > 0)
  const maxCurses = active.reduce((max, r) => Math.max(max, Number(r.cursesPlayed) || 0), 0);
  const curseWinners = maxCurses > 0
    ? active.filter((r) => (Number(r.cursesPlayed) || 0) === maxCurses)
    : [];

  const awards = [
    {
      id: "loch_koenig",
      icon: "👑",
      title: "Loch-König",
      hasWinner: crownWinners.length > 0,
      winners: crownWinners,
      winnerText: crownWinners.length > 0 ? joinNames(crownWinners.map((w) => w.name)) : "Keine Kronen vergeben",
      detailText: crownWinners.length > 0
        ? `${maxCrowns} ${maxCrowns === 1 ? "Loch-Krone" : "Loch-Kronen"}`
        : "Kein Loch-Sieg gezählt"
    },
    {
      id: "engel",
      icon: "😇",
      title: "Engel des Abends",
      hasWinner: angelWinners.length > 0,
      winners: angelWinners,
      winnerText: angelWinners.length > 0
        ? joinNames(angelWinners.map((w) => w.name))
        : "Kein Engel heute",
      detailText: angelWinners.length > 0
        ? "0 Gerichtsurteile"
        : (active.length === 0 ? "Keine aktiven Spieler" : "Alle waren vor Gericht!")
    },
    {
      id: "stammgast",
      icon: "⚖️",
      title: "Stammgast vor Gericht",
      hasWinner: courtRegularWinners.length > 0,
      winners: courtRegularWinners,
      winnerText: courtRegularWinners.length > 0
        ? joinNames(courtRegularWinners.map((w) => w.name))
        : "Kein Stammgast",
      detailText: courtRegularWinners.length > 0
        ? `${maxCourtCount} ${maxCourtCount === 1 ? "Urteil" : "Urteile"}${courtRegularWinners[0].courtPenaltyPoints > 0 ? ` (+${courtRegularWinners[0].courtPenaltyPoints} Pkt)` : ""}`
        : "0 Urteile im Turnier"
    },
    {
      id: "karten_terrorist",
      icon: "😈",
      title: "Karten-Terrorist",
      hasWinner: curseWinners.length > 0,
      winners: curseWinners,
      winnerText: curseWinners.length > 0
        ? joinNames(curseWinners.map((w) => w.name))
        : (settings.cardsEnabled ? "Friedliche Runde" : "Kartendeck war aus"),
      detailText: curseWinners.length > 0
        ? `${maxCurses} ${maxCurses === 1 ? "Angriff / Fluch" : "Angriffe / Flüche"}`
        : "0 Flüche ausgespielt"
    }
  ];

  // Kompakte End-Stats (nur nicht-entfernte Spieler, konsistent zu Awards & Endstand)
  const evaluatedHoles = holes.filter((h) => h.evaluated).length;
  const totalSips = standings.reduce((sum, r) => sum + (Number(r.totalSips) || 0), 0);
  const totalHoleInOnes = standings.reduce((sum, r) => sum + (Number(r.holeInOnes) || 0), 0);
  const visiblePlayerIds = new Set(standings.map((r) => r.id));
  const historyMap = room?.court?.history || room?.courtHistory || {};
  const totalVerdicts = Object.values(historyMap).filter(
    (entry) => isGenuineCourtEntry(entry) && visiblePlayerIds.has(entry.accusedId || entry.playerId)
  ).length;

  return {
    standings,
    active,
    paused,
    unresolvedTies,
    podium,
    redLantern,
    awards,
    stats: {
      evaluatedHoles,
      totalHoles: holes.length,
      totalSips,
      totalHoleInOnes,
      totalVerdicts,
      activePlayersCount: active.length
    }
  };
}

/**
 * Erzeugt einen kompakten, WhatsApp-tauglichen Text für „Ergebnis kopieren / teilen“.
 */
export function buildFinaleShareText(room, roomCode = "") {
  const data = computeFinaleData(room);
  const lines = [];
  lines.push(`⛳🏆 PUB GOLF FINALE${roomCode ? ` (${roomCode})` : ""}`);
  lines.push("");

  if (data.podium.length > 0) {
    const medals = ["🥇", "🥈", "🥉"];
    data.podium.forEach((p, idx) => {
      const crownTxt = (p.crowns || 0) > 0 ? ` · 👑${p.crowns}` : "";
      lines.push(`${medals[idx] || `${idx + 1}.`} ${p.name}: ${formatScore(p.totalScore)}${crownTxt}`);
    });
  }

  if (data.redLantern) {
    lines.push(`🏮 Rote Laterne: ${data.redLantern.name} (${formatScore(data.redLantern.totalScore)})`);
  }

  lines.push("");
  lines.push("🏅 AWARDS:");
  data.awards.forEach((aw) => {
    lines.push(`${aw.icon} ${aw.title}: ${aw.winnerText} (${aw.detailText})`);
  });

  const sipWord = data.stats.totalSips === 1 ? "Schluck" : "Schlücke";
  const verdictWord = data.stats.totalVerdicts === 1 ? "Urteil" : "Urteile";
  lines.push("");
  lines.push(
    `📊 ${data.stats.evaluatedHoles}/${data.stats.totalHoles} Löcher · ${data.stats.totalSips} ${sipWord} · ${data.stats.totalHoleInOnes} Hole-in-One${data.stats.totalHoleInOnes === 1 ? "" : "s"} · ${data.stats.totalVerdicts} ${verdictWord}`
  );
  return lines.join("\n");
}

/**
 * Rein CSS-animierte Konfetti-Partikel (Zufallszahlen strikt via crypto.getRandomValues).
 */
export function buildConfettiHtml(count = 26) {
  const colors = ["#e0b84c", "#f6df96", "#2ecc71", "#f4f7f5", "#e74c3c", "#4aa3ff"];
  const pieces = [];
  for (let i = 0; i < count; i += 1) {
    const left = cryptoRandInt(2, 98);
    const delayMs = cryptoRandInt(0, 1400);
    const durMs = cryptoRandInt(2200, 3800);
    const size = cryptoRandInt(6, 10);
    const rot = cryptoRandInt(0, 359);
    const color = colors[cryptoRandInt(0, colors.length - 1)];
    pieces.push(
      `<span class="finale-confetti-piece" style="left:${left}%;width:${size}px;height:${Math.round(size * 0.55)}px;background:${color};animation-delay:${delayMs}ms;animation-duration:${durMs}ms;--confetti-rot:${rot}deg;"></span>`
    );
  }
  return `<div class="finale-confetti-layer" aria-hidden="true">${pieces.join("")}</div>`;
}

function buildPodiumSlotHtml(player, place, hasStechenBadge) {
  if (!player) return "";
  const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
  const metaParts = [];
  if ((player.crowns || 0) > 0) metaParts.push(`👑 ${player.crowns}`);
  if (hasStechenBadge) metaParts.push("⚡ Stechen");
  return `
    <div class="finale-podium-slot is-place-${place}">
      <div class="finale-podium-medal" aria-hidden="true">${medals[place] || place}</div>
      <div class="finale-podium-name">${escapeHtml(player.name)}</div>
      <div class="finale-podium-score">${escapeHtml(formatScore(player.totalScore))}</div>
      <div class="finale-podium-meta">${metaParts.join(" · ")}</div>
      <div class="finale-podium-pillar">
        <span>${place}</span>
      </div>
    </div>
  `;
}

/**
 * Rendert das komplette Finale-Overlay (inkl. Live-Stechen-Ansicht falls ungelöster Gleichstand besteht).
 */
export function buildFinaleOverlayHtml({
  room,
  roomCode,
  isHost,
  selectedDuelType = "ex_duell",
  stechenDraftIds = []
}) {
  const data = computeFinaleData(room);
  const tieBreakers = room?.finale?.tieBreakers || {};
  const activeTie = data.unresolvedTies[0] || null;

  // 1) STECHEN-ANSICHT (wenn Podium oder Rote Laterne einen ungelösten Gleichstand hat)
  if (activeTie) {
    const isTwoWay = activeTie.members.length === 2;
    const pickedIds = toArray(stechenDraftIds).filter((id) => activeTie.members.some((m) => m.id === id));
    const remainingMembers = activeTie.members.filter((m) => !pickedIds.includes(m.id));
    const duelLabel = STECHEN_DUEL_TYPES.find((d) => d.id === selectedDuelType)?.label || "🍺 Ex-Duell";

    const adminControlsHtml = isTwoWay
      ? `
        <div class="finale-duel-pills">
          ${STECHEN_DUEL_TYPES.map((d) => `
            <button type="button" class="finale-duel-pill ${selectedDuelType === d.id ? "is-active" : ""}" data-action="finale-set-duel" data-duel="${escapeHtml(d.id)}">
              ${escapeHtml(d.label)}
            </button>
          `).join("")}
        </div>
        <div class="text-xs muted mt-2">
          ${activeTie.isRedLantern && !activeTie.isPodium
            ? "Wer <strong>gewinnt</strong> das Duell am Tisch? (Der Verlierer bekommt die 🏮 Rote Laterne.)"
            : "Tippe auf den <strong>Gewinner</strong> des Live-Duells am Tisch:"}
        </div>
        <div class="stack-sm mt-2">
          ${activeTie.members.map((m) => `
            <button type="button" class="btn btn-gold btn-block finale-stechen-pick-btn" data-action="finale-resolve-stechen-winner" data-tie-key="${escapeHtml(activeTie.tieKey)}" data-winner-id="${escapeHtml(String(m.id))}">
              ⚡ ${escapeHtml(m.name)} gewinnt das Stechen
            </button>
          `).join("")}
        </div>
      `
      : `
        <div class="finale-duel-pills">
          ${STECHEN_DUEL_TYPES.map((d) => `
            <button type="button" class="finale-duel-pill ${selectedDuelType === d.id ? "is-active" : ""}" data-action="finale-set-duel" data-duel="${escapeHtml(d.id)}">
              ${escapeHtml(d.label)}
            </button>
          `).join("")}
        </div>
        <div class="text-xs muted mt-2">
          Tippe die ${activeTie.members.length} Spieler in der Reihenfolge ihres Stechen-Ergebnisses an (bester zuerst → Verlierer zuletzt):
        </div>
        ${pickedIds.length > 0 ? `
          <div class="finale-stechen-order mt-2">
            ${pickedIds.map((id, idx) => {
              const p = activeTie.members.find((m) => m.id === id);
              return `<span class="badge badge-gold">${idx + 1}. ${escapeHtml(p?.name || "?")}</span>`;
            }).join("")}
          </div>
        ` : ""}
        <div class="stack-sm mt-2">
          ${remainingMembers.map((m) => `
            <button type="button" class="btn btn-secondary btn-block" data-action="finale-stechen-add-rank" data-tie-key="${escapeHtml(activeTie.tieKey)}" data-player-id="${escapeHtml(String(m.id))}">
              Als Platz ${activeTie.startPos + pickedIds.length} wählen: <strong>${escapeHtml(m.name)}</strong>
            </button>
          `).join("")}
        </div>
        <div class="row-wrap mt-2">
          ${pickedIds.length > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-action="finale-stechen-reset">Zurücksetzen</button>` : ""}
          ${remainingMembers.length === 0 ? `<button type="button" class="btn btn-gold flex-1" data-action="finale-stechen-commit" data-tie-key="${escapeHtml(activeTie.tieKey)}">Stechen-Ergebnis speichern</button>` : ""}
        </div>
      `;

    return `
      <div class="modal-backdrop" data-action="close-finale"></div>
      <div class="modal-sheet finale-sheet is-stechen" role="dialog" aria-modal="true" aria-label="Sudden-Death Stechen">
        <div class="modal-header">
          <h3 class="modal-title text-gold">⚡ SUDDEN-DEATH STECHEN!</h3>
          <button type="button" class="icon-btn" data-action="close-finale" aria-label="Schließen">✕</button>
        </div>
        <div class="modal-body">
          <div class="finale-stechen-hero">
            <div class="finale-stechen-badge">⚡ ${escapeHtml(activeTie.label)}</div>
            <div class="finale-stechen-names">${escapeHtml(joinNames(activeTie.members.map((m) => m.name)))}</div>
            <div class="text-xs muted mt-1">
              Identisch nach allen 5 Kriterien (${escapeHtml(formatScore(activeTie.members[0].totalScore))} · 👑 ${activeTie.members[0].crowns || 0} · Strafen ${activeTie.members[0].penaltiesTotal || 0} · Urteile ${activeTie.members[0].courtCount || 0} · HiO ${activeTie.members[0].holeInOnes || 0}).
            </div>
            ${data.unresolvedTies.length > 1 ? `<div class="text-xs text-gold mt-1">Weitere offene Stechen danach: ${data.unresolvedTies.length - 1}</div>` : ""}
          </div>

          ${isHost
            ? `<div class="finale-stechen-panel mt-3">${adminControlsHtml}</div>`
            : `<div class="finale-stechen-wait mt-3">
                 <div class="finale-stechen-wait-title">⚡ Stechen läuft am Tisch…</div>
                 <div class="text-xs muted mt-1">
                   Entscheidet das Duell live (${escapeHtml(duelLabel)} / Schere-Stein-Papier / Würfel) — sobald der Admin den Sieger antippt, startet hier sofort die Siegerehrung!
                 </div>
               </div>`}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary btn-block" data-action="close-finale">Kurz ausblenden</button>
        </div>
      </div>
    `;
  }

  // 2) VOLLE SIEGEREHRUNG (Podium + Konfetti + Rote Laterne + 4 Awards + End-Stats + Rangliste)
  const pCount = data.podium.length;
  let podiumHtml = "";
  if (pCount >= 3) {
    podiumHtml = `
      <div class="finale-podium-grid is-cols-3">
        ${buildPodiumSlotHtml(data.podium[1], 2, Boolean(tieBreakers[data.podium[1].tieKey]))}
        ${buildPodiumSlotHtml(data.podium[0], 1, Boolean(tieBreakers[data.podium[0].tieKey]))}
        ${buildPodiumSlotHtml(data.podium[2], 3, Boolean(tieBreakers[data.podium[2].tieKey]))}
      </div>
    `;
  } else if (pCount === 2) {
    podiumHtml = `
      <div class="finale-podium-grid is-cols-2">
        ${buildPodiumSlotHtml(data.podium[0], 1, Boolean(tieBreakers[data.podium[0].tieKey]))}
        ${buildPodiumSlotHtml(data.podium[1], 2, Boolean(tieBreakers[data.podium[1].tieKey]))}
      </div>
    `;
  } else if (pCount === 1) {
    podiumHtml = `
      <div class="finale-podium-grid is-cols-1">
        ${buildPodiumSlotHtml(data.podium[0], 1, false)}
      </div>
    `;
  } else {
    podiumHtml = `<div class="empty-state">Keine aktiven Spieler für das Podium vorhanden.</div>`;
  }

  const redLanternHtml = data.redLantern
    ? `
      <div class="finale-lantern-card">
        <div class="finale-lantern-icon" aria-hidden="true">🏮</div>
        <div class="finale-lantern-body">
          <div class="finale-lantern-label">ROTE LATERNE · PLATZ ${data.active.length}</div>
          <div class="finale-lantern-name">${escapeHtml(data.redLantern.name)}</div>
        </div>
        <div class="finale-lantern-score">${escapeHtml(formatScore(data.redLantern.totalScore))}</div>
      </div>
    `
    : "";

  const awardsHtml = `
    <div class="finale-awards-grid">
      ${data.awards.map((aw) => `
        <div class="finale-award-card ${aw.hasWinner ? "is-awarded" : "is-empty"}">
          <div class="finale-award-head">
            <span class="finale-award-svg" aria-hidden="true">${FINALE_SVGS[aw.id] || aw.icon}</span>
            <span class="finale-award-title">${escapeHtml(aw.title)}</span>
          </div>
          <div class="finale-award-winner">${escapeHtml(aw.winnerText)}</div>
          <div class="finale-award-detail">${escapeHtml(aw.detailText)}</div>
        </div>
      `).join("")}
    </div>
  `;

  const statsHtml = `
    <div class="finale-stats-strip">
      <div class="finale-stat-box">
        <strong>${data.stats.evaluatedHoles}/${data.stats.totalHoles}</strong>
        <span>Löcher</span>
      </div>
      <div class="finale-stat-box">
        <strong>${data.stats.totalSips}</strong>
        <span>Schlücke</span>
      </div>
      <div class="finale-stat-box">
        <strong>${data.stats.totalHoleInOnes}</strong>
        <span>Hole-in-One</span>
      </div>
      <div class="finale-stat-box">
        <strong>${data.stats.totalVerdicts}</strong>
        <span>${data.stats.totalVerdicts === 1 ? "Urteil" : "Urteile"}</span>
      </div>
    </div>
  `;

  const rankingRowsHtml = data.active.map((r, idx) => {
    const pos = r.rank ?? (idx + 1);
    const medal = pos === 1 ? "🥇" : pos === 2 ? "🥈" : pos === 3 ? "🥉" : `${pos}.`;
    return `
      <div class="finale-rank-row ${pos === 1 ? "is-first" : ""}">
        <span class="finale-rank-pos">${medal}</span>
        <span class="finale-rank-name">${escapeHtml(r.name)}${r.tieResolved ? ` <small class="text-gold">⚡</small>` : ""}</span>
        <span class="finale-rank-meta">${(r.crowns || 0) > 0 ? `👑${r.crowns} ` : ""}${r.courtCount > 0 ? `⚖️${r.courtCount}` : "😇"}</span>
        <strong class="finale-rank-score">${escapeHtml(formatScore(r.totalScore))}</strong>
      </div>
    `;
  }).join("");

  const pausedNoteHtml = data.paused.length > 0
    ? `<div class="text-xs dim mt-2">Pausiert (außer Wertung): ${escapeHtml(data.paused.map((p) => p.name).join(", "))}</div>`
    : "";

  return `
    <div class="modal-backdrop" data-action="close-finale"></div>
    <div class="modal-sheet finale-sheet" role="dialog" aria-modal="true" aria-label="Siegerehrung">
      ${buildConfettiHtml(26)}
      <div class="modal-header">
        <div>
          <h3 class="modal-title text-gold finale-title-row">${FINALE_SVGS.trophy}<span>Siegerehrung</span></h3>
          <div class="text-xs dim">Pub Golf Finale${roomCode ? ` · ${escapeHtml(roomCode)}` : ""}</div>
        </div>
        <button type="button" class="icon-btn" data-action="close-finale" aria-label="Schließen">✕</button>
      </div>
      <div class="modal-body finale-body">
        ${podiumHtml}
        ${redLanternHtml}
        <div class="section-label mt-3 mb-2">Die 4 Haupt-Awards</div>
        ${awardsHtml}
        <div class="section-label mt-3 mb-2">Turnier-Statistik</div>
        ${statsHtml}
        <div class="section-label mt-3 mb-2">Endstand</div>
        <div class="finale-rank-list">${rankingRowsHtml}</div>
        ${pausedNoteHtml}
      </div>
      <div class="modal-footer finale-footer">
        <button type="button" class="btn btn-gold flex-1" data-action="share-finale">📤 Teilen / Kopieren</button>
        <button type="button" class="btn btn-secondary" data-action="close-finale">Schließen</button>
      </div>
    </div>
  `;
}
