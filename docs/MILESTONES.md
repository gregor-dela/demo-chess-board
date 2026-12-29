# Načrt razvoja šahovnice

[Mejniki na GitHubu](https://github.com/gregor-dela/demo-chess-board/milestones) prikazujejo trenutne naloge. Datumi prihodnjih izdaj so okvirni cilji. Ob spremembi obsega ali datuma posodobimo mejnik in ta načrt.

| Mejnik | Obseg | Stanje ali cilj |
| --- | --- | --- |
| [MVP](https://github.com/gregor-dela/demo-chess-board/milestone/1) | Osnovna igra in odprava tehničnega dolga | Zaključeno |
| [1.0](https://github.com/gregor-dela/demo-chess-board/milestone/2) | Lokalna igra in igra proti računalniku | Osnutek je pripravljen. Datum objave določi skrbnik. |
| [1.1](https://github.com/gregor-dela/demo-chess-board/milestone/3) | Spletne partije in prenesena ročna preverjanja | 2027-03-31 |
| [2.0](https://github.com/gregor-dela/demo-chess-board/milestone/4) | Učenje in analiza partij | 2027-09-30 |
| [3.0](https://github.com/gregor-dela/demo-chess-board/milestone/5) | Turnirji, aplikacije in vadba otvoritev | 2027-12-31 |

## Izdaja 1.0.0 – lokalna igra

Igralca lahko igrata na isti napravi. Pri igri proti računalniku lahko igralec izbere stran, težavnost in slog igre. Med igro lahko zamenja temo in figure, pregleda zgodovino potez in spremlja iskanje računalnika.

[Odločitev o izdaji](https://github.com/gregor-dela/demo-chess-board/issues/67#issuecomment-7738597783) velja za [`842b7e8`](https://github.com/gregor-dela/demo-chess-board/commit/842b7e8d9de9032791d6048b6de5947bd92a594b) iz [PR #83](https://github.com/gregor-dela/demo-chess-board/pull/83). [Preverjanja na tem commitu](https://github.com/gregor-dela/demo-chess-board/actions/runs/49562425317) so uspela. Za objavo je odprta [naloga #77](https://github.com/gregor-dela/demo-chess-board/issues/77). Če za oznako izberemo drug commit, nanj vežemo osnutek, ponovimo preverjanja in posodobimo dokazila v [#67](https://github.com/gregor-dela/demo-chess-board/issues/67). Po preverjeni objavi zaključimo #67. Mejnik zapremo, ko so zaključene vse njegove naloge.

Kandidat že vključuje [optimizacijo iz PR #46](https://github.com/gregor-dela/demo-chess-board/commit/515929b32ee3aa1c2d352ff5b8faf75c85c93de8). Pri razvrščanju potez pogon preveri šah brez kopiranja šahovnice. Pred zaključkom [#41](https://github.com/gregor-dela/demo-chess-board/issues/41) primerjamo [objavljene meritve](benchmarks/gives-check.md) z merili naloge.

### Preverjanja pred objavo

[Poročilo](qa/browsers.md#run-the-production-checks) združuje preizkuse igranja, brskalnikov in končnic. Na kandidatu je uspelo [29 samodejnih preizkusov](https://github.com/gregor-dela/demo-chess-board/issues/70#issuecomment-7738326133). Preostali ročni preverjanji sta v obsegu 1.1.

Pogon za trdnjavo proti osamljenemu kralju brez pravic do rokade ob prvi uporabi izračuna tabelo razdalj do mata. Na težavnosti Medium je [proti najdaljši obrambi](qa/endgames.md#trdnjava-proti-najdaljši-obrambi) dobil vseh 100 partij. Pred popravkom je v 28 partijah remiziral. S kraljico uporablja običajno iskanje. Rezultati za kraljico veljajo za opisani vzorec in način obrambe.

| Področje | Merilo | Naloga |
| --- | --- | --- |
| Končnice | Ponoviti po 100 partij s kraljico in trdnjavo na Easy-Medium, Medium in pri neposrednem iskanju na globini 3 ter 100 s trdnjavo proti najdaljši obrambi. Preveriti še 399.112 položajev s trdnjavo brez pravic do rokade. Zabeležiti in odpraviti izgubljene zmage. | [#68](https://github.com/gregor-dela/demo-chess-board/issues/68) |
| Videz figur | Preklop med Unicode in SVG s tipkovnico ohrani položaj, igralca na potezi in temo. | [#69](https://github.com/gregor-dela/demo-chess-board/issues/69) |
| Igranje | Preveriti [oba načina, posebne poteze, zgodovino in ponastavitev med iskanjem](qa/gameplay.md). | [#71](https://github.com/gregor-dela/demo-chess-board/issues/71) |
| Gradnja | Po čisti namestitvi zgraditi aplikacijo brez opozoril. | [#73](https://github.com/gregor-dela/demo-chess-board/issues/73) |
| Metapodatki | Uskladiti različico paketa, zaklep odvisnosti in [dnevnik sprememb](../CHANGELOG.md). | [#74](https://github.com/gregor-dela/demo-chess-board/issues/74) |
| Razvojno okolje | Za razvoj privzeto uporabljamo [Node.js 26](../.nvmrc). Podpiramo tudi Node.js 24. | [#84](https://github.com/gregor-dela/demo-chess-board/issues/84) |
| CI | [Obe opravili](../.github/workflows/ci.yml) za Node.js 24.x in 26.x morata uspeti na istem commitu. [Pragovi pokritosti](../vitest.config.ts) so 95 % za stavke, vrstice in funkcije ter 90 % za veje. | [#75](https://github.com/gregor-dela/demo-chess-board/issues/75) |
| Odločitev | Zbrati dokazila in potrditi obseg izdaje, vključno s prestavitvami. | [#76](https://github.com/gregor-dela/demo-chess-board/issues/76) |
| Objava | Skrbnik označi preverjeni commit z `v1.0.0`, objavi GitHub Release ter preveri oznako in povezavo do izdaje. | [#77](https://github.com/gregor-dela/demo-chess-board/issues/77) |

## Izdaja 1.1 – spletne partije

### Preneseno iz 1.0

Obe nalogi ostajata odprti. Rezultate zapišemo po [postopku za brskalnike in dostopnost](qa/browsers.md#manual-release-matrix) z različico programske opreme, napravo in preverjenim commitom.

- [#70](https://github.com/gregor-dela/demo-chess-board/issues/70) – Preizkusimo Safari na računalniku in iPhonu ter Chrome na fizični napravi Android. Na telefonu preverimo dotik, spremembo usmerjenosti in nadaljevanje igre po ponastavitvi.
- [#72](https://github.com/gregor-dela/demo-chess-board/issues/72) – Z VoiceOver ali NVDA zapišemo napovedi igralca na potezi, šaha in mata ter preverimo fokus v obeh dialogih. Ročno pregledamo tudi kontrast in prazne sezname zajetih figur.

### Vrstni red izvedbe

1. **Ure** ([#18](https://github.com/gregor-dela/demo-chess-board/issues/18)) – najprej preverimo lokalne časovne nastavitve, dodajanje časa po veljavni potezi in iztek časa brez oddane poteze.
2. **Identiteta in sobe** ([#16](https://github.com/gregor-dela/demo-chess-board/issues/16), [#15](https://github.com/gregor-dela/demo-chess-board/issues/15)) – gost se lahko vrne na svoj sedež. Igralca vstopita v sobo prek povezave s šestmestno kodo. Strežnik preveri potezo in skupaj z njo shrani položaj, zgodovino in čas.
3. **Igra v živo** ([#17](https://github.com/gregor-dela/demo-chess-board/issues/17)) – po prekinitvi igralec in gledalec znova dobita veljavno stanje. Preizkusimo tudi podvojeno in izpuščeno sporočilo.
4. **Arhiv** ([#20](https://github.com/gregor-dela/demo-chess-board/issues/20)) – za prenos in ponovitev partije potrebujemo izvoz PGN iz [#21](https://github.com/gregor-dela/demo-chess-board/issues/21) že v 1.1. Izvoz lahko razvijamo vzporedno s sobami. Celotna naloga za PGN ostaja v 2.0.
5. **Ocene Glicko-2** ([#19](https://github.com/gregor-dela/demo-chess-board/issues/19)) – pri zaključeni partiji med prijavljenima igralcema rezultat upoštevamo samo enkrat, tudi ob ponovni povezavi. Partije anonimnih gostov ne štejejo za oceno.

Za potrditev spletne igre odigramo partijo na dveh računalnikih v različnih omrežjih. Preverimo omejitev pogostosti zahtev, ponovno povezavo med igro na čas in enak končni rezultat pri obeh igralcih.

### Vzporedno delo

- **Meritve pogona** ([#39](https://github.com/gregor-dela/demo-chess-board/issues/39)) – ob uvedbi ur izmerimo čas za izdelavo ključev za ponavljanje položajev. Pri enaki globini primerjamo mediane časa in število vozlišč na sekundo ter preverimo odločitve o remiju.
- **Zaščita s Cloudflare** ([#43](https://github.com/gregor-dela/demo-chess-board/issues/43)) – pri prijavi gostov in ustvarjanju sob omejimo zlorabe. Preverimo, da izzivi ne prekinejo igre ali ponovne povezave.
- **Vzdrževanje sklada** (CS-043) – razvojne odvisnosti posodabljamo sproti znotraj veljavnih obsegov, medtem ko nadgradnjo glavnih različic orodij (React 19, Vite 8, Tailwind 4, ESLint 10, Vitest 5, jsdom 31) in odpravo z njo povezanih razvojnih opozoril iz `npm audit` načrtujemo kot ločeno nalogo.

## Izdaja 2.0 – učenje in analiza

- **Ponovna uporaba ocen** ([#40](https://github.com/gregor-dela/demo-chess-board/issues/40)) – pri ponovni analizi položaja primerjamo prazno in že napolnjeno transpozicijsko tabelo. Preverimo, da zgodovina ponovitev in števec polpotez še vedno pravilno vplivata na izid.
- **Izmenjava partij** ([#21](https://github.com/gregor-dela/demo-chess-board/issues/21)) – poleg izvoza za arhiv dodamo uvoz in ponovitev glavne linije PGN. Pri nalaganju položaja upoštevamo vseh šest polj FEN, tudi števec polpotez. Prepoznavanje položaja s slike obravnavamo ločeno.
- **Lekcije in dnevne naloge** ([#26](https://github.com/gregor-dela/demo-chess-board/issues/26), [#25](https://github.com/gregor-dela/demo-chess-board/issues/25)) – začnemo z eno interaktivno lekcijo. Preverimo rešitve taktičnih nalog, tudi enakovredne zaključke z matom.
- **Ocena položaja in vadba** ([#22](https://github.com/gregor-dela/demo-chess-board/issues/22), [#24](https://github.com/gregor-dela/demo-chess-board/issues/24)) – prikažemo oceno z vidika belega in njen potek. Za vadbo uporabimo izbrane položaje z rešitvami, postopnimi namigi in razlago taktike.
- **Oznake potez** ([#23](https://github.com/gregor-dela/demo-chess-board/issues/23)) – odigrano in najboljšo potezo primerjamo iz istega položaja na isti dokončani globini. Mat obravnavamo ločeno. Vadba z vnaprej pripravljenimi rešitvami lahko steče že pred uvedbo oznak.

## Izdaja 3.0 – platforma

- **Turnirji** ([#27](https://github.com/gregor-dela/demo-chess-board/issues/27)) – najprej preverimo krožni sistem, nato švicarskega. Prikaz partij v živo temelji na podpori za gledalce iz 1.1.
- **Lichess Bot API** ([#28](https://github.com/gregor-dela/demo-chess-board/issues/28)) – po meritvah pogona preverimo partijo z eno oddajo na potezo in nadaljevanjem po prekinitvi povezave.
- **Mobilna aplikacija** ([#30](https://github.com/gregor-dela/demo-chess-board/issues/30)) – za iOS in Android preverimo tudi zagon brez povezave in lokalno igro brez dostopa do spletne otvoritvene knjige.
- **Vadba otvoritev** ([#31](https://github.com/gregor-dela/demo-chess-board/issues/31)) – začnemo z lokalnimi različicami in ponavljanjem v časovnih presledkih. Uvoz lastnega repertoarja potrebuje podporo za PGN.
- **Namizna aplikacija** ([#29](https://github.com/gregor-dela/demo-chess-board/issues/29)) – po uvedbi PGN v brskalniku ocenimo, ali za delo z datotekami še potrebujemo ločeno aplikacijo.

## Nadaljnje zamisli

[Prejšnji načrt](https://github.com/gregor-dela/demo-chess-board/blob/842b7e8d9de9032791d6048b6de5947bd92a594b/docs/MILESTONES.md) vključuje še nekaj predlogov. Pred vključitvijo v izdajo pri vsakem preverimo obseg povezanih nalog.

- Pri spletni igri so predlagani premor, predaja, ponudba remija in moderiran klepet.
- Za analizo sta predlagana urejanje začetnega položaja in uvoz partij s povezav na Lichess in Chess.com.
- Za platformo so predlagani komentarji turnirjev ter svetla in temna tema vmesnika.

## Zaključeni MVP

<details>
<summary>Osnovna igra, odprava tehničnega dolga in rezultati ob zaključku MVP</summary>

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


</details>
