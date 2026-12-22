# Pub Golf — Project Context

> Zentrale Referenzdatei für Weiterentwicklung (GitHub Copilot / KI-Assistenten).
> Stand: Etappe 2 bereinigt (`?v=20261222b`). **Etappe 3 (Kartendeck & Lexikon) ist bewusst noch nicht umgesetzt.**

## 1. Projektüberblick & Tech-Stack

- **Typ:** Mobile-first Live-Multiplayer-Web-App (PWA-Manifest vorhanden)
- **Frontend:** Vanilla HTML/CSS/ES-Modules (kein Build-Step, kein Framework)
- **Backend / Sync:** Firebase Realtime Database (CDN SDK `13.5.1`)
- **Karten:** Hybrid aus stilisierter Golfplatz-SVG-Route und interaktiver OpenStreetMap-Ansicht (`Leaflet 1.9.4`)
- **Zufall:** Ausschließlich `crypto.getRandomValues` (`cryptoRandomUint32`, `cryptoRandInt`, `cryptoPick`, `cryptoShuffle`) — kein `Math.random()`

## 2. Dateistruktur

| Datei | Verantwortung |
|---|---|
| `index.html` | App-Shell, Auth-Screen (Beitreten / Erstellen / Host-PIN), 4 Tabs, Header inkl. Petzen-Button, Modal- & Court-Overlay-Container |
| `config.js` | `FIREBASE_SDK_VERSION` & `FIREBASE_CONFIG` (Projektdaten — nicht committen/offenlegen, falls privat) |
| `data.js` | Konstanten, Settings-Defaults, 7 Getränke-Kategorien, 6 Grundregeln, 5 Fix-Strafen, 22 FIFO-Zusatzregeln, 12-Felder-Glücksrad, Crypto-RNG, Scoring-, Bucket-, 2×-Limit- & Ranglisten-Berechnungen |
| `features.js` | UI-/Feature-Module: `confirmAction`, `openPlayerPickerModal`, `openReportViolationModal`, `openFixedPenaltyModal`, 5-Schritte-Leiste, Golf-Flaggen-SVG, Course-SVG, Leaflet-Controller, FIFO-Auswahl, Glücksrad-SVG & Zielwinkel-Mathe |
| `app.js` | State-Management, Firebase-Subscription, Auth, Loch-/Score-Ablauf, Kronen-Reconciliation, FIFO-Board, Gericht/Glücksrad, Undo/Redo, Live-Feed, Admin-Panel & globale Event-Handler |
| `style.css` | Dark Golf Tournament Design System (Gold/Emerald), Golf-Flaggen, Sticky-Feed, Bestätigungs-Pop-ups, Scorecard, Modals, Glücksrad |
| `manifest.json` | Web-App-Manifest (Standalone, Portrait) |

## 3. Firebase Realtime Database Schema

`rooms/{roomCode}/`
- `meta`: `createdAt`, `status` (`setup` | `live`), `routeLocked`, `currentHoleId`, `hostPlayerId`, `adminPin`
- `settings`: `fifoMaxRules` (`0|1|2|3`), `cardsEnabled`, `timeBombEnabled`, `caddySwapEnabled`, `petzMode` (`wheel_and_direct|direct_only|off`), `dresscodeEnabled`, `fixPenaltiesEnabled`
- `players/{playerId}`: `name`, `isNonAlcoholic`, `paused`, `removed`, `dresscodeBonus`, `yellowCard`, `crowns`, `penaltiesTotal`, `bonusTotal`, `courtCount`, `cursesPlayed`, `joinedAt`, plus 3-Phasen-Buckets (`activeThisHole`, `pendingNextHole`, `pendingAfterNext` mit `wheelHandicap` und `wheelHandicapHistoryIds`)
- `holes/{holeId}`: `order`, `name`, `category`, `drink`, `drinkAlt`, `drinkCategory`, `par`, `deckel`, `cap`, `isExtra`, `lat?`, `lng?`, `started`, `evaluated`, `evaluatedAt?`, `ruleStepDone`, `bossId`, `winnerIds`, `checkIns/{playerId}`, `scores/{playerId}` (`actualSips`, `preloadApplied`, `wheelHandicapHistoryIds`, `hasGegenwind`, `skipped`, `fullSpill`, `deliberateSpill`, `locked`, `effectiveScore`, `crown`, `lockedAt`, `editedByAdminAt?`)
- `fifo/active`: Array aktiver Regel-Instanzen (`uid`, `ruleId`, `addedAt`, `holeId`, `activatedBy`, plus `tabuWords` / `thumbMasterId` / `buddyGroups`)
- `court/activeCase`: `null` oder aktiver Fall (`caseId`, `status`: `pending|spinning|resolved`, `kind`: `wheel`, `accusedId`, `accuserId`, `reason`, `ruleKey`, `holeId`, `spinId?`, `targetSliceIdx?`, `targetRotation?`, `historyId?`, ...)
- `court/history/{historyId}`: `ts`, `accusedId`, `playerName`, `accuserId`, `reason`, `resolutionType`, `ruleKey`, `holeId`, `label`, `emoji`, `appliedSummary`, `yellowTriggered`, `penaltyPointsAdded`, `wheelHandicapAdded`, `handicapTargetBucket`, `yellowCardSet`, `yellowCardCleared`, `resolvedBy`, `undone`, `undoneAt?`, `undoBucket?`, `redoneAt?`
- `liveFeed/{eventId}`: `ts`, `type`, `text`, `byHost`

