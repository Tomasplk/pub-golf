# Pub Golf — Project Context

> Zentrale Referenzdatei für Weiterentwicklung (GitHub Copilot / KI-Assistenten).
> Stand: Etappe 2 + UX-/Clean-UI-Update Teil 1 & 2 + neue Gelbe-Karte-Regel (`?v=20261231b`). **Etappe 3 (Kartendeck & Lexikon) ist bewusst noch nicht umgesetzt.**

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
| `features.js` | UI-/Feature-Module: Modals, 5-Schritte-Leiste, Golf-Flaggen-SVG, Course-SVG, Leaflet-/Standort-/Ortssuche-Controller, FIFO-Auswahl, synchrones Glücksrad & Zielwinkel-Mathe |
| `app.js` | State-Management, Firebase-Subscription, Auth, Loch-/Score-Ablauf, Kronen-Reconciliation, FIFO-Board, Gericht/Glücksrad, Undo/Redo, Spieler-Eintragsbereinigung, Live-Feed, Admin-Panel & globale Event-Handler |
| `style.css` | Dark Golf Tournament Design System (Gold/Emerald), Golf-Flaggen, Sticky-Feed, Karten-Ortssuche, Bestätigungs-Pop-ups, Scorecard, Modals, animiertes Glücksrad |
| `manifest.json` | Web-App-Manifest (Standalone, Portrait) |

## 3. Firebase Realtime Database Schema

`rooms/{roomCode}/`
- `meta`: `createdAt`, `status` (`setup` | `live`), `routeLocked`, `currentHoleId`, `hostPlayerId`, `adminPin`
- `settings`: `fifoMaxRules` (`0|1|2|3`), `cardsEnabled`, `timeBombEnabled`, `caddySwapEnabled`, `petzMode` (`wheel_and_direct|direct_only|off`), `dresscodeEnabled`, `fixPenaltiesEnabled`, `disabledRuleIds` (`{ [ruleId]: true }`), `disabledCardIds` (`{ [cardId]: true }`, vorbereitet für Etappe 3)
- `players/{playerId}`: `name`, `isNonAlcoholic`, `paused`, `removed`, `isAdmin?` (delegierte Admin-Rechte), `backupToken?`, `activeDeviceToken?` (aktives Browser-Gerät), `dresscodeBonus`, `yellowCard`, `crowns`, `penaltiesTotal`, `bonusTotal`, `courtCount`, `cursesPlayed`, `joinedAt`, plus 3-Phasen-Buckets (`activeThisHole`, `pendingNextHole`, `pendingAfterNext` mit `wheelHandicap`, `wheelHandicapHistoryIds`, `cardBlocked`, `cardBlockedHistoryIds`)
- `holes/{holeId}`: `order`, `name`, `category`, `drink`, `drinkAlt`, `drinkCategory`, `par`, `deckel`, `cap`, `isExtra`, `lat?`, `lng?`, `started`, `evaluated`, `evaluatedAt?`, `participantIds?`, `ruleStepDone`, `bossId`, `winnerIds`, `checkIns/{playerId}`, `scores/{playerId}` (`actualSips`, `preloadApplied`, `wheelHandicapHistoryIds`, `hasGegenwind`, `skipped`, `kulanzSkip`, `fullSpill`, `deliberateSpill`, `locked`, `effectiveScore`, `crown`, `lockedAt`, `editedByAdminAt?`)
- `fifo/active`: Array aktiver Regel-Instanzen (`uid`, `ruleId`, `addedAt`, `holeId`, `activatedBy`, plus `customText` / `tabuWords` / `thumbMasterId` / `buddyGroups`)
- `ruleDraft`: `null` oder offene Regelwahl (`draftId`, `sourceHoleId`, `sourceHoleOrder`, `chooserId`, `chooserName`, `options[]`, `createdAt`)
- `queuedRule`: `null` oder gewählte, auf Check-in wartende Regel (`uid`, `ruleId`, `title`, `short`, `detail`, `isCustom`, `needsInput`, `special`, `customText`, `tabuWords`, `activateAfterHoleOrder`, `pickedById`, `pickedByName`, `createdAt`)
- `rulesState/usedRuleIds`: Array bereits gewählter nicht-wiederholbarer Regel-IDs
- `court/activeCase`: `null` oder aktiver Fall (`caseId`, `status`: `pending|spinning|resolved`, `kind`: `wheel`, `accusedId`, `accuserId`, `reason`, `ruleKey`, `holeId`, `respinCount?`, `lastRespinAt?`, `spinId?`, `spinStartedAt?`, `spinnerId?`, `targetSliceIdx?`, `targetRotation?`, `historyId?`, `blindCardPending?`, `blindCardFallbackApplied?`, `blindCardPenaltyUndone?`, `cardBlockedAdded?`, ...)
- `court/history/{historyId}`: `ts`, `accusedId`, `playerName`, `accuserId`, `reason`, `resolutionType`, `ruleKey`, `holeId`, `label`, `emoji`, `appliedSummary`, `yellowTriggered`, `penaltyPointsAdded`, `wheelHandicapAdded`, `handicapTargetBucket`, `cardBlockedAdded`, `blindCardPending`, `blindCardFallbackApplied`, `blindCardPenaltyUndone`, `yellowCardSet`, `yellowCardCleared`, `resolvedBy`, `undone`, `undoneAt?`, `undoBucket?`, `undoCardBlockedBucket?`, `redoneAt?`
- `liveFeed/{eventId}`: `ts`, `type`, `text`, `byHost`, `actorId?`, `playerId?`, `targetPlayerIds?` (ermöglicht gezielte Host-Bereinigung von Einträgen)
- `gathering`: `null` oder aktiver Versammlungs-Aufruf (`id`, `callerId`, `callerName`, `message`, `createdAt`) — mit 30 s Cooldown pro Spieler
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
   - Admin-Undo/Redo inkl. Gelbe-Karte-Neuberechnung, Spieler-Switch mit `Host`-Tag im Feed, „Entfernte Spieler“ mit Wiederherstellen und Bereinigungs-Modal sowie automatische Kronen-Reconciliation bei Scoreänderung oder -löschung.

