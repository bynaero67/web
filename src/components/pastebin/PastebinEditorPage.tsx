import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Eye, Save, Sparkles } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  PASTE_EXPIRATIONS,
  PASTE_LANGUAGES,
  PASTE_MAX_BYTES,
  PASTE_MAX_TITLE_LENGTH,
  PASTE_VISIBILITIES,
  detectPasteLanguage,
  formatPasteBytes,
  type PasteDto,
  type PasteExpiration,
  type PasteLanguageId,
  type PasteVisibility,
} from '../../lib/pastebin';
import type { NaeroUser } from '../../types/naero';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { PasteCodeEditor } from './CodeEditor';
import { PreviewPasteModal } from './PastebinModals';

interface PastebinEditorPageProps {
  mode: 'new' | 'edit';
  editId?: string;
  user: NaeroUser | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onBack: () => void;
  onSaved: (paste: PasteDto) => void;
}

export function PastebinEditorPage({
  mode,
  editId,
  user,
  onOpenAuth,
  onBack,
  onSaved,
}: PastebinEditorPageProps) {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [language, setLanguage] = useState<PasteLanguageId>('luau');
  const [manualLanguage, setManualLanguage] = useState(false);
  const [visibility, setVisibility] = useState<PasteVisibility>('public');
  const [expiration, setExpiration] = useState<PasteExpiration>('never');
  const [loading, setLoading] = useState(mode === 'edit');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [existingSlug, setExistingSlug] = useState<string | null>(null);

  const detectedLanguage = useMemo(() => {
    if (!content.trim()) return null;
    return detectPasteLanguage(content);
  }, [content]);

  const byteSize = useMemo(() => new Blob([content]).size, [content]);
  const overLimit = byteSize > PASTE_MAX_BYTES;

  useEffect(() => {
    if (mode !== 'edit' || !editId || !user) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);
    const load = async () => {
      const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
        `/api/pastes/${encodeURIComponent(editId)}?trackView=false`
      );
      if (!active) return;
      if (res.ok && res.data.paste) {
        const p = res.data.paste;
        if (p.userId !== user.id) {
          setLoadError('You do not have permission to edit this paste.');
        } else {
          setTitle(p.title);
          setContent(p.content);
          setLanguage(p.language);
          setManualLanguage(true);
          setVisibility(p.visibility);
          setExistingSlug(p.rawSlug);
        }
      } else {
        setLoadError(res.data?.error || 'Paste not found or expired.');
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [mode, editId, user?.id]);

  // Gently auto-switch language for brand-new pastes until user picks manually
  useEffect(() => {
    if (mode !== 'new' || manualLanguage || !detectedLanguage || detectedLanguage === 'plaintext') {
      return;
    }
    if (content.trim().length >= 24 && detectedLanguage !== language) {
      setLanguage(detectedLanguage);
    }
  }, [mode, manualLanguage, detectedLanguage, content, language]);

  if (!user) {
    return (
      <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-10 text-center space-y-4">
        <h2 className="font-display text-2xl font-medium text-[#F2F1ED]">
          Sign in to {mode === 'edit' ? 'edit this paste' : 'create a paste'}
        </h2>
        <p className="text-sm text-[#92949A] max-w-md mx-auto">
          Your pastes are tied to your Naero account so you can edit, manage visibility, and delete
          them anytime.
        </p>
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="md" onClick={onBack}>
            Back
          </Button>
          <Button variant="primary" size="md" onClick={() => onOpenAuth('login')}>
            Sign In
          </Button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-48 bg-[#1B1D21]" />
        <div className="h-24 w-full bg-[#141518] rounded-xl" />
        <div className="h-[480px] w-full bg-[#0D0E10] rounded-xl" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-xl bg-[#0D0E10] border border-[#801C2B]/60 p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-medium text-[#F2F1ED]">Unable to Open Editor</h2>
        <p className="text-sm text-[#92949A]">{loadError}</p>
        <Button variant="secondary" size="md" onClick={onBack}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Library</span>
        </Button>
      </div>
    );
  }

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      toast({ type: 'success', title: 'Code Copied', description: 'Editor contents copied to clipboard.' });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Could not access clipboard.' });
    }
  };

  const handleSave = async () => {
    if (!content.trim()) {
      toast({
        type: 'error',
        title: 'Content Required',
        description: 'Write or paste some code before saving.',
      });
      return;
    }
    if (overLimit) {
      toast({
        type: 'error',
        title: 'Paste Too Large',
        description: `Maximum paste size is ${formatPasteBytes(PASTE_MAX_BYTES)}.`,
      });
      return;
    }

    setSaving(true);
    if (mode === 'new') {
      const res = await apiFetch<{ paste?: PasteDto; error?: string }>('/api/pastes', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          language,
          visibility,
          expiration,
        }),
      });
      setSaving(false);
      if (res.ok && res.data.paste) {
        toast({
          type: 'success',
          title: 'Paste Created',
          description: `Live at /paste/${res.data.paste.rawSlug}`,
        });
        onSaved(res.data.paste);
      } else {
        toast({
          type: 'error',
          title: 'Create Failed',
          description: res.data?.error || 'Could not create paste right now.',
        });
      }
      return;
    }

    const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(editId!)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          title,
          content,
          language,
          visibility,
          ...(expiration !== 'never' ? { expiration } : {}),
        }),
      }
    );
    setSaving(false);
    if (res.ok && res.data.paste) {
      toast({
        type: 'success',
        title: 'Changes Saved',
        description: `Updated "${res.data.paste.title}".`,
      });
      onSaved(res.data.paste);
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Could not save changes.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#24262B]">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F2F1ED]">
            {mode === 'edit' ? 'Edit Paste' : 'Create New Paste'}
          </h1>
          {existingSlug && (
            <p className="font-mono text-[11px] text-[#92949A]">
              URL: <span className="text-[#D8D8D5]">/paste/{existingSlug}</span> · Raw:{' '}
              <span className="text-[#D8D8D5]">/raw/{existingSlug}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(true)} disabled={!content}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void handleCopyCode()} disabled={!content}>
            {copied ? (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy Code'}</span>
          </Button>
          <Button
            variant="primary"
            size="md"
            loading={saving}
            loadingText={mode === 'edit' ? 'Saving...' : 'Creating...'}
            disabled={overLimit || !content.trim()}
            onClick={() => void handleSave()}
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{mode === 'edit' ? 'Save Changes' : 'Create Paste'}</span>
          </Button>
        </div>
      </div>

      {/* Metadata Controls */}
      <div className="rounded-xl bg-[#141518] border border-[#24262B] p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-5">
          <label
            htmlFor="naero-paste-title"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-1.5"
          >
            Paste Title
          </label>
          <input
            id="naero-paste-title"
            type="text"
            maxLength={PASTE_MAX_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Auto-generated if left blank"
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] placeholder-[#666A73] outline-none transition-colors"
          />
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="naero-paste-language"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-1.5"
          >
            Language
          </label>
          <select
            id="naero-paste-language"
            value={language}
            onChange={(e) => {
              setManualLanguage(true);
              setLanguage(e.target.value as PasteLanguageId);
            }}
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] outline-none cursor-pointer"
          >
            {PASTE_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label
            htmlFor="naero-paste-visibility"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-1.5"
          >
            Visibility
          </label>
          <select
            id="naero-paste-visibility"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as PasteVisibility)}
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] outline-none cursor-pointer"
          >
            {PASTE_VISIBILITIES.map((vis) => (
              <option key={vis.id} value={vis.id}>
                {vis.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label
            htmlFor="naero-paste-expiration"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-1.5"
          >
            {mode === 'edit' ? 'Reset Expiration' : 'Expiration'}
          </label>
          <select
            id="naero-paste-expiration"
            value={expiration}
            onChange={(e) => setExpiration(e.target.value as PasteExpiration)}
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] outline-none cursor-pointer"
          >
            {PASTE_EXPIRATIONS.map((exp) => (
              <option key={exp.id} value={exp.id}>
                {exp.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Editor */}
      <PasteCodeEditor
        mode="edit"
        value={content}
        onChange={setContent}
        language={language}
        detectedLanguage={detectedLanguage}
        onUseDetectedLanguage={(lang) => {
          setManualLanguage(true);
          setLanguage(lang);
        }}
        onSave={() => void handleSave()}
        onCopy={() =>
          toast({
            type: 'success',
            title: 'Code Copied',
            description: 'Copied entire snippet to your clipboard.',
          })
        }
        onClear={() =>
          toast({ type: 'info', title: 'Editor Cleared', description: 'Ready for new code.' })
        }
        filename={title.trim() || undefined}
        heightClass="h-[520px]"
      />

      {detectedLanguage &&
        detectedLanguage !== 'plaintext' &&
        detectedLanguage !== language && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#141518] border border-[#24262B] text-xs text-[#92949A]">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[#B51F32]" aria-hidden="true" />
              Syntax looks like <strong className="text-[#F2F1ED]">{detectedLanguage.toUpperCase()}</strong>
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setManualLanguage(true);
                setLanguage(detectedLanguage);
              }}
            >
              Switch Language
            </Button>
          </div>
        )}

      {/* Bottom Submit Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <p className="font-mono text-[10.5px] text-[#666A73]">
          Ctrl/Cmd+S to save · Ctrl/Cmd+F for find &amp; replace · F11 for fullscreen · Tab to indent
        </p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="md" onClick={onBack} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            loading={saving}
            loadingText={mode === 'edit' ? 'Saving...' : 'Creating...'}
            disabled={overLimit || !content.trim()}
            onClick={() => void handleSave()}
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{mode === 'edit' ? 'Save Changes' : 'Create Paste'}</span>
          </Button>
        </div>
      </div>

      <PreviewPasteModal
        open={previewOpen}
        title={title}
        language={language}
        visibility={visibility}
        content={content}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
