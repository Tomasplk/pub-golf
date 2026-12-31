/* =========================================================
   PUB GOLF — Daten, Konstanten, Formeln & Crypto-Zufall
   Kein Math.random() — ausschließlich crypto.getRandomValues
========================================================= */

export const DEFAULT_SETTINGS = {
  fifoMaxRules: 2,              // 0 | 1 | 2 | 3
  cardsEnabled: true,           // true | false
  timeBombEnabled: true,        // nur wirksam wenn cardsEnabled === true
  caddySwapEnabled: true,       // Hygiene-Option (Pool 1)
  petzMode: "wheel_and_direct", // "wheel_and_direct" | "direct_only" | "off"
  dresscodeEnabled: true,       // Admin-Schalter (-1)
  fixPenaltiesEnabled: true,    // Verschütten / Klo / Zeugen
  disabledRuleIds: {},          // { [ruleId]: true } — fehlender Key/false = aktiv
  disabledCardIds: {}           // { [cardId]: true } — vorbereitet für Etappe 3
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
    deckel: 3,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  normal: {
    key: "normal",
    label: "Normal",
    examples: "0,33 l (Bier, Radler, Spritzer)",
    par: 3,
    deckel: 4,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  gross: {
    key: "gross",
    label: "Groß",
    examples: "0,5 l (Bier, Weizen, Longdrink)",
    par: 5,
    deckel: 4,
    parEditable: false,
    deckelEditable: false,
    isShot: false
  },
  cocktail: {
    key: "cocktail",
    label: "Cocktail",
    examples: "Starker Cocktail (z. B. Long Island)",
    par: 5,
    deckel: 4,
    parEditable: true,
    deckelEditable: false,
    isShot: false
  },
  mass: {
    key: "mass",
    label: "Maß",
    examples: "1 l Maß / großer Pitcher p. P.",
    par: 8,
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
    text: "Bis zum Max (Par + Deckel) zählt max. der Deckel; über dem Max gibt es wie beim Minigolf Deckel + 1. Aufgeben (Skip) ersetzt den Loch-Score fix durch Deckel + 3. Bei mündlicher Entscheidung darf der Admin einen separaten Kulanz-Skip (Deckel) vergeben. Zu spät am Loch (Admin-Menü): fix +1."
  },
  {
    nr: 3,
    title: "Verschütten (Admin-Menü, kein Rad)",
    text: "Mini-Spritzer: 0 · Pfütze / kleiner Rest: +1 · halbes Glas: +2 · volles Glas verschüttet: Deckel + 3 (Loch beendet; optional mündlich Kulanz-Skip = Deckel) · absichtlich: Deckel + 3."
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

export const WHEEL_VIOLATION_PRESETS = [
  {
    id: "rule_speech",
    label: "Sprach- / Wortregel verletzt",
    hint: "z. B. Siezen, Ja/Nein, Zahlen, Namen oder Tabu-Wort",
    kind: "wheel"
  },
  {
    id: "drink_etiquette",
    label: "Trink- / Etikette-Verstoß",
    hint: "z. B. falsche Hand, Finger, Kleiner Finger hoch, Ohne Zähne, Doppel-Anstoßen",
    kind: "wheel"
  },
  {
    id: "reaction_missed",
    label: "Reaktion verpennt",
    hint: "z. B. Letzter beim Daumen-Master, Flugfreigabe verpasst, Echo-Putt verpennt",
    kind: "wheel"
  },
  {
    id: "behavior_conduct",
    label: "Verhaltensverstoß",
    hint: "z. B. Fluchen, Fingerzeigen, T-Rex-Arme, Kein Blick aufs Ziel",
    kind: "wheel"
  },
  {
    id: "other_wheel",
    label: "Sonstiger Verstoß…",
    hint: "Optional: kurz beschreiben",
    kind: "wheel",
    requiresNote: true
  }
];

export const FIXED_PENALTIES = [
  { id: "spill_1", label: "Verschütten (Pfütze / kleiner Rest)", points: 1, handicap: 0, kind: "fixed" },
  { id: "spill_2", label: "Verschütten (halbes Glas)", points: 2, handicap: 0, kind: "fixed" },
  { id: "toilet_with_glass", label: "Klo-Pause mit Glas", points: 2, handicap: 0, kind: "fixed" },
  { id: "witness_missing", label: "Zeugen-Pflicht verletzt (heimlich trinken)", points: 2, handicap: 0, kind: "fixed" },
  { id: "late_hole", label: "Zu spät am Loch", points: 1, handicap: 0, kind: "fixed" }
];

export const HOLE_CATEGORY_DEFAULTS = Object.fromEntries(
  DRINK_ORDER.map((key) => {
    const category = DRINK_CATEGORIES[key];
    return [category.label, { par: category.par, cap: category.deckel }];
  })
);

export const DRINK_PRESETS = [
  "Helles 0,5l",
  "Weißbier 0,5l",
  "Pils 0,33l",
  "Radler 0,5l",
  "Aperol Spritz",
  "Hugo",
  "Gin Tonic",
  "Vodka Lemon",
  "Mexikaner",
  "Pfeffi",
  "Lillet Wild Berry"
];

export const TEST_HOLES = [
  { name: "Clubhaus Bar", drinkCategory: "normal", par: 3, deckel: 4 },
  { name: "Grüner Platz", drinkCategory: "gross", par: 5, deckel: 4 },
  { name: "Bunker Lounge", drinkCategory: "shot", par: 1, deckel: 2 },
  { name: "Finales Green", drinkCategory: "mini", par: 2, deckel: 3 }
];

/* =========================================================
   ETAPPE 2: ALLE 22 FIFO-ZUSATZREGELN
   5 Sprachregeln — mehrere Sprachregeln gleichzeitig erlaubt.
   Pro Spieler, Regel & Loch gilt: max. 2× strafbar.
========================================================= */
export const FIFO_CATEGORY_LABELS = {
  language: "Sprache",
  drink: "Trinken",
  action: "Aktion",
  social: "Sozial",
  behavior: "Verhalten"
};

export const MAX_VIOLATIONS_PER_RULE_PER_HOLE = 2;

export const FIFO_RULES = [
  // 5 Sprachregeln (mehrere gleichzeitig erlaubt)
  {
    id: "no_yes_no",
    title: "Kein Ja / Nein",
    category: "language",
    isLanguage: true,
    short: "„Ja“ und „Nein“ sind komplett tabu.",
    detail: "Erlaubt sind Alternativen wie „Stimmt“, „Niemals“ oder Nicken/Kopfschütteln."
  },
  {
    id: "no_numbers",
    title: "Keine Zahlen",
    category: "language",
    isLanguage: true,
    short: "Keine Zahlen laut aussprechen (auch kein „ein“, „zwei“, Uhrzeit).",
    detail: "Umschreibt Mengen mit „ein paar“, „viele“ oder zeigt sie mit den Fingern."
  },
  {
    id: "tabu_words",
    title: "Tabu-Wörter",
    category: "language",
    isLanguage: true,
    special: "tabu",
    repeatable: true,
    short: "3 verbotene Alltagswörter (oder 1–4 eigene) dürfen nicht fallen.",
    detail: "Wer eines der aktiven Tabu-Wörter laut sagt, wird sofort gepetzt."
  },
  {
    id: "no_names",
    title: "Keine Namen",
    category: "language",
    isLanguage: true,
    short: "Vornamen der Mitspieler sind verboten.",
    detail: "Nutzt „Caddy“, „Chef“, „Sie“ oder lustige Spitznamen."
  },
  {
    id: "siezen",
    title: "Siezen",
    category: "language",
    isLanguage: true,
    short: "Alle Mitspieler müssen strikt gesiezt werden.",
    detail: "Wer „du“, „dich“, „dir“ oder „dein“ zu einem Mitspieler sagt, wird gepetzt."
  },

  // 2 Spezial-Regeln mit Live-Mechanik
  {
    id: "thumb_master",
    title: "Daumen-Master",
    category: "action",
    isLanguage: false,
    special: "thumb",
    short: "Der Daumen-Master legt seinen Daumen unauffällig an die Tischkante.",
    detail: "Alle ziehen sofort nach — der Letzte wird gepetzt. Danach (oder per Button) rotiert der Daumen-Master weiter."
  },
  {
    id: "drink_buddies",
    title: "Trink-Buddies",
    category: "social",
    isLanguage: false,
    special: "buddies",
    short: "Zufällig ausgeloste Paare (bei ungerader Zahl ein Trio).",
    detail: "Trinkt ein Buddy einen regulären Schluck, zieht der Partner mit einem kleinen Anstoß-Schluck nach (Alkoholfrei passt an)."
  },

  // Trink- & Aktionsregeln
  {
    id: "left_hand",
    title: "Linke Hand Pflicht",
    category: "drink",
    isLanguage: false,
    short: "Glas ausschließlich mit der schwachen Hand halten & trinken.",
    detail: "Wer das Glas mit der starken Hand greift oder trinkt, löst Alarm aus. (Linkshänder nehmen rechts.)"
  },
  {
    id: "pinky_up",
    title: "Kleiner Finger hoch",
    category: "drink",
    isLanguage: false,
    short: "Beim Trinken zeigt der kleine Finger edel nach oben.",
    detail: "Golfclub-Etikette: vergisst jemand den abgespreizten Finger am Glas → Petzen!"
  },
  {
    id: "three_finger_grip",
    title: "Drei-Finger-Griff",
    category: "drink",
    isLanguage: false,
    short: "Glas nur mit höchstens 3 Fingern halten (nicht umklammern).",
    detail: "Gilt bei jedem Schluck — Ausnahme: sehr schwere Maßkrüge (Admin-Ermessen)."
  },
  {
    id: "no_teeth",
    title: "Ohne Zähne",
    category: "drink",
    isLanguage: false,
    short: "Lippen beim Trinken über den Zähnen halten.",
    detail: "Jeder Schluck wird mit einem zahnfreien Lächeln genommen."
  },
  {
    id: "double_toast",
    title: "Doppel-Anstoßen",
    category: "social",
    isLanguage: false,
    short: "Vor jedem Schluck zweimal anstoßen.",
    detail: "Ein kurzes doppeltes Anstoßen genügt; niemand muss dafür extra trinken."
  },
  {
    id: "flight_clearance",
    title: "Flugfreigabe",
    category: "action",
    isLanguage: false,
    short: "Vor dem Trinken klar hörbar „Ball!“ sagen.",
    detail: "Erst nach der hörbaren Flugfreigabe darf das Glas die Lippen berühren."
  },
  {
    id: "stand_to_putt",
    title: "Aufstehen zum Putten",
    category: "action",
    isLanguage: false,
    short: "Jeder Schluck im Stehen.",
    detail: "Vor jedem Schluck kurz aufstehen; danach darf wieder Platz genommen werden."
  },
  {
    id: "blind_flight",
    title: "Kein Blick aufs Ziel (Blindflug)",
    category: "action",
    isLanguage: false,
    short: "Sobald das Glas die Lippen berührt, Augen schließen (oder an die Decke schauen).",
    detail: "Der Blick bleibt geschlossen oder geht sicher nach oben, bis das Glas abgesetzt ist."
  },
  {
    id: "echo_putt",
    title: "Echo-Putt",
    category: "social",
    isLanguage: false,
    short: "Wenn irgendjemand (auch andere Gäste in der Bar!) niest, hustet oder rülpst, stoßen alle kurz an.",
    detail: "Der Anstoß ist kurz und freiwillig; niemand muss sein Getränk leeren."
  },
  {
    id: "green_applause",
    title: "Beifall auf dem Green",
    category: "social",
    isLanguage: false,
    short: "Leert jemand sein Glas, klatschen alle leise golfmäßig mit den Fingerspitzen.",
    detail: "Der Beifall bleibt leise und respektvoll gegenüber anderen Gästen."
  },
  {
    id: "table_tap",
    title: "Tisch-Klopfen",
    category: "action",
    isLanguage: false,
    short: "Nach dem Trinken auf den Tisch klopfen.",
    detail: "Einmal leicht klopfen genügt."
  },
  {
    id: "custom_rule",
    title: "Custom Rule",
    category: "behavior",
    isLanguage: false,
    isCustom: true,
    needsInput: true,
    repeatable: true,
    short: "Füge deine eigene Regel ein.",
    detail: "Lege eine eigene Zusatzregel für eure Runde fest."
  },
  // Bestehende Aktions-, Sozial- & Verhaltensregeln
  {
    id: "no_pointing",
    title: "Kein Fingerzeigen",
    category: "action",
    isLanguage: false,
    short: "Mit dem Zeigefinger auf jemanden zeigen ist verboten.",
    detail: "Zeigt nur mit der ganzen offenen Hand oder dem Ellbogen."
  },
  {
    id: "no_swearing",
    title: "Kein Fluchen",
    category: "behavior",
    isLanguage: false,
    short: "Klassische Schimpfwörter am Tisch sind gesperrt.",
    detail: "Wut über den Score darf nur mit „Oh je!“, „Bunker!“ oder „Sapperlot!“ raus."
  },
  {
    id: "trex_arms",
    title: "T-Rex-Arme",
    category: "action",
    isLanguage: false,
    short: "Beim Trinken bleiben die Ellbogen eng am Körper.",
    detail: "Keine weiten Armbewegungen beim Anheben des Glases."
  }
];

export const TABU_PRESETS = [
  ["Bier", "Trinken", "Glas"],
  ["Alter", "Digger", "Bro"],
  ["Geil", "Krass", "Party"],
  ["Schluck", "Exen", "Shot"]
];

export function getFifoRule(ruleId) {
  return FIFO_RULES.find((r) => r.id === ruleId) || null;
}

/* =========================================================
   ETAPPE 2: 12-FELDER-GLÜCKSRAD & 4 DIREKT-BUTTONS
   3× +1, 2× Handicap, 2× Stamperl und je 1× +2, Gelb,
   Blinde Karte weg, Karten-Sperre und Freispruch.
========================================================= */
export const WHEEL_SLICES = [
  { id: "freispruch", label: "Freispruch", short: "Frei", emoji: "🍀", type: "free", value: 0, color: "#1d6e4a" },
  { id: "plus1_a", label: "Strafe +1", short: "+1", emoji: "➕", type: "points", value: 1, color: "#7d5b18" },
  { id: "stamperl_a", label: "Stamperl", short: "Shot", emoji: "🥃", type: "stamperl", value: 0, color: "#22537d" },
  { id: "handicap_a", label: "Handicap +1", short: "Hcp +1", emoji: "⛳", type: "handicap", value: 1, color: "#185e58" },
  { id: "plus1_b", label: "Strafe +1", short: "+1", emoji: "➕", type: "points", value: 1, color: "#7d5b18" },
  { id: "yellow", label: "Gelbe Karte", short: "Gelb", emoji: "🟡", type: "yellow", value: 0, color: "#8c7212" },
  { id: "stamperl_b", label: "Stamperl", short: "Shot", emoji: "🥃", type: "stamperl", value: 0, color: "#22537d" },
  { id: "plus2_a", label: "Strafe +2", short: "+2", emoji: "🔥", type: "points", value: 2, color: "#8d2c2c" },
  { id: "blind_card", label: "Blinde Karte weg", short: "Blind", emoji: "🃏", type: "blind_card", value: 0, color: "#68427a" },
  { id: "handicap_b", label: "Handicap +1", short: "Hcp +1", emoji: "⛳", type: "handicap", value: 1, color: "#185e58" },
  { id: "card_block", label: "Karten-Sperre", short: "Sperre", emoji: "🔒", type: "card_block", value: 0, color: "#684d2d" },
  { id: "plus1_c", label: "Strafe +1", short: "+1", emoji: "➕", type: "points", value: 1, color: "#7d5b18" }
];

export const DIRECT_PENALTIES = [
  { id: "d_plus1", label: "+1 Punkt", type: "points", value: 1, emoji: "➕", cls: "btn-secondary" },
  { id: "d_plus2", label: "+2 Punkte", type: "points", value: 2, emoji: "🔥", cls: "btn-danger" },
  { id: "d_stamperl", label: "Stamperl", type: "stamperl", value: 0, emoji: "🥃", cls: "btn-primary" },
  { id: "d_free", label: "Freispruch", type: "free", value: 0, emoji: "🍀", cls: "btn-secondary" }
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

export function normalizeRuleText(raw) {
  return String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function getFifoRuleDisplayTitle(ruleInstance) {
  if (!ruleInstance) return "Zusatzregel";
  const def = getFifoRule(ruleInstance.ruleId || ruleInstance.id);
  const customText = String(ruleInstance.customText || "").trim();
  if (def?.isCustom && customText) return customText;
  if (customText && def?.special === "tabu") return `${def.title}: ${customText}`;
  return def?.title || ruleInstance.title || `Frühere Regel (${String(ruleInstance.ruleId || "unbekannt")})`;
}

export function toArray(val) {
  if (Array.isArray(val)) return val.filter((v) => v !== undefined && v !== null);
  if (val && typeof val === "object") return Object.values(val).filter((v) => v !== undefined && v !== null);
  return [];
}

export function isCustomRuleTextActive(room, ruleId, rawText) {
  const normalizeTabuList = (val) => {
    const parts = Array.isArray(val) || (val && typeof val === "object")
      ? toArray(val)
      : String(val || "").split(/[,;\n]+/);
    return [...new Set(
      parts
        .map((w) => String(w || "").trim().toLowerCase().replace(/\s+/g, " "))
        .filter(Boolean)
    )].sort().join(", ");
  };
  const target = ruleId === "tabu_words" ? normalizeTabuList(rawText) : normalizeRuleText(rawText);
  if (!target) return false;
  const activeList = toArray(room?.fifo?.active);
  const queued = room?.queuedRule || null;
  const checkList = queued ? [...activeList, queued] : activeList;
  return checkList.some((entry) => {
    if (!entry) return false;
    const entryRuleId = entry.ruleId ?? entry.id;
    if (ruleId === "custom_rule" && entryRuleId === "custom_rule") {
      return normalizeRuleText(entry.customText) === target;
    }
    if (ruleId === "tabu_words" && entryRuleId === "tabu_words") {
      const tabuArr = toArray(entry.tabuWords);
      const source = tabuArr.length > 0 ? tabuArr : entry.customText;
      return normalizeTabuList(source) === target;
    }
    return false;
  });
}

function serializeRuleOption(rule) {
  return {
    id: rule.id,
    title: rule.title,
    category: rule.category || "behavior",
    short: rule.short || "",
    detail: rule.detail || "",
    isLanguage: Boolean(rule.isLanguage),
    isCustom: Boolean(rule.isCustom),
    needsInput: Boolean(rule.needsInput),
    repeatable: Boolean(rule.repeatable),
    special: rule.special || null
  };
}

/**
 * Liefert { options, didResetUsedIds } für die automatische FIFO-Regelwahl.
 * - schließt aktive, wartende & deaktivierte Regeln aus
 * - custom_rule erscheint mit exakt 25 % Wahrscheinlichkeit (falls wählbar),
 *   außer es gibt ohne sie insgesamt weniger als `count` Optionen
 * - repeatable-Regeln werden nicht durch usedRuleIds blockiert
 */
export function pickFifoOptions(room, count = 3) {
  const targetCount = Math.max(1, Number(count) || 3);
  const settings = room?.settings || {};
  const activeRaw = room?.fifo?.active || [];
  const activeFifo = Array.isArray(activeRaw) ? activeRaw.filter(Boolean) : Object.values(activeRaw).filter(Boolean);
  const queuedRule = room?.queuedRule || null;
  const usedRaw = room?.rulesState?.usedRuleIds || [];
  const usedSet = new Set(Array.isArray(usedRaw) ? usedRaw : Object.values(usedRaw));

  const forbiddenIds = new Set([
    ...activeFifo.filter((r) => {
      const def = getFifoRule(r.ruleId || r.id);
      return !def?.repeatable;
    }).map((r) => r.ruleId || r.id),
    ...(queuedRule && !getFifoRule(queuedRule.ruleId || queuedRule.id)?.repeatable
      ? [queuedRule.ruleId || queuedRule.id]
      : [])
  ].filter(Boolean));

  const eligibleAll = FIFO_RULES.filter(
    (r) => isRuleEnabled(settings, r.id) && !forbiddenIds.has(r.id)
  );
  if (eligibleAll.length === 0) {
    return { options: [], didResetUsedIds: false };
  }

  const customDef = eligibleAll.find((r) => r.id === "custom_rule") || null;
  const regularAll = eligibleAll.filter((r) => r.id !== "custom_rule");

  const picked = [];
  let includeCustom = false;
  if (customDef && cryptoChance(0.25)) {
    picked.push(customDef);
    includeCustom = true;
  }

  const neededRegular = Math.min(targetCount - picked.length, regularAll.length);
  const unusedRegular = regularAll.filter((r) => r.repeatable || !usedSet.has(r.id));
  let didResetUsedIds = false;

  if (unusedRegular.length >= neededRegular) {
    picked.push(...cryptoShuffle(unusedRegular).slice(0, neededRegular));
  } else {
    picked.push(...cryptoShuffle(unusedRegular));
    const pickedIds = new Set(picked.map((r) => r.id));
    const recycled = regularAll.filter((r) => !pickedIds.has(r.id));
    if (recycled.length > 0) {
      didResetUsedIds = true;
      picked.push(...cryptoShuffle(recycled).slice(0, neededRegular - unusedRegular.length));
    }
  }

  // Fallback nur, wenn es ohne custom_rule weniger als targetCount aktive Optionen gäbe
  if (!includeCustom && customDef && picked.length < targetCount) {
    picked.push(customDef);
  }

  return {
    options: cryptoShuffle(picked).slice(0, targetCount).map(serializeRuleOption),
    didResetUsedIds
  };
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
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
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
  const cleanSips = Math.max(0, Number(actualSips) || 0);
  const cleanPreload = Math.max(0, Number(preloadApplied) || 0);
  if (cleanSips === 0 && !shot) {
    return Math.min(baseDeckel, cleanPreload);
  }
  const maxCountedSips = calcMaxCountedSips(basePar, baseDeckel);
  if (cleanSips > maxCountedSips) {
    return baseDeckel + 1;
  }
  const effectivePar = hasGegenwind && !shot && basePar > 1 ? basePar - 1 : basePar;
  const effectiveSips = cleanSips + cleanPreload;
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
   3-PHASEN-BUCKET-LOGIK & SPIELEROBJEKT
========================================================= */
export function createEmptyBuckets() {
  return {
    activeThisHole: {
      cardHandicap: 0,
      wheelHandicap: 0,
      wheelHandicapHistoryIds: [],
      cardBlocked: false,
      cardBlockedHistoryIds: [],
      getraenkDiktator: null,
      soloFluch: null,
      windschattenFrom: null,
      curses: []
    },
    pendingNextHole: {
      cardHandicap: 0,
      wheelHandicap: 0,
      wheelHandicapHistoryIds: [],
      cardBlocked: false,
      cardBlockedHistoryIds: [],
      getraenkDiktator: null,
      soloFluch: null,
      windschattenFrom: null
    },
    pendingAfterNext: {
      wheelHandicap: 0,
      wheelHandicapHistoryIds: []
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

export function getHolePreload(player) {
  const a = player?.activeThisHole || {};
  return (Number(a.cardHandicap) || 0) + (Number(a.wheelHandicap) || 0);
}

export function getPendingHandicap(player) {
  const p = player?.pendingNextHole || {};
  return (Number(p.cardHandicap) || 0) + (Number(p.wheelHandicap) || 0);
}

export function getAfterNextHandicap(player) {
  return Number(player?.pendingAfterNext?.wheelHandicap) || 0;
}

/**
 * Schiebt die 3 Schubladen eines Spielers exakt um 1 Loch weiter.
 * Handicap +1 Verschiebungsregel: max. +1 wheelHandicap pro Loch.
 */
export function computeShiftedBuckets(player) {
  const oldNext = player?.pendingNextHole || {};
  const oldAfter = player?.pendingAfterNext || {};

  const nextWheelRaw = Number(oldNext.wheelHandicap) || 0;
  const activeWheel = Math.min(1, nextWheelRaw);
  const wheelOverflowFromNext = Math.max(0, nextWheelRaw - 1);

  const afterWheelRaw = (Number(oldAfter.wheelHandicap) || 0) + wheelOverflowFromNext;
  const pendingWheel = Math.min(1, afterWheelRaw);
  const pendingAfterWheel = Math.max(0, afterWheelRaw - 1);
  const nextHistoryIds = toArray(oldNext.wheelHandicapHistoryIds);
  const previousAfterHistoryIds = toArray(oldAfter.wheelHandicapHistoryIds);
  const activeHistoryIds = nextHistoryIds.slice(0, activeWheel);
  const overflowHistoryIds = nextHistoryIds.slice(activeWheel);
  const afterHistoryIds = [
    ...overflowHistoryIds,
    ...previousAfterHistoryIds
  ];
  const cardBlockedHistoryIds = toArray(oldNext.cardBlockedHistoryIds);

  return {
    activeThisHole: {
      cardHandicap: Number(oldNext.cardHandicap) || 0,
      wheelHandicap: activeWheel,
      wheelHandicapHistoryIds: activeHistoryIds,
      cardBlocked: Boolean(oldNext.cardBlocked),
      cardBlockedHistoryIds,
      getraenkDiktator: oldNext.getraenkDiktator || null,
      soloFluch: oldNext.soloFluch || null,
      windschattenFrom: oldNext.windschattenFrom || null,
      curses: []
    },
    pendingNextHole: {
      cardHandicap: 0,
      wheelHandicap: pendingWheel,
      wheelHandicapHistoryIds: afterHistoryIds.slice(0, pendingWheel),
      cardBlocked: false,
      cardBlockedHistoryIds: [],
      getraenkDiktator: null,
      soloFluch: null,
      windschattenFrom: null
    },
    pendingAfterNext: {
      wheelHandicap: pendingAfterWheel,
      wheelHandicapHistoryIds: afterHistoryIds.slice(pendingWheel)
    }
  };
}

export function updateWheelHandicapBuckets(player, historyId, { remove = false, preferredBucket = null } = {}) {
  const bucketNames = ["activeThisHole", "pendingNextHole", "pendingAfterNext"];
  const nextPlayer = { ...player };
  for (const name of bucketNames) {
    nextPlayer[name] = {
      ...(player?.[name] || {}),
      wheelHandicapHistoryIds: toArray(player?.[name]?.wheelHandicapHistoryIds)
    };
  }

  if (remove) {
    const targetBucket = bucketNames.find((name) =>
      nextPlayer[name].wheelHandicapHistoryIds.includes(historyId)
    ) || null;
    if (!targetBucket) return { player: nextPlayer, targetBucket: null, changed: false };
    const bucket = nextPlayer[targetBucket];
    bucket.wheelHandicap = Math.max(0, (Number(bucket.wheelHandicap) || 0) - 1);
    bucket.wheelHandicapHistoryIds = bucket.wheelHandicapHistoryIds.filter((id) => id !== historyId);
    if (
      targetBucket === "pendingNextHole" &&
      (Number(bucket.wheelHandicap) || 0) < 1 &&
      (Number(nextPlayer.pendingAfterNext?.wheelHandicap) || 0) > 0
    ) {
      const afterIds = nextPlayer.pendingAfterNext.wheelHandicapHistoryIds;
      const promotedId = afterIds.shift();
      nextPlayer.pendingAfterNext.wheelHandicap = Math.max(0, (Number(nextPlayer.pendingAfterNext.wheelHandicap) || 0) - 1);
      bucket.wheelHandicap = (Number(bucket.wheelHandicap) || 0) + 1;
      if (promotedId) bucket.wheelHandicapHistoryIds.push(promotedId);
    }
    return { player: nextPlayer, targetBucket, changed: true };
  }

  const existingBucket = bucketNames.find((name) =>
    nextPlayer[name].wheelHandicapHistoryIds.includes(historyId)
  );
  if (existingBucket) return { player: nextPlayer, targetBucket: existingBucket, changed: false };

  const available = (name) => name === "pendingAfterNext" || (Number(nextPlayer[name].wheelHandicap) || 0) < 1;
  const targetBucket = preferredBucket &&
    ["pendingNextHole", "pendingAfterNext"].includes(preferredBucket) &&
    available(preferredBucket)
    ? preferredBucket
    : ["pendingNextHole", "pendingAfterNext"].find(available) || null;
  if (!targetBucket) return { player: nextPlayer, targetBucket: null, changed: false };

  const bucket = nextPlayer[targetBucket];
  bucket.wheelHandicap = (Number(bucket.wheelHandicap) || 0) + 1;
  bucket.wheelHandicapHistoryIds = [...bucket.wheelHandicapHistoryIds, historyId];
  return { player: nextPlayer, targetBucket, changed: true };
}

/**
 * Erzeugt Zufallspaare für „Trink-Buddies“ (bei ungerader Zahl ein Trio).
 */
export function buildBuddyPairs(playerIds) {
  const shuffled = cryptoShuffle(playerIds.filter(Boolean));
  const groups = [];
  let i = 0;
  while (i < shuffled.length) {
    if (shuffled.length - i === 3) {
      groups.push(shuffled.slice(i, i + 3));
      break;
    }
    if (shuffled.length - i === 1) {
      if (groups.length > 0) groups[groups.length - 1].push(shuffled[i]);
      else groups.push([shuffled[i]]);
      break;
    }
    groups.push(shuffled.slice(i, i + 2));
    i += 2;
  }
  return groups;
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

export function buildPlayerShortCodes(players) {
  const list = Array.isArray(players)
    ? players.map((p, idx) => ({ id: p?.id ?? String(idx), ...(p || {}) }))
    : Object.entries(players || {}).map(([id, p]) => ({ id, ...(p || {}) }));

  const sorted = list
    .filter((p) => p && p.id)
    .sort((a, b) => {
      const ta = Number(a.joinedAt) || 0;
      const tb = Number(b.joinedAt) || 0;
      if (ta !== tb) return ta - tb;
      return String(a.id).localeCompare(String(b.id));
    });

  const used = new Set();
  const map = {};

  for (const p of sorted) {
    const norm = (str) => String(str || "")
      .replace(/ß/gi, "SS")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const baseRaw = norm(getInitials(p.name));
    const letters = norm(p.name);
    const first = letters[0] || baseRaw[0] || "P";
    const base = (baseRaw.length >= 2 ? baseRaw.slice(0, 2) : (first + (letters[1] || "P"))).toUpperCase();

    let chosen = null;
    if (!used.has(base)) {
      chosen = base;
    } else {
      for (let i = 1; i < letters.length; i += 1) {
        const cand = `${first}${letters[i]}`;
        if (!used.has(cand)) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        let num = 2;
        while (used.has(`${first}${num}`)) num += 1;
        chosen = `${first}${num}`;
      }
    }
    used.add(chosen);
    map[p.id] = chosen;
  }

  return map;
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
    .map(([id, data]) => ({ id, ...(data || {}) }))
    .sort((a, b) => (a.order ?? a.number ?? 999) - (b.order ?? b.number ?? 999));
}

export function getCurrentRuleHoleId(room) {
  const holes = getSortedHoles(room);
  const currentId = room?.meta?.currentHoleId;
  if (currentId && room?.holes?.[currentId] && !room.holes[currentId].evaluated) {
    return currentId;
  }
  const firstOpen = holes.find((h) => !h.evaluated);
  if (firstOpen) return firstOpen.id;
  if (holes.length > 0) return holes[holes.length - 1].id;
  return "pre_game";
}

export function countPlayerRuleViolationsAtHole(room, playerId, ruleKey, holeId) {
  if (!room || !playerId || !ruleKey || !holeId) return 0;
  const historyMap = room?.court?.history || room?.courtHistory || {};
  let count = 0;

  for (const entry of Object.values(historyMap)) {
    if (!entry || entry.undone) continue;
    if (entry.resolutionType === "fixed" || entry.kind === "fixed") continue;
    if (entry.resolutionType === "free" || entry.sliceId === "freispruch" || entry.sliceId === "d_free") continue;
    const entryPid = entry.accusedId || entry.playerId;
    if (entryPid === playerId && entry.ruleKey === ruleKey && entry.holeId === holeId) {
      count += 1;
    }
  }

  const activeCase = room?.court?.activeCase;
  if (
    activeCase &&
    ["pending", "spinning"].includes(activeCase.status) &&
    activeCase.accusedId === playerId &&
    activeCase.ruleKey === ruleKey &&
    activeCase.holeId === holeId
  ) {
    count += 1;
  }

  return count;
}

export function calcEffectiveScorePreload(score, historyMap = {}) {
  const ids = toArray(score?.wheelHandicapHistoryIds);
  const inactiveCount = ids.filter((id) => {
    const entry = historyMap instanceof Map ? historyMap.get(id) : historyMap?.[id];
    return !entry || entry.undone;
  }).length;
  return Math.max(0, (Number(score?.preloadApplied) || 0) - inactiveCount);
}

export function computePlayerScoreBreakdown(room, playerId) {
  const holes = getSortedHoles(room);
  const player = room?.players?.[playerId] || {};
  const historyRaw = room?.court?.history || room?.courtHistory || {};
  const playerHistory = Object.entries(historyRaw)
    .map(([id, entry]) => ({ id, ...(entry || {}) }))
    .filter((entry) => (entry.accusedId || entry.playerId) === playerId)
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const historyById = new Map(playerHistory.map((entry) => [entry.id, entry]));
  const activeHistory = playerHistory.filter((entry) => !entry.undone);
  const lockedScores = holes
    .map((hole) => hole.scores?.[playerId] ?? room?.scores?.[hole.id]?.[playerId])
    .filter((entry) => entry && typeof entry === "object" && entry.locked !== false);
  const appliedHandicapIds = new Set(
    lockedScores.flatMap((entry) => toArray(entry.wheelHandicapHistoryIds))
  );
  const forfeitedHandicapIdsSet = new Set(
    lockedScores.flatMap((entry) => toArray(entry.forfeitedHandicapIds))
  );
  const pendingHandicapIds = new Set(
    ["activeThisHole", "pendingNextHole", "pendingAfterNext"]
      .flatMap((bucket) => toArray(player[bucket]?.wheelHandicapHistoryIds))
  );

  const holeItems = [];
  let holePoints = 0;
  for (const hole of holes) {
    const entry = hole.scores?.[playerId] ?? room?.scores?.[hole.id]?.[playerId] ?? null;
    const number = hole.number ?? hole.order ?? 0;
    if (entry == null || (typeof entry === "object" && entry.locked === false)) {
      holeItems.push({
        holeId: hole.id,
        number,
        name: hole.name || "Loch",
        status: "open",
        points: null,
        preloadApplied: 0,
        detail: "offen"
      });
      continue;
    }

    const par = Number(hole.par ?? 0);
    let points = 0;
    let detail = "";
    let preloadApplied = Number(entry?.preloadApplied) || 0;
    if (typeof entry === "number") {
      points = entry;
      preloadApplied = 0;
      detail = formatScore(points);
    } else if (entry.effectiveScore != null) {
      points = Number(entry.effectiveScore) || 0;
      const forfeitedIds = toArray(entry.forfeitedHandicapIds);
      const discardedHandicaps = forfeitedIds.filter((id) =>
        historyById.has(id) && !historyById.get(id).undone
      ).length;
      const discardedSuffix = discardedHandicaps > 0 ? ` · +${discardedHandicaps} Hcp verfallen` : "";
      if (entry.deliberateSpill) {
        preloadApplied = 0;
        detail = `Absichtlich umgeworfen (${formatScore(points)})${discardedSuffix}`;
      } else if (entry.fullSpill) {
        preloadApplied = 0;
        detail = `Volles Glas verschüttet (${formatScore(points)})${discardedSuffix}`;
      } else if (entry.kulanzSkip) {
        preloadApplied = 0;
        detail = `Kulanz-Skip (${formatScore(points)})${discardedSuffix}`;
      } else if (entry.skipped) {
        preloadApplied = 0;
        detail = `Skip (${formatScore(points)})${discardedSuffix}`;
      } else {
        preloadApplied = calcEffectiveScorePreload(entry, historyById);
        if (preloadApplied !== (Number(entry.preloadApplied) || 0)) {
          points = calcHoleDrinkScore({
            actualSips: entry.actualSips,
            preloadApplied,
            par: hole.par,
            deckel: hole.deckel,
            drinkCategory: hole.drinkCategory,
            hasGegenwind: Boolean(entry.hasGegenwind)
          });
        }
        const hcpSuffix = discardedHandicaps > 0
          ? ` · +${discardedHandicaps} Hcp verfallen`
          : preloadApplied > 0 ? ` · inkl. +${preloadApplied} ⛳ Hcp` : "";
        detail = `${entry.actualSips != null ? `${entry.actualSips} ${Number(entry.actualSips) === 1 ? "Schluck" : "Schlücke"} → ` : ""}${formatScore(points)}${hcpSuffix}`;
      }
    } else if (entry.skipped) {
      preloadApplied = 0;
      points = Number(entry.points ?? entry.score ?? 0);
      detail = `Skip (${formatScore(points)})`;
    } else if (entry.points != null) {
      points = Number(entry.points) || 0;
      const sips = entry.sips != null ? `${entry.sips} ${Number(entry.sips) === 1 ? "Schluck" : "Schlücke"} → ` : "";
      detail = `${sips}${formatScore(points)}`;
    } else if (entry.score != null) {
      points = Number(entry.score) || 0;
      detail = formatScore(points);
    } else if (entry.sips != null) {
      points = Number(entry.sips) - par;
      detail = `${entry.sips} ${Number(entry.sips) === 1 ? "Schluck" : "Schlücke"} (Par ${par})`;
    }

    holePoints += points;
    holeItems.push({
      holeId: hole.id,
      number,
      name: hole.name || "Loch",
      status: "done",
      points,
      preloadApplied,
      detail
    });
  }

  const penaltyItems = [];
  const handicapItems = [];
  let penaltyPoints = 0;
  for (const entry of playerHistory) {
    const undone = Boolean(entry.undone);
    const directPoints = Number(entry.penaltyPointsAdded ?? entry.points ?? 0) || 0;
    const handicap = Number(
      entry.wheelHandicapAdded ??
      entry.handicap ??
      (entry.type === "handicap" || entry.outcomeType === "handicap" || entry.outcome === "handicap" || entry.resolutionType === "handicap" ? 1 : 0)
    ) || 0;

    if (directPoints !== 0) {
      if (!undone) penaltyPoints += directPoints;
      penaltyItems.push({
        id: entry.id,
        label: entry.reason || entry.title || entry.label || "Strafe",
        points: undone ? 0 : directPoints,
        originalPoints: directPoints,
        undone,
        kind: entry.kind || entry.resolutionType || "court",
        ts: entry.ts || 0
      });
    }

    if (handicap !== 0) {
      handicapItems.push({
        id: entry.id,
        label: `Handicap: ${entry.reason || entry.label || "Gerichtsurteil"}`,
        points: 0,
        originalPoints: handicap,
        undone,
        status: undone
          ? "undone"
          : appliedHandicapIds.has(entry.id)
            ? "in-hole-score"
            : forfeitedHandicapIdsSet.has(entry.id) || !pendingHandicapIds.has(entry.id)
              ? "discarded"
              : "pending",
        ts: entry.ts || 0
      });
    }
  }

  const settings = { ...DEFAULT_SETTINGS, ...(room?.settings || {}) };
  const bonusItems = [];
  let bonusPoints = -(Number(player.bonusTotal) || 0);
  if (player.bonusTotal) {
    bonusItems.push({ label: "Weitere Boni", points: -Number(player.bonusTotal) });
  }
  if (settings.dresscodeEnabled && player.dresscodeBonus) {
    bonusPoints -= 1;
    bonusItems.push({ label: "Dresscode-Bonus", points: -1 });
  }

  // Wheel-Handicaps wirken ausschließlich direkt über den Lochscore (kein Doppelzählen).
  const handicapPoints = 0;
  const courtCount = activeHistory.length;
  const total = holePoints + penaltyPoints + handicapPoints + bonusPoints;
  return {
    playerId,
    playerName: player.name || "Spieler",
    holeItems,
    penaltyItems,
    handicapItems,
    bonusItems,
    holePoints,
    penaltyPoints,
    handicapPoints,
    bonusPoints,
    courtCount,
    total
  };
}

export function computeStandings(room) {
  const holes = getSortedHoles(room);
  const playersMap = room?.players || {};

  const rows = Object.entries(playersMap)
    .map(([id, p]) => ({ id, ...(p || {}) }))
    .filter((p) => !p.removed)
    .map((p) => {
      const breakdown = computePlayerScoreBreakdown(room, p.id);
      let lockedCount = 0;
      let holeInOnes = 0;
      for (const h of holes) {
        const sc = h.scores?.[p.id] ?? room?.scores?.[h.id]?.[p.id];
        if (sc && typeof sc === "object" && sc.locked !== false) {
          lockedCount += 1;
          const scoreItem = breakdown.holeItems.find((item) => item.holeId === h.id);
          const preloadApplied = scoreItem?.preloadApplied ?? sc.preloadApplied;
          if (!sc.skipped && !sc.kulanzSkip && !sc.fullSpill && !sc.deliberateSpill && !isShotHole(h.drinkCategory, h.par) && (Number(sc.actualSips) || 0) === 1 && (Number(preloadApplied) || 0) === 0) {
            holeInOnes += 1;
          }
        }
      }
      return {
        ...p,
        ...breakdown,
        holesScore: breakdown.holePoints,
        lockedCount,
        holeInOnes,
        penaltiesTotal: breakdown.penaltyPoints,
        courtCount: breakdown.courtCount,
        bonusTotal: -breakdown.bonusPoints,
        totalBonus: -breakdown.bonusPoints,
        dresscodeApplied: breakdown.bonusItems.some((item) => item.label === "Dresscode-Bonus"),
        totalScore: breakdown.total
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

  let currentRank = 0;
  let lastKey = null;
  let activeIdx = 0;
  for (const r of rows) {
    if (r.paused) {
      r.rank = null;
      continue;
    }
    activeIdx += 1;
    const key = `${r.totalScore}|${r.crowns || 0}|${r.penaltiesTotal || 0}|${r.courtCount || 0}|${r.holeInOnes || 0}`;
    if (key !== lastKey) {
      currentRank = activeIdx;
      lastKey = key;
    }
    r.rank = currentRank;
  }

  return rows;
}

export function isRuleEnabled(settings, ruleId) {
  return !settings?.disabledRuleIds?.[ruleId];
}

export function isCardEnabled(settings, cardId) {
  return !settings?.disabledCardIds?.[cardId];
}
