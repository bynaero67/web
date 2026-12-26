import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  Link2,
  Lock,
  PenLine,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  formatExpiryRemaining,
  formatPasteBytes,
  formatRelativeTime,
  getPasteLanguageLabel,
  sanitizeDownloadFilename,
  type PasteDto,
  type PasteVisibility,
} from '../../lib/pastebin';
import type { NaeroUser } from '../../types/naero';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { PasteCodeEditor } from './CodeEditor';
import {
  DeletePasteModal,
  RenamePasteModal,
  ReportPasteModal,
  VisibilityPasteModal,
} from './PastebinModals';

interface PastebinViewerPageProps {
  slug: string;
  user: NaeroUser | null;
  onBack: () => void;
  onEdit: (id: string) => void;
  onOpenPaste: (nextSlug: string) => void;
  onDeleted: () => void;
}

export function PastebinViewerPage({
  slug,
  user,
  onBack,
  onEdit,
  onOpenPaste,
  onDeleted,
}: PastebinViewerPageProps) {
  const { toast } = useToast();
  const [paste, setPaste] = useState<PasteDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{ status: number; message: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<'page' | 'raw' | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [visOpen, setVisOpen] = useState(false);
  const [updatingVis, setUpdatingVis] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorState(null);
    const load = async () => {
      const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
        `/api/pastes/${encodeURIComponent(slug)}`
      );
      if (!active) return;
      if (res.ok && res.data.paste) {
        setPaste(res.data.paste);
      } else {
        setPaste(null);
        setErrorState({
          status: res.status || 404,
          message: res.data?.error || 'Paste not found.',
        });
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-6 w-32 bg-[#1B1D21]" />
        <div className="h-28 w-full bg-[#141518] rounded-xl" />
        <div className="h-[460px] w-full bg-[#0D0E10] rounded-xl" />
      </div>
    );
  }

  if (errorState || !paste) {
    const isPrivate = errorState?.status === 403;
    const isExpired = errorState?.status === 410;
    return (
      <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-10 sm:p-14 text-center space-y-4">
        <div className="w-12 h-12 mx-auto flex items-center justify-center bg-[#141518] border border-[#801C2B]/70">
          {isPrivate ? (
            <Lock className="w-5 h-5 text-[#B51F32]" aria-hidden="true" />
          ) : isExpired ? (
            <Clock className="w-5 h-5 text-[#B51F32]" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-[#B51F32]" aria-hidden="true" />
          )}
        </div>
        <h2 className="font-display text-2xl font-medium text-[#F2F1ED]">
          {isPrivate
            ? 'Private Paste'
            : isExpired
              ? 'Paste Expired'
              : 'Paste Not Found'}
        </h2>
        <p className="text-sm text-[#92949A] max-w-md mx-auto">
          {isPrivate
            ? 'This paste is marked private and can only be viewed by its owner.'
            : isExpired
              ? 'This paste reached its expiration time and is no longer available.'
              : errorState?.message || 'This paste does not exist or may have been deleted.'}
        </p>
        <div className="pt-2">
          <Button variant="secondary" size="md" onClick={onBack}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Pastebin</span>
          </Button>
        </div>
      </div>
    );
  }

  const isOwner = Boolean(user && (paste.isOwner || paste.userId === user.id));
  const origin = window.location.origin;
  const pageUrl = `${origin}/paste/${paste.rawSlug}`;
  const rawUrl = `${origin}/raw/${paste.rawSlug}`;

  const VisIcon =
    paste.visibility === 'public'
      ? Globe
      : paste.visibility === 'unlisted'
        ? Link2
        : Lock;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(paste.content);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
      toast({
        type: 'success',
        title: 'Code Copied',
        description: `Copied "${paste.title}" to your clipboard.`,
      });
      const copyRes = await apiFetch<{ copyCount?: number }>(
        `/api/pastes/${encodeURIComponent(paste.id)}/copy`,
        { method: 'POST' }
      );
      if (copyRes.ok && typeof copyRes.data.copyCount === 'number') {
        setPaste((prev) => (prev ? { ...prev, copyCount: copyRes.data.copyCount! } : prev));
      }
    } catch {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: 'Could not copy code to clipboard.',
      });
    }
  };

  const handleCopyLink = async (kind: 'page' | 'raw', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(kind);
      window.setTimeout(() => setCopiedUrl((prev) => (prev === kind ? null : prev)), 1500);
      toast({
        type: 'success',
        title: kind === 'raw' ? 'Raw URL Copied' : 'Paste URL Copied',
        description: url,
      });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Clipboard unavailable.' });
    }
  };

  const handleDownload = () => {
    const filename = sanitizeDownloadFilename(paste.title, paste.language);
    const blob = new Blob([paste.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ type: 'success', title: 'Download Started', description: filename });
  };

  const handleDuplicate = async () => {
    if (!user) {
      toast({
        type: 'info',
        title: 'Sign In Required',
        description: 'Sign in to duplicate this paste into your library.',
      });
      return;
    }
    const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}/duplicate`,
      { method: 'POST' }
    );
    if (res.ok && res.data.paste) {
      toast({
        type: 'success',
        title: 'Paste Duplicated',
        description: `Saved "${res.data.paste.title}" to your library.`,
      });
      onOpenPaste(res.data.paste.rawSlug);
    } else {
      toast({
        type: 'error',
        title: 'Duplicate Failed',
        description: res.data?.error || 'Unable to duplicate paste.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}`,
      { method: 'DELETE' }
    );
    setDeleting(false);
    if (res.ok) {
      toast({
        type: 'success',
        title: 'Paste Deleted',
        description: `"${paste.title}" has been removed.`,
      });
      setDeleteOpen(false);
      onDeleted();
    } else {
      toast({
        type: 'error',
        title: 'Delete Failed',
        description: res.data?.error || 'Could not delete paste.',
      });
    }
  };

  const handleConfirmRename = async (nextTitle: string) => {
    setRenaming(true);
    const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title: nextTitle, language: paste.language }),
      }
    );
    setRenaming(false);
    if (res.ok && res.data.paste) {
      setPaste(res.data.paste);
      setRenameOpen(false);
      toast({
        type: 'success',
        title: 'Paste Renamed',
        description: `Updated title to "${res.data.paste.title}".`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Rename Failed',
        description: res.data?.error || 'Could not rename paste.',
      });
    }
  };

  const handleConfirmVisibility = async (nextVisibility: PasteVisibility) => {
    setUpdatingVis(true);
    const res = await apiFetch<{ paste?: PasteDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ visibility: nextVisibility }),
      }
    );
    setUpdatingVis(false);
    if (res.ok && res.data.paste) {
      setPaste(res.data.paste);
      setVisOpen(false);
      toast({
        type: 'success',
        title: 'Visibility Updated',
        description: `This paste is now ${nextVisibility}.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Update Failed',
        description: res.data?.error || 'Could not update visibility.',
      });
    }
  };

  const handleSubmitReport = async (reason: string, details: string) => {
    setReporting(true);
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}/report`,
      {
        method: 'POST',
        body: JSON.stringify({ reason, details }),
      }
    );
    setReporting(false);
    if (res.ok) {
      setReportOpen(false);
      toast({
        type: 'success',
        title: 'Report Submitted',
        description: 'Thank you. Our moderation team will review this paste.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Report Failed',
        description: res.data?.error || 'Could not submit report.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A] hover:text-[#F2F1ED] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>

            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F1ED] break-words">
              {paste.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#92949A]">
              <span className="inline-flex items-center gap-1.5 text-[#D8D8D5]">
                {paste.author.avatarUrl ? (
                  <img
                    src={paste.author.avatarUrl}
                    alt=""
                    className="w-4 h-4 object-cover border border-[#383B42]"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                )}
                <span>{paste.author.username}</span>
              </span>

              <span className="font-mono text-[10px] uppercase tracking-[0.12em] bg-[#1B1D21] border border-[#24262B] px-2 py-0.5 text-[#F2F1ED]">
                {getPasteLanguageLabel(paste.language)}
              </span>

              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#D8D8D5]">
                <VisIcon
                  className={
                    paste.visibility === 'private'
                      ? 'w-3 h-3 text-[#B51F32]'
                      : 'w-3 h-3 text-[#92949A]'
                  }
                  aria-hidden="true"
                />
                {paste.visibility}
              </span>

              <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums">
                <Eye className="w-3 h-3" aria-hidden="true" />
                {paste.views} views
              </span>

              <span className="font-mono text-[10px] tabular-nums">
                {paste.copyCount} copies
              </span>

              <span className="font-mono text-[10px] tabular-nums">
                {paste.lineCount} lines · {formatPasteBytes(paste.sizeBytes)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[#666A73] tabular-nums">
              <span>Created {new Date(paste.createdAt).toLocaleString()}</span>
              <span>Updated {formatRelativeTime(paste.updatedAt)}</span>
              <span>Expires: {formatExpiryRemaining(paste.expiresAt)}</span>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="primary" size="sm" onClick={() => void handleCopyCode()}>
              {copiedCode ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleDownload}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download</span>
            </Button>
            <a
              href={rawUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-8 px-3 rounded-none border border-[#383B42] bg-[#1B1D21] hover:bg-[#24262B] hover:border-[#F2F1ED] text-[#F2F1ED] font-mono text-[11px] uppercase tracking-[0.12em] transition-all duration-150 whitespace-nowrap"
            >
              <span>Raw Code</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            {user && (
              <Button variant="secondary" size="sm" onClick={() => void handleDuplicate()}>
                <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Duplicate</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setReportOpen(true)}>
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Report</span>
            </Button>
          </div>
        </div>

        {/* Share URLs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-4 border-t border-[#24262B]">
          <div className="flex items-center gap-2 bg-[#08090B] border border-[#24262B] px-3 py-2 min-w-0">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#666A73] shrink-0">
              Page
            </span>
            <span className="font-mono text-[11px] text-[#D8D8D5] truncate flex-1">
              {pageUrl}
            </span>
            <Button
              variant="icon"
              size="sm"
              aria-label="Copy paste URL"
              onClick={() => void handleCopyLink('page', pageUrl)}
            >
              {copiedUrl === 'page' ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>

          <div className="flex items-center gap-2 bg-[#08090B] border border-[#24262B] px-3 py-2 min-w-0">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#B51F32] shrink-0">
              Raw
            </span>
            <span className="font-mono text-[11px] text-[#D8D8D5] truncate flex-1">
              {rawUrl}
            </span>
            <Button
              variant="icon"
              size="sm"
              aria-label="Copy raw URL"
              onClick={() => void handleCopyLink('raw', rawUrl)}
            >
              {copiedUrl === 'raw' ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        {/* Owner Management Bar */}
        {isOwner && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#24262B]">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-[#666A73] mr-2">
              Owner Controls
            </span>
            <Button variant="secondary" size="sm" onClick={() => onEdit(paste.id)}>
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setRenameOpen(true)}>
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Rename</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setVisOpen(true)}>
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Visibility</span>
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete</span>
            </Button>
          </div>
        )}
      </div>

      {/* Code Viewer */}
      <PasteCodeEditor
        mode="view"
        value={paste.content}
        language={paste.language}
        filename={paste.title}
        heightClass="h-[540px]"
        showClear={false}
        onCopy={() => void handleCopyCode()}
      />

      <ReportPasteModal
        open={reportOpen}
        title={paste.title}
        submitting={reporting}
        onClose={() => setReportOpen(false)}
        onSubmit={(reason, details) => void handleSubmitReport(reason, details)}
      />
      <DeletePasteModal
        open={deleteOpen}
        title={paste.title}
        deleting={deleting}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
      <RenamePasteModal
        open={renameOpen}
        initialTitle={paste.title}
        saving={renaming}
        onClose={() => setRenameOpen(false)}
        onConfirm={(nextTitle) => void handleConfirmRename(nextTitle)}
      />
      <VisibilityPasteModal
        open={visOpen}
        currentVisibility={paste.visibility}
        saving={updatingVis}
        onClose={() => setVisOpen(false)}
        onConfirm={(nextVis) => void handleConfirmVisibility(nextVis)}
      />
    </div>
  );
}
