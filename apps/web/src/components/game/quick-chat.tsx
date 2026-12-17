'use client';

import { QUICK_CHAT, QUICK_CHAT_IDS, REACTIONS, REACTION_IDS, type QuickChatId, type ReactionId } from '@card-clash/game-config';
import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

export function QuickChatButton({
  onChat,
  onReact,
  disabled,
}: {
  onChat: (id: QuickChatId) => void;
  onReact: (id: ReactionId) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        disabled={disabled}
        className="grid size-11 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 hover:bg-white/20 disabled:opacity-40"
        aria-label="Quick chat and reactions"
      >
        <MessageCircle className="size-5" />
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Quick chat</DialogTitle>
        <DialogDescription>Only these preset messages can be sent.</DialogDescription>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {REACTION_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="rounded-xl bg-white/8 py-2 text-2xl hover:bg-white/15"
              aria-label={id}
              onClick={() => {
                onReact(id);
                setOpen(false);
              }}
            >
              {REACTIONS[id]}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {QUICK_CHAT_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="rounded-xl bg-white/8 px-3 py-2 text-left text-sm font-semibold hover:bg-white/15"
              onClick={() => {
                onChat(id);
                setOpen(false);
              }}
            >
              {QUICK_CHAT[id]}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
