# Premove (vnaprejšnja poteza) – Design

_Datum: 2026-11-23 · Status: predlog, čaka na potrditev_

## Povzetek

Dodamo podporo za **premove** — vnaprej nastavljeno potezo, kakršno poznajo chess.com, lichess in druge platforme. Ker v tem projektu človek igra proti AI, ki "razmišlja" nekaj časa, premove zapolni čakanje: igralec med razmišljanjem AI nastavi svojo potezo, ta pa se samodejno izvede takoj, ko je na vrsti. Če v novi poziciji ni zakonita, se tiho zavrže.

Interaktivni prototip (izven kode aplikacije): `.trae/demo/premove-demo.html`.

## Potrjene odločitve

1. **Obseg**: premove je na voljo **samo v načinu `pvai`** (ko človek čaka na AI). V lokalnem `pvp` (hotseat) ni čakanja, zato premove ni na voljo.
2. **Globina**: **ena poteza** vnaprej (kot privzeto pri chess.com/lichess). Vrsta več potez (queue) je izven obsega.
3. **Kmet diagonalno**: premove kmeta dovoli tudi diagonalo na **še prazno** polje (kot chess.com). Izvede se, če nasprotnik tja postavi figuro; sicer se zavrže.

## Cilji

- Omogočiti nastavitev poteze med razmišljanjem AI (miška/drag, dotik, tipkovnica).
- Potezo **deterministično** izvesti ali zavreči ob prehodu na igralčevo potezo — v reducerju, brez UI logike o pravilih.
- Jasna vizualna povratna informacija: vijolična oznaka izvor/cilj + prosojna "duh" figura na cilju.
- Preklic (klik na isto figuro, Esc, gumb Prekliči).
- Dostopnost: `aria-live` najave in podpora tipkovnici.

## Ne-cilji

- Brez vrste več potez, brez premove v `pvp`, brez premove med lastnim (človekovim) krogom.
- Brez sprememb moči/ocenjevanja AI (globina, stil, ocena ostanejo enaki). Iskanje se izvede zunaj glavne niti (Web Worker), da glavna nit ostane prosta in je premove mogoče nastaviti med razmišljanjem AI; brez podpore `Worker` se iskanje varno vrne na sinhrono pot.
- Brez spremembe obstoječe logike navadnih potez, undo/redo, promocije, drag&drop ali tipkovnice.

## Vedenje (uporabniška izkušnja)

### Nastavitev
- Ko je `mode === 'pvai'` in je `currentPlayer` enak barvi AI (`aiSettings.aiPlays`), je aktiven **premove način**.
- Klik/dotik lastne figure → izbira (enaka cyan oznaka kot sicer), prikažejo se **psevdo-zakoniti cilji** (glej algoritme).
- Klik/dotik cilja (ali drag od izvora na cilj) → nastavi premove; pojavita se vijolična oznaka na obeh poljih in prosojna duh figura na cilju.
- Zavihek »Premove« v panelu prikaže `e2 → e4` in gumb **Prekliči**.

### Izvedba
- Ko AI odigra in je vrsta preide na človeka, se premove **poskusi izvesti**:
  - če je v novi poziciji zakonit (`getValidMoves` na novi plošči vsebuje `to`) → izvedi kot običajno potezo (promocija → dama), dnevnik zabeleži uspeh;
  - sicer → tiho zavrži in zabeleži v dnevnik.
- Po izvedbi premove je spet vrsta AI (privzeti tok `pvai`).

### Preklic in čiščenje
- Ponoven klik na izvorno figuro, `Esc` ali gumb Prekliči → premove se pobriše.
- Samodejno se pobriše ob: `RESET_GAME`, `UNDO_MOVE`, `REDO_MOVE`, `TOGGLE_MODE`, `SET_AI_SETTINGS`, in ob koncu igre (checkmate/stalemate/draw).
- Če se med nastavljanjem premove izbira zamenja (klik druge lastne figure), se premove nadomesti ob novem cilju.

## Arhitektura

Spremembe se omejijo na obstoječe module; premove živi v reducerju (analogno `pendingPromotion`), kar ga dela testirljivega in združljivega s tokom AI (`useAIManager` že dispatcha `MAKE_MOVE`, ki gre skozi `applyMoveCore`).

### Podatkovni model ([src/types/chess.ts](file:///home/gregor/sources/demo-chess-board/src/types/chess.ts))

```ts
export interface Premove {
  from: Square
  to: Square
  pieceType: PieceType
  color: PieceColor   // barva človeka, ki je nastavil premove
}

// GameState
premove: Premove | null

// GameAction
| { type: 'CLEAR_PREMOVE' }
```

### Generator ([src/utils/moveValidation.ts](file:///home/gregor/sources/demo-chess-board/src/utils/moveValidation.ts))

```ts
// Psevdo-zakoniti cilji za premove: geometrija + pravice (rokada) + en passant,
// BREZ filtra "bi bil moj kralj v šahu" (pozicija se bo še spremenila).
// Pri kmetu so dovoljene tudi diagonale na prazna polja (chess.com).
export const getPremoveMoves = (
  board: Board, square: Square, color: PieceColor,
  castlingRights: CastlingRights, enPassantTarget: Square | null
): Square[] => ...
```

Implementacija ponovno uporabi obstoječe generatorje po figuri (kot `getValidMoves`), le namesto `isMoveLegal` filtra se vračajo vsi psevdo-zakoniti cilji; dodatno se pri kmetu doda diagonala na prazno polje.

### Reducer ([src/hooks/gameReducer.ts](file:///home/gregor/sources/demo-chess-board/src/hooks/gameReducer.ts))

Pomožni predikat:

