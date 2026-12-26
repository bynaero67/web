import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import zxcvbn from 'zxcvbn';
import {
  apiFetch,
  clearSavedSessionAuth,
  getLastAuthMethod,
  getSavedLoginIdentifier,
  saveLastAuthMethod,
  saveLoginIdentifier,
  setMemorySessionToken,
  type SavedAuthMethodPreference,
} from '../../lib/api';
import naeroTechAuth from '../../assets/images/naero_tech_auth_1798198849943.jpg';
import { BRAND } from '../../lib/brand';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { AuthViewMode, NaeroUser } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';
import {
  DepthParallaxItem,
  FloatingCross,
  FloatingStage,
  InteractiveOrbit,
} from '../motion/FloatingEditorial';
import { DiscordLogo } from '../pages/DiscordView';
import { Button } from '../ui/Button';
import { Checkbox, Input } from '../ui/Controls';
import { Tabs } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import { OtpVerificationView } from './OtpVerificationView';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';
import {
  TurnstileWidget,
  useTurnstileConfig,
  type TurnstileWidgetHandle,
} from './TurnstileWidget';
import { UsernameField, type UsernameStatus } from './UsernameField';

interface AuthViewProps {
  initialMode?: 'login' | 'register';
  initialResetToken?: string | null;
  onAuthSuccess: (user: NaeroUser) => void;
  onCancel: () => void;
}

