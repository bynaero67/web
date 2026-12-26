import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import {
  getDisplayNameEffectStyle,
  type ProfileCustomization,
} from '../../lib/profileCustomization';
import type { DiscordProfileSummary } from '../../types/naero';
import { cn } from '../../lib/designSystem';
import { DiscordLogo } from '../pages/DiscordView';
import { ProfileBanner } from './ProfileBanner';

interface ProfileCardPreviewProps {
  customization: ProfileCustomization;
  displayName: string;
  usernameHandle: string;
  joinedLabel: string;
  provider: 'discord' | 'email';
  emailVerified: boolean;
  discordProfile: DiscordProfileSummary | null;
  draggableBanner?: boolean;
  onBannerOffsetChange?: (x: number, y: number) => void;
  actions?: ReactNode;
  className?: string;
}

export function ProfileCardPreview({
  customization: c,
  displayName,
  usernameHandle,
  joinedLabel,
  provider,
  emailVerified,
  discordProfile,
  draggableBanner = false,
  onBannerOffsetChange,
  actions,
  className,
}: ProfileCardPreviewProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [discordProfile?.avatarUrl]);

  const { style: nameStyle, className: nameClass } = getDisplayNameEffectStyle(c);
  const initial = (displayName || usernameHandle || 'N').charAt(0).toUpperCase();

  return (
    <section
      className={cn(
        'relative overflow-hidden rounded-3xl bg-[#141518]/95 border border-[#24262B] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)]',
        className
      )}
    >
      {/* Banner */}
      <div className={cn(c.bannerRounded && 'p-2 pb-0')}>
        <ProfileBanner
          customization={c}
          draggable={draggableBanner}
          onOffsetChange={onBannerOffsetChange}
        />
      </div>

      {/* Content */}
      <div className="relative px-6 pb-6">
        <div className="flex flex-col gap-4">
          {/* Standard avatar overlapping banner + action buttons */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4 min-w-0 z-20 -mt-10">
              <div className="w-20 h-20 rounded-2xl overflow-hidden bg-[#08090B] border-4 border-[#141518] shadow-lg shrink-0 flex items-center justify-center">
                {discordProfile?.avatarUrl && !avatarFailed ? (
                  <img
                    src={discordProfile.avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-2xl font-semibold text-[#F2F1ED]">
                    {initial}
                  </span>
                )}
              </div>
            </div>

            {actions && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {actions}
              </div>
            )}
          </div>

          {/* Identity Block with Custom Font + Nitro Display Name Effect */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className={cn('break-words', nameClass)} style={nameStyle}>
                {displayName}
              </h1>

              {discordProfile?.highestRole && (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-medium rounded-full border bg-[#08090B]/85 text-[#F2F1ED]"
                  style={{ borderColor: `${discordProfile.highestRole.colorHex}66` }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: discordProfile.highestRole.colorHex }}
                  />
                  <span>{discordProfile.highestRole.name}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#666A73]">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {provider === 'discord' ? (
                  <DiscordLogo className="w-3.5 h-3.5 text-[#A8ABB2] shrink-0" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-[#D8D8D5] shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{usernameHandle}</span>
              </span>

              <span aria-hidden="true">·</span>
              <span>Joined {joinedLabel}</span>

              {emailVerified && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#F2F1ED]">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    Verified
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
