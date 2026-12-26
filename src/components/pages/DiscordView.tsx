import { useEffect } from 'react';
import { ExternalLink } from 'lucide-react';
import { BRAND } from '../../lib/brand';
import type { AppTab } from '../../types/naero';

interface DiscordViewProps {
  onNavigate?: (tab: AppTab) => void;
}

export function DiscordLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.2a18.3 18.3 0 0 0-5.6 0L8.6 3a19.8 19.8 0 0 0-4.9 1.4C.7 9.1-.1 13.7.3 18.2a19.9 19.9 0 0 0 6 3l1.3-2.1-2-1c.2-.1.3-.3.5-.4a14.2 14.2 0 0 0 11.8 0l.5.4-2 1 1.2 2.1a19.9 19.9 0 0 0 6-3c.5-5.2-.8-9.7-3.3-13.8ZM8.3 15.3c-1.1 0-2-1-2-2.3s.9-2.3 2-2.3 2 1 2 2.3-.9 2.3-2 2.3Zm7.4 0c-1.1 0-2-1-2-2.3s.9-2.3 2-2.3 2 1 2 2.3-.9 2.3-2 2.3Z" />
    </svg>
  );
}

export function DiscordView(_props: DiscordViewProps) {
  useEffect(() => {
    window.location.replace(BRAND.discordUrl);
  }, []);

  return (
    <section className="min-h-[60vh] flex items-center justify-center px-4 py-16">
      <div className="flex flex-col items-center text-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-[#5865F2] flex items-center justify-center text-white">
          <DiscordLogo className="w-6 h-6" />
        </div>
        <p className="text-sm text-[#F2F1ED] font-medium">Redirecting to Discord…</p>
        <a
          href={BRAND.discordUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-[#D8D8D5] text-[#08090B] px-4 py-2 text-xs font-semibold hover:bg-[#F2F1ED] transition-colors"
        >
          <span>Open Discord Invite</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