type RegisterFieldErrors = {
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

type LoginFieldErrors = {
  identifier?: string;
  password?: string;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function checkClientPasswordPolicy(password: string, userInputs: string[]): string | null {
  if (password.length < 8 || password.length > 128) {
    return 'Password must be 8 to 128 characters long.';
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[\d\W_]/.test(password);
  const res = zxcvbn(password, userInputs);
  if (res.score >= 2) return null;
  if (hasLetter && hasNumberOrSymbol && res.score >= 1 && password.length >= 8) return null;
  if (password.length >= 12 && hasLetter && res.score >= 1) return null;
  return (
    res.feedback.warning ||
    (!hasLetter || !hasNumberOrSymbol
      ? 'Mix letters with a number or symbol so your password passes security checks.'
      : 'Password is too easy to guess. Add a couple more characters or a symbol.')
  );
}

export function AuthView({
  initialMode = 'login',
  initialResetToken = null,
  onAuthSuccess,
  onCancel,
}: AuthViewProps) {
  const [mode, setMode] = useState<AuthViewMode>(
    initialResetToken ? 'reset-password' : initialMode
  );

  // Public auth settings
  const [appConfig, setAppConfig] = useState<{
    allowRegistrations: boolean;
    requireEmailVerification: boolean;
  }>({
    allowRegistrations: true,
    requireEmailVerification: true,
  });

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState(() => getSavedLoginIdentifier());
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginErrors, setLoginErrors] = useState<LoginFieldErrors>({});

  // Register state
  const [regUsername, setRegUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [regErrors, setRegErrors] = useState<RegisterFieldErrors>({});
  const [emailExistsConflict, setEmailExistsConflict] = useState(false);

  // OTP state
  const [otpTarget, setOtpTarget] = useState<{
    email: string;
    maskedEmail: string;
    emailDelivered: boolean;
    emailDeliveryError?: string;
    previewOtp?: string;
  } | null>(null);

  // Forgot & reset password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotDone, setForgotDone] = useState<{
    message: string;
    emailDelivered: boolean;
  } | null>(null);
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [showResetConfirmPw, setShowResetConfirmPw] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);

  // First-run admin setup state
  const [adminSetupInfo, setAdminSetupInfo] = useState<{
    setupRequired: boolean;
    defaultAdminEmail?: string;
  }>({ setupRequired: false });
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupPw, setShowSetupPw] = useState(false);

  // Remembered last auth method (discord or email)
  const [lastAuthMethod, setLastAuthMethod] = useState<SavedAuthMethodPreference | null>(() =>
    getLastAuthMethod()
  );
  const [lastAvatarFailed, setLastAvatarFailed] = useState(false);

  useEffect(() => {
    setLastAvatarFailed(false);
  }, [lastAuthMethod?.avatarUrl]);

  useEffect(() => {
    setLastAuthMethod(getLastAuthMethod());
  }, []);

  const rememberDiscordAuth = useCallback((authUser: NaeroUser, fallbackDiscord?: NaeroUser['discord']) => {
    const profile = authUser.discord ?? fallbackDiscord ?? null;
    const displayName = profile?.displayName || authUser.username;
    const highestRole = profile?.highestRole
      ? { name: profile.highestRole.name, colorHex: profile.highestRole.colorHex }
      : null;
    const meta = {
      displayName,
      username: profile?.username ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
      highestRole,
    };
    saveLastAuthMethod('discord', meta);
    setLastAuthMethod({
      provider: 'discord',
      ...meta,
      updatedAt: new Date().toISOString(),
    });
    return displayName;
  }, []);

  // Discord OAuth state
  const [discordLoading, setDiscordLoading] = useState(false);
  const [discordNotInServer, setDiscordNotInServer] = useState(false);
  const discordPopupRef = useRef<Window | null>(null);
  const discordPollRef = useRef<number | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { config: turnstileConfig } = useTurnstileConfig();
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const resetTurnstile = useCallback(() => {
    setTurnstileToken('');
    turnstileRef.current?.reset();
  }, []);

  const ensureTurnstileReady = useCallback((): boolean => {
    if (!turnstileConfig.enabled) return true;
    if (!turnstileToken) {
      const msg = 'Please complete the security check before continuing.';
      setError(msg);
      toast({ type: 'warning', title: 'Security Check Required', description: msg });
      return false;
    }
    return true;
  }, [toast, turnstileConfig.enabled, turnstileToken]);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset-password');
    } else {
      setMode(initialMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode, initialResetToken]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiFetch<{ setupRequired: boolean; defaultAdminEmail?: string }>('/api/auth/admin-setup'),
      apiFetch<{ allowRegistrations?: boolean; requireEmailVerification?: boolean }>('/api/app/config'),
    ]).then(([setupRes, cfgRes]) => {
      if (!active) return;
      if (setupRes.ok) {
        setAdminSetupInfo(setupRes.data);
        if (setupRes.data.defaultAdminEmail) {
          setSetupEmail((prev) => prev || setupRes.data.defaultAdminEmail || '');
        }
      }
      if (cfgRes.ok) {
        setAppConfig({
          allowRegistrations: cfgRes.data.allowRegistrations !== false,
          requireEmailVerification: Boolean(cfgRes.data.requireEmailVerification),
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const stopDiscordPolling = useCallback(() => {
    if (discordPollRef.current !== null) {
      window.clearInterval(discordPollRef.current);
      discordPollRef.current = null;
    }
  }, []);

  const verifyDiscordTokens = useCallback(
    async (providerToken: string, supabaseAccessToken: string) => {
      setDiscordLoading(true);
      setDiscordNotInServer(false);
      setError(null);
      try {
        const res = await apiFetch<{
          user?: NaeroUser;
          sessionToken?: string;
          notInServer?: boolean;
          error?: string;
        }>('/api/auth/discord/verify', {
          method: 'POST',
          body: JSON.stringify({ providerToken, supabaseAccessToken }),
        });

        if (res.ok && res.data.user) {
          clearSavedSessionAuth();
          if (res.data.sessionToken) {
            setMemorySessionToken(res.data.sessionToken);
          }
          const displayName = rememberDiscordAuth(res.data.user);
          const roleSuffix = res.data.user.discord?.highestRole?.name
            ? ` · ${res.data.user.discord.highestRole.name}`
            : '';
          toast({
            type: 'success',
            title: 'Verified via Discord Bot',
            description: `Welcome, ${displayName}${roleSuffix}.`,
          });
          onAuthSuccess(res.data.user);
        } else {
          const msg = res.data.error || 'Could not verify your Discord membership.';
          setDiscordNotInServer(Boolean(res.data.notInServer));
          setError(msg);
          toast({
            type: 'error',
            title: res.data.notInServer ? 'Join Our Discord First' : 'Discord Login Failed',
            description: msg,
          });
        }
      } finally {
        setDiscordLoading(false);
      }
    },
    [onAuthSuccess, rememberDiscordAuth, toast]
  );

  // Read Discord OAuth redirect fallback params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const dError = params.get('discordError');
    const dProvider = params.get('discordProviderToken') || '';
    const dSupabase = params.get('discordSupabaseToken') || '';

    if (dProvider || dSupabase) {
      window.history.replaceState({}, '', window.location.pathname);
      void verifyDiscordTokens(dProvider, dSupabase);
    } else if (dError) {
      setError(dError);
      if (dError.toLowerCase().includes('not in the naero discord')) {
        setDiscordNotInServer(true);
      }
      toast({ type: 'error', title: 'Discord Sign-In Failed', description: dError });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [toast, verifyDiscordTokens]);

  // Listen for Discord OAuth popup results
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as
        | {
            type?: string;
            status?: string;
            providerToken?: string;
            supabaseAccessToken?: string;
            error?: string;
            user?: NaeroUser;
          }
        | undefined;
      if (!data || data.type !== 'naero-discord-auth') return;

      if (discordPopupRef.current && event.source !== discordPopupRef.current) return;
      stopDiscordPolling();
      discordPopupRef.current = null;

      if (data.status === 'supabase-tokens') {
        void verifyDiscordTokens(data.providerToken || '', data.supabaseAccessToken || '');
        return;
      }
      if (data.status === 'authenticated') {
        clearSavedSessionAuth();
        void apiFetch<{ user: NaeroUser | null }>('/api/auth/session').then((sess) => {
          setDiscordLoading(false);
          if (sess.ok && sess.data.user && sess.data.user.lastAuthProvider === 'discord') {
            const discordProfile = sess.data.user.discord ?? data.user?.discord ?? null;
            const resolvedUser: NaeroUser = {
              ...sess.data.user,
              ...(discordProfile ? { discord: discordProfile } : {}),
              lastAuthProvider: 'discord',
            };
            const displayName = rememberDiscordAuth(resolvedUser, discordProfile);
            toast({
              type: 'success',
              title: 'Signed In with Discord',
              description: `Welcome, ${displayName}.`,
            });
            onAuthSuccess(resolvedUser);
          } else {
            setError('Discord session could not be restored. Allow third-party cookies and retry.');
          }
        });
        return;
      }
      setDiscordLoading(false);
      const msg = data.error || 'Discord sign-in failed.';
      setDiscordNotInServer(data.status === 'not-in-server');
      setError(msg);
      toast({
        type: 'error',
        title: data.status === 'not-in-server' ? 'Join Our Discord First' : 'Discord Sign-In Failed',
        description: msg,
      });
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopDiscordPolling();
    };
  }, [onAuthSuccess, rememberDiscordAuth, stopDiscordPolling, toast, verifyDiscordTokens]);

  const handleDiscordLogin = async (targetMode: 'login' | 'register') => {
    setError(null);
    setDiscordNotInServer(false);
    setDiscordLoading(true);

    try {
      const res = await apiFetch<{ url?: string; error?: string }>(
        `/api/auth/discord/url?mode=${targetMode}`
      );
      if (!res.ok || !res.data.url) {
        setDiscordLoading(false);
        setError(res.data.error || 'Could not start Discord login.');
        return;
      }

      // Open the OAuth provider's authorization URL directly in a popup
      const popup = window.open(
        res.data.url,
        'naero_discord_oauth',
        'width=600,height=720,menubar=no,toolbar=no,status=no'
      );
      if (!popup) {
        setDiscordLoading(false);
        setError('Please allow popups for this site to sign in with Discord.');
        return;
      }

      discordPopupRef.current = popup;
      stopDiscordPolling();
      discordPollRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        stopDiscordPolling();
        discordPopupRef.current = null;
        clearSavedSessionAuth();
        void apiFetch<{ user: NaeroUser | null }>('/api/auth/session')
          .then((sess) => {
            setDiscordLoading(false);
            if (sess.ok && sess.data.user && sess.data.user.lastAuthProvider === 'discord') {
              rememberDiscordAuth(sess.data.user);
              onAuthSuccess(sess.data.user);
            }
          })
          .catch(() => {
            setDiscordLoading(false);
          });
      }, 500);
    } catch {
      setDiscordLoading(false);
      setError('Unable to reach the Discord authorization server.');
    }
  };

  const switchMode = (next: AuthViewMode) => {
    setError(null);
    setLoginErrors({});
    setRegErrors({});
    setEmailExistsConflict(false);
    setForgotDone(null);
    setResetComplete(false);
    setDiscordNotInServer(false);
    setTurnstileToken('');
    setMode(next);
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanIdentifier = loginIdentifier.trim();
    const nextFieldErrors: LoginFieldErrors = {};
    if (!cleanIdentifier) {
      nextFieldErrors.identifier = 'Enter your username or email address.';
    }
    if (!loginPassword) {
      nextFieldErrors.password = 'Enter your password.';
    }
    if (nextFieldErrors.identifier || nextFieldErrors.password) {
      setLoginErrors(nextFieldErrors);
      setError('Complete the highlighted fields to sign in.');
      return;
    }

    if (!ensureTurnstileReady()) return;

    setLoginErrors({});
    setSubmitting(true);
    setError(null);

    try {
      const res = await apiFetch<{
        sessionToken?: string;
        user?: NaeroUser;
        requiresVerification?: boolean;
        email?: string;
        maskedEmail?: string;
        emailDelivered?: boolean;
        emailDeliveryError?: string;
        previewOtp?: string;
        error?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: cleanIdentifier,
          password: loginPassword,
          rememberMe,
          turnstileToken,
        }),
      });

      if (res.ok && res.data.user) {
        clearSavedSessionAuth();
        if (res.data.sessionToken) {
          setMemorySessionToken(res.data.sessionToken);
        }
        saveLoginIdentifier(cleanIdentifier, rememberMe);
        saveLastAuthMethod('email', { displayName: res.data.user.username });
        setLastAuthMethod({
          provider: 'email',
          displayName: res.data.user.username,
          updatedAt: new Date().toISOString(),
        });
        toast({
          type: 'success',
          title: 'Signed In',
          description: `Welcome back, ${res.data.user.username}.`,
        });
        onAuthSuccess(res.data.user);
      } else if (res.status === 403 && res.data.requiresVerification && res.data.email) {
        setOtpTarget({
          email: res.data.email,
          maskedEmail: res.data.maskedEmail || res.data.email,
          emailDelivered: Boolean(res.data.emailDelivered),
          emailDeliveryError: res.data.emailDeliveryError,
          previewOtp: res.data.previewOtp,
        });
        setMode('verify-otp');
        toast({
          type: 'info',
          title: 'Verification Required',
          description: 'Enter the 6-digit code to finish signing in.',
        });
      } else {
        const msg = res.data.error || 'Invalid credentials.';
        setError(msg);
        resetTurnstile();
        toast({ type: 'error', title: 'Sign In Failed', description: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setEmailExistsConflict(false);

    const cleanUsername = regUsername.trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const nextErrors: RegisterFieldErrors = {};

    if (!cleanUsername) {
      nextErrors.username = 'Choose a username.';
    } else if (/\s/.test(cleanUsername)) {
      nextErrors.username = 'Username cannot contain spaces.';
    } else if (cleanUsername.length < 3 || cleanUsername.length > 20) {
      nextErrors.username = 'Username must be 3 to 20 characters.';
    } else if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
      nextErrors.username = 'Use letters, numbers, and underscores only.';
    } else if (usernameStatus === 'unavailable') {
      nextErrors.username = 'That username is already taken.';
    } else if (usernameStatus === 'invalid') {
      nextErrors.username = 'Please choose an allowed username.';
    }

    if (!cleanEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!EMAIL_REGEX.test(cleanEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }

    const pwIssue = checkClientPasswordPolicy(regPassword, [cleanUsername, cleanEmail]);
    if (!regPassword) {
      nextErrors.password = 'Create a password.';
    } else if (pwIssue) {
      nextErrors.password = pwIssue;
    }

    if (!regConfirm) {
      nextErrors.confirmPassword = 'Confirm your password.';
    } else if (regPassword !== regConfirm) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    if (
      nextErrors.username ||
      nextErrors.email ||
      nextErrors.password ||
      nextErrors.confirmPassword
    ) {
      setRegErrors(nextErrors);
      setError('Review the highlighted fields before creating your account.');
      return;
    }

    if (!ensureTurnstileReady()) return;

    setRegErrors({});
    setSubmitting(true);

    try {
      const res = await apiFetch<{
        requiresVerification?: boolean;
        user?: NaeroUser;
        sessionToken?: string;
        maskedEmail?: string;
        emailDelivered?: boolean;
        emailDeliveryError?: string;
        previewOtp?: string;
        field?: string;
        error?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: cleanUsername,
          email: cleanEmail,
          password: regPassword,
          confirmPassword: regConfirm,
          turnstileToken,
        }),
      });

      if (res.ok && res.data.requiresVerification) {
        setOtpTarget({
          email: cleanEmail,
          maskedEmail: res.data.maskedEmail || cleanEmail,
          emailDelivered: Boolean(res.data.emailDelivered),
          emailDeliveryError: res.data.emailDeliveryError,
          previewOtp: res.data.previewOtp,
        });
        setMode('verify-otp');
        toast({
          type: 'success',
          title: 'Account Created',
          description: 'Enter the 6-digit verification code to activate your session.',
        });
      } else if (res.ok && res.data.user) {
        if (res.data.sessionToken) {
          setMemorySessionToken(res.data.sessionToken);
        }
        saveLoginIdentifier(cleanEmail, true);
        saveLastAuthMethod('email', { displayName: res.data.user.username });
        setLastAuthMethod({
          provider: 'email',
          displayName: res.data.user.username,
          updatedAt: new Date().toISOString(),
        });
        toast({
          type: 'success',
          title: 'Account Created',
          description: `Welcome to Naero, ${res.data.user.username}.`,
        });
        onAuthSuccess(res.data.user);
      } else {
        const msg = res.data.error || 'Registration failed. Please check your details.';
        const field = res.data.field;
        if (field === 'username') setRegErrors({ username: msg });
        else if (field === 'email') {
          setRegErrors({ email: msg });
          if (res.status === 409) setEmailExistsConflict(true);
        } else if (field === 'password') setRegErrors({ password: msg });
        else if (field === 'confirmPassword') setRegErrors({ confirmPassword: msg });
        setError(msg);
        resetTurnstile();
        toast({ type: 'error', title: 'Sign Up Failed', description: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const clean = forgotEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(clean)) {
      setError('Enter a valid email address.');
      return;
    }

    if (!ensureTurnstileReady()) return;

    setSubmitting(true);
    setError(null);

    try {
      const res = await apiFetch<{
        message?: string;
        emailDelivered?: boolean;
        error?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: clean, turnstileToken }),
      });

      if (res.ok) {
        setForgotDone({
          message:
            res.data.message ||
            'If an account matches that email, a password reset link has been sent.',
          emailDelivered: Boolean(res.data.emailDelivered),
        });
        toast({
          type: 'info',
          title: 'Reset Request Processed',
          description: 'Check your inbox for a single-use reset link.',
        });
      } else {
        const msg = res.data.error || 'Unable to submit reset request.';
        setError(msg);
        resetTurnstile();
        toast({ type: 'error', title: 'Request Failed', description: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const pwIssue = checkClientPasswordPolicy(resetPassword, []);
    if (pwIssue) {
      setError(pwIssue);
      return;
    }
    if (resetPassword !== resetConfirm) {
      setError('Passwords do not match.');
      return;
    }

    if (!ensureTurnstileReady()) return;

    setSubmitting(true);
    try {
      const res = await apiFetch<{ reset?: boolean; error?: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: resetToken.trim(),
          password: resetPassword,
          confirmPassword: resetConfirm,
          turnstileToken,
        }),
      });

      if (res.ok && res.data.reset) {
        setResetComplete(true);
        toast({
          type: 'success',
          title: 'Password Updated',
          description: 'Sign in with your new password.',
        });
        if (window.location.search.includes('resetToken=')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
      } else {
        const msg = res.data.error || 'Unable to reset password.';
        setError(msg);
        resetTurnstile();
        toast({ type: 'error', title: 'Reset Failed', description: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    const cleanEmail = setupEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Enter a valid administrator email address.');
      return;
    }
    if (setupPassword.length < 10) {
      setError('Administrator password must be at least 10 characters long.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }

    if (!ensureTurnstileReady()) return;

    setSubmitting(true);
    try {
      const res = await apiFetch<{ sessionToken?: string; user?: NaeroUser; error?: string }>(
        '/api/auth/admin-setup',
        {
          method: 'POST',
          body: JSON.stringify({
            email: cleanEmail,
            password: setupPassword,
            turnstileToken,
          }),
        }
      );

      if (res.ok && res.data.user) {
        if (res.data.sessionToken) {
          setMemorySessionToken(res.data.sessionToken);
        }
        saveLoginIdentifier(cleanEmail, true);
        saveLastAuthMethod('email', { displayName: res.data.user.username });
        setLastAuthMethod({
          provider: 'email',
          displayName: res.data.user.username,
          updatedAt: new Date().toISOString(),
        });
        toast({
          type: 'success',
          title: 'Administrator Initialized',
          description: 'Opening Fortress Admin Console.',
        });
        onAuthSuccess(res.data.user);
      } else {
        const msg = res.data.error || 'Unable to initialize administrator account.';
        setError(msg);
        resetTurnstile();
        toast({ type: 'error', title: 'Setup Failed', description: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const confirmMatches = Boolean(regConfirm && regPassword && regConfirm === regPassword);
  const confirmMismatch = Boolean(regConfirm && regPassword && regConfirm !== regPassword);

  const leftEditorial =
    mode === 'register'
      ? {
          eyebrow: 'Account Registration',
          title: 'Create your Naero member access.',
          subtitle: appConfig.requireEmailVerification
            ? 'Claim your handle, set a strong password, and verify via 6-digit email code.'
            : 'Claim your handle and unlock keys, loader access, and saved preferences right away.',
        }
      : mode === 'verify-otp'
        ? {
            eyebrow: 'Email Verification',
            title: 'Confirm your email address.',
            subtitle:
              'Enter the six-digit security code to finish activating your Naero account and start a persistent session.',
          }
        : mode === 'forgot-password' || mode === 'reset-password'
          ? {
              eyebrow: 'Account Recovery',
              title: 'Recover access safely.',
              subtitle:
                'Single-use reset tokens invalidate older sessions automatically when your new password is saved.',
            }
          : mode === 'admin-setup'
              ? {
                  eyebrow: 'First-Run Initialization',
                  title: 'Configure your Super Admin.',
                  subtitle:
                    'One-time server setup locks public admin provisioning and signs you directly into Fortress.',
                }
              : {
                  eyebrow: 'Member Access',
                  title: 'Welcome back.',
                  subtitle:
                    'Sign in to your NAERO account and continue where you left off.',
                };

  if (mode === 'verify-otp' && otpTarget) {
    return (
      <OtpVerificationView
        email={otpTarget.email}
        maskedEmail={otpTarget.maskedEmail}
        emailDelivered={otpTarget.emailDelivered}
        emailDeliveryError={otpTarget.emailDeliveryError}
        previewOtp={otpTarget.previewOtp}
        onVerified={(verifiedUser) => {
          saveLastAuthMethod('email', { displayName: verifiedUser.username });
          setLastAuthMethod({
            provider: 'email',
            displayName: verifiedUser.username,
            updatedAt: new Date().toISOString(),
          });
          onAuthSuccess(verifiedUser);
        }}
        onChangeEmail={() => {
          setRegEmail(otpTarget.email);
          setOtpTarget(null);
          switchMode('register');
        }}
        onBack={() => switchMode('login')}
      />
    );
  }

  return (
    <FloatingStage>
      <section className="relative min-h-[calc(100vh-5rem)] flex items-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 overflow-x-clip">
        {/* Subtle ambient crimson atmospheric glow behind split card */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 opacity-45"
          style={{
            background:
              'radial-gradient(620px circle at 24% 38%, rgba(181, 31, 50, 0.14), transparent 62%), radial-gradient(520px circle at 78% 72%, rgba(242, 241, 237, 0.035), transparent 60%)',
          }}
        />

        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: NAERO_TOKENS.ease }}
          className="max-w-[1140px] mx-auto w-full grid grid-cols-1 lg:grid-cols-12 rounded-[16px] overflow-hidden border border-[#24262B] bg-[#0D0E10] shadow-[0_38px_100px_-34px_rgba(0,0,0,0.96)]"
        >
          {/* Left Cinematic Editorial Visual Panel */}
          <div className="relative lg:col-span-6 flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-[#24262B] bg-[#08090B] p-7 sm:p-10 min-h-[260px] lg:min-h-[680px] pb-noise">
            {/* Dark abstract 3D geometry visual with subtle scale settle */}
            <motion.img
              src={naeroTechAuth}
              alt=""
              aria-hidden="true"
              initial={shouldReduce ? false : { scale: 1.07, opacity: 0.45 }}
              animate={{ scale: 1, opacity: 0.68 }}
              transition={{ duration: 1.1, ease: NAERO_TOKENS.ease }}
              className="pointer-events-none absolute inset-0 w-full h-full object-cover contrast-[1.06]"
            />

            {/* Atmospheric dark + muted crimson lighting scrims */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090B] via-[#08090B]/48 to-[#08090B]/74"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_75%_22%,rgba(181,31,50,0.18),transparent_52%)]"
            />

            {/* Subtle cursor-reactive geometric shapes */}
            <div
              aria-hidden="true"
              className="hidden lg:block pointer-events-none absolute -right-24 top-1/2 -translate-y-1/2 opacity-40"
            >
              <InteractiveOrbit size={380} centerLabel="" depth={16} />
            </div>
            <DepthParallaxItem
              depth={14}
              className="hidden lg:block pointer-events-none absolute right-8 bottom-28 opacity-55"
            >
              <FloatingCross size={18} accent />
            </DepthParallaxItem>
            <DepthParallaxItem
              depth={8}
              className="hidden lg:block pointer-events-none absolute left-10 bottom-36 opacity-35"
            >
              <FloatingCross size={12} />
            </DepthParallaxItem>

            {/* Vertical Japanese technical caption */}
            <span
              aria-hidden="true"
              className="hidden lg:block pointer-events-none absolute right-6 top-20 jp-vertical text-[11px] text-[#F2F1ED]/28 select-none"
            >
              実行環境
            </span>

            {/* Top brand + return home row */}
            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#383B42]/80 bg-[#08090B]/70 backdrop-blur-sm">
                  <ShatterLogo size="xs" interactive />
                </span>
                <div className="flex flex-col">
                  <span className="font-display text-sm font-medium tracking-[0.24em] uppercase text-[#F2F1ED]">
                    {BRAND.name}
                  </span>
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.22em] text-[#92949A]">
                    RUNTIME / 認証
                  </span>
                </div>
              </div>
              <button
                type="button"
                data-cursor="link"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#383B42]/70 bg-[#08090B]/55 backdrop-blur-sm px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[#D8D8D5] hover:border-[#F2F1ED] hover:text-[#F2F1ED] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                <span>Home</span>
              </button>
            </div>

            {/* Center Editorial Headline & Brand Statement */}
            <div className="relative z-10 space-y-5 my-8 lg:my-0">
              <div className="inline-flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.24em] text-[#D8D8D5]">
                <span aria-hidden="true" className="w-1.5 h-1.5 bg-[#B51F32]" />
                <span>{leftEditorial.eyebrow}</span>
              </div>
              <h1 className="font-editorial italic font-normal text-4xl sm:text-5xl lg:text-[56px] text-[#F2F1ED] leading-[0.95] tracking-[-0.02em]">
                {leftEditorial.title}
              </h1>
              <p className="text-sm text-[#D8D8D5]/80 leading-relaxed max-w-md font-light">
                {leftEditorial.subtitle}
              </p>
              <div className="pt-2 flex items-center gap-3">
                <span className="h-px w-8 bg-[#B51F32]" aria-hidden="true" />
                <span className="font-mono text-[9.5px] uppercase tracking-[0.26em] text-[#92949A]">
                  Your space. Your identity.
                </span>
              </div>
            </div>

            {/* Bottom minimal editorial pillar strip */}
            <div className="relative z-10 hidden lg:block border-t border-[#24262B]/90 pt-6">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center gap-1.5 text-[#F2F1ED]">
                    <KeyRound className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.16em]">Keys</span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#92949A] leading-snug font-light">
                    24h–72h personal inventory
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-[#F2F1ED]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.16em]">Session</span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#92949A] leading-snug font-light">
                    Encrypted HttpOnly auth
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-[#F2F1ED]">
                    <Lock className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.16em]">Loader</span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#92949A] leading-snug font-light">
                    Protected instant delivery
                  </p>
                </div>
              </div>

              {(mode === 'login' || mode === 'register') && (
                <div className="mt-6 flex items-center justify-between pt-4 border-t border-[#24262B]/70 font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A]">
                  <span>{mode === 'login' ? 'New to Naero?' : 'Already a member?'}</span>
                  <button
                    type="button"
                    data-cursor="link"
                    onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                    className="pb-link-underline text-[#F2F1ED] hover:text-[#F2F1ED] cursor-pointer"
                  >
                    {mode === 'login' ? 'Create account' : 'Sign in'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Dark Graphite Authentication Card Surface */}
          <div className="relative lg:col-span-6 w-full bg-[#111216] flex flex-col justify-center overflow-hidden">
            {/* Subtle top crimson hairline accent */}
            <div
              className="h-px w-full bg-gradient-to-r from-transparent via-[#B51F32]/85 to-transparent"
              aria-hidden="true"
            />

            <div className="p-6 sm:p-10 lg:p-12 w-full max-w-[490px] mx-auto">
              {/* Compact Brand Identity Header */}
              <div className="mb-7 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[#24262B] bg-[#141518]">
                    <ShatterLogo size="xs" interactive={false} />
                  </span>
                  <span className="font-display text-sm font-medium uppercase tracking-[0.22em] text-[#F2F1ED]">
                    {BRAND.name}
                  </span>
                </div>
                <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#666A73]">
                  Auth / 認証
                </span>
              </div>

              {(mode === 'login' || mode === 'register') && (
                <div className="mb-6">
                  <Tabs
                    items={[
                      { id: 'login', label: 'Sign In' },
                      { id: 'register', label: 'Create Account' },
                    ]}
                    value={mode}
                    onChange={(next) => switchMode(next)}
                    layoutId="naero-auth-mode-tab"
                    className="w-full grid grid-cols-2"
                  />
                </div>
              )}

            <AnimatePresence mode="wait">
              {mode === 'login' && (
                <motion.form
                  key="login"
                  noValidate
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  onSubmit={(e) => void handleLoginSubmit(e)}
                  className="space-y-4"
                >
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold text-white tracking-tight">
                        Welcome back.
                      </h2>
                      <p className="mt-1 text-xs text-[#D8D8D5]">
                        Sign in to your NAERO account and continue where you left off.
                      </p>
                    </div>
                    {lastAuthMethod && (
                      <span
                        className={`inline-flex items-center gap-1.5 shrink-0 rounded-lg px-2 py-1 text-[10.5px] font-medium border max-w-[190px] ${
                          lastAuthMethod.provider === 'discord'
                            ? 'bg-[#5865F2]/12 border-[#5865F2]/35 text-[#F2F1ED]'
                            : 'bg-[#24262B]/30 border-[#24262B] text-[#F2F1ED]'
                        }`}
                        title={
                          lastAuthMethod.provider === 'discord' && lastAuthMethod.highestRole
                            ? `${lastAuthMethod.displayName || 'Discord'} · ${lastAuthMethod.highestRole.name}`
                            : undefined
                        }
                      >
                        {lastAuthMethod.provider === 'discord' ? (
                          lastAuthMethod.avatarUrl && !lastAvatarFailed ? (
                            <img
                              src={lastAuthMethod.avatarUrl}
                              alt={lastAuthMethod.displayName || 'Discord'}
                              onError={() => setLastAvatarFailed(true)}
                              className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#5865F2]/40"
                            />
                          ) : (
                            <DiscordLogo className="w-3 h-3 shrink-0 text-[#A8ABB2]" />
                          )
                        ) : (
                          <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          {lastAuthMethod.provider === 'discord'
                            ? lastAuthMethod.displayName || 'Discord'
                            : 'Last: Email'}
                        </span>
                        {lastAuthMethod.provider === 'discord' && lastAuthMethod.highestRole && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: lastAuthMethod.highestRole.colorHex }}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    )}
                  </div>

                  <Input
                    id="login-identifier"
                    label="Username or Email"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    value={loginIdentifier}
                    onChange={(e) => {
                      setLoginIdentifier(e.target.value);
                      if (loginErrors.identifier) {
                        setLoginErrors((prev) => ({ ...prev, identifier: undefined }));
                      }
                    }}
                    error={loginErrors.identifier}
                    placeholder="username or you@example.com"
                    leftIcon={<User className="w-4 h-4" />}
                    className="h-11 bg-[#08090B] border-[#24262B]"
                  />

                  <Input
                    id="login-password"
                    label="Password"
                    labelRight={
                      <button
                        type="button"
                        onClick={() => switchMode('forgot-password')}
                        className="text-xs text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    }
                    type={showLoginPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (loginErrors.password) {
                        setLoginErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    error={loginErrors.password}
                    placeholder="Enter your password"
                    leftIcon={<Lock className="w-4 h-4" />}
                    className="h-11 bg-[#08090B] border-[#24262B]"
                    rightSlot={
                      <button
                        type="button"
                        onClick={() => setShowLoginPw((v) => !v)}
                        aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                        className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                      >
                        {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    }
                  />

                  <Checkbox
                    id="remember-me-check"
                    checked={rememberMe}
                    onCheckedChange={setRememberMe}
                    label="Keep this session active for 30 days"
                  />

                  <TurnstileWidget
                    ref={turnstileRef}
                    action="login"
                    onToken={(tok) => {
                      setTurnstileToken(tok);
                      if (tok) setError((prev) => (prev?.toLowerCase().includes('security check') ? null : prev));
                    }}
                    onError={(msg) => setError(msg)}
                  />

                  {error && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-[#B51F32]/10 border border-[#B51F32]/40 px-3.5 py-2.5 text-xs text-[#B51F32]"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B51F32]" aria-hidden="true" />
                      <span>{error}</span>
                    </motion.div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    magnetic
                    loading={submitting}
                    loadingText="Signing in..."
                    className="w-full rounded-[8px]"
                  >
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </Button>

                  <div className="relative py-1 flex items-center gap-3">
                    <div className="h-px flex-1 bg-[#141518]" />
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#666A73]">
                      OR
                    </span>
                    <div className="h-px flex-1 bg-[#141518]" />
                  </div>

                  <div className="space-y-2.5">
                    {lastAuthMethod?.provider === 'discord' && !discordLoading ? (
                      <button
                        type="button"
                        disabled={submitting}
                        aria-label={`Continue with Discord as ${lastAuthMethod.displayName || 'Discord Account'}`}
                        onClick={() => void handleDiscordLogin('login')}
                        className="group w-full rounded-none bg-[#141518] hover:bg-[#1B1D21] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] text-[#F2F1ED] border border-[#383B42] hover:border-[#5865F2]/75 px-3.5 py-2.5 flex items-center gap-3 text-left transition-all duration-200 ease-out cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5865F2]/70"
                      >
                        {lastAuthMethod.avatarUrl && !lastAvatarFailed ? (
                          <img
                            src={lastAuthMethod.avatarUrl}
                            alt={lastAuthMethod.displayName || 'Discord'}
                            onError={() => setLastAvatarFailed(true)}
                            className="w-9 h-9 rounded-full object-cover border border-[#5865F2]/55 shrink-0 transition-transform duration-200 group-hover:scale-105"
                          />
                        ) : (
                          <span className="w-9 h-9 rounded-full bg-[#5865F2]/18 border border-[#5865F2]/45 flex items-center justify-center shrink-0 transition-all duration-200 group-hover:bg-[#5865F2]/26">
                            <DiscordLogo className="w-4 h-4 text-[#5865F2] transition-all duration-200 group-hover:scale-110 group-hover:drop-shadow-[0_0_8px_rgba(88,101,242,0.55)]" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold text-[#F2F1ED] truncate">
                              {lastAuthMethod.displayName || 'Discord Account'}
                            </span>
                            {lastAuthMethod.username &&
                              lastAuthMethod.username.toLowerCase() !==
                                (lastAuthMethod.displayName || '').toLowerCase() && (
                                <span className="text-[11px] text-[#666A73] truncate">
                                  @{lastAuthMethod.username}
                                </span>
                              )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#D8D8D5] min-w-0">
                            <DiscordLogo className="w-3 h-3 text-[#5865F2] shrink-0" />
                            <span>Discord</span>
                            {lastAuthMethod.highestRole && (
                              <>
                                <span className="text-[#383B42]" aria-hidden="true">·</span>
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: lastAuthMethod.highestRole.colorHex }}
                                  aria-hidden="true"
                                />
                                <span className="text-[#F2F1ED] font-medium truncate">
                                  {lastAuthMethod.highestRole.name}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#92949A] group-hover:text-[#F2F1ED] transition-colors">
                          <span>Continue</span>
                          <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#5865F2]" />
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={discordLoading || submitting}
                        aria-busy={discordLoading}
                        aria-label={discordLoading ? 'Connecting to Discord' : 'Continue with Discord'}
                        onClick={() => void handleDiscordLogin('login')}
                        className="group relative w-full h-11 rounded-none bg-[#141518] hover:bg-[#1B1D21] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] text-[#F2F1ED] border border-[#383B42] hover:border-[#5865F2]/75 px-4 flex items-center justify-center gap-3 text-[13.5px] font-medium tracking-[0.01em] transition-all duration-200 ease-out cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed disabled:hover:translate-y-0 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] hover:shadow-[0_12px_30px_-14px_rgba(88,101,242,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5865F2]/70"
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#5865F2]/0 to-transparent transition-all duration-300 group-hover:via-[#5865F2]/75"
                        />
                        {discordLoading ? (
                          <Loader2
                            className="w-4 h-4 shrink-0 text-[#5865F2] animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <DiscordLogo className="w-[18px] h-[18px] shrink-0 text-[#5865F2] transition-all duration-200 ease-out group-hover:scale-110 group-hover:-rotate-3 group-hover:drop-shadow-[0_0_8px_rgba(88,101,242,0.58)]" />
                        )}
                        <span className="truncate">
                          {discordLoading ? 'Connecting to Discord...' : 'Continue with Discord'}
                        </span>
                      </button>
                    )}
                  </div>

                  {discordNotInServer && (
                    <div className="rounded-xl bg-[#5865F2]/10 border border-[#5865F2]/40 p-3 flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-[#F2F1ED]">Join our Discord server first to verify your role and keys.</span>
                      <a
                        href={BRAND.discordUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 shrink-0 font-semibold text-white bg-[#5865F2] hover:bg-[#4752C4] rounded-lg px-2.5 py-1.5 transition-colors"
                      >
                        <span>Join Server</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  )}

                  <p className="text-center text-xs text-[#D8D8D5] pt-1">
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-medium text-white hover:underline underline-offset-4 cursor-pointer"
                    >
                      Create one
                    </button>
                  </p>

                  {adminSetupInfo.setupRequired && (
                    <div className="rounded-xl border border-[#24262B] bg-[#08090B] p-3.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-white">First-time server setup required</p>
                        <p className="text-[11px] text-[#D8D8D5] mt-0.5">
                          Initialize your Super Admin account to manage Fortress.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (!setupEmail && loginIdentifier.includes('@')) {
                            setSetupEmail(loginIdentifier.trim());
                          } else if (!setupEmail && adminSetupInfo.defaultAdminEmail) {
                            setSetupEmail(adminSetupInfo.defaultAdminEmail);
                          }
                          switchMode('admin-setup');
                        }}
                      >
                        Initialize Admin
                      </Button>
                    </div>
                  )}
                </motion.form>
              )}

              {mode === 'register' && (
                <motion.form
                  key="register"
                  noValidate
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  onSubmit={(e) => void handleRegisterSubmit(e)}
                  className="space-y-4"
                >
                  <div className="mb-2">
                    <h2 className="text-xl font-semibold text-white tracking-tight">
                      Create account
                    </h2>
                    <p className="mt-1 text-xs text-[#D8D8D5]">
                      {appConfig.requireEmailVerification
                        ? 'Choose your username and verify with a 6-digit email code.'
                        : 'Set up your Naero credentials to access keys and loader delivery.'}
                    </p>
                  </div>

                  {!appConfig.allowRegistrations ? (
                    <div className="rounded-xl bg-[#08090B] border border-[#92949A]/35 p-4 text-xs text-[#92949A] space-y-2">
                      <p className="font-medium text-white">Registrations Paused</p>
                      <p className="text-[#D8D8D5]">
                        New account registrations are currently paused by an administrator. Sign in
                        with an existing account or check back shortly.
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => switchMode('login')}
                      >
                        Go to Sign In
                      </Button>
                    </div>
                  ) : (
                    <>
                      <UsernameField
                        value={regUsername}
                        onChange={(val) => {
                          setRegUsername(val);
                          if (regErrors.username) {
                            setRegErrors((prev) => ({ ...prev, username: undefined }));
                          }
                        }}
                        onStatusChange={setUsernameStatus}
                        externalError={regErrors.username}
                      />

                      <Input
                        id="register-email"
                        label="Email Address"
                        type="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        value={regEmail}
                        onChange={(e) => {
                          setRegEmail(e.target.value);
                          setEmailExistsConflict(false);
                          if (regErrors.email) {
                            setRegErrors((prev) => ({ ...prev, email: undefined }));
                          }
                        }}
                        error={regErrors.email}
                        placeholder="you@example.com"
                        leftIcon={<Mail className="w-4 h-4" />}
                        className="h-11 bg-[#08090B] border-[#24262B]"
                      />

                      <div>
                        <Input
                          id="register-password"
                          label="Password"
                          labelRight={
                            <span className="text-[11px] text-[#666A73]">
                              8+ chars · letters &amp; number/symbol
                            </span>
                          }
                          type={showRegPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => {
                            setRegPassword(e.target.value);
                            if (regErrors.password) {
                              setRegErrors((prev) => ({ ...prev, password: undefined }));
                            }
                          }}
                          error={regErrors.password}
                          placeholder="Create a password (8+ characters)"
                          leftIcon={<Lock className="w-4 h-4" />}
                          className="h-11 bg-[#08090B] border-[#24262B]"
                          rightSlot={
                            <button
                              type="button"
                              onClick={() => setShowRegPw((v) => !v)}
                              aria-label={showRegPw ? 'Hide password' : 'Show password'}
                              className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                            >
                              {showRegPw ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          }
                        />

                        <PasswordStrengthMeter
                          password={regPassword}
                          userInputs={[regUsername, regEmail]}
                        />
                      </div>

                      <div>
                        <Input
                          id="register-confirm"
                          label="Confirm Password"
                          type={showRegConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regConfirm}
                          onChange={(e) => {
                            setRegConfirm(e.target.value);
                            if (regErrors.confirmPassword) {
                              setRegErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                            }
                          }}
                          error={
                            regErrors.confirmPassword ||
                            (confirmMismatch ? 'Passwords do not match.' : null)
                          }
                          placeholder="Re-enter your password"
                          leftIcon={<Lock className="w-4 h-4" />}
                          className="h-11 bg-[#08090B] border-[#24262B]"
                          rightSlot={
                            <button
                              type="button"
                              onClick={() => setShowRegConfirm((v) => !v)}
                              aria-label={
                                showRegConfirm ? 'Hide confirm password' : 'Show confirm password'
                              }
                              className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                            >
                              {showRegConfirm ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          }
                        />
                        {confirmMatches && !regErrors.confirmPassword && (
                          <p className="mt-1.5 text-xs font-medium text-[#F2F1ED] flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Passwords match</span>
                          </p>
                        )}
                      </div>

                      <TurnstileWidget
                        ref={turnstileRef}
                        action="register"
                        onToken={(tok) => {
                          setTurnstileToken(tok);
                          if (tok) setError((prev) => (prev?.toLowerCase().includes('security check') ? null : prev));
                        }}
                        onError={(msg) => setError(msg)}
                      />

                      {error && (
                        <motion.div
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          role="alert"
                          className="rounded-xl bg-[#B51F32]/10 border border-[#B51F32]/40 px-3.5 py-2.5 text-xs text-[#B51F32] space-y-1.5"
                        >
                          <div className="flex items-start gap-2">
                            <AlertCircle
                              className="w-4 h-4 shrink-0 mt-0.5 text-[#B51F32]"
                              aria-hidden="true"
                            />
                            <span>{error}</span>
                          </div>
                          {emailExistsConflict && (
                            <button
                              type="button"
                              onClick={() => {
                                setLoginIdentifier(regEmail.trim().toLowerCase());
                                switchMode('login');
                              }}
                              className="inline-flex items-center gap-1 font-medium text-white hover:underline underline-offset-4 cursor-pointer pl-6"
                            >
                              <span>Sign in with {regEmail.trim().toLowerCase()}</span>
                              <ArrowRight className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </motion.div>
                      )}

                      <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        magnetic
                        loading={submitting}
                        loadingText="Creating account..."
                        className="w-full rounded-[8px]"
                      >
                        <span>Create Account</span>
                        <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </Button>

                      <div className="relative py-1 flex items-center gap-3">
                        <div className="h-px flex-1 bg-[#141518]" />
                        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#666A73]">
                          OR
                        </span>
                        <div className="h-px flex-1 bg-[#141518]" />
                      </div>

                      <div className="space-y-2.5">
                        {lastAuthMethod?.provider === 'discord' && !discordLoading ? (
                          <button
                            type="button"
                            disabled={submitting}
                            aria-label={`Continue with Discord as ${lastAuthMethod.displayName || 'Discord Account'}`}
                            onClick={() => void handleDiscordLogin('register')}
                            className="group w-full rounded-none bg-[#141518] hover:bg-[#1B1D21] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] text-[#F2F1ED] border border-[#383B42] hover:border-[#5865F2]/75 px-3.5 py-2.5 flex items-center gap-3 text-left transition-all duration-200 ease-out cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5865F2]/70"
                          >
                            {lastAuthMethod.avatarUrl && !lastAvatarFailed ? (
                              <img
                                src={lastAuthMethod.avatarUrl}
                                alt={lastAuthMethod.displayName || 'Discord'}
                                onError={() => setLastAvatarFailed(true)}
                                className="w-9 h-9 rounded-full object-cover border border-[#5865F2]/55 shrink-0 transition-transform duration-200 group-hover:scale-105"
                              />
                            ) : (
                              <span className="w-9 h-9 rounded-full bg-[#5865F2]/18 border border-[#5865F2]/45 flex items-center justify-center shrink-0 transition-all duration-200 group-hover:bg-[#5865F2]/26">
                                <DiscordLogo className="w-4 h-4 text-[#5865F2] transition-all duration-200 group-hover:scale-110 group-hover:drop-shadow-[0_0_8px_rgba(88,101,242,0.55)]" />
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-semibold text-[#F2F1ED] truncate">
                                  {lastAuthMethod.displayName || 'Discord Account'}
                                </span>
                                {lastAuthMethod.username &&
                                  lastAuthMethod.username.toLowerCase() !==
                                    (lastAuthMethod.displayName || '').toLowerCase() && (
                                    <span className="text-[11px] text-[#666A73] truncate">
                                      @{lastAuthMethod.username}
                                    </span>
                                  )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#D8D8D5] min-w-0">
                                <DiscordLogo className="w-3 h-3 text-[#5865F2] shrink-0" />
                                <span>Discord</span>
                                {lastAuthMethod.highestRole && (
                                  <>
                                    <span className="text-[#383B42]" aria-hidden="true">·</span>
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: lastAuthMethod.highestRole.colorHex }}
                                      aria-hidden="true"
                                    />
                                    <span className="text-[#F2F1ED] font-medium truncate">
                                      {lastAuthMethod.highestRole.name}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <span className="shrink-0 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#92949A] group-hover:text-[#F2F1ED] transition-colors">
                              <span>Continue</span>
                              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#5865F2]" />
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={discordLoading || submitting}
                            aria-busy={discordLoading}
                            aria-label={discordLoading ? 'Connecting to Discord' : 'Continue with Discord'}
                            onClick={() => void handleDiscordLogin('register')}
                            className="group relative w-full h-11 rounded-none bg-[#141518] hover:bg-[#1B1D21] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] text-[#F2F1ED] border border-[#383B42] hover:border-[#5865F2]/75 px-4 flex items-center justify-center gap-3 text-[13.5px] font-medium tracking-[0.01em] transition-all duration-200 ease-out cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed disabled:hover:translate-y-0 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] hover:shadow-[0_12px_30px_-14px_rgba(88,101,242,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5865F2]/70"
                          >
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#5865F2]/0 to-transparent transition-all duration-300 group-hover:via-[#5865F2]/75"
                            />
                            {discordLoading ? (
                              <Loader2
                                className="w-4 h-4 shrink-0 text-[#5865F2] animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <DiscordLogo className="w-[18px] h-[18px] shrink-0 text-[#5865F2] transition-all duration-200 ease-out group-hover:scale-110 group-hover:-rotate-3 group-hover:drop-shadow-[0_0_8px_rgba(88,101,242,0.58)]" />
                            )}
                            <span className="truncate">
                              {discordLoading ? 'Connecting to Discord...' : 'Continue with Discord'}
                            </span>
                          </button>
                        )}
                      </div>

                      {discordNotInServer && (
                        <div className="rounded-xl bg-[#5865F2]/10 border border-[#5865F2]/40 p-3 flex items-center justify-between gap-3 text-[11px]">
                          <span className="text-[#F2F1ED]">Join our Discord server first to verify your role and keys.</span>
                          <a
                            href={BRAND.discordUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 shrink-0 font-semibold text-white bg-[#5865F2] hover:bg-[#4752C4] rounded-lg px-2.5 py-1.5 transition-colors"
                          >
                            <span>Join Server</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        </div>
                      )}

                      <p className="text-center text-xs text-[#D8D8D5] pt-1">
                        Already have an account?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="font-medium text-white hover:underline underline-offset-4 cursor-pointer"
                        >
                          Sign in
                        </button>
                      </p>
                    </>
                  )}
                </motion.form>
              )}

              {mode === 'forgot-password' && (
                <motion.div
                  key="forgot"
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  className="space-y-5"
                >
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Back to sign in</span>
                  </button>

                  <div>
                    <h2 className="text-xl font-semibold text-white tracking-tight">
                      Reset password
                    </h2>
                    <p className="mt-1 text-xs text-[#D8D8D5]">
                      Enter your account email and we will prepare a single-use reset link.
                    </p>
                  </div>

                  {forgotDone ? (
                    <div className="space-y-4">
                      <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 text-xs text-[#F2F1ED] space-y-2">
                        <div className="flex items-center gap-2 text-white font-medium">
                          <CheckCircle2 className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
                          <span>Request processed</span>
                        </div>
                        <p className="text-[#D8D8D5] leading-relaxed">{forgotDone.message}</p>
                      </div>

                      {!forgotDone.emailDelivered && (
                        <div className="rounded-xl bg-[#08090B] border border-[#92949A]/35 p-4 space-y-1.5 text-xs">
                          <p className="text-[#92949A] font-medium">Email delivery unavailable</p>
                          <p className="text-[#D8D8D5] leading-relaxed">
                            Outbound email is not configured on this server yet (<span className="font-mono text-[#F2F1ED]">RESEND_API_KEY</span>). For your security, password reset links are only delivered by email.
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <form noValidate onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
                      <Input
                        id="forgot-email"
                        label="Email Address"
                        type="email"
                        autoCapitalize="none"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="you@example.com"
                        leftIcon={<Mail className="w-4 h-4" />}
                        className="h-11 bg-[#08090B] border-[#24262B]"
                      />

                      <TurnstileWidget
                        ref={turnstileRef}
                        action="forgot_password"
                        onToken={(tok) => {
                          setTurnstileToken(tok);
                          if (tok) setError((prev) => (prev?.toLowerCase().includes('security check') ? null : prev));
                        }}
                        onError={(msg) => setError(msg)}
                      />

                      {error && (
                        <p
                          role="alert"
                          className="text-xs text-[#B51F32] bg-[#B51F32]/10 border border-[#B51F32]/40 rounded-xl px-3.5 py-2.5"
                        >
                          {error}
                        </p>
                      )}

                      <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        magnetic
                        loading={submitting}
                        loadingText="Preparing link..."
                        className="w-full rounded-[8px]"
                      >
                        <span>Send Reset Link</span>
                      </Button>
                    </form>
                  )}
                </motion.div>
              )}

              {mode === 'reset-password' && (
                <motion.div
                  key="reset"
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  className="space-y-5"
                >
                  {resetComplete ? (
                    <div className="space-y-4 text-center py-4">
                      <CheckCircle2 className="w-10 h-10 text-[#F2F1ED] mx-auto" aria-hidden="true" />
                      <div>
                        <h2 className="text-xl font-semibold text-white">Password updated</h2>
                        <p className="mt-1.5 text-xs text-[#D8D8D5]">
                          Your password has been changed and previous sessions were cleared.
                        </p>
                      </div>
                      <Button
                        variant="premium"
                        size="lg"
                        className="w-full"
                        onClick={() => switchMode('login')}
                      >
                        <span>Return to Sign In</span>
                      </Button>
                    </div>
                  ) : (
                    <form noValidate onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
                      <div>
                        <h2 className="text-xl font-semibold text-white tracking-tight">
                          Set a new password
                        </h2>
                        <p className="mt-1 text-xs text-[#D8D8D5]">
                          Choose a strong password of at least 8 characters.
                        </p>
                      </div>

                      <div>
                        <Input
                          id="reset-password"
                          label="New Password"
                          type={showResetPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="Enter new password"
                          leftIcon={<Lock className="w-4 h-4" />}
                          className="h-11 bg-[#08090B] border-[#24262B]"
                          rightSlot={
                            <button
                              type="button"
                              onClick={() => setShowResetPw((v) => !v)}
                              aria-label={showResetPw ? 'Hide password' : 'Show password'}
                              className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                            >
                              {showResetPw ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          }
                        />
                        <PasswordStrengthMeter password={resetPassword} />
                      </div>

                      <div>
                        <Input
                          id="reset-confirm"
                          label="Confirm New Password"
                          type={showResetConfirmPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetConfirm}
                          onChange={(e) => setResetConfirm(e.target.value)}
                          placeholder="Repeat new password"
                          leftIcon={<Lock className="w-4 h-4" />}
                          className={`h-11 bg-[#08090B] ${
                            resetConfirm
                              ? resetConfirm === resetPassword
                                ? 'border-[#B51F32]/50'
                                : 'border-[#B51F32]/55'
                              : 'border-[#24262B]'
                          }`}
                          rightSlot={
                            <button
                              type="button"
                              onClick={() => setShowResetConfirmPw((v) => !v)}
                              aria-label={showResetConfirmPw ? 'Hide password' : 'Show password'}
                              className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                            >
                              {showResetConfirmPw ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          }
                        />
                        {resetConfirm && (
                          <p
                            className={`mt-1.5 text-[11.5px] font-medium ${
                              resetConfirm === resetPassword ? 'text-[#F2F1ED]' : 'text-[#B51F32]'
                            }`}
                          >
                            {resetConfirm === resetPassword
                              ? 'Passwords match.'
                              : 'Passwords do not match.'}
                          </p>
                        )}
                      </div>

                      <TurnstileWidget
                        ref={turnstileRef}
                        action="reset_password"
                        onToken={(tok) => {
                          setTurnstileToken(tok);
                          if (tok) setError((prev) => (prev?.toLowerCase().includes('security check') ? null : prev));
                        }}
                        onError={(msg) => setError(msg)}
                      />

                      {error && (
                        <p
                          role="alert"
                          className="text-xs text-[#B51F32] bg-[#B51F32]/10 border border-[#B51F32]/40 rounded-xl px-3.5 py-2.5"
                        >
                          {error}
                        </p>
                      )}

                      <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        magnetic
                        loading={submitting}
                        loadingText="Updating..."
                        className="w-full rounded-[8px]"
                      >
                        <span>Update Password</span>
                      </Button>
                    </form>
                  )}
                </motion.div>
              )}

              {mode === 'admin-setup' && (
                <motion.form
                  key="admin-setup"
                  noValidate
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
                  onSubmit={(e) => void handleAdminSetupSubmit(e)}
                  className="space-y-4"
                >
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Back to sign in</span>
                  </button>

                  <div className="flex items-center gap-2.5 pt-1">
                    <div className="w-9 h-9 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4 text-white" aria-hidden="true" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white tracking-tight">
                        First-Run Admin Setup
                      </h2>
                      <p className="text-xs text-[#D8D8D5]">
                        Initialize Super Admin credentials once to unlock Fortress.
                      </p>
                    </div>
                  </div>

                  <Input
                    id="admin-setup-email"
                    label="Administrator Email"
                    type="email"
                    autoComplete="email"
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    placeholder="naeroscripts@gmail.com"
                    leftIcon={<Mail className="w-4 h-4" />}
                    className="h-11 bg-[#08090B] border-[#24262B]"
                  />

                  <div>
                    <Input
                      id="admin-setup-password"
                      label="Administrator Password"
                      type={showSetupPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="Choose a strong password (10+ chars)"
                      leftIcon={<Lock className="w-4 h-4" />}
                      className="h-11 bg-[#08090B] border-[#24262B]"
                      rightSlot={
                        <button
                          type="button"
                          onClick={() => setShowSetupPw((v) => !v)}
                          aria-label={showSetupPw ? 'Hide password' : 'Show password'}
                          className="text-[#666A73] hover:text-white transition-colors cursor-pointer"
                        >
                          {showSetupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      }
                    />
                    <PasswordStrengthMeter password={setupPassword} userInputs={[setupEmail]} />
                  </div>

                  <Input
                    id="admin-setup-confirm"
                    label="Confirm Password"
                    type="password"
                    autoComplete="new-password"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="Repeat administrator password"
                    leftIcon={<Lock className="w-4 h-4" />}
                    className="h-11 bg-[#08090B] border-[#24262B]"
                  />

                  <TurnstileWidget
                    ref={turnstileRef}
                    action="admin_setup"
                    onToken={(tok) => {
                      setTurnstileToken(tok);
                      if (tok) setError((prev) => (prev?.toLowerCase().includes('security check') ? null : prev));
                    }}
                    onError={(msg) => setError(msg)}
                  />

                  {error && (
                    <p
                      role="alert"
                      className="text-xs text-[#B51F32] bg-[#B51F32]/10 border border-[#B51F32]/40 rounded-xl px-3.5 py-2.5"
                    >
                      {error}
                    </p>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    magnetic
                    loading={submitting}
                    loadingText="Initializing Fortress..."
                    className="w-full rounded-[8px]"
                  >
                    <span>Initialize &amp; Open Admin Panel</span>
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </motion.form>
              )}
            </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </section>
    </FloatingStage>
  );
}
