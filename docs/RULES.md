# Card Clash — Rules reference

Card Clash is an original game inspired by classic shedding card games and their "no mercy" variants.
This file records how the engine (`packages/game-engine`) plays each mode, where the rules came from, and
every place where we had to make a choice the source material does not settle.

The engine is the single source of truth: the server runs it for online play, the browser runs the same
code for offline play, and the rule presets live in `packages/game-config/src/rules.ts`.

## Sources consulted

Rules were checked against the publisher's printed instruction sheets for the classic game and its
"Show 'em No Mercy" edition, plus secondary references where the sheets were unavailable or unclear.
Trademarks belong to their owners; Card Clash is not affiliated with or endorsed by them, and no name,
artwork or card design from those products is used.

| Topic | Source |
|---|---|
| Classic deck, dealing, start card, actions, Wild Draw Four challenge, scoring (500 points) | Publisher instruction sheets: <https://service.mattel.com/instruction_sheets/UNO%20Basic%20IS.pdf>, <https://service.mattel.com/instruction_sheets/42001pr.pdf> |
| Official house-rule variants (stacking, 7-0, jump-in) | Publisher sheets for later editions: <https://service.mattel.com/instruction_sheets/DRB66-Eng.pdf>, <https://service.mattel.com/instruction_sheets/HJH90-Eng.pdf>; publisher statement on stacking: <https://x.com/realUNOgame/status/1124720366130204672> |
| No Mercy cards, stacking, mercy rule, 0/7, Colour Roulette, scoring variant | Publisher sheet (scan): <https://regiojatek.hu/data/documents/08588_UNO%20No%20Mercy%20_5LS_IS.pdf>; <https://service.mattel.com/instruction_sheets/HVW18-Eng.pdf> |
| No Mercy per-card counts (secondary) | <https://editioncards.com/uno-show-em-no-mercy/>, <https://open-mercy.com/rules/cards/>, <https://en.wikibooks.org/wiki/UNO/UNO_Show_Em> |

> **Not independently verified:** the exact *per-type* counts of the 168-card No Mercy deck come from
> secondary sources (they agree with each other and add up to 168), not from a clean copy of the printed
> sheet. See `buildNoMercyDeck()` in `packages/game-config/src/cards.ts` if they need correcting.

## Decks

**Classic — 108 cards.** Per colour (red, blue, green, yellow): one 0, two each of 1–9, two Skip, two
Reverse, two Draw Two. Plus 4 Wild and 4 Wild Draw Four.

**No Mercy — 168 cards.** Per colour: two each of 0–9, three Skip, three Reverse, three Draw Two, three
Discard All, two Draw Four, two Skip Everyone. Wilds: 8 Wild Reverse Draw Four, 4 Wild Draw Six,
4 Wild Draw Ten, 8 Wild Colour Roulette.

Card ids are random per round and never encode the card face.

## Common flow

- 2–6 players; 7 cards each (Custom: 3–12). Cards are dealt one at a time from the dealer's left.
- Classic start card: a Wild Draw Four goes back and a new card is turned; other action cards take effect
  as if the dealer had played them (Wild: the first player names the colour; Reverse: the dealer starts
  and play goes the other way). No Mercy: cards are turned until a number card shows.
- Play a card matching the top card's colour, number or symbol, or a wild. Otherwise draw.
- **CLASH!** (the last-card call): when you go down to one card by your own play you must call CLASH!
  before anyone catches you. Until the next player starts their turn, any opponent may catch you, and
  you draw the CLASH! penalty (2 cards; Custom 1–6).
- The round ends when someone empties their hand. Match formats: single round, first to 2 or 3 round
  wins, or a points target (Classic 500, No Mercy 1000, Custom 100–5000).
- Points: number cards = face value, coloured action cards = 20, wild cards = 50. The round winner scores
  the cards left in opponents' hands.

## Classic

