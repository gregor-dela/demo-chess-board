# Končnici s kraljico in trdnjavo proti kralju

## Prvotni preizkus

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

## Easy-Medium in privzeta globina

Na veji za [izdajo 1.0](https://github.com/gregor-dela/demo-chess-board/issues/67)
smo 15. decembra 2026 z Node.js 26.15.0 ponovili isti vzorec proti isti obrambi.
Na globini 2 smo uporabili [iskanje iz aplikacije](../../src/engine/ai.ts)
(`computeBestMoveProgress`, uravnotežen slog, nastavitev 1200 ms na potezo).
V prvih osmih polpotezah aplikacija časovni proračun zmanjša na 840 ms.
Za vsako potezo zahtevamo dokončano drugo iteracijo. V spodnji tabeli smo
na globini 3 ohranili prvotni neposredni klic `search`. Ta preskoči prvi
dve iteraciji in zato sam ne preveri vpliva popravka na težavnost Medium.

| Commit | Globina | Končnica | Zmage | Remiji | Porazi | Najdaljša zmaga v polpotezah |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| `f4ed2f3` | 2 | KQK | 33 | 67 | 0 | 97 |
| `f4ed2f3` | 2 | KRK | 53 | 47 | 0 | 99 |
| `159fcd3` | 2 | KQK | 100 | 0 | 0 | 35 |
| `159fcd3` | 2 | KRK | 100 | 0 | 0 | 81 |
| `159fcd3` | 3 | KQK | 100 | 0 | 0 | 37 |
| `159fcd3` | 3 | KRK | 100 | 0 | 0 | 65 |

Vseh 114 remijev je doseglo mejo 100 polpotez. Pri globini 2 se je iskanje
po tihi potezi napadalca končalo takoj po odgovoru osamljenega kralja.
Zdaj v teh dveh končnicah preveri še naslednjo potezo napadalca. Pri šahu
je enako podaljšanje že delovalo. Nastavitev težavnosti in časovna omejitev
ostaneta enaki. Podaljšanje velja tudi pri skrajšanem iskanju poznejših
tihih potez na globini 4, kadar za prvi odgovor ostane le ena polpoteza.
Pri neposrednem klicu na globini 3 sta skupni dolžini ostali 1542 in 2548
polpotez.

### Dodatna preizkusa težavnosti Medium

V [ločeni meritvi na `836f67a`](https://github.com/gregor-dela/demo-chess-board/issues/67#issuecomment-7735196248)
smo na Node.js 26.15.0 prek `computeBestMoveProgress` pri vsaki potezi
dokončali vse tri iteracije. Pri isti obrambi in enakih časovnih nastavitvah
je računalnik s kraljico zmagal v 100 partijah (1520 polpotez, najdaljša 43)
in s trdnjavo v 100 partijah (2564 polpotez, najdaljša 65).

V dodatnih 100 partijah s trdnjavo je branilec poiskal takojšnji remi,
sicer pa je med zakonitimi odgovori izbral tistega z največjo razdaljo
do mata po retrogradni analizi. Pri izenačenju je izbral prvo ciljno
polje po abecedi. Napadalec ni imel dostopa do analize. Dosegel je
**72 zmag, 28 remijev po pravilu 50 potez in 0 porazov**.

## Trdnjava proti najdaljši obrambi

Na `528004f` smo ponovili vseh 28 remijev. Pri težavnosti Medium je
računalnik po [popravku](../../src/engine/rookEndgame.ts) na `2a0a3e8`
zmagal v vseh 100 partijah proti isti obrambi. V vsaki je matiral v
natanko toliko polpotezah, kot jih za začetni položaj napove neodvisni
izračun ob optimalni igri. Najdaljša partija je trajala 29 polpotez.

Za izdajo 1.0 smo izbrali lokalno tabelo samo za kralja s trdnjavo proti
kralju brez pravic do rokade. Pogon jo izračuna ob prvi uporabi. Zrcaljenje
šahovnice in skupen zapis za obe barvi zmanjšata velikost shranjenih
razdalj na 128 KiB. Prekinjenega izračuna ne shrani. V mirnem položaju
na koncu iskanja upošteva še preostale polpoteze do remija. Zgodovino
ponovitev upošteva iskanje do te meje, sama tabela pozna le razporeditev
figur in stran na potezi. Za kraljico ostane dosedanje iskanje.

Rezultati z Node.js 26.15.0 za isti vzorec 100 začetnih položajev na
končnico. Vsaka vrstica predstavlja 100 zmag brez remijev ali porazov.
Pri obeh težavnostih uporabimo uravnotežen slog in nastavitev 1200 ms.
Vsaka poteza mora doseči zahtevano globino.

| Končnica | Iskanje | Obramba | Skupaj polpotez | Najdaljša partija v polpotezah |
| --- | --- | --- | ---: | ---: |
| KQK | Neposredno, globina 3 | Osnovna | 1542 | 37 |
| KQK | Easy-Medium, globina 2 | Osnovna | 1468 | 35 |
| KQK | Medium, globina 3 | Osnovna | 1520 | 43 |
| KRK | Neposredno, globina 3 | Osnovna | 1274 | 25 |
| KRK | Easy-Medium, globina 2 | Osnovna | 1276 | 25 |
| KRK | Medium, globina 3 | Osnovna | 1276 | 25 |
| KRK | Medium, globina 3 | Najdaljša | 1856 | 29 |

[Ločen preizkus](../../src/engine/__tests__/rookEndgame.test.ts) primerja
tabelo z neodvisnim izračunom brez zrcaljenja in z zakonitimi odgovori iz
aplikacije. Rezultati se ujemajo v vseh 175.168 položajih z napadalcem
na potezi in 223.944 z branilcem na potezi za belo trdnjavo. Črno trdnjavo
preverjamo tudi v polovici partij. Meritev ponovimo na končnem kandidatu.

## Ponovitev

Po `npm ci` iz korenske mape zaženemo

```sh
npm test -- --run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 endgames.benchmark.test.ts rookEndgame.test.ts
```

[Preizkus](../../src/engine/__tests__/endgames.benchmark.test.ts) izpiše razpon
dolžin prisilnega mata (`ENDGAME_PROOF`) in izide (`ENDGAME_RESULT`).
Za vsako izgubljeno zmago izpiše `ENDGAME_MISS` z začetnim FEN, semenom
obrambe, nastavitvami, vsemi potezami v koordinatnem zapisu, izidom, statusom
in števcem polpotez. Celotno vrstico shranimo za regresijski test. Vsaka od sedmih
skupin uspe le s 100 zmagami. Za najdaljšo obrambo dodamo zgornjemu
ukazu `-t 'longest defense'`. Ob običajnem zagonu Vitest preveri vzorce,
pravila igre in štiri prej remizirane partije. Na globini 2 sta to KQK št. 3
in KRK št. 10, na globini 3 pa KRK št. 3 in št. 24 proti najdaljši obrambi.
Pri teh štirih testih ura iskalnika miruje.

Za ponovitev 28 remijev v ločeni čisti kopiji commita `528004f` po
`npm ci` prenesemo samo datoteki preizkusa. Pričakujemo neuspešen test
in 28 vrstic `ENDGAME_MISS` v datoteki `rook-before.local`.

```sh
git restore --source=f581eb0 -- src/engine/__tests__/endgames.ts src/engine/__tests__/endgames.benchmark.test.ts
npm test -- --run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 endgames.benchmark.test.ts -t 'longest defense' > rook-before.local 2>&1
```

Za ponovitev vseh 114 remijev v ločeni čisti kopiji commita `f4ed2f3` po
`npm ci` prenesemo samo preizkuse in pomožne funkcije iz popravka. Spodnji
preizkus mora pasti. V datoteki `before.local` so vrstice `ENDGAME_MISS`
s celotnimi zaporedji za vse remije.

```sh
git restore --source=159fcd3 -- src/engine/__tests__/endgames.ts src/engine/__tests__/endgames.benchmark.test.ts
npm test -- --run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 endgames.benchmark.test.ts -t 'depth 2' > before.local 2>&1
```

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
Ta izračun teče samo v testih. Rezultate med igro uporablja le branilec
v dodatnem preizkusu z najdaljšo obrambo.

## Neposredno iskanje na globini 3 in pravila osnovnega preizkusa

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