## 5. Offen / Nächster Schritt

- **Etappe 3 (noch nicht begonnen):** Vollständiges Kartendeck (`cardsEnabled`, Starter-Pool, Pools 1–3, 3→2-Überlauf, Konter-Pop-ups, Zeitbombe, Caddy-Tausch & `ⓘ`-Lexikon). Aktuell sind die Setup-Schalter vorhanden und `view-cards` zeigt den Platzhalter.
- **Sicherheit (bewusst ausgeklammert für spätere öffentliche Nutzung):** Umbau auf Firebase Auth & rollenbasierte Security Rules sowie Absicherung der Raum-Token-/PIN-Sichtbarkeit (`meta.adminPin`, `backupToken`, `activeDeviceToken`).

## 6. Bekannte technische Hinweise

- `meta.adminPin` liegt derzeit im Klartext in der Realtime Database (bewusster Pragmatismus ohne Firebase Auth — für öffentliche Produktivnutzung später absichern).
- QR-Codes im Raum-Info-Modal nutzen extern `api.qrserver.com`.
- Cache-Busting erfolgt manuell über `?v=...` in `index.html`, `app.js` und `features.js` (beim Ändern immer gemeinsam hochzählen).
- Wird ein Handicap erst rückgängig gemacht, nachdem das betreffende Loch bereits ausgewertet wurde, rechnet die Scorecard/Breakdown sofort korrekt neu. Bei Admin-Scoreänderung oder -löschung werden Sieger, Loch-Boss und Kronen ausgewerteter Löcher gemeinsam neu abgeglichen.

## 7. Code-Index (Stand `?v=20261231b`)