- Skip, Reverse (acts as Skip with two players), Draw Two (next player draws 2 and loses their turn).
- **Wild Draw Four** may only be played when you hold no card of the current colour. The victim may
  accept (draw 4, lose turn) or **challenge**: the offender's hand is shown to the challenger only. If the
  play was illegal the offender draws 4 and the challenger plays normally; otherwise the challenger draws 6
  and loses their turn.
- No stacking. A drawn playable card may be played immediately; otherwise the turn passes.
- If the winning card is a draw card, the next player still draws those cards before points are counted.

## No Mercy

- **No stacking (product decision, differs from the official sheet).** The player hit by a draw card
  always draws the cards and loses their turn; they cannot answer it with another draw card. The official
  sheet lets any draw card answer one of **equal or higher** value. That rule still exists, but only as a
  Custom room option (Stack Draw Two, Stack Draw Four, Mixed stacking, equal-or-higher stacking), all off
  by default.
- **Wild Reverse Draw Four** reverses direction and hits the player who is next in the new direction.
- **Skip Everyone:** everyone else is skipped; the same player goes again.
- **Discard All:** also discard every other card of that colour from your hand.
- **Wild Colour Roulette:** the *next* player names a colour, then reveals cards from the deck until that
  colour appears, keeping every revealed card, and loses their turn.
- **0** — all hands pass one seat in the direction of play. **7** — swap hands with a chosen opponent.
- **Draw until playable** and **forced play**: you keep drawing until you get a playable card, and if you
  can play you must.
- **Mercy rule:** a player who ever holds 25 or more cards is knocked out; their cards leave play for the
  round. The last player standing wins the round.
- No Wild Draw Four challenge (the deck has no Wild Draw Four).

## Custom (house rules)

Every field in `RULE_DESCRIPTIONS` can be toggled: deck, hand size, Draw Two stacking, Draw Four stacking,
mixed stacking, equal-or-higher stacking, 0 rotate, 7 swap, jump-in (play an identical card out of turn),
play multiples (same rank in one turn, effects add up), draw until playable, forced play, mercy
elimination and threshold, CLASH! penalty, Wild Draw Four challenge, final draw card counts, timer,
match format and points target. `validateRuleSet` rejects contradictory combinations (for example mixed
stacking without both stacking rules, challenges with Draw Four stacking, or a mercy threshold within 2
cards of the starting hand).

Classic and No Mercy rooms can change only the turn timer and match format; the server re-derives the
rules from the preset so house rules can never leak into those modes.

## Assumptions (where the sources are silent or ambiguous)

Each is a single, conservative choice, implemented and covered by engine tests.

1. **Challenge outcome turn order.** A successful challenger then plays their turn normally; a failed
   challenger draws 6 and is skipped.
2. **Colour Roulette chooser.** The victim (next player) names the colour. Wild cards revealed during the
   roulette never count as the named colour. If the deck runs out, revealing stops.
3. **Forced play.** "If you can play, you must": you may not draw voluntarily while holding a playable
   card, and a playable drawn card is played automatically (the most neutral legal choice).
4. **When the CLASH! obligation arises.** Only when *your own play* leaves you with one card. Receiving a
   one-card hand through a 0/7 swap does not make you catchable, and swaps reset earlier calls.
5. **Eliminated players' cards** are set aside for the round (they are not reshuffled into the deck).
6. **No Mercy scoring (points format).** Uses the published optional scoring: card values as above, plus
   250 points per player knocked out during the round.
7. **Stalemate guard (house fallback, not an official rule).** If every card is in someone's hand, nothing
   can be drawn and nobody has played for two full rotations, the round ends; the active player with the
   fewest cards wins (ties: fewest points held, then lowest seat). This only exists so a round can never
   hang.
8. **Timeouts** (online and timed offline games) make a safe legal move: turn → draw then pass (forced
   play: play the default legal card); penalty → accept; challenge → decline; colour → the most common
   colour in hand; swap → the opponent with the fewest cards; between rounds → ready.