## 4. Finale Produkt-Festlegungen & Regelwerk (Etappe 2)

1. **Getränke-Kategorien (alle 7):** `shot` (P1/D2), `mini` (P2/D2), `normal` (P3/D3), `gross` (P4/D4), `cocktail` (P4/D4), `mass` (P6/D5), `custom` (P4/D4).
   - **Par / Deckel im Loch-Editor:** Dropdown füllt Standardwerte vor, Host kann `par` und `deckel` frei überschreiben.
   - **Hole-in-One:** max. `−3` (kein Ex-Bonus bei Shots / `par === 1`).
   - **Skip:** `deckel + 3`.
   - **Volles Glas versehentlich / Absichtlich umgeworfen:** Ersetzen den Loch-Score (`deckel` bzw. `deckel + 3`) über „Admin: Score korrigieren“.
2. **Fix-Strafen-Menü (Admin, kein Glücksrad):**
   - Verschütten (Pfütze / kleiner Rest): `+1`
   - Verschütten (halbes Glas): `+2`
   - Klo-Pause mit Glas: `+2`
   - Zeugen-Pflicht verletzt (heimlich trinken): `+2`
   - Zu spät am Loch: `+1` *(explizit beibehalten)*
3. **FIFO-Zusatzregeln (22 Regeln):**
   - **5 Sprachregeln:** `no_yes_no`, `no_numbers`, `tabu_words` (3–4 Wörter, Host oder Loch-Boss anpassbar), `no_names`, `siezen`.
   - **Kein Sprachregel-Limit:** Mehrere Sprachregeln dürfen gleichzeitig aktiv sein.
   - **Verstoß-Limit:** Max. **2× strafbar pro Spieler, Regel & Loch** (Undo hebt den Zähler wieder auf; geprüft in UI, `createCourtCase` & `bookCourtHistoryEntry`).
   - Beim Senken von `fifoMaxRules` werden überzählige älteste Regeln nach Bestätigungs-Pop-up entfernt.
4. **Glücksrad (12 Felder) & Direkt-Buttons:**
   - 4× `0` direkte Punkte (1× Freispruch, 2× Stamperl, 1× Gelbe Karte), 4× `+1`, 2× `+2`, 2× `Handicap +1` (Ø `0,67` direkte Punkte).
   - Gelbe Karte aktiv → nächster gemeldeter Verstoß bucht direkt `+2` und entfernt die Gelbe Karte.
   - Direkt-Buttons: `+1`, `+2`, `Stamperl`, `Freispruch`.
   - Atomare Transaktion verhindert Doppelbuchungen und Überschreiben offener Fälle.
5. **3-Phasen-Handicap-Buckets:**
   - `wheelHandicap` rückt max. `+1` pro Loch von `pendingAfterNext` → `pendingNextHole` → `activeThisHole`.
   - Wird ausschließlich direkt in das jeweilige Loch eingerechnet (nie doppelt addiert).
6. **Scorecard (ohne `Hcp`-Spalte):**
   - Spalten: `Spieler | L1..Ln | Löcher | Strafen | Bonus | Gesamt`.
   - Eingerechnetes Handicap wird direkt in der jeweiligen Loch-Zelle mit `⛳` markiert; Details & Vorgemerkte stehen im Einzel-Breakdown-Modal.
7. **Admin-Features & UI-Upgrades:**
   - Golf-Flaggen-SVGs (Course-SVG + Leaflet-Pins), Sticky-Mini-Feed + Filter-Modal (neueste unten im Modal; neueste oben im Rules-Tab inkl. System/Host), einheitliche `confirmAction`-Pop-ups für kritische Aktionen, Admin-Undo/Redo inkl. korrekter Gelbe-Karte-Neuberechnung, Spieler-Switch mit `Host`-Tag im Feed, Admin-Score-Korrektur mit automatischer Kronen-Nachführung bei ausgewerteten Löchern.

## 5. Offen / Nächster Schritt

- **Etappe 3 (noch nicht begonnen):** Vollständiges Kartendeck (`cardsEnabled`, Starter-Pool, Pools 1–3, 3→2-Überlauf, Konter-Pop-ups, Zeitbombe, Caddy-Tausch & `ⓘ`-Lexikon). Aktuell sind die Setup-Schalter vorhanden und `view-cards` zeigt den Platzhalter.

## 6. Bekannte technische Hinweise

- `meta.adminPin` liegt derzeit im Klartext in der Realtime Database (bewusster Pragmatismus ohne Firebase Auth — für öffentliche Produktivnutzung später absichern).
- QR-Codes im Raum-Info-Modal nutzen extern `api.qrserver.com`.
- Cache-Busting erfolgt manuell über `?v=...` in `index.html`, `app.js` und `features.js` (beim Ändern immer gemeinsam hochzählen).
- Wird ein Handicap erst rückgängig gemacht, nachdem das betreffende Loch bereits ausgewertet wurde, rechnet die Scorecard/Breakdown sofort korrekt neu; Kronen werden nur bei `adminUpdatePlayerScore` automatisch neu abgeglichen.