```ts
const isPremoveTurn = (state: GameState) =>
  state.mode === 'pvai' &&
  state.currentPlayer === (state.aiSettings?.aiPlays ?? 'black') &&
  (state.gameStatus === 'active' || state.gameStatus === 'check')
```

- **`SELECT_SQUARE`**: če `isPremoveTurn(state)` → izbira je dovoljena za **figuro človeka** (nasprotna barva od `currentPlayer`), `validMoves` pa se napolnijo z `getPremoveMoves(...)`. Sicer obstoječe vedenje nespremenjeno.
  - Klik na polje, ki je izvor obstoječega premove (ali na že izbrano polje) → pobriše premove in izbiro.
- **`MAKE_MOVE`**: če `isPremoveTurn(state)` → ne izvedi poteze, temveč, če je `to` med trenutnimi `validMoves`, nastavi `premove` in počisti `selectedSquare`/`validMoves`. (Tako drag&drop in tipkovnica delujeta brez spremembe handlerjev.)
  - V nasprotnem primeru poteze ne izvedi (prenese se na navaden tok).
- **`CLEAR_PREMOVE`**: `premove = null`, počisti izbiro.
- **`RESET_GAME` / `UNDO_MOVE` / `REDO_MOVE` / `TOGGLE_MODE` / `SET_AI_SETTINGS`**: dodano `premove: null`.

`initialGameState` dobi `premove: null`.

### Izvedba ob potezi ([src/hooks/moveStateHelpers.ts](file:///home/gregor/sources/demo-chess-board/src/hooks/moveStateHelpers.ts))

V `applyMoveCore`:

```ts
const pending = state.premove
const next = { ...state, /* ...obstoječe..., */ premove: null }

if (pending && pending.color === next.currentPlayer && !isTerminal(next.gameStatus)) {
  const legal = getValidMoves(next.board, pending.from, pending.color,
                              next.castlingRights, next.enPassantTarget)
  if (legal.includes(pending.to)) {
    const promo = /* kmet na zadnji vrsti ? 'queen' : undefined */
    const move = createMoveFromState(next, pending.from, pending.to, promo)
    if (move) return applyMoveToState(next, move)   // next.premove = null → brez rekurzije
  }
  // nezakonit → tiho zavržen
}
return next
```

Ker `next.premove` je `null`, ponovni klic `applyMoveCore` ne ponovi logike. Končna stanja (`checkmate`/`stalemate`/`draw`) premove le zavržejo.

### UI

- **[ChessBoard.tsx](file:///home/gregor/sources/demo-chess-board/src/components/ChessBoard.tsx)**: iz `gameState.premove` izračuna `isPremoveFrom`/`isPremoveTo` in `ghostPiece` ter ju posreduje polju. `handleSquarePointerDown` naj dovoli izbiro tudi v premove načinu (klik na lastno figuro med potezo AI).
- **[ChessSquare.tsx](file:///home/gregor/sources/demo-chess-board/src/components/ChessSquare.tsx)**: novi prop-i `isPremoveFrom?`, `isPremoveTo?`, `ghostPiece?`; razreda `chess-square-premove` in prosojna figura duha.
- **[GameControls.tsx](file:///home/gregor/sources/demo-chess-board/src/components/GameControls.tsx)**: sekcija »Premove« (prikaz `from → to`, gumb Prekliči) + `aria-live` najave (»Premove nastavljen«, »Premove preklican«, »Premove zavržen«). Nov prop `onCancelPremove`.
- **[index.css](file:///home/gregor/sources/demo-chess-board/src/index.css)**: `.chess-square-premove` (vijolična `--premove`) in prosojna duh figura.

## Robni primeri

| Primer | Vedenje |
|---|---|
| Premove, ki po potezi AI reši šah | Izvede se, če je zakonit (isti `getValidMoves`). |
| Premove, ki bi pustil kralja v šahu | Zavržen. |
| Premove kmeta diagonalno na prazno | Izvede se le, če nasprotnik tja postavi figuro; sicer zavržen. |
| Premove = promocija | Samodejno dama. |
| AI matira človeka | Premove se pobriše (končno stanje). |
| Undo/Redo/Reset med razmišljanjem AI | Premove se pobriše. |
| Sprememba načina ali nastavitev AI | Premove se pobriše. |
| Premove v `pvp` | Ni mogoč (premove način je izklopljen). |

## Testiranje (TDD, po AGENTS.md)

- `src/utils/__tests__/moveValidation.test.ts`: `getPremoveMoves` — geometrija, diagonala kmeta na prazno, brez filtra samo-šaha.
- `src/hooks/__tests__/gameReducer.premove.test.ts`: `SELECT_SQUARE`/`MAKE_MOVE` v premove načinu nastavita `premove`; `CLEAR_PREMOVE`; čiščenje ob reset/undo/redo/mode/settings.
- `src/hooks/__tests__/moveStateHelpers.test.ts`: izvedba zakonitega premove po potezi AI; zavrženje nezakonitega; promocija → dama; brez rekurzije.
- `src/components/__tests__/ChessBoard.premove.test.tsx`: vijolična oznaka in duh figura; klik izvor→cilj nastavi premove med AI razmišljanjem.
- `src/components/__tests__/GameControls.premove.test.tsx`: prikaz premove + Prekliči; `aria-live` najave.
- Ohraniti pragove pokritosti (statements/functions/lines ≥ 80 %, branches ≥ 70 %).

## Izven obsega (YAGNI)

Vrsta več potez, premove v `pvp`, nastavljiv promocijski kos, "pametno" predlaganje ciljev, zvok/animacije, shranjevanje premove v undo/redo zgodovino.
