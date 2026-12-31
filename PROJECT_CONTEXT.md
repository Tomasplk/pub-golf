# Pub Golf — Project Context

> Zentrale Referenzdatei für Weiterentwicklung (GitHub Copilot / KI-Assistenten).
> Stand: Etappe 2 + UX-/Clean-UI-Update + Etappe 3 (34-Karten-Deck) + Finale/Siegerehrung + **Finales Release-Paket** (`?v=20261231m`).

## 1. Projektüberblick & Tech-Stack

- **Typ:** Mobile-first Live-Multiplayer-Web-App (PWA-Manifest vorhanden)
- **Frontend:** Vanilla HTML/CSS/ES-Modules (kein Build-Step, kein Framework)
- **Backend / Sync:** Firebase Realtime Database (CDN SDK `13.5.1`)
- **Karten:** Hybrid aus stilisierter Golfplatz-SVG-Route und interaktiver OpenStreetMap-Ansicht (`Leaflet 1.9.4`)
- **Zufall:** Ausschließlich `crypto.getRandomValues` (`cryptoRandomUint32`, `cryptoRandInt`, `cryptoPick`, `cryptoShuffle`) — kein `Math.random()`

## 2. Dateistruktur

| Datei | Verantwortung |
|---|---|
| `index.html` | App-Shell, Auth-Screen, 4/5 Tabs, Header inkl. Petzen-/Fix-Button, `#finished-banner`, Modal-, Court-, Rule-Draft-, Gathering-, Finale-, Hand-Overflow- (`#hand-overflow-root`) & Card-Challenge-Overlay-Container |
| `config.js` | `FIREBASE_SDK_VERSION` & `FIREBASE_CONFIG` (Projektdaten — nicht committen/offenlegen, falls privat) |
| `data.js` | Konstanten, Settings-Defaults, 7 Getränke-Kategorien, 6 Grundregeln, 5 Fix-Strafen, 22 FIFO-Zusatzregeln, 12-Felder-Glücksrad, 34 Karten (`CARDS`), Crypto-RNG, Scoring-, Bucket-, Last-Hole-Handicap-, Genuine-Court- & Ranglisten-Berechnungen inkl. Stechen-Tie-Breakern |
| `features.js` | UI-/Feature-Module: Modals (`confirmAction`, `confirmCriticalAction`), 3-Schritte-Leiste, Golf-Flaggen-SVG, Course-SVG, Leaflet-/Standort-/Ortssuche-Controller, FIFO-Auswahl, synchrones Glücksrad & Fix-Strafen-Modal |
| `finale.js` | Eigenständiges Finale-Modul: `findUnresolvedFinaleTies`, `computeFinaleData` (Podium 1–3, Rote Laterne, 4 Haupt-Awards inkl. Randfälle, End-Stats), `buildConfettiHtml` (Crypto-RNG), `buildFinaleOverlayHtml` (Live-Stechen & Siegerehrung) & `buildFinaleShareText` |
| `sw.js` | Minimaler Network-First PWA Service Worker für Android-Install-Prompt (cacht niemals Firebase, externe APIs oder `config.js`) |
| `app.js` | State-Management, Firebase-Subscription, Auth, Loch-/Score-Ablauf, Kronen-Reconciliation, FIFO-Board, Kartendeck-Engine, Gericht/Glücksrad, Undo/Redo, Finale/Stechen-Controller, Read-Only-Modus nach Turnier-Ende, Admin-Panel & globale Event-Handler |
| `style.css` | Dark Golf Tournament Design System (Gold/Emerald), Spielkarten-Themes, saubere Overlay-Z-Index-Pyramide (`150`–`10100`), Podium/Konfetti/Awards/Stechen-Styles |
| `manifest.json` | Web-App-Manifest (Standalone, Portrait) inkl. `./icons/icon-192.png` & `./icons/icon-512.png` |

## 3. Firebase Realtime Database Schema