- **Dateiumfang:** `index.html` (276 Z.), `style.css` (3324 Z.), `data.js` (1300 Z.), `features.js` (1570 Z.), `app.js` (9202 Z.)
- **`state` in `app.js` (Z. 126–179):** `roomCode`, `playerId`, `actingPlayerId`, `isPinHost`, `isHost`, `joinMode`, `rejoinCandidates`, `selectedRejoinPid`, `rejoinCodeChecked`, `backupLinkSession`, `room`, `tab` (`"hole"|"route"|"scorecard"|"cards"|"rules"|"admin"`), `scoreTabView` (`"ranking"|"hole"|"table"`), `scoreViewedHoleId`, `mapMode`, `pinMode`, `online`, `serverTimeOffset`, `expandedHoleId`, `viewedHoleId`, `unlockedPastHoleId`, `isLocatingMap`, `mapSearchQuery`, `mapSearchResults`, `lastEvaluatedSeen`, `initialSnapshotDone`, `courtOpenManual`, `dismissedCaseId`, `dismissedCourtKey`, `lastSeenCaseId`, `lastSeenSpinId`, `lastSeenRespinKey`, `renderedCourtKey`, `showAllFifoPool`, `adminPlayersExpanded`, `scorecardRankingExpanded`, `dismissedRuleDraftId`, `ruleDraftOpenManual`, `lastSeenRuleDraftId`, `selectedRuleDraftOptionId`, `ruleDraftInput`, `renderedRuleDraftKey`, `dismissedGatheringId`, `lastSeenGatheringId`, `renderedGatheringKey`, `lastGatheringCallAt`
- **`data.js` (Kernfunktionen):**
  - Konstanten & Regeln: `DEFAULT_SETTINGS` (Z. 6), `DRINK_CATEGORIES` (Z. 18), `BASIC_RULES` (Z. 93), `FIFO_RULES` (Z. 211), `WHEEL_SLICES` (Z. 419), `DIRECT_PENALTIES` (Z. 434)
  - Scoring & Buckets: `calcHoleDrinkScore` (Z. 639), `computeShiftedBuckets` (Z. 743), `updateWheelHandicapBuckets` (Z. 795), `calcEffectiveScorePreload` (Z. 994), `computePlayerScoreBreakdown` (Z. 1003), `computeStandings` (Z. 1189)
  - Kürzel & Filter: `buildPlayerShortCodes` (Z. 891), `getSortedHoles` (Z. 947), `countPlayerRuleViolationsAtHole` (Z. 966), `isCustomRuleTextActive` (Z. 480), `pickFifoOptions` (Z. 529)
- **`features.js` (Kernfunktionen):**
  - Modals & Stepbar: `confirmAction` (Z. 54), `confirmCriticalAction` (Z. 98), `openReportViolationModal` (Z. 252), `openFixedPenaltyModal` (Z. 453), `renderStepBar` (Z. 551)
  - Golfplatz-SVG & Leaflet: `computePlayerMapPositions` (Z. 523), `buildPlayerMapStatusStrip` (Z. 609), `buildGolfFlagSvg` (Z. 662), `buildCourseSvg` (Z. 760), `ensureLeafletMap` (Z. 962), `locateUserOnMap` (Z. 1223), `searchMapPlaces` (Z. 1244)
  - FIFO & Glücksrad: `pickNextFifoRule` (Z. 1384), `buildWheelSvg` (Z. 1434), `computeWheelSpinTarget` (Z. 1493)
- **`app.js` (Kernfunktionen):**
  - Session & Admins: `saveSession` (Z. 192), `markRoomAsHost` (Z. 268), `unmarkRoomAsHost` (Z. 274), `getActiveAdminIds` (Z. 283), `syncHostStatus` (Z. 640), `setPlayerAdmin` (Z. 680), `relinquishOwnAdmin` (Z. 720), `subscribeRoom` (Z. 785), `handleInGameHostPinUnlock` (Z. 1276)
  - Versammlung & Views: `syncGatheringOverlay` (Z. 4780), `callGathering` (Z. 4845), `openGatheringModal` (Z. 4880), `openAdminEditScoreModal` (Z. 5665), `renderHoleCard` (Z. 6075), `renderHoleTab` (Z. 6345), `renderRouteTab` (Z. 6515), `renderScorecardTab` (Z. 6850), `renderRulesTab` (Z. 6975), `renderAdminTab` (Z. 7145), `bindEvents` (Z. 7365), `boot` (Z. 8750)
