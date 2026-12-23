# Preverjanje poteka igre za v1.0

[Scenariji #71](https://github.com/gregor-dela/demo-chess-board/issues/71) so del
[izdaje #67](https://github.com/gregor-dela/demo-chess-board/issues/67).
[Preverjanje produkcijske gradnje](browsers.md#run-the-production-checks)
je na kandidatu `842b7e8` potrdilo [vseh pet sklopov](https://github.com/gregor-dela/demo-chess-board/issues/71#issuecomment-7738334377).
Spodnji koraki omogočajo ponovitev na dejanskih napravah v okviru
[#70 za izdajo 1.1](https://github.com/gregor-dela/demo-chess-board/issues/70).

## Preizkus v brskalniku

Po gradnji zaženi `npm run test:browser -- chrome firefox webkit`. Za poročilo
z oznako commita uporabi `npm run qa:release -- chrome`. Vsak scenarij
začne na običajni začetni postavitvi.

- `scholarsMate`, `keyboardMate` in `touchGame` preverijo vlečenje, tipkovnico
  in dotik. `specialMoves` preveri kratko rokado, en passant in promocijo v
  skakača, vključno s polji, zapisom in igralcem na potezi.
- `aiAsWhite` in `aiAsBlack` uporabita produkcijski Web Worker, otvoritveno
  knjigo in iskanje na težavnosti Easy. Pri igri z belim računalnikom
  človek odigra f6 in g5, s črnim pa e4, Ne2, f3, c4, b4 in h4. Pričakovana
  mata sta Qh5# in Nd3#. Sprememba izbire potez v pogonu lahko zahteva novo
  preizkusno zaporedje. Po razveljavitvi in ponovitvi primerjamo vseh 64
  polj in zgodovino, enako tudi pri lokalnem zajemu en passant.
- `resetDuringSearch` po a3 na težavnosti Master počaka na napredek iskanja.
  Zadrži zadnje sporočilo delavca do potrditve ponastavitve. Preveri
  prekinitev delavca, sprosti sporočilo in preveri začetni položaj,
  prazno zgodovino in prvo potezo nove igre.

## Samodejni preizkusi

Iz korena projekta po `npm ci` zaženi naslednji ukaz. Izpis vsebuje rezultat vsakega primera.

```sh
npm test -- --run --minWorkers=1 --maxWorkers=2 --reporter=verbose \
  Gameplay.integration.test.tsx openingBook.test.ts ai.progress.test.ts
```

[Gameplay.integration.test.tsx](../../src/components/__tests__/Gameplay.integration.test.tsx)
v jsdom izriše celoten `ChessGame`. Pri igri proti računalniku test poda začetne poteze
kot odgovor na zahtevo za otvoritveno knjigo. Zadnjo potezo poišče pravi iskalnik
na globini 2 brez uporabe Web Workerja. Med iskanjem je ura ustavljena, da hitrost
naprave ne vpliva na izbiro poteze. Test ponastavitve uporabi dva vnaprej določena
odgovora z različnima zakasnitvama.

| Scenarij | Ime testa | Kaj preveri |
| --- | --- | --- |
| Lokalna igra in načini vnosa | `finishes Scholar's mate using keyboard, touch and drag-and-drop` | Beli odigra e4 s tipkovnico, črni e5 z dvema dotikoma. Po Qh5 Nc6 Bc4 Nf6 beli povleče damo na f7. Test preveri zajem, vseh sedem zapisov in zmago belega. |
| Kratka in dolga rokada | `castles to g1 and updates check status`, `castles to c1 and updates check status` | Kralj in trdnjava zapustita začetni polji. Na g1 in f1 sledi `O-O+`, na c1 in d1 pa `O-O-O`. Na potezi je črni. |
| En passant in lokalna zgodovina | `undoes and redoes en passant with discovered check` | Po …e5 dxe6 je e5 prazno, beli kmet na e6, črni v šahu, v zgodovini `dxe6 e.p.+`. Undo vrne oba kmeta, beli je spet na potezi. Redo obnovi položaj, zapis in šah. |
| Promocija | `records a checking underpromotion only after choosing the knight` | Pred izbiro ostane beli kmet na e7 in zgodovina prazna. Po izbiri je beli skakač na e8, zapis je `e8=N+`, na potezi je črni v šahu. |
| Človek z belimi | `plays as 'White' through mate and restores the last pair of moves` | Po f3 e5 g4 Qh4# zmaga črni. Undo vrne kmeta na g2 in damo na d8 ter ohrani f3 e5. Redo obnovi obe potezi in mat. |
| Človek s črnimi | `plays as 'Black' through mate and restores the last pair of moves` | Po izbiri bele barve za računalnik ta začne z e4. Sledi f6 d4 g5 Qh5#. Undo vrne kmeta na g7 in damo na d1 ter ohrani prve tri poteze. Redo obnovi obe potezi in mat. |
| Ponastavitev med iskanjem | `discards a late reply even when the new game reaches the same position` | Med iskanjem po e4 uporabnik potrdi ponastavitev in v novi igri ponovi e4. Zapozneli e5 je še vedno legalen, a se ne prikaže in ne prekine novega iskanja. Zgodovina vsebuje le e4 c5. |

[openingBook.test.ts](../../src/engine/__tests__/openingBook.test.ts) preveri tudi izpad
prenosa knjige. `falls back to the built-in e5 reply after e4 when the opening book is offline`
preveri vgrajeni odgovor e5. `search finds a legal reply to a3 when the book is offline and no built-in line matches`
preveri, da po a3 iskalnik poišče legalno potezo. V
[ai.progress.test.ts](../../src/engine/__tests__/ai.progress.test.ts) primer
`poteza iz otvoritvene knjižnice vrne en zapis z source="book"` preverja še vir
in število dogodkov po e4 neodvisno od hitrosti izvajanja.

## Ponovitev na dejanskih napravah za 1.1

Za vsak spodnji primer zabeleži SHA, napravo, različico brskalnika, način igre,
barvo človeka in rezultat. Pri napaki dodaj začetni položaj, zaporedje potez,
nastavitve računalnika ter pričakovani in opaženi izid. Rezultate in povezave na
napake dodaj v [#70](https://github.com/gregor-dela/demo-chess-board/issues/70).
Vsako zaporedje se začne iz običajnega začetnega položaja.

- [ ] **Lokalna igra.** Odigraj e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#. S tipko Tab se premakni
  na šahovnico in s puščicami na e2. Za e4 uporabi
  Enter, dvakrat puščico navzgor in preslednico. Na zaslonu na dotik tapni e7 in e5.
  Z miško povleci damo s h5 na f7. Preveri mat in zmagovalca. Če naprava nima vseh
  načinov vnosa, ponovi igro na ustrezni napravi.
- [ ] **Rokada.** Odigraj e4 e5 Nf3 Nc6 Bc4 Nf6 O-O. Preveri kralja na g1,
  trdnjavo na f1, prazni e1 in h1, zapis O-O in potezo črnega.
- [ ] **En passant in zgodovina.** Odigraj e4 a6 e5 d5 exd6. Preveri zapis
  `exd6 e.p.`, prazni d5 in e5, belega kmeta na d6 in potezo črnega.
  Z Undo vrni oba kmeta in odstrani zadnji zapis. Z Redo obnovi zajem in zapis.
- [ ] **Promocija.** Odigraj a4 h5 a5 h4 a6 h3 axb7 hxg2 bxa8 in izberi skakača.
  Preveri prazno b7, belega skakača na a8, zapis `bxa8=N` in potezo črnega.
- [ ] **Igra proti računalniku z belimi.** Izberi »Toggle game mode« in pusti
  »AI Side« na »Black«. Odigraj igro do konca. Po enem od odgovorov preveri,
  da Undo odstrani zadnji par potez s plošče in iz zgodovine, Redo pa vrne isti par.
- [ ] **Igra proti računalniku s črnimi.** Po ponastavitvi z »Toggle game mode«
  znova vključi igro proti računalniku in nastavi »AI Side« na »White«.
  Računalnik začne. Ponovi preverjanje zgodovine in dokončaj igro.
- [ ] **Ponastavitev.** Po ponastavitvi z »Toggle game mode« znova vključi igro
  proti računalniku. Nastavi »AI Side« na »Black« in težavnost na »Master«.
  Odigraj a3 in med prikazom »AI is thinking« potrdi »Reset game«. Če računalnik
  odgovori pred potrditvijo, poskusi znova. Počakaj nekaj sekund. Preveri začetni
  položaj, prazno zgodovino, potezo belega in odsotnost starega odgovora.