`rooms/{roomCode}/`
- `meta`: `createdAt`, `status` (`setup` | `live` | `finished`), `finishedAt?`, `finishedBy?`, `routeLocked`, `currentHoleId`, `hostPlayerId`, `adminPin`
- `finale`: `null` oder `{ tieBreakers: { [tieKey]: { orderedIds[], duelType, resolvedAt, resolvedBy } } }` (wird bei „Turnier wieder öffnen“ zurückgesetzt)
- `settings`: `fifoMaxRules` (`0|1|2|3`), `cardsEnabled`, `timeBombEnabled`, `caddySwapEnabled`, `petzMode` (`wheel_and_direct|direct_only|off`), `dresscodeEnabled`, `fixPenaltiesEnabled`, `disabledRuleIds` (`{ [ruleId]: true }`), `disabledCardIds` (`{ [cardId]: true }`, vorbereitet für Etappe 3)
- `players/{playerId}`: `name`, `isNonAlcoholic`, `paused`, `removed`, `isAdmin?`, `backupToken?`, `activeDeviceToken?`, `dresscodeBonus`, `yellowCard`, `crowns`, `penaltiesTotal`, `bonusTotal`, `cardBonuses[]`, `handCards[]`, `pendingBunkerCard?`, `starterCardGiven?`, `playedCardThisHole?`, `bombPassedThisHole?`, `courtCount`, `cursesPlayed`, `joinedAt`, plus 3-Phasen-Buckets (`activeThisHole`, `pendingNextHole`, `pendingAfterNext` inkl. `cardHandicap`, `wheelHandicap`, `cardBlocked`, `cardBlockedByCard`, `cardBlockedHistoryIds`, `getraenkDiktator`, `soloFluch`, `windschattenFrom`, `curses`, `curseDetails`, Selbst-Buffs)
- `holes/{holeId}`: `order`, `name`, `category`, `drink`, `drinkAlt`, `drinkCategory`, `par`, `deckel`, `cap`, `isExtra`, `lat?`, `lng?`, `started`, `evaluated`, `evaluatedAt?`, `participantIds?`, `ruleStepDone`, `bossId`, `winnerIds`, `bunkerHitLeaderIds?`, `activeTableEvents[]?`, `checkIns/{playerId}`, `scores/{playerId}` (`actualSips`, `preloadApplied`, `wheelHandicapHistoryIds`, `hasGegenwind`, `schluckRabatt`, `parSaver`, `lateCatchup`, `skipped`, `kulanzSkip`, `fullSpill`, `deliberateSpill`, `locked`, `effectiveScore`, `crown`, `lockedAt`, `editedByAdminAt?`)
- `fifo/active`: Array aktiver Regel-Instanzen (`uid`, `ruleId`, `addedAt`, `holeId`, `activatedBy`, plus `customText` / `tabuWords` / `thumbMasterId` / `buddyGroups`)
- `ruleDraft`: `null` oder offene Regelwahl (`draftId`, `sourceHoleId`, `sourceHoleOrder`, `chooserId`, `chooserName`, `options[]`, `createdAt`)
- `queuedRule`: `null` oder gewählte, auf Check-in wartende Regel (`uid`, `ruleId`, `title`, `short`, `detail`, `isCustom`, `needsInput`, `special`, `customText`, `tabuWords`, `activateAfterHoleOrder`, `pickedById`, `pickedByName`, `createdAt`)
- `rulesState/usedRuleIds`: Array bereits gewählter nicht-wiederholbarer Regel-IDs
- `court/activeCase`: `null` oder aktiver Fall (`caseId`, `status`: `pending|spinning|resolved`, `kind`: `wheel`, `accusedId`, `accuserId`, `reason`, `ruleKey`, `holeId`, `respinCount?`, `lastRespinAt?`, `spinId?`, `spinStartedAt?`, `spinnerId?`, `targetSliceIdx?`, `targetRotation?`, `historyId?`, `blindCardPending?`, `blindCardFallbackApplied?`, `blindCardPenaltyUndone?`, `cardBlockedAdded?`, ...)
- `court/history/{historyId}`: `ts`, `accusedId`, `playerName`, `accuserId`, `reason`, `resolutionType`, `ruleKey`, `holeId`, `label`, `emoji`, `appliedSummary`, `yellowTriggered`, `penaltyPointsAdded`, `wheelHandicapAdded`, `handicapTargetBucket`, `cardBlockedAdded`, `blindCardPending`, `blindCardDiscarded?`, `blindCardDiscardedCard?`, `blindCardFallbackApplied`, `blindCardPenaltyUndone`, `yellowCardSet`, `yellowCardCleared`, `resolvedBy`, `undone`, `undoneAt?`, `undoBucket?`, `undoCardBlockedBucket?`, `redoneAt?`
- `liveFeed/{eventId}`: `ts`, `type`, `text`, `byHost`, `actorId?`, `playerId?`, `targetPlayerIds?` (ermöglicht gezielte Host-Bereinigung von Einträgen)
- `gathering`: `null` oder aktiver Versammlungs-Aufruf (`id`, `callerId`, `callerName`, `message`, `createdAt`) — mit 30 s Cooldown pro Spieler
- `cardsState`: `{ bombCooldownHoles, lastNotice? }`
- `cardChallenges/{challengeId}`: `{ id, status: "pending"|"accepted"|"blocked_mulligan"|"reflected", cardId, attackerId, attackerName, targetId, targetName, holeId, reflected, infoOnly, customText?, counterableBy[], createdAt, resolvedAt? }`
- `rejoinRequests/{reqId}`: `targetPid`, `targetName`, `deviceToken`, `note?`, `status` (`pending|approved|rejected`), `createdAt`, `decidedAt?`, `decidedBy?` (Gerätewechsel-Freigabe)

