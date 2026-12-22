/* =========================================================
   PUB GOLF — Daten, Konstanten, Formeln & Crypto-Zufall
   Kein Math.random() — ausschließlich crypto.getRandomValues
========================================================= */

export const DEFAULT_SETTINGS = {
  fifoMaxRules: 2,            // 0 | 1 | 2 | 3
  cardsEnabled: true,         // true | false
  timeBombEnabled: true,      // nur wirksam wenn cardsEnabled === true
  caddySwapEnabled: true,     // Hygiene-Option (Pool 1)
  petzMode: "wheel_and_direct", // "wheel_and_direct" | "direct_only" | "off"
  dresscodeEnabled: true,     // Admin-Schalter (-1)
  fixPenaltiesEnabled: true   // Verschütten / Klo / Zeugen
};

export const DRINK_CATEGORIES = {
  shot: {
    key: "shot",
    label: "Shot",
    examples: "Kurzer (2–4 cl)",
    par: 1,
    deckel: 2,
    parEditable: false,
    deckelEditable: false,
    isShot: true
  },
  mini: {
    key: "mini",
    label: "Mini",
    examples: "0,2 l (Wein, Sekt, klein)",
    par: 2,
    deckel: 2,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  normal: {
    key: "normal",
    label: "Normal",
    examples: "0,33 l (Bier, Radler, Spritzer)",
    par: 3,
    deckel: 3,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  gross: {
    key: "gross",
    label: "Groß",
    examples: "0,5 l (Bier, Weizen, Longdrink)",
    par: 4,
    deckel: 4,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  cocktail: {
    key: "cocktail",
    label: "Cocktail",
    examples: "Starker Cocktail (z. B. Long Island)",
    par: 4,
    deckel: 4,
    parEditable: true,
    deckelEditable: false,
    isShot: false
  },
  mass: {
    key: "mass",
    label: "Maß",
    examples: "1 l Maß / großer Pitcher p. P.",
    par: 6,
    deckel: 5,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  custom: {
    key: "custom",
    label: "Custom",
    examples: "Spezialdrink (Meter, Flasche etc.)",
    par: 4,
    deckel: 4,
    parEditable: true,
    deckelEditable: true,
    isShot: false
  }
};

export const DRINK_ORDER = ["shot", "mini", "normal", "gross", "cocktail", "mass", "custom"];

export const BASIC_RULES = [
  {
    nr: 1,
    title: "Hole-in-One (Exen)",
    text: "Getränk (kein Shot) in 1 Zug ohne Absetzen leeren → 1 Schluck eintragen → max. −3 (niemals −4 oder −5)."
  },
  {
    nr: 2,
    title: "Deckel & Aufgeben (Skip)",
    text: "Maximaler Trink-Score ist der Deckel. Aufgeben (Skip) ersetzt den Loch-Score fix durch Deckel + 3 (Admin darf bei Übelkeit kulant auf Deckel setzen)."
  },
  {
    nr: 3,
    title: "Verschütten (Admin-Menü, kein Rad)",
    text: "Mini-Spritzer: 0 · Pfütze / kleiner Rest: +1 · halbes Glas: +2 · volles Glas (versehentlich): Deckel (Loch beendet) · absichtlich: Deckel + 3."
  },
  {
    nr: 4,
    title: "Klo-Pause",
    text: "Erlaubt (0), Glas bleibt am Tisch. Mitnehmen kostet fix +2."
  },
  {
    nr: 5,
    title: "Zeugen-Pflicht",
    text: "Trinken zählt nur mit mind. 1 Mitspieler als Zeugen. Heimlich alleine trinken: fix +2."
  },
  {
    nr: 6,
    title: "Dresscode-Bonus",
    text: "−1 Startbonus für echtes Golf-Outfit (Polo, Karo, Schiebermütze) — nur durch den Admin freischaltbar."
  }
];

export const TEST_HOLES = [
  { name: "Clubhaus Bar", drinkCategory: "normal", par: 3, deckel: 3 },
  { name: "Grüner Platz", drinkCategory: "gross", par: 4, deckel: 4 },
  { name: "Bunker Lounge", drinkCategory: "shot", par: 1, deckel: 2 },
  { name: "Finales Green", drinkCategory: "mini", par: 2, deckel: 2 }
];

/* =========================================================
   KRYPTOGRAFISCHE ZUFALLSFUNKTIONEN (PFLICHT)
========================================================= */
export function cryptoRandomUint32() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

export function cryptoRandomFloat() {
  return cryptoRandomUint32() / 0x100000000;
}

export function cryptoRandInt(min, maxInclusive) {
  const lo = Math.ceil(min);
  const hi = Math.floor(maxInclusive);
  const range = hi - lo + 1;
  if (range <= 1) return lo;
  const maxValid = Math.floor(0x100000000 / range) * range;
  let x;
  do {
    x = cryptoRandomUint32();
  } while (x >= maxValid);
  return lo + (x % range);
}

export function cryptoChance(probability) {
  return cryptoRandomFloat() < probability;
}

export function cryptoPick(list) {
  if (!list || list.length === 0) return null;
  return list[cryptoRandInt(0, list.length - 1)];
}

export function cryptoShuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = cryptoRandInt(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // ohne verwechselbare 0/O/1/I
  let suffix = "";
  for (let i = 0; i < 5; i += 1) {
    suffix += chars[cryptoRandInt(0, chars.length - 1)];
  }
  return `PG-${suffix}`;
}

export function generateId(prefix = "id") {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 10; i += 1) {
    out += chars[cryptoRandInt(0, chars.length - 1)];
  }
  return `${prefix}_${out}`;
}

/* =========================================================
   SCORING-FORMELN
========================================================= */
export function getDrinkMeta(categoryKey) {
  return DRINK_CATEGORIES[categoryKey] || DRINK_CATEGORIES.normal;
}

export function isShotHole(drinkCategory, par) {
  return drinkCategory === "shot" || Number(par) === 1;
}

export function calcHoleDrinkScore({ actualSips, preloadApplied = 0, par, deckel, drinkCategory, hasGegenwind = false }) {
  const basePar = Math.max(1, Number(par) || 3);
  const baseDeckel = Math.max(1, Number(deckel) || 3);
  const shot = isShotHole(drinkCategory, basePar);
  const effectivePar = hasGegenwind && !shot && basePar > 1 ? basePar - 1 : basePar;
  const effectiveSips = Math.max(0, Number(actualSips) || 0) + Math.max(0, Number(preloadApplied) || 0);
  const floor = shot ? 0 : -3;
  return Math.min(baseDeckel, Math.max(floor, effectiveSips - effectivePar));
}

export function calcSkipScore(deckel) {
  return (Number(deckel) || 3) + 3;
}

export function calcMaxCountedSips(par, deckel) {
  return (Number(par) || 3) + (Number(deckel) || 3);
}

export function buildSipTableRows(drinkCategory, par, deckel) {
  const p = Math.max(1, Number(par) || 3);
  const d = Math.max(1, Number(deckel) || 3);
  const maxSips = calcMaxCountedSips(p, d);
  const rows = [];
  for (let s = 1; s <= maxSips; s += 1) {
    const score = calcHoleDrinkScore({ actualSips: s, preloadApplied: 0, par: p, deckel: d, drinkCategory });
    let note = "";
    if (s === 1 && !isShotHole(drinkCategory, p)) note = "Hole-in-One";
    else if (s === p) note = "Par";
    else if (s === maxSips) note = "Deckel";
    rows.push({ sips: s, score, note });
  }
  return rows;
}

/* =========================================================
   STANDARD-SPIELEROBJEKT (3-Phasen-Buckets schon angelegt!)
========================================================= */
export function createEmptyBuckets() {
  return {
    activeThisHole: {
      cardHandicap: 0,
      wheelHandicap: 0,
      cardBlocked: false,
      getraenkDiktator: null,
      soloFluch: null,
      windschattenFrom: null,
      curses: []
    },
    pendingNextHole: {
      cardHandicap: 0,
      wheelHandicap: 0,
      cardBlocked: false,
      getraenkDiktator: null,
      soloFluch: null,
      windschattenFrom: null
    },
    pendingAfterNext: {
      wheelHandicap: 0
    }
  };
}

export function createPlayerRecord(name, isNonAlcoholic = false) {
  const buckets = createEmptyBuckets();
  return {
    name: name.trim(),
    isNonAlcoholic: Boolean(isNonAlcoholic),
    paused: false,
    removed: false,
    dresscodeBonus: false,
    yellowCard: false,
    crowns: 0,
    penaltiesTotal: 0,
    bonusTotal: 0,
    courtCount: 0,
    cursesPlayed: 0,
    joinedAt: Date.now(),
    ...buckets
  };
}

/* =========================================================
   FORMATIERUNG & RANGLISTE
========================================================= */
export function normalizeRoomCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
}

export function formatScore(val) {
  const n = Number(val) || 0;
  if (n > 0) return `+${n}`;
  return String(n);
}

export function formatTime(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function getInitials(name) {
  const clean = String(name || "?").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getSortedHoles(room) {
  const map = room?.holes || {};
  return Object.entries(map)
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

export function getHolePreload(player) {
  const a = player?.activeThisHole || {};
  return (Number(a.cardHandicap) || 0) + (Number(a.wheelHandicap) || 0);
}

export function getPendingHandicap(player) {
  const p = player?.pendingNextHole || {};
  return (Number(p.cardHandicap) || 0) + (Number(p.wheelHandicap) || 0);
}

export function computeStandings(room) {
  const settings = { ...DEFAULT_SETTINGS, ...(room?.settings || {}) };
  const holes = getSortedHoles(room);
  const playersMap = room?.players || {};

  const rows = Object.entries(playersMap)
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => !p.removed)
    .map((p) => {
      let holesScore = 0;
      let lockedCount = 0;
      let holeInOnes = 0;
      for (const h of holes) {
        const sc = h.scores?.[p.id];
        if (sc?.locked) {
          holesScore += Number(sc.effectiveScore) || 0;
          lockedCount += 1;
          if (!sc.skipped && !sc.fullSpill && !isShotHole(h.drinkCategory, h.par) && (Number(sc.actualSips) || 0) === 1 && (Number(sc.preloadApplied) || 0) === 0) {
            holeInOnes += 1;
          }
        }
      }
      const penalties = Number(p.penaltiesTotal) || 0;
      const dresscode = settings.dresscodeEnabled && p.dresscodeBonus ? 1 : 0;
      const bonus = (Number(p.bonusTotal) || 0) + dresscode;
      const totalScore = holesScore + penalties - bonus;
      return {
        ...p,
        holesScore,
        lockedCount,
        holeInOnes,
        totalBonus: bonus,
        dresscodeApplied: dresscode === 1,
        totalScore
      };
    });

  rows.sort((a, b) => {
    if (Boolean(a.paused) !== Boolean(b.paused)) return a.paused ? 1 : -1;
    if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
    if ((b.crowns || 0) !== (a.crowns || 0)) return (b.crowns || 0) - (a.crowns || 0);
    if ((a.penaltiesTotal || 0) !== (b.penaltiesTotal || 0)) return (a.penaltiesTotal || 0) - (b.penaltiesTotal || 0);
    if ((a.courtCount || 0) !== (b.courtCount || 0)) return (a.courtCount || 0) - (b.courtCount || 0);
    if ((b.holeInOnes || 0) !== (a.holeInOnes || 0)) return (b.holeInOnes || 0) - (a.holeInOnes || 0);
    return String(a.name).localeCompare(String(b.name), "de");
  });

  // Plätze mit Gleichstand berechnen
  let currentRank = 0;
  let lastKey = null;
  let activeIdx = 0;
  for (const r of rows) {
    if (r.paused) {
      r.rank = null;
      continue;
    }
    activeIdx += 1;
    const key = `${r.totalScore}|${r.crowns || 0}|${r.penaltiesTotal || 0}|${r.courtCount || 0}`;
    if (key !== lastKey) {
      currentRank = activeIdx;
      lastKey = key;
    }
    r.rank = currentRank;
  }

  return rows;
}