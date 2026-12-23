# Načrt razvoja šahovnice

[Mejniki na GitHubu](https://github.com/gregor-dela/demo-chess-board/milestones) prikazujejo stanje nalog za posamezno izdajo. Spodaj so opisani obseg, merila in odločitve o izdajah.

---

## 🔄 Trenutno delo (ali že narejeno)
_Vsebuje predhodne opravke: CODE_SMELLS (popravki), UX izboljšave, refactor engine._

### Milestone: **"MVP + Tech debt cleanup"**
- **Rok**: (ze narejen - po potrebi nastavi na danasnji dan)
- **Opis**: Popravki vseh zakodiranih "code smell"-ov + MVP UX funkcionalnosti, da postane aplikacija uporabna v produkciji.
- **Cilj**: Vsi testi zeleni, coverage >90%, AI deluje brez crashov.
- **Issue-i ki pripadajo tu**:
  - [x] CS-001/CS-007 Unified `applyEngineMove` (search+quiescence+openingBook)
  - [x] CS-002 Opening book uporablja `applyEngineMove` (castling/en passant/promocija)
  - [x] CS-003 Stale AI cancellation (version token)
  - [x] CS-004 `seedPositionCounts` (začetna pozicija v trikratnem ponavljanju)
  - [x] CS-005/CS-009 Enosmerni graf odvisnosti + centralizirane pretvorbe (`board.ts`)
  - [x] CS-006 Skupni pomočniki za apply/undo/redo (`moveStateHelpers.ts`)
  - [x] CS-008 Reset TT ob reset/mode toggle + TT size cap
  - [x] CS-010 Draw pravila tudi v engine (50-move + ponavljanje)
  - [x] CS-011 Template-literal `Square` + obvezna osnovna polja `GameState`
  - [x] CS-012 Optional → required callbacks (GameControlsProps)
  - [x] CS-013 Mrtva SET_EN_PASSANT_TARGET action → remove
  - [x] CS-014 Poceni razločevanje SAN (`attacksSquare` + `isMoveLegal`)
  - [x] CS-015 Terminalna stanja v search le pri praznem `genMoves()`
  - [x] CS-016 buildMoveRecord timestamp → optional (determinizem)
  - [x] UX: Ctrl/Cmd Z/Y undo/redo bližnjice
  - [x] UX: AI Difficulty/Style/Side selects v GameControls (PVAI mode)
  - [x] Testi: 251/251 zeleno, coverage 97.37/90.41/97.26/97.37 %
- **Progress**: 100% ✅

---

## Izdaja 1.0.0 – lokalna igra

[Mejnik 1.0](https://github.com/gregor-dela/demo-chess-board/milestone/2) zajema igro v dvoje na isti napravi in igro proti računalniku. Spletne sobe, uporabniški računi in ratingi sodijo v [1.1](https://github.com/gregor-dela/demo-chess-board/milestone/3).

Igralec lahko izbira stran, težavnost in slog računalnika. Med igro lahko zamenja temo šahovnice in komplet figur, pregleda zgodovino potez in spremlja iskanje računalnika.

V 1.0 vključujemo figure Unicode in SVG. Za končnico s trdnjavo proti osamljenemu kralju brez pravic do rokade pogon ob prvi uporabi izračuna lokalno tabelo razdalj do mata. V [preizkusu na težavnosti Medium](qa/endgames.md#trdnjava-proti-najdaljši-obrambi) je proti najdaljši obrambi dobil vseh 100 partij. Pred popravkom je v 28 partijah remiziral. Za končnico s kraljico zadošča dosedanje iskanje v vseh preizkušenih položajih.

### Preverjanja pred objavo

V [#67](https://github.com/gregor-dela/demo-chess-board/issues/67) zbiramo dokaze za isti commit. Pri spremembi kandidata ponovimo prizadeta preverjanja in CI. [Poročilo](qa/browsers.md#run-the-production-checks) združi rezultate igranja, brskalnikov in končnic. Na dejanskih napravah preverimo še Safari, iOS in Android ter poslušamo napovedi bralnika zaslona.

| Področje | Merilo | Naloga |
| --- | --- | --- |
| Končnice | Ponoviti po 100 partij s kraljico in trdnjavo na Easy-Medium, Medium in pri neposrednem iskanju na globini 3 ter 100 s trdnjavo proti najdaljši obrambi. Preveriti še 399.112 položajev s trdnjavo brez pravic do rokade. Zabeležiti in odpraviti izgubljene zmage. | [#68](https://github.com/gregor-dela/demo-chess-board/issues/68) |
| Videz figur | Preklop med Unicode in SVG s tipkovnico ohrani položaj, igralca na potezi in temo. | [#69](https://github.com/gregor-dela/demo-chess-board/issues/69) |
| Brskalniki | Preveriti namizne Chrome, Firefox in Safari, Safari na iOS ter Chrome na Androidu. Zapisati [različice in naprave](qa/browsers.md). | [#70](https://github.com/gregor-dela/demo-chess-board/issues/70) |
| Igranje | Preveriti [oba načina, posebne poteze, zgodovino in ponastavitev med iskanjem](qa/gameplay.md). | [#71](https://github.com/gregor-dela/demo-chess-board/issues/71) |
| Dostopnost | Z VoiceOver ali NVDA potrditi napoved igralca na potezi, šaha in mata ter vrnitev fokusa po dialogih. | [#72](https://github.com/gregor-dela/demo-chess-board/issues/72) |
| Gradnja | Po čisti namestitvi zgraditi aplikacijo brez opozoril. | [#73](https://github.com/gregor-dela/demo-chess-board/issues/73) |
| Metapodatki | Uskladiti različico paketa, zaklep odvisnosti in [dnevnik sprememb](../CHANGELOG.md). | [#74](https://github.com/gregor-dela/demo-chess-board/issues/74) |
| Razvojno okolje | Za razvoj privzeto uporabljamo [Node.js 26](../.nvmrc). Podpiramo tudi Node.js 24. | [#84](https://github.com/gregor-dela/demo-chess-board/issues/84) |
| CI | [Obe opravili](../.github/workflows/ci.yml) za Node.js 24.x in 26.x morata uspeti na istem commitu. [Pragovi pokritosti](../vitest.config.ts) so 95 % za stavke, vrstice in funkcije ter 90 % za veje. | [#75](https://github.com/gregor-dela/demo-chess-board/issues/75) |
| Odločitev | Povezati rezultate, odprte ovire in vsako dogovorjeno prestavitev. | [#76](https://github.com/gregor-dela/demo-chess-board/issues/76) |
| Objava | Potrjeni commit označiti z `v1.0.0` in objaviti izdajo s pripadajočimi zapiski. | [#77](https://github.com/gregor-dela/demo-chess-board/issues/77) |

## Naslednje izdaje

### Milestone: **"v1.1 - Multiplayer Online"**
- **Rok**: 2026-10-30 (primerno)
- **Opis**: Online igranje proti soigralec prek povezave. Izberiš kateri stack želiš.
- **Predlog tehnologije**: Supabase (Postgres + Realtime + Auth + Row Level Security).
- **Vključi**:
  - [ ] Room creation (url: `/game/:roomId` with 6-digit PIN)
  - [ ] Bela/Crna dodelitev sobam
  - [ ] Auth: anonimni gostje + OAuth (Google/Apple) za profile
  - [ ] Realtime premiki (SSE / WebSocket) + spectator mode
  - [ ] Chat med igralca (moderiran, emoji reakcije za hitro)
  - [ ] Game time (Bullet/Blitz/Rapid/Classical) + increment + premik na čas
  - [ ] Premor v redu, odjava, remi ponudba → ½-½ (standard FIDE pravila)
  - [ ] Rang / ELO (Glicko-2) za auth-anje uporabnike
  - [ ] Arhivirane igre → pregled + PGN download + share link
- **DoD**:
  - Realno deluje 2 igralca iz različnih računalnikov / IPjev
  - Povezava se ne prebije ob disconectu → reconnect
  - RATE LIMIT za premike (no cheating!)

---

## 🚀 Dolgoročno (3+ mesecev)

### Milestone: **"v2.0 - Coach & Analysis mode"**
- **Rok**: 2026-12-31
- **Opis**: Iz šahovnice za "igranje" napraviš še coach orodje.
- **Vključi**:
  - [ ] Analysis board: poljubno urejanje pozicij (vklopi "setup mode")
  - [ ] PGN import/export (screenshot PGN → OCR → board position = "šahaško fotografijo naložiš")
  - [ ] Engine analiza + prikaz VRSTICE potez (Principle Variation) z barvami:
    - ⟳ Zmožnik premik (Engine Top-1)
    - ⚠️ Manjša napaka (Inaccuracy)
    - ❌ Velika napaka (Mistake)
    - 💀 Hud napaka (Blunder)
    - ✅ Dobra poteza (Good)
    - ⭐ Dobra poteza, ki je bila izven top-1 (Brilliant!)
  - [ ] Centipawn graf (0.0 -> ±10, x-os=st. potez, y-os=eval)
  - [ ] Coach mode: "Kaj je naslednja zmagovalna poteza?" + namigi + explain (za vsako potezo napiši 1 stavek zakaj je dobra)
  - [ ] Daily puzzle: 1 dan = 1 tactical puzzle (mate in 2 / 3), ranking rešitev
  - [ ] Tutorial: kako premikati figure za začetnike (za vsako figuro posebej, "Slah")
  - [ ] Lichess / Chess.com embed (če so API-ji odprti) - naloži partijo iz linka

### Milestone: **"v3.0 - Platforma"**
- **Rok**: 2027 (odprt za dogodivščine)
- **Opis**: Če postane to res "velik projekt".
- **Vključi**:
  - Turnirji pod okvirjem (Round Robin / Swiss par)
  - Tv / spectator mode za turnire + komentar
  - Lichess Bot API → bot boš lahko dal igrati online proti drugim botom
  - Trainer za otvoritve: "najbolj pogoste linije za 1.e4" in repeticija + flashcards
  - Dark/light tema za UI
  - Namizna aplikacija (Tauri/Electron) za offline in hitrejše
  - iOS / Android aplikacija (Capacitor / React Native)

---

## 🗺️ Kako dodati nov milestone?

Če želiš dodati nov milestone:
1. Odpri https://github.com/gregor-dela/demo-chess-board/milestones
2. Klikni **New milestone**
3. Ime (npr. v1.0), Due date, Opis izkopiraj od tu
4. Shrani

Nato v vsakem issue, ki mu želiš dodeliti milestone: desno zavihček "Milestones" → izberi.