## 4. Finale Produkt-Festlegungen & Regelwerk (Etappe 2)

1. **Getränke-Kategorien (alle 7):** `shot` (P1/D2), `mini` (P2/D3), `normal` (P3/D4), `gross` (P5/D4), `cocktail` (P5/D4), `mass` (P8/D5), `custom` (P4/D4).
   - **Par / Deckel im Loch-Editor:** Dropdown füllt Standardwerte vor, Host kann `par` und `deckel` frei überschreiben.
   - **Hole-in-One:** max. `−3` (kein Ex-Bonus bei Shots / `par === 1`).
   - **Minigolf-Max & Skip:** Bis Max (`par + deckel`) gilt max. `deckel`; über dem Max (`actualSips > par + deckel`) gibt es `deckel + 1`. **Skip:** `deckel + 3`; mündlich bestätigter **Kulanz-Skip:** `deckel`.
   - **Volles Glas verschüttet / absichtlich umgeworfen:** Ersetzen den Loch-Score durch `deckel + 3`; über „Admin: Score ändern“ kann der Host separat einen Kulanz-Skip (`deckel`) setzen.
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
   - Verteilung (keine gleichen Nachbarn, je 30°): **3× `+1`**, **2× `Handicap +1`**, **2× `Stamperl`**, **1× `+2`**, **1× `Gelbe Karte`**, **1× `Blinde Karte weg`**, **1× `Karten-Sperre`**, **1× `Freispruch`**.
   - Reihenfolge (Index 0–11): `Frei`, `+1`, `Shot`, `Hcp +1`, `+1`, `Gelb`, `Shot`, `+2`, `Blind`, `Hcp +1`, `Sperre`, `+1`.
   - `Blinde Karte weg`: Betroffener oder Admin kann bei 0 Handkarten einmalig `+1 Strafpunkt` (`blind-card-no-card`) verbuchen; Undo/Redo kennzeichnet `appliedSummary` sauber.
   - `Karten-Sperre`: Sperrt aktive Handkarten fürs nächste Loch (`cardBlocked` / `cardBlockedHistoryIds`, inkl. Bucket-Shift & Undo/Redo).
   - **Gelbe Karte (neue Regel):** 1. Gelbe Karte auf dem Glücksrad = Verwarnung (`0` direkte Punkte, `yellowCard = true`); weitere Verstöße drehen ganz normal weiter (keine automatische +2-Abkürzung mehr). Trifft ein Spieler mit aktiver `yellowCard === true` erneut „Gelbe Karte“ auf dem Rad → `2. Gelbe Karte → +2` (`🟥`, `penaltyPointsAdded = 2`, `yellowTriggered = true`, `yellowCardCleared = true`, `yellowCard` wird auf `false` zurückgesetzt). Alt-Einträge bleiben Undo-/Redo-kompatibel.
   - Direkt-Buttons: `+1`, `+2`, `Stamperl`, `Freispruch`.
   - Atomare Transaktion verhindert Doppelbuchungen und Überschreiben offener Fälle; nur betroffener Spieler oder Admin dürfen das Rad starten. Direkt-Strafen dürfen nur Admins vergeben.
   - Fälle lassen sich lokal ausblenden; pending/spinning läuft weiter und kann über „Petzen“ erneut geöffnet werden. Nur Admins entfernen den abgeschlossenen Fall global.
5. **3-Phasen-Handicap-Buckets:**
   - `wheelHandicap` rückt max. `+1` pro Loch von `pendingAfterNext` → `pendingNextHole` → `activeThisHole`.
   - Wird ausschließlich direkt in das jeweilige Loch eingerechnet (nie doppelt addiert).
6. **Scorecard (ohne `Hcp`-Spalte):**
   - Spalten: `Spieler | L1..Ln | Löcher | Strafen | Bonus | Gesamt`.
   - Eingerechnetes Handicap wird direkt in der jeweiligen Loch-Zelle mit `⛳` markiert; Details & Vorgemerkte stehen im Einzel-Breakdown-Modal.
7. **Admin-Features & UI-Upgrades:**
   - Header-Fix-Button für Admin-Fix-Strafen; Golf-Flaggen-SVGs (Course-SVG + Leaflet-Pins), Leaflet-Ortssuche und gespeicherter Standort.
   - **UX-/Clean-UI Teil 1 (`?v=20261231a`):** Neue Bottom-Nav `Loch | Karte | Score | Regeln` (vorbereitet für 5. `Admin`-Tab in Teil 2). Standard-Start-Tab `Loch` mit fixen aktiven Regel-Pills oben (Pop-up mit „Alle Regeln →“), dynamischer Mitte (Pre-Check-in mit kompakter Routen-Vorschau + `Hier einchecken` vs. aufgeräumter Loch-Karte mit 3-Schritte-Leiste `Check-in → Trinken → Auswerten`, kompakten 27px-Spielerkreisen und 3-Tab-`ⓘ`-Modal `Aktuelles | Alle Getränke | Grundregeln`) und dynamischer Handkarten-Leiste unten (nur vorhandene Karten, Spielkarten-Bottom-Sheet mit „Alle Karten →“). Sticky-Live-Feed aus `Loch` entfernt; im `Karte`-Tab max. 1 dezente nicht-sticky Zeile oben + klickbarer Toggle-Button `Route offen / Route gesperrt` mit Bestätigung. `#host-switch-banner` („Zurück zu mir“) sticky auf allen Tabs. Loch-Pager (`‹ / ›`) für alle Spieler auf ausgewertete Löcher freigeschaltet (Zukunfts-Löcher gesperrt). Scoreboard mit 3er-Umschalter (`Rangliste | Loch | Tabelle`). Course-SVG zentriert unvollständige Reihen und richtet Fahnenstange exakt auf Pfad-Koordinaten aus; einheitliche Höhe `clamp(195px, 30vh, 250px)` für `.course-svg` & `.leaflet-map-box`. Daumen-Master-Übergabe nur für Admin, Halter oder bei Inaktivität sichtbar.
   - **UX-/Clean-UI Teil 2 (`?v=20261231b`):** Gleichberechtigte Admins (2+ Admins mit identischen Rechten für Spieler, Route, Scores, Strafen, Gericht & Admin-Tab) inkl. `relinquishOwnAdmin()` („Admin-Modus beenden“ im Raum-Info-Modal & Admin-Tab, mit Doppelbestätigung falls letzter aktiver Admin). Eigener 5. Bottom-Nav-Tab `Admin` (nur für Admins sichtbar: 1. Schnellaktionen, 2. Live-Feed, 3. Spieler & Admins, 4. Einstellungen & Route) — `Regeln`-Tab dadurch entschlackt. `openAdminEditScoreModal()` mit Spieler- & Loch-Dropdowns + Live-Hinweis. Versammlungsknopf (`📣 Versammlung` in `Karte` & `Admin`) mit Presets, 30 s Cooldown, Firebase `gathering`-Knoten und ruhigem Overlay (`#gathering-modal-root`). Zweistufige Doppelbestätigung `confirmCriticalAction()` in `features.js` für 7 kritische Aktionen (Loch löschen, vorzeitig auswerten, FIFO auf 0, Spieler entfernen, letzten Admin abgeben, gesperrte Scores neu berechnen, Massen-Undo/Löschen im Bereinigungs-Modal).
   - **UX-/Clean-UI Feinschliff (`?v=20261231c`):** Bottom-Nav-Reihenfolge `Loch | Score | Karte | Regeln (| Admin)`. Hochwertige 3-Spalten-Schritt-Leiste (`Check-in → Trinken → Auswerten`) mit Fortschrittslinie & Ziffern/Häkchen. Im `Loch`-Tab: 1 dezente nicht-sticky Live-Feed-Zeile für Admins, feste Top-Statuszeile mit Loch-Fortschritt + Top-3/eigene Platzierung, größeres & klareres `.hole-rules-panel` für aktive Zusatzregeln, sowie automatischer Wechsel auf das nächste offene Loch (Pre-Check-in-Route-Vorschau) sofort nach Loch-Auswertung.
   - Admin-Undo/Redo inkl. Gelbe-Karte-Neuberechnung, Spieler-Switch mit `Host`-Tag im Feed, „Entfernte Spieler“ mit Wiederherstellen und Bereinigungs-Modal sowie automatische Kronen-Reconciliation bei Scoreänderung oder -löschung.

   - **Etappe 3 — Power-Up-Kartendeck (`?v=20261231e`):** Vollständiges 34-Karten-Deck (`CARDS` in `data.js`: Pool 1 25 % Stark / 75 % Taktik-Fun, Anti-Sandbagging für Gesamt-Führenden, Pool 2 65 % Flüche / 35 % Taktik inkl. `Prost-Steuer` mit Tisch-Banner über dem Loch, Pool 3 60 % Comeback ab nach Loch 2 inkl. `Alles oder Nichts` & Sofort-`Bunker-Strafe` mit Zielwahl vor/gleichauf, Starter-Pool beim 1. Check-in, geheime `Zeitbombe` mit 7 % Spawn, 1–2 Raum-Limit, Cooldown & 0/25/40/50-%-Zünder + Anti-Ping-Pong + Abwurf-Schutz). Automatisches sequenzielles Ziehen, Windschatten-Mulligan, Zeitbomben-Zünder sowie Daumen-Master-/Trink-Buddies-Rotation bei jeder Loch-Auswertung. Blockierendes Konter-Pop-up (`#card-challenge-root`, ohne Timer) mit `Mulligan` (Flüche, Bunker-Strafe, Schlag-Diebstahl, FIFO, Verschütten +1/+2) & `Spiegel` (Flüche 1× zurück ohne Loop). `Regel-Veto` startet sofort neue 3er-Auswahl für den Ausspieler; `Reroll` mischt offenes Wahlfenster oder 1 aktive Regel neu. Interaktives Glücksrad-Feld `Blinde Karte weg` (verdeckte Kartenwahl, Zeitbombe geschützt). Spät-Einsteiger (`joinedAt > hole.evaluatedAt`) können vergangene Löcher nachholen (ohne alte Kronen/Karten zu ändern). Hochwertige Spielkarten-UI unten im `Loch`-Tab (Themen-Farben, Kurzbeschreibung + `Genaue Regel ▾`), 3→2-Überlauf-Auswahl sowie vollständiges `ⓘ`-Kartenlexikon inkl. Admin-Pool-Schalter (`disabledCardIds`) im `Karten`-Tab.

   - **Abschluss-Release — Finale, Stechen, PWA & Audit-Hardening (`?v=20261231g`):**
     - Eigenes Finale-Modul `finale.js`: Admin-Auslöser „🏆 Turnier beenden & Siegerehrung“ (`meta.status = "finished"`, bereinigt offene Overlays), synchrones Dark-Gold-Podium (1/2/3+ Spieler) + Crypto-Konfetti + Rote Laterne (nur aktive Spieler) + 4 Haupt-Awards (*Loch-König*, *Engel des Abends*, *Stammgast vor Gericht*, *Karten-Terrorist* inkl. Gleichstands- & 0-Wert-Randfällen) + End-Stats + WhatsApp-Teilen/Kopieren.
     - Live-Stechen (`⚡ STECHEN!`) bei echtem 5-Kriterien-Gleichstand um Podium (Platz 1–3) oder Rote Laterne (Live-Warteanzeige für Nicht-Admins, Admin-Siegerwahl in `finale/tieBreakers`).
     - Read-Only-Modus nach Turnier-Ende (`#finished-banner` zum erneuten Öffnen, `📣 Versammlung` bleibt nutzbar, doppelt bestätigtes „🔓 Turnier wieder öffnen“ im Admin-Tab inkl. Reset von `finale`, lückenlos abgesichert inkl. Pre-Check-in, Loch-Karte, Handkarten, Player-Sheet, Dresscode, Route & FIFO).
     - Audit- & Stresstest-Hardening: Z-Index-Pyramide (`#modal-root` `150` < `#gathering-modal-root` `160` < `#rule-draft-root` `165` < `#court-modal-root` `185` < `#finale-modal-root` `190` < `#card-challenge-root` `195` < `#banner-root` `200` < `#confirm-overlay` `10000` < `#toast-root` `10100`), `courtCount` nur für echte Gerichts-/Fix-Urteile (`isGenuineCourtEntry`), `Mulligan` nur gegen kleines Verschütten (`+1`) / `Fehltritt-Retter` exklusiv gegen `+2`, Last-Hole-Handicap (`1 Karte + 1 Rad = +2` am letzten Loch), `Zeitbombe`-Off-by-One (`age: 1` nach Ziehen → 25/40/50 %), `cardBlockedByCard` getrennt von Glücksrad-Undo, `pendingBunkerCard`-Ablauf bei Lochwechsel, `Blinde Karte weg`-Admin-Undo mit Karten-Rückgabe, Spät-Einsteiger-Kronenschutz in `reconcileEvaluatedHole`, Cleanup offener `cardChallenges` beim Pausieren/Entfernen, Auto-Fokus bei neuem Extra-Loch, einladender Start-Hinweis vor Loch 1 (`.hole-start-welcome`), `Deine Karten (X/2) · Lexikon ⓘ` im `Loch`-Tab, kompakter `📜 Live-Verlauf öffnen`-Button im `Regeln`-Tab, `Caddy-Tausch`-Bestätigung, `Prost-Steuer` `Erledigt`-Button & minimaler Network-First PWA Service Worker (`sw.js` inkl. `no-cache`-Navigations-Revalidierung & sofortiger Registrierung bei `readyState === "complete"`).

   - **Finales UX- & Optik-Feinschliff-Paket / Code-Freeze (`?v=20261231h`):**
     - **Ein-Screen-`Loch`-Tab (ohne Scrollen auf `390×844`, `375×812` & `360×740`):** Ultra-kompakte 1-Zeilen-Schritte-Leiste (`Check-in → Trinken → Auswerten`), Live-Rangliste inline (`0 px` Extra-Höhe), feste einheitliche Mittelkarten-Höhe (`--hole-stage-h`) zwischen Route/Pre-Check-in, aktivem Loch und ausgewertetem Loch (`.past-compact-box`), animierter Live-Punkt (`.waiting-live-dot`) statt Sanduhr bei „Warte noch auf…“, sowie Versammlungs-SVG-Button (`#btn-gathering-header`) oben im App-Header in der Reihenfolge `ⓘ Info` → `Versammlung` → `(Fix)` → `Petzen`.
     - **Blaues 2-Spalten-Regelboard & inline Tisch-Events:** `.hole-rules-panel.is-blue` (`grid-template-columns: 1fr 1fr`, farblich klar von den Spielkarten getrennt) inkl. kompakter `.hole-table-event-chip` für z. B. `Prost-Steuer` mit `✓ Erledigt`-Button.
     - **UNO-/Poker-Hochformat-Spielkarten (2:3) & blockierendes 3-Karten-Pop-up:** Handkarten als leicht aufgefächerte Hochformat-Spielkarten (`.playing-card-poker`, Typ-Farben, Eck-Symbol, großes Center-Icon, Titel; 0 Karten = gestrichelter Karten-Slot). Bei 3+ Handkarten öffnet sich sofort das nicht wegklickbare `#hand-overflow-root` (`z-index: 192`, `syncHandOverflowOverlay()`) im Spielkarten-Design.
     - **Karten-Lexikon überall direkt greifbar:** `Lexikon ⓘ` im `Loch`-Tab öffnet `openCardLexiconModal()` direkt als scrollbares Pop-up über dem `Loch`-Tab; zusätzlich eigene aufklappbare Karten-Lexikon-Sektion im `Regeln`-Tab (`showAllCardsPool`).
     - **3 Feinschliff-Fixes:** `Escape` schließt `#modal-root` & `#finale-modal-root` (blockierende `#confirm-overlay`, `#card-challenge-root` & `#hand-overflow-root` bleiben geschützt); `overscroll-behavior: contain` auf `.finale-body` & `.modal-body`; 1-Zeilen-Hinweis im `ruleDraft`-Pop-up bei pausiertem/entferntem Loch-Boss.

   - **Optik-Upgrades & Swarm-Audit-Hardening (`?v=20261231j` & `?v=20261231k`):**
     - **7 visuelle Upgrades (`?v=20261231j`):** Warmes Bernstein-/Kupfer-Amber für `.hole-rules-panel.is-blue`, 3D-Card-Flip-Animation (`.playing-card-poker.is-just-drawn`, `state.seenCardUids`), inline Golf-Scorecard-Badges am Stepper (`getLiveStepperGolfBadge`: Hole-in-One / Birdie / Par / Bogey / Deckel / Über Max, 0 px Extra-Höhe), Dark-Gold-Casino-Glücksrad (Messing-Bezel + 24 Rim-Lights + `.is-winning-slice`), violettes „⚡ Verflucht“-Styling (`.hole-card.is-cursed` + klickbares Badge), monochrome SVG-Pokal-/Award-Icons im Banner & Finale, doppelter Versammlung-Button aus dem `Karte`-Tab entfernt.
     - **Swarm-Audit-Hardening (`?v=20261231k`) & Abschluss-Feinschliff (`?v=20261231l`):** `copyTextSafe()` definiert; `solo_fluch` schließt Custom- & Gruppen-Regeln aus; `isTargetBucketLastHole()` pro Bucket exakt; `calcEffectiveScorePreload()` nutzt `originalPreload`; `drawCardForPlayer()` setzt `age: 1` direkt, blockiert 2. Bombe beim selben Spieler, nutzt Rang-Cutoff & `Math.max(2, Math.round(activeCount * 0.25))` für Pool 3; `isGenuineCourtEntry()` schließt Freisprüche (`free`/`freispruch`/`d_free`) aus, damit Unschuldige „Engel des Abends“ bleiben; lückenloser Read-Only-Schutz nach Turnier-Ende; vergrößerte Hochformat-Spielkarte (`.playing-card-poker-zoom`) beim Antippen eigener Handkarten; Bestätigung beim 2er-Stechen; Pre-Check-in zeigt `drinkAlt` & Next-Hole-Effekte; alle Effekt-Pills & `Prost-Steuer` antippbar; 1 FIFO-Regel volle Breite (`:only-child`); Spät-Einsteiger-Stepper mit Live-Golf-Badge; klareres „Nicht konterbar“-Wording bei Next-Hole-Karten; noch kompaktere `360×740`-Styles; `sw.js` cacht nie `?token=`/`?player=` & nutzt gültigen `503`-Offline-Fallback.

