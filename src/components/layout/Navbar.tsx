import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Download,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { BRAND } from '../../lib/brand';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab, NaeroUser } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';
import { DiscordLogo } from '../pages/DiscordView';

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  user: NaeroUser | null;
  onOpenAuth: () => void;
  onOpenFortress: () => void;
  onLogout: () => Promise<void>;
  loggingOut?: boolean;
}

type PrimaryNavId = 'games' | 'discord' | 'keys';

export function Navbar({
  activeTab,
  onSelectTab,
  user,
  onOpenAuth,
  onOpenFortress,
  onLogout,
  loggingOut = false,
}: NavbarProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = Boolean(useReducedMotion());

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.discord?.avatarUrl]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => {
      if (mq.matches) setMobileMenuOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!dropdownOpen && !mobileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownOpen, mobileMenuOpen]);

  const handleNav = (tab: AppTab) => {
    setDropdownOpen(false);
    setMobileMenuOpen(false);
    onSelectTab(tab);
  };

  const navItems: Array<{ id: PrimaryNavId; index: string; label: string }> = [
    { id: 'games', index: '01', label: 'Archive' },
    { id: 'keys', index: '02', label: 'Keys' },
    { id: 'discord', index: '03', label: 'Community' },
  ];

  const secondaryMobileItems = [
    { id: 'loader' as AppTab, label: 'Loader', Icon: Download },
    { id: 'status' as AppTab, label: 'Status', Icon: Activity },
    { id: 'faq' as AppTab, label: 'FAQ', Icon: HelpCircle },
  ];

  const dropdownActions: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    danger?: boolean;
    disabled?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />,
      onClick: () => handleNav('dashboard'),
    },
    {
      id: 'keys',
      label: 'Manage Keys',
      icon: <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />,
      onClick: () => handleNav('keys'),
    },
    ...(user?.isAdmin
      ? [
          {
            id: 'fortress',
            label: 'Fortress Admin',
            icon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />,
            onClick: () => {
              setDropdownOpen(false);
              onOpenFortress();
            },
          },
        ]
      : []),
    {
      id: 'logout',
      label: loggingOut ? 'Signing out...' : 'Sign Out',
      icon: <LogOut className="w-3.5 h-3.5" aria-hidden="true" />,
      danger: true,
      disabled: loggingOut,
      onClick: () => {
        setDropdownOpen(false);
        void onLogout();
      },
    },
  ];

  return (
    <>
      <div className="sticky top-0 z-50 w-full h-[78px] pt-3 px-3 sm:px-5 lg:px-8 pointer-events-none">
        <motion.header
          initial={shouldReduce ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: NAERO_TOKENS.ease }}
          className={`pointer-events-auto relative max-w-[1380px] mx-auto rounded-[14px] border backdrop-blur-xl transition-[height,padding,background-color,border-color,box-shadow] duration-300 ease-out ${
            scrolled
              ? 'h-12 px-2.5 sm:px-5 bg-[#0D0E10]/90 border-[#383B42] shadow-[0_22px_54px_-20px_rgba(0,0,0,0.96)]'
              : 'h-14 px-2.5 sm:px-6 bg-[#08090B]/62 border-[#24262B]/85 shadow-[0_14px_38px_-22px_rgba(0,0,0,0.85)]'
          }`}
        >
          {/* Subtle top specular glass hairline */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-6 right-6 top-0 h-px bg-gradient-to-r from-transparent via-[#F2F1ED]/14 to-transparent rounded-full"
          />

          <div className="h-full flex items-center justify-between gap-2 sm:gap-6 min-w-0">
            {/* LEFT: Preserved NAERO ShatterLogo + Refined Editorial Wordmark */}
            <div className="flex items-center gap-2 sm:gap-3.5 shrink-0 min-w-0">
              <button
                type="button"
                data-cursor="button"
                onClick={() => handleNav('home')}
                className="group inline-flex items-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] rounded-[8px]"
              >
                <span
                  className={`flex items-center justify-center rounded-[8px] border border-[#24262B] bg-[#141518]/90 group-hover:border-[#B51F32] transition-all duration-300 ${
                    scrolled ? 'w-6 h-6' : 'w-7 h-7'
                  }`}
                >
                  <ShatterLogo size="xs" interactive={false} />
                </span>
                <span
                  className={`font-display font-medium uppercase tracking-[0.16em] sm:tracking-[0.22em] text-[#F2F1ED] group-hover:text-white transition-all duration-300 ${
                    scrolled ? 'text-[12.5px] sm:text-[13.5px]' : 'text-[13.5px] sm:text-[15px]'
                  }`}
                >
                  {BRAND.name}
                </span>
              </button>

              <span aria-hidden="true" className="hidden lg:block h-3.5 w-px bg-[#24262B]" />
              <span
                aria-hidden="true"
                className="hidden lg:inline-block font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#666A73]"
              >
                VOL. 001
              </span>
            </div>

            {/* CENTER: Minimal Editorial Navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-7 lg:gap-9 md:absolute md:left-1/2 md:-translate-x-1/2 h-full"
            >
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-cursor="link"
                    onClick={() => handleNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group relative h-full inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.18em] transition-colors duration-200 cursor-pointer whitespace-nowrap px-1 ${
                      isActive ? 'text-[#F2F1ED]' : 'text-[#92949A] hover:text-[#F2F1ED]'
                    }`}
                  >
                    <span
                      className={`text-[9px] tabular-nums transition-colors ${
                        isActive ? 'text-[#B51F32]' : 'text-[#666A73] group-hover:text-[#92949A]'
                      }`}
                    >
                      {item.index}
                    </span>
                    <span>{item.label}</span>

                    {!isActive && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1 right-1 bottom-0 h-[1.5px] bg-[#F2F1ED]/30 origin-center scale-x-0 transition-transform duration-250 ease-out group-hover:scale-x-100"
                      />
                    )}

                    {isActive && (
                      <motion.span
                        layoutId={shouldReduce ? undefined : 'naero-jp-nav-indicator'}
                        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1 right-1 bottom-0 h-[1.5px] bg-[#B51F32] shadow-[0_0_10px_rgba(181,31,50,0.65)]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* RIGHT: Account / Sign In + Mobile Drawer Trigger */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {user ? (
                <div ref={dropdownRef} className="relative">
                  <button
                    type="button"
                    data-cursor="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setDropdownOpen((v) => !v);
                    }}
                    aria-expanded={dropdownOpen}
                    aria-haspopup="menu"
                    className={`inline-flex items-center gap-1.5 sm:gap-2.5 rounded-[9px] px-2 sm:px-3 border font-mono text-[10px] uppercase tracking-[0.14em] transition-all duration-200 cursor-pointer ${
                      scrolled ? 'h-7' : 'h-8'
                    } ${
                      dropdownOpen
                        ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED]'
                        : 'bg-[#141518]/85 border-[#24262B] text-[#D8D8D5] hover:border-[#383B42] hover:text-[#F2F1ED]'
                    }`}
                  >
                    {user.discord?.avatarUrl && !avatarFailed ? (
                      <img
                        src={user.discord.avatarUrl}
                        alt={user.discord.displayName}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="w-4 h-4 rounded-full object-cover grayscale shrink-0"
                      />
                    ) : (
                      <User className="w-3 h-3 text-[#92949A] shrink-0" aria-hidden="true" />
                    )}
                    <span className="max-w-[68px] sm:max-w-[130px] truncate">
                      {user.discord?.displayName || user.username}
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 text-[#666A73] transition-transform duration-200 ${
                        dropdownOpen ? 'rotate-180 text-[#B51F32]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  <AnimatePresence>
                    {dropdownOpen && (
                      <motion.div
                        role="menu"
                        initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
                        className="absolute right-0 mt-3 w-60 max-w-[calc(100vw-24px)] rounded-[12px] bg-[#141518]/96 backdrop-blur-xl border border-[#383B42] shadow-[0_24px_60px_-18px_rgba(0,0,0,0.95)] p-1.5 z-50 origin-top-right"
                      >
                        <div className="px-3 py-2.5 border-b border-[#24262B] mb-1">
                          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#F2F1ED] truncate">
                            {user.discord?.displayName || user.username}
                          </p>
                          <p className="font-mono text-[10px] text-[#666A73] truncate mt-0.5">
                            {user.discord ? `@${user.discord.username}` : user.email}
                          </p>
                          {(user.lastAuthProvider === 'discord' || user.lastAuthProvider === 'email') && (
                            <div className="mt-2 flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#666A73]">
                              {user.lastAuthProvider === 'discord' ? (
                                <>
                                  <DiscordLogo className="w-3 h-3 text-[#92949A]" />
                                  <span>Discord Session</span>
                                </>
                              ) : (
                                <>
                                  <Mail className="w-3 h-3 text-[#92949A]" aria-hidden="true" />
                                  <span>Email Session</span>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col gap-0.5">
                          {dropdownActions.map((action) => (
                            <div key={action.id}>
                              {action.danger && <div className="my-1 h-px bg-[#24262B]" aria-hidden="true" />}
                              <button
                                type="button"
                                role="menuitem"
                                disabled={action.disabled}
                                onClick={action.onClick}
                                className={`group w-full flex items-center justify-between gap-2 rounded-[8px] px-3 py-2 font-mono text-[10.5px] uppercase tracking-[0.12em] transition-colors cursor-pointer disabled:opacity-50 ${
                                  action.danger
                                    ? 'text-[#B51F32] hover:bg-[#B51F32]/12'
                                    : 'text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED]'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2.5">
                                  {action.icon}
                                  <span>{action.label}</span>
                                </span>
                                {!action.danger && (
                                  <ChevronRight
                                    className="w-3 h-3 text-[#666A73] ed-arrow group-hover:text-[#F2F1ED]"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <motion.button
                  type="button"
                  data-cursor="accent"
                  onClick={onOpenAuth}
                  whileHover={shouldReduce ? undefined : { y: -1.5 }}
                  whileTap={shouldReduce ? undefined : { scale: 0.97, y: 0 }}
                  transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
                  className={`group inline-flex items-center gap-1.5 sm:gap-2 rounded-none px-3 sm:px-5 border border-[#F2F1ED] bg-[#F2F1ED] text-[#08090B] hover:bg-[#B51F32] hover:border-[#B51F32] hover:text-[#F2F1ED] font-mono text-[10px] sm:text-[10.5px] font-medium uppercase tracking-[0.16em] sm:tracking-[0.2em] transition-colors duration-250 ease-out cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] ${
                    scrolled ? 'h-7' : 'h-8'
                  }`}
                >
                  <span>Access</span>
                  <ChevronRight
                    className="w-3 h-3 ed-arrow transition-colors"
                    aria-hidden="true"
                  />
                </motion.button>
              )}

              {/* Mobile Menu Trigger */}
              <div ref={mobileMenuRef} className="md:hidden relative">
                <button
                  type="button"
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => {
                    setDropdownOpen(false);
                    setMobileMenuOpen((v) => !v);
                  }}
                  className={`inline-flex items-center justify-center rounded-[9px] border transition-colors cursor-pointer ${
                    scrolled ? 'w-7 h-7' : 'w-8 h-8'
                  } ${
                    mobileMenuOpen
                      ? 'border-[#B51F32] bg-[#141518] text-[#F2F1ED]'
                      : 'border-[#24262B] bg-[#141518]/60 text-[#D8D8D5] hover:border-[#383B42]'
                  }`}
                >
                  <span className="relative w-3.5 h-2 flex flex-col justify-between" aria-hidden="true">
                    <motion.span
                      className="block h-px w-full bg-current origin-center"
                      animate={mobileMenuOpen ? { y: 3.5, rotate: 45 } : { y: 0, rotate: 0 }}
                      transition={{ duration: shouldReduce ? 0 : 0.22, ease: NAERO_TOKENS.ease }}
                    />
                    <motion.span
                      className="block h-px w-full bg-current origin-center"
                      animate={mobileMenuOpen ? { y: -3.5, rotate: -45 } : { y: 0, rotate: 0 }}
                      transition={{ duration: shouldReduce ? 0 : 0.22, ease: NAERO_TOKENS.ease }}
                    />
                  </span>
                </button>

                <AnimatePresence>
                  {mobileMenuOpen && (
                    <motion.div
                      initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
                      transition={{ duration: 0.24, ease: NAERO_TOKENS.ease }}
                      className="fixed left-3 right-3 top-[76px] rounded-[14px] bg-[#0D0E10]/96 backdrop-blur-2xl border border-[#383B42] shadow-[0_32px_70px_rgba(0,0,0,0.95)] z-50 max-h-[calc(100dvh-96px)] overflow-y-auto"
                    >
                      <div className="px-5 py-6">
                        <div className="flex items-center justify-between mb-4">
                          <p className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#666A73]">
                            Index — 目次
                          </p>
                          <span className="h-1.5 w-1.5 rounded-full bg-[#B51F32]" aria-hidden="true" />
                        </div>
                        <nav aria-label="Mobile navigation" className="divide-y divide-[#24262B] border-y border-[#24262B]">
                          {navItems.map((item, idx) => {
                            const isActive = activeTab === item.id;
                            return (
                              <motion.button
                                key={item.id}
                                type="button"
                                initial={shouldReduce ? false : { opacity: 0, x: -12 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{
                                  duration: 0.24,
                                  delay: shouldReduce ? 0 : 0.05 * idx,
                                  ease: NAERO_TOKENS.ease,
                                }}
                                whileTap={shouldReduce ? undefined : { scale: 0.985 }}
                                onClick={() => handleNav(item.id)}
                                className="w-full py-4 flex items-center justify-between text-left cursor-pointer group"
                              >
                                <span className="inline-flex items-baseline gap-4">
                                  <span className={`font-mono text-[10px] ${isActive ? 'text-[#B51F32]' : 'text-[#666A73]'}`}>
                                    {item.index}
                                  </span>
                                  <span
                                    className={`font-editorial text-2xl transition-colors ${
                                      isActive ? 'text-[#F2F1ED]' : 'text-[#D8D8D5] group-hover:text-[#F2F1ED]'
                                    }`}
                                  >
                                    {item.label}
                                  </span>
                                </span>
                                <ChevronRight
                                  className={`w-4 h-4 ed-arrow ${isActive ? 'text-[#B51F32]' : 'text-[#666A73]'}`}
                                  aria-hidden="true"
                                />
                              </motion.button>
                            );
                          })}
                        </nav>

                        <div className="mt-5 grid grid-cols-2 gap-2">
                          {user && (
                            <motion.button
                              type="button"
                              initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: shouldReduce ? 0 : 0.16, duration: 0.2 }}
                              onClick={() => handleNav('dashboard')}
                              className="flex items-center gap-2 rounded-[9px] px-3 py-2.5 border border-[#24262B] bg-[#141518]/70 font-mono text-[10px] uppercase tracking-[0.14em] text-[#D8D8D5]"
                            >
                              <LayoutDashboard className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                              Dashboard
                            </motion.button>
                          )}
                          {secondaryMobileItems.map(({ id, label, Icon }, idx) => (
                            <motion.button
                              key={id}
                              type="button"
                              initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{
                                delay: shouldReduce ? 0 : 0.18 + idx * 0.04,
                                duration: 0.2,
                              }}
                              onClick={() => handleNav(id)}
                              className={`flex items-center gap-2 rounded-[9px] px-3 py-2.5 border font-mono text-[10px] uppercase tracking-[0.14em] ${
                                activeTab === id
                                  ? 'border-[#B51F32] bg-[#B51F32]/10 text-[#F2F1ED]'
                                  : 'border-[#24262B] bg-[#141518]/50 text-[#92949A]'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                              {label}
                            </motion.button>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </motion.header>
      </div>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-[#08090B]/82 backdrop-blur-[2px] md:hidden"
          />
        )}
      </AnimatePresence>
    </>
  );
}
