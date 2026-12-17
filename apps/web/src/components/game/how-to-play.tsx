'use client';

import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const STEPS: { title: string; text: string }[] = [
  { title: 'Get rid of all your cards', text: 'The first player with no cards left wins the round.' },
  { title: 'Match the top card', text: 'On your turn, play a card with the same colour or the same number or symbol as the card in the middle. Cards you can play glow gold.' },
  { title: 'No match? Draw', text: 'Tap DRAW (or the deck). If the new card fits you may play it, otherwise tap PASS.' },
  { title: 'Action cards', text: 'Skip jumps the next player, Reverse turns play around, +2 / +4 make the next player draw. Wild cards let you pick the colour.' },
  { title: 'Call CLASH!', text: 'When you are about to have one card left, tap the red CLASH! button. If you forget and someone catches you, you draw extra cards.' },
  { title: 'Watch the banner', text: 'The banner at the top shows whose turn it is. When it says YOUR TURN in gold, it is you — the line above your cards tells you what to do.' },
];

/** Header button that opens a short, plain-language guide to the game. */
export function HowToPlayButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="How to play" onClick={() => setOpen(true)}>
        <CircleHelp />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>How to play</DialogTitle>
          <DialogDescription>Six things to know. The game also tells you what to do on every turn.</DialogDescription>
          <ol className="mt-3 space-y-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-300 text-sm font-black text-black">{i + 1}</span>
                <span>
                  <span className="block font-bold">{s.title}</span>
                  <span className="block text-sm text-white/80">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <Button className="mt-4 w-full" onClick={() => setOpen(false)}>
            Got it
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