## 5. Offen / Nächster Schritt

- **Sicherheit (bewusst ausgeklammert für spätere öffentliche Nutzung):** Umbau auf Firebase Auth & rollenbasierte Security Rules sowie Absicherung der Raum-Token-/PIN-Sichtbarkeit (`meta.adminPin`, `backupToken`, `activeDeviceToken`).

## 6. Bekannte technische Hinweise

- `meta.adminPin` liegt derzeit im Klartext in der Realtime Database (bewusster Pragmatismus ohne Firebase Auth — für öffentliche Produktivnutzung später absichern).
- QR-Codes im Raum-Info-Modal nutzen extern `api.qrserver.com`.
- Cache-Busting erfolgt manuell über `?v=...` in `index.html`, `app.js`, `features.js`, `finale.js` und `sw.js` (beim Ändern immer gemeinsam hochzählen).
- Wird ein Handicap erst rückgängig gemacht, nachdem das betreffende Loch bereits ausgewertet wurde, rechnet die Scorecard/Breakdown sofort korrekt neu. Bei Admin-Scoreänderung oder -löschung werden Sieger, Loch-Boss und Kronen ausgewerteter Löcher gemeinsam neu abgeglichen.

## 7. Code-Index (Stand `?v=20261231m`)

- **Dateiumfang:** `index.html` (309 Z.), `style.css` (5057 Z.), `data.js` (2132 Z.), `features.js` (1657 Z.), `finale.js` (531 Z.), `sw.js` (50 Z.), `app.js` (12275 Z.)
- **`state` in `app.js` (Z. 137–215):** ergänzt um `showAllCardsPool`, `renderedHandOverflowKey`, `overflowPlayFlowActive`, `seenCardUids` (zusätzlich zu `roomCode`, `playerId`, `actingPlayerId`, `isPinHost`, `isHost`, `room`, `tab`, `scoreTabView`, `mapMode`, `viewedHoleId`, `finaleOpenManual`, `dismissedFinaleAt`, `stechenDuelType`, `stechenDraftIds` usw.)
- **Z-Index-Pyramide:** `#modal-root` (`150`) < `#rule-draft-root` (`165`) < `#court-modal-root` (`185`) < `#finale-modal-root` (`190`) < `#gathering-modal-root` (`191`) < `#hand-overflow-root` (`192`) < `#card-challenge-root` (`195`) < `#banner-root` (`200`) < `#confirm-overlay` (`10000`) < `#toast-root` (`10100`)
- **`data.js` (Kernfunktionen):**
  - Konstanten & Regeln: `DEFAULT_SETTINGS`, `DRINK_CATEGORIES`, `BASIC_RULES`, `FIFO_RULES`, `WHEEL_SLICES`, `DIRECT_PENALTIES`, `CARDS` (34 Karten)
  - Scoring & Buckets: `calcHoleDrinkScore`, `computeShiftedBuckets`, `isNextHoleLastHole`, `isTargetBucketLastHole`, `updateWheelHandicapBuckets`, `isGenuineCourtEntry`, `buildStandingTieKey`, `computePlayerScoreBreakdown`, `computeStandings`, `pickFifoOptions`, `drawStarterCard`, `drawCardForPlayer`
