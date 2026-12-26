import { motion, useReducedMotion } from 'motion/react';
import { BRAND } from '../../lib/brand';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';

interface LegalViewProps {
  mode: 'terms' | 'privacy';
  onNavigate: (tab: AppTab) => void;
}

export function LegalView({ mode, onNavigate }: LegalViewProps) {
  const shouldReduce = useReducedMotion();
  const isTerms = mode === 'terms';

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
        className="space-y-4 border-b border-[#24262B] pb-8"
      >
        <div className="inline-flex items-center gap-1 rounded-lg border border-[#24262B] bg-[#16171E] p-1">
          <button
            type="button"
            onClick={() => onNavigate('terms')}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
              isTerms ? 'bg-[#D8D8D5] text-[#08090B]' : 'text-[#D8D8D5] hover:text-[#F2F1ED]'
            )}
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => onNavigate('privacy')}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
              !isTerms ? 'bg-[#D8D8D5] text-[#08090B]' : 'text-[#D8D8D5] hover:text-[#F2F1ED]'
            )}
          >
            Privacy Policy
          </button>
        </div>

        <h1 className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-[#F2F1ED]">
          {isTerms ? 'Terms of Service' : 'Privacy Policy'}
        </h1>
        <p className="text-xs font-mono text-[#666A73]">
          Last updated: December 22, 2026 · Applies to {BRAND.domain}
        </p>
      </motion.div>

      <motion.div
        key={mode}
        initial={shouldReduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: NAERO_TOKENS.ease }}
        className="space-y-8 text-sm leading-relaxed text-[#D8D8D5]"
      >
        {isTerms ? (
          <>
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                1. Acceptance of Terms
              </h2>
              <p>
                By accessing {BRAND.name} ({BRAND.domain}), claiming a key, or executing the loader,
                you agree to follow these Terms of Service. If you do not agree, do not use the
                service.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                2. Accounts &amp; License Keys
              </h2>
              <p>
                Access keys are issued for personal use only and may be bound to your account or
                device identifier. Sharing, reselling, attempting to bypass checkpoint
                verification, or abusing automated requests may result in key revocation or an
                account suspension.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                3. Acceptable Use &amp; Security
              </h2>
              <p>
                You agree not to attempt to scrape, reverse-engineer, overload, or exploit the
                loader endpoint, API routes, verification system, or Discord bot. Automated access
                outside standard supported executors is prohibited.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                4. Service Availability
              </h2>
              <p>
                {BRAND.name} is provided &ldquo;as is&rdquo; without warranties of uninterrupted
                uptime. Features, supported games, and executor compatibility may change at any time
                — especially after third-party client updates.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                5. Third-Party Disclaimer
              </h2>
              <p>
                {BRAND.name} is an independent platform and is not affiliated with, endorsed by, or
                sponsored by Roblox Corporation. Users are responsible for how they use third-party
                software and executors.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">6. Contact</h2>
              <p>
                For questions about these terms or key enforcement decisions, reach out through a
                support ticket in our official Discord server.
              </p>
            </section>
          </>
        ) : (
          <>
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                1. Information We Collect
              </h2>
              <p>
                When you create an account, claim a key, or link Discord, we store only what is
                needed to operate the service: your username, email address (if registering via
                email), Discord profile ID/username/roles (if linking Discord), active key records,
                and hashed device/session identifiers used for abuse prevention.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                2. How We Use Information
              </h2>
              <p>
                Data is used strictly to authenticate your account, verify license keys, prevent
                duplicate or bypassed claims, maintain audit logs, send requested OTP/password-reset
                emails, and respond to support tickets.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                3. Cookies &amp; Cloudflare Turnstile
              </h2>
              <p>
                {BRAND.name} uses essential HttpOnly cookies for your login session and a signed
                browser-check cookie after completing Cloudflare Turnstile verification. Turnstile
                runs to distinguish human visitors from automated bots in accordance with
                Cloudflare&rsquo;s privacy policy.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                4. Data Sharing &amp; Storage
              </h2>
              <p>
                We do not sell your personal information. Data is stored securely with our
                configured infrastructure providers (hosting, PostgreSQL/Supabase, email delivery,
                and Cloudflare security). Passwords and session tokens are stored only as
                cryptographic hashes.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED]">
                5. Account &amp; Data Deletion
              </h2>
              <p>
                You may request deletion of your account or linked Discord data at any time by
                opening a support ticket in our official Discord server.
              </p>
            </section>
          </>
        )}
      </motion.div>
    </div>
  );
}
