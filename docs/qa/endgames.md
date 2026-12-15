# Končnici s kraljico in trdnjavo proti kralju

Za [#68](https://github.com/gregor-dela/demo-chess-board/issues/68) smo 15. decembra 2026
preverili commit `35926f249725d3169121aad31f1eb79eb8218c15` z Node.js 24.19.0 in Vitest 1.6.1.
Igralni pogon je ostal enak kot v `5a86a09`. V vsaki skupini je računalnik igral
50 partij z belimi in 50 s črnimi.

| Končnica | Zmage | Remiji | Porazi | Najdaljša partija v polpotezah | Mat ob optimalni igri obeh strani v potezah napadalca |
| --- | ---: | ---: | ---: | ---: | ---: |
| KQK | 100 | 0 | 0 | 37 | 1–9 |
| KRK | 100 | 0 | 0 | 65 | 1–15 |

Vse partije so se končale z matom. Izgubljenih zmag in remijev po pravilu
50 potez ni bilo. Preizkus je trajal 82,69 s. Tudi pri ponovitvi so bili enaki
izidi in skupno število polpotez v vsaki skupini (KQK 1542, KRK 2548).

Na skupni veji v commitu `515929b32ee3aa1c2d352ff5b8faf75c85c93de8` smo
preizkus ponovili z Node.js 20.20.2 in [optimizacijo razvrščanja potez iz
#46](https://github.com/gregor-dela/demo-chess-board/pull/46). Vseh 200 partij
se je znova končalo z zmago. Število polpotez in najdaljši partiji so ostali
enaki. Izvajanje datoteke s testi je trajalo 83,51 s, zato meritev ostaja
ločena od običajnega zagona testov.

Za [izdajo 1.0](https://github.com/gregor-dela/demo-chess-board/issues/67)
**obdržimo sedanjo hevristiko in odložimo vključitev baze končnic v aplikacijo**.
Rezultat velja za opisani vzorec in obrambo. Optimalna obramba,
drugačne globine in časovno omejena igra v brskalniku lahko dajo drugačen izid.

## Ponovitev

Po `npm ci` iz korenske mape zaženemo

```sh
npm test -- --run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 endgames.benchmark.test.ts
```

[Preizkus](../../src/engine/__tests__/endgames.benchmark.test.ts) izpiše razpon
dolžin prisilnega mata (`ENDGAME_PROOF`) in izide (`ENDGAME_RESULT`).
Za vsako izgubljeno zmago izpiše `ENDGAME_MISS` z začetnim FEN, semenom
obrambe, nastavitvami, vsemi potezami v koordinatnem zapisu, izidom, statusom
in števcem polpotez. Celotno vrstico shranimo za regresijski test. Skupina
uspe le s 100 zmagami. Ob običajnem zagonu Vitest v tej datoteki preveri le
vzorce in nekaj kratkih primerov uporabe pravil igre.

## Izbor in neodvisno preverjanje

[Generator](../../src/engine/__tests__/endgames.ts) za vsako skupino začne
z xorshift32 (premiki 13, 17, 5) in semenom 68. Zaporedoma izžreba vrstico in
stolpec za napadalčevega kralja, kraljico ali trdnjavo in osamljenega kralja.
Zavrne prekrivanja, ponovitve iste razporeditve, končane položaje, šah
kateremu koli kralju in položaje, v katerih bi osamljeni kralj lahko takoj
vzel figuro, če bi bil na potezi. Vzame prvih 100 sprejetih razporeditev.
Napadalec je na potezi, izmenično beli in črni. Rokada in zajem en passant
nista na voljo. Števec polpotez je nič, začetni položaj se šteje enkrat.

[Retrogradna analiza](../../src/engine/__tests__/endgameProof.ts) neodvisno
preveri vsak izbrani položaj. Začne pri matih in po plasteh poišče predhodnike.
Napadalec potrebuje eno potezo v že dokazano zmago, branilcu pa morajo v
tak položaj voditi vsi zakoniti odgovori. Pat in zajem zadnje figure ostaneta
remija. Vsak prisilni mat mora biti dosegljiv v največ 50 potezah napadalca.
Ta izračun teče samo v testih. Med partijo nobena stran ne uporablja rezultatov.

## Igra

- Napadalec za vsako potezo pokliče [`search`](../../src/engine/search.ts)
  na globini 3 s polnim oknom, običajnimi podaljšanji pri šahu in iskanjem
  do mirnega položaja. Vsako partijo začne s prazno transpozicijsko tabelo
  in ponastavljenim razvrščanjem potez. Med potezami ohrani tabelo in
  posreduje nov korenski žeton, dejansko zgodovino ponovitev in števec
  polpotez. Če iskanje preseže pet sekund ali ne vrne zakonite poteze,
  preizkus javi napako.
- Branilec uredi zakonita ciljna polja po abecedi in izbere prvi takojšnji
  remi, tudi z zajemom figure. Sicer izbere enakomerno psevdonaključno.
  Za partijo s številko `i` od 1 do 100 ima svoj xorshift32 s semenom
  `Math.imul(i, 0x9e3779b9) >>> 0`. Sprememba dolžine ene partije ne vpliva
  na naslednjo.
- [Igralna logika](../../src/hooks/moveStateHelpers.ts) preveri in izvede
  vsako potezo obeh strani. Upošteva mat, pat, nezadosten material, tretjo
  ponovitev in 100 polpotez brez premika kmeta ali zajema. Mat na stoti
  polpotezi ima prednost pred remijem.