- **`features.js` (Kernfunktionen):**
  - Modals & Stepbar: `confirmAction`, `confirmCriticalAction`, `openReportViolationModal`, `openFixedPenaltyModal`, `renderStepBar`
  - Golfplatz-SVG & Leaflet: `computePlayerMapPositions`, `buildPlayerMapStatusStrip`, `buildGolfFlagSvg`, `buildCourseSvg`, `ensureLeafletMap`, `locateUserOnMap`, `searchMapPlaces`
  - FIFO & Glücksrad: `pickNextFifoRule`, `buildWheelSvg`, `computeWheelSpinTarget`
- **`finale.js` (Kernfunktionen):**
  - `findUnresolvedFinaleTies`, `computeFinaleData`, `buildFinaleShareText`, `buildConfettiHtml`, `buildFinaleOverlayHtml`
- **`app.js` (Kernfunktionen):**
  - Finale & Read-Only: `isTournamentFinished`, `isCardChallengeBlocking`, `copyTextSafe`, `syncFinaleOverlay`, `finishTournament`, `reopenTournament`, `resolveFinaleStechen`, `shareFinaleResult`, `dismissTableEvent`
  - Kern-Views: `renderAll`, `renderHoleTab`, `renderRouteTab`, `renderScorecardTab`, `renderCardsTab`, `renderRulesTab`, `renderAdminTab`, `bindEvents`, `boot`
