import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Film,
  HardDrive,
  Image as ImageIcon,
  Music,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { NaeroButton } from '../buttons';
import { NaeroDropdown } from '../dropdowns';
import { NaeroInput } from '../inputs';
import { ConfirmationModal } from '../modals';
import { useToast } from '../ui/Toast';

export interface MediaHostItem {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  category: 'image' | 'audio' | 'video';
  sizeBytes: number;
  storageProvider?: 'local' | 'supabase';
  uploadedByLabel: string;
  createdAt: string;
}

const MAX_BYTES = 100 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FortressMediaHostPanel() {
  const [items, setItems] = useState<MediaHostItem[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [storageBackend, setStorageBackend] = useState<'supabase-storage' | 'postgres' | 'local'>('local');
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadName, setUploadName] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<MediaHostItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();

  const loadMedia = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{
      items?: MediaHostItem[];
      totalBytes?: number;
      storageBackend?: 'supabase-storage' | 'postgres' | 'local';
      error?: string;
    }>('/api/fortress/media');
    if (res.ok && res.data.items) {
      setItems(res.data.items);
      setTotalBytes(res.data.totalBytes || 0);
      if (res.data.storageBackend) {
        setStorageBackend(res.data.storageBackend);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const handleUploadFile = async (file: File) => {
    if (file.size > MAX_BYTES) {
      toast({
        type: 'error',
        title: 'File Too Large',
        description: `${file.name} is ${formatBytes(file.size)}. Maximum allowed size is 100 MB.`,
      });
      return;
    }

    setUploading(true);
    setUploadPct(0);
    setUploadName(file.name);

    const result = await new Promise<{ ok: boolean; item?: MediaHostItem; error?: string }>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/fortress/media/upload');
      xhr.withCredentials = true;
      xhr.setRequestHeader('x-naero-filename', file.name);
      xhr.setRequestHeader('x-naero-mimetype', file.type || 'application/octet-stream');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          setUploadPct(Math.round((ev.loaded / ev.total) * 100));
        }
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && parsed.item) {
            resolve({ ok: true, item: parsed.item });
          } else {
            resolve({ ok: false, error: parsed.error || `Upload failed (${xhr.status})` });
          }
        } catch {
          resolve({ ok: false, error: 'Invalid server response.' });
        }
      };

      xhr.onerror = () => resolve({ ok: false, error: 'Network error during upload.' });
      xhr.send(file);
    });

    setUploading(false);
    setUploadPct(0);
    setUploadName('');

    if (result.ok && result.item) {
      setItems((prev) => [result.item!, ...prev]);
      setTotalBytes((prev) => prev + result.item!.sizeBytes);
      toast({
        type: 'success',
        title: 'Media Hosted Successfully',
        description: `${result.item.originalName} (${formatBytes(result.item.sizeBytes)})`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Upload Rejected',
        description: result.error || 'Ensure file is valid image, audio, or video under 100 MB.',
      });
    }
  };

  const handleDelete = async (item: MediaHostItem) => {
    const res = await apiFetch<{ deleted?: boolean; error?: string }>(
      `/api/fortress/media/${item.id}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setTotalBytes((prev) => Math.max(0, prev - item.sizeBytes));
      toast({ type: 'info', title: 'Media Deleted', description: item.originalName });
    } else {
      toast({ type: 'error', title: 'Delete Failed', description: res.data.error });
    }
  };

  const getPublicUrl = (item: MediaHostItem) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/api/media/${item.id}/${encodeURIComponent(item.originalName)}`;
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filterCat !== 'all' && item.category !== filterCat) return false;
      if (q && !item.originalName.toLowerCase().includes(q) && !item.mimeType.includes(q)) {
        return false;
      }
      return true;
    });
  }, [filterCat, items, search]);

  return (
    <div className="space-y-6">
      {/* Header & Dropzone */}
      <div className="rounded-[14px] bg-[#08090B] border border-[#24262B] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-white" />
              <span>Naero Media Host</span>
            </h2>
            <p className="text-xs text-[#D8D8D5] mt-1">
              Direct streaming CDN up to <strong className="text-white">100 MB per file</strong> for
              Images, Audio, and Videos with Range seeking.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-[#D8D8D5] tabular-nums">
            <span className="text-[#F2F1ED]">
              {storageBackend === 'supabase-storage'
                ? 'Supabase Storage'
                : storageBackend === 'postgres'
                  ? 'PostgreSQL'
                  : 'Local Cache'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{items.length} hosted</span>
            <span aria-hidden="true">·</span>
            <span className="text-white">{formatBytes(totalBytes)} total</span>
            <NaeroButton size="sm" variant="secondary" onClick={() => void loadMedia()}>
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            </NaeroButton>
          </div>
        </div>

        {/* Drag & Drop Upload Box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleUploadFile(file);
          }}
          onClick={() => !uploading && fileInputRef.current?.click()}
          className={cn(
            'rounded-[12px] border border-dashed p-7 text-center transition-all cursor-pointer select-none',
            dragOver
              ? 'border-[#383B42] bg-[#141518]'
              : 'border-[#24262B] bg-[#08090B] hover:border-[#383B42] hover:bg-[#08090B]',
            uploading && 'pointer-events-none opacity-80'
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif,audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadFile(file);
              e.target.value = '';
            }}
          />

          <div className="w-11 h-11 rounded-[10px] border border-[#24262B] bg-[#141518] flex items-center justify-center mx-auto mb-3">
            <Upload className="w-5 h-5 text-white" />
          </div>

          {uploading ? (
            <div className="max-w-sm mx-auto space-y-2.5">
              <p className="text-xs font-medium text-white truncate">
                Uploading {uploadName}... ({uploadPct}%)
              </p>
              <div className="h-1.5 w-full rounded-full bg-[#141518] overflow-hidden">
                <div
                  style={{ width: `${uploadPct}%` }}
                  className="h-full bg-[#D8D8D5] transition-[width] duration-150"
                />
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm font-medium text-white">
                Drop Image, Audio, or Video here — or click to browse
              </p>
              <p className="mt-1 text-xs text-[#666A73] font-mono">
                PNG · JPG · WEBP · GIF · MP3 · WAV · OGG · MP4 · WEBM · Max 100 MB
              </p>
            </>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <NaeroInput
            variant="search"
            placeholder="Search filename or MIME type..."
            value={search}
            onValueChange={setSearch}
            containerClassName="flex-1"
          />
          <div className="w-full sm:w-48">
            <NaeroDropdown
              value={filterCat}
              onChange={setFilterCat}
              options={[
                { value: 'all', label: 'All Media Types' },
                { value: 'image', label: 'Images Only', icon: <ImageIcon className="w-3.5 h-3.5" /> },
                { value: 'audio', label: 'Audio Only', icon: <Music className="w-3.5 h-3.5" /> },
                { value: 'video', label: 'Videos Only', icon: <Film className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Hosted Media Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-56 rounded-[14px] bg-[#08090B] border border-[#24262B] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[14px] bg-[#08090B] border border-[#24262B] p-12 text-center">
          <HardDrive className="w-8 h-8 text-[#666A73] mx-auto mb-3" />
          <p className="text-sm font-medium text-white">No hosted media found</p>
          <p className="text-xs text-[#D8D8D5] mt-1">
            Upload an image, audio track, or video up to 100 MB to get a permanent streamable URL.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const url = `/api/media/${item.id}/${encodeURIComponent(item.originalName)}`;
            const fullUrl = getPublicUrl(item);
            return (
              <div
                key={item.id}
                className="rounded-[14px] bg-[#08090B] border border-[#24262B] overflow-hidden flex flex-col"
              >
                <div
                  className={cn(
                    'h-44 border-b border-[#24262B] flex items-center justify-center overflow-hidden p-2',
                    item.category === 'image' ? 'naero-checkerboard' : 'bg-[#08090B]'
                  )}
                >
                  {item.category === 'image' && (
                    <img
                      src={`${url}?v=${encodeURIComponent(item.createdAt)}`}
                      alt={item.originalName}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain rounded-[6px]"
                    />
                  )}
                  {item.category === 'video' && (
                    <video
                      src={url}
                      controls
                      preload="metadata"
                      className="max-h-full max-w-full rounded-[6px]"
                    />
                  )}
                  {item.category === 'audio' && (
                    <div className="w-full px-3 space-y-3 text-center">
                      <div className="w-10 h-10 rounded-[10px] border border-[#24262B] bg-[#141518] flex items-center justify-center mx-auto">
                        <Music className="w-4 h-4 text-white" />
                      </div>
                      <audio src={url} controls preload="metadata" className="w-full h-9" />
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-white truncate" title={item.originalName}>
                      {item.originalName}
                    </p>
                    <p className="mt-1 text-[11px] font-mono text-[#D8D8D5] tabular-nums">
                      {item.category.toUpperCase()} · {formatBytes(item.sizeBytes)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <NaeroButton
                      size="xs"
                      variant="secondary"
                      className="flex-1"
                      leftIcon={
                        copiedId === item.id ? (
                          <Check className="w-3 h-3 text-[#F2F1ED]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )
                      }
                      onClick={async () => {
                        await navigator.clipboard.writeText(fullUrl);
                        setCopiedId(item.id);
                        toast({
                          type: 'success',
                          title: 'Hosted URL Copied',
                          description: item.originalName,
                        });
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                    >
                      {copiedId === item.id ? 'Copied' : 'Copy URL'}
                    </NaeroButton>

                    <NaeroButton
                      size="xs"
                      variant="icon"
                      tooltip="Open raw media"
                      aria-label={`Open ${item.originalName}`}
                      onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </NaeroButton>

                    <NaeroButton
                      size="xs"
                      variant="danger"
                      aria-label={`Delete ${item.originalName}`}
                      onClick={() => setConfirmDelete(item)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </NaeroButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmationModal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Delete Hosted Media?"
        description="Any external embeds or scripts referencing this URL will immediately return 404."
        confirmLabel="Delete File"
        onConfirm={() => {
          if (confirmDelete) void handleDelete(confirmDelete);
        }}
      >
        {confirmDelete && (
          <p className="font-mono text-white">
            {confirmDelete.originalName} ({formatBytes(confirmDelete.sizeBytes)})
          </p>
        )}
      </ConfirmationModal>
    </div>
  );
}
