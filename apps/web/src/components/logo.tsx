import { CardView } from './game/card';

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex flex-col items-center" aria-label="Card Clash">
      {!compact && (
        <div className="relative mb-2 h-24 w-40" aria-hidden="true">
          <CardView card={{ kind: 'number', color: 'red', value: 7 }} size="md" className="absolute left-4 top-3 -rotate-[18deg]" />
          <CardView card={{ kind: 'wild', color: null, value: null }} size="md" className="absolute left-1/2 top-0 z-10 -translate-x-1/2" />
          <CardView card={{ kind: 'draw2', color: 'blue', value: null }} size="md" className="absolute right-4 top-3 rotate-[18deg]" />
        </div>
      )}
      <div className="text-5xl font-black italic tracking-tight drop-shadow-[0_4px_0_rgb(0_0_0/0.35)] sm:text-6xl">
        <span className="text-white">CARD</span> <span className="text-amber-300">CLASH!</span>
      </div>
    </div>
  );
}
