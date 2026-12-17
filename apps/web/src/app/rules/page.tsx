import type { CardFace } from '@card-clash/game-config';
import type { Metadata } from 'next';
import { CardView } from '@/components/game/card';
import { PageShell } from '@/components/page-shell';
import { Panel } from '@/components/ui/controls';

export const metadata: Metadata = { title: 'How to play' };

const CLASSIC_CARDS: [CardFace, string][] = [
  [{ kind: 'number', color: 'red', value: 7 }, 'Number cards 0–9: match the colour or the number.'],
  [{ kind: 'skip', color: 'blue', value: null }, 'Skip: the next player loses their turn.'],
  [{ kind: 'reverse', color: 'green', value: null }, 'Reverse: play changes direction (with two players it acts like a Skip).'],
  [{ kind: 'draw2', color: 'yellow', value: null }, 'Draw Two: the next player draws 2 and loses their turn.'],
  [{ kind: 'wild', color: null, value: null }, 'Wild: play on anything and choose the colour.'],
  [{ kind: 'wild_draw4', color: null, value: null }, 'Wild Draw Four: choose the colour; the next player draws 4 and loses their turn. Only legal when you hold no card of the current colour — it can be challenged.'],
];

const NO_MERCY_CARDS: [CardFace, string][] = [
  [{ kind: 'draw4', color: 'red', value: null }, 'Draw Four (coloured): the next player draws 4 and loses their turn.'],
  [{ kind: 'skip_all', color: 'blue', value: null }, 'Skip Everyone: everybody else is skipped — you play again.'],
  [{ kind: 'discard_all', color: 'green', value: null }, 'Discard All: also discard every other card of that colour from your hand.'],
  [{ kind: 'wild_reverse_draw4', color: null, value: null }, 'Wild Reverse Draw Four: reverse direction, then the new next player draws 4.'],
  [{ kind: 'wild_draw6', color: null, value: null }, 'Wild Draw Six.'],
  [{ kind: 'wild_draw10', color: null, value: null }, 'Wild Draw Ten.'],
  [{ kind: 'wild_roulette', color: null, value: null }, 'Wild Colour Roulette: the next player names a colour and flips cards until it appears, keeping every flipped card.'],
];

function CardList({ items }: { items: [CardFace, string][] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map(([card, text]) => (
        <li key={text} className="flex items-center gap-3">
          <CardView card={card} size="sm" />
          <span className="text-sm">{text}</span>
        </li>
      ))}
    </ul>
  );
}

export default function RulesPage() {
  return (
    <PageShell title="How to play">
      <div className="space-y-4 leading-relaxed">
        <Panel className="space-y-2">
          <h2 className="text-lg font-bold">The goal</h2>
          <p>
            Be the first to get rid of all your cards. On your turn, play one card that matches the top card of the discard
            pile by <strong>colour</strong>, <strong>number</strong> or <strong>symbol</strong> — or play a Wild. If you can’t
            (or don’t want to), draw a card; if the drawn card can be played you may play it straight away.
          </p>
          <p>
            <strong>CLASH!</strong> When you are about to go down to one card, press <strong>CLASH!</strong>. If you forget
            and another player catches you before the next player starts their turn, you draw a penalty (2 cards by default).
          </p>
        </Panel>

        <Panel className="space-y-3" data-theme="classic">
          <h2 className="text-lg font-bold">Classic mode</h2>
          <p className="text-sm text-[var(--color-muted)]">108-card deck, 7 cards each. A round ends when someone empties their hand.</p>
          <CardList items={CLASSIC_CARDS} />
          <p className="text-sm">
            <strong>Challenging a Wild Draw Four:</strong> if you think the player had a card of the current colour, challenge.
            If they did, they draw 4 instead of you. If they didn’t, you draw 6.
          </p>
          <p className="text-sm">
            <strong>Scoring (points matches):</strong> the round winner scores the cards left in everyone else’s hands —
            numbers at face value, action cards 20, wilds 50. First to the target wins.
          </p>
        </Panel>

        <Panel className="space-y-3">
          <h2 className="text-lg font-bold">No Mercy mode</h2>
          <p className="text-sm text-[var(--color-muted)]">
            168-card deck with brutal extra cards. When a draw card hits you, you take the cards and lose your turn — no
            passing it on. If you can’t play, you keep drawing until you can — and then you must play it.
          </p>
          <CardList items={NO_MERCY_CARDS} />
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li><strong>0</strong>: everyone passes their hand to the next player in the direction of play.</li>
            <li><strong>7</strong>: swap your hand with a player of your choice.</li>
            <li><strong>Mercy rule</strong>: reach 25 cards and you are knocked out. Last player standing wins the round.</li>
          </ul>
        </Panel>

        <Panel className="space-y-2">
          <h2 className="text-lg font-bold">Custom mode</h2>
          <p className="text-sm">
            Mix and match house rules: stacking, 0/7 swaps, jump-in (play an identical card out of turn), playing several
            identical cards at once, draw-until-playable, mercy eliminations, hand size, CLASH! penalty and more. Every option
            explains itself in the room settings. Incompatible combinations are blocked before the game starts.
          </p>
        </Panel>

        <Panel className="space-y-2">
          <h2 className="text-lg font-bold">Online play</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Rooms are private: share the 6-character code. Spectators can watch but never see anyone’s hand.</li>
            <li>If you disconnect, your seat is kept. After a short grace period an AI plays for you until you return.</li>
            <li>The server deals and checks every move — nobody can see or change cards they shouldn’t.</li>
          </ul>
        </Panel>
        <p className="text-center text-xs text-[var(--color-muted)]">
          Card Clash is an original game inspired by classic shedding card games.
        </p>
      </div>
    </PageShell>
  );
}
