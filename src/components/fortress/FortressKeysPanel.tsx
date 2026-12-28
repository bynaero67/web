import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  KeyRound,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type { AccessPlanDto, AdminKeyDto } from '../../types/naero';
import { NaeroButton } from '../buttons';
import { NaeroDropdown } from '../dropdowns';
import { NaeroInput } from '../inputs';
import {
  formatRemainingTime,
  isLifetimeExpiry,
  KEY_CARD_VARIANTS,
  KeyCard,
  type KeyCardData,
  type KeyCardVariant,
} from '../keys/KeyCard';
import { ConfirmationModal, SideDrawer } from '../modals/NaeroModal';
import { NaeroToggle } from '../toggles';
import { Button } from '../ui/Button';
import { Input, SearchBar } from '../ui/Controls';
import { Dialog } from '../ui/Overlay';
import { useToast } from '../ui/Toast';

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-[#F2F1ED]/10 border-[#F2F1ED]/30 text-[#F2F1ED]',
  unclaimed: 'bg-[#A8ABB2]/10 border-[#A8ABB2]/30 text-[#D8D8D5]',
  redeemed: 'bg-[#141518] border-[#24262B] text-[#F2F1ED]',
  expired: 'bg-[#1B1D21] border-[#383B42] text-[#92949A]',
  revoked: 'bg-[#B51F32]/12 border-[#B51F32]/40 text-[#B51F32]',
  suspended: 'bg-[#1B1D21] border-[#383B42] text-[#92949A]',
  usage_limit_reached: 'bg-[#1B1D21] border-[#383B42] text-[#92949A]',
};

export function FortressKeysManagementPanel() {
  const [keys, setKeys] = useState<AdminKeyDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [cardVariant, setCardVariant] = useState<KeyCardVariant>('phantom');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkRevoke, setConfirmBulkRevoke] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [inspectedKey, setInspectedKey] = useState<AdminKeyDto | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<AdminKeyDto | null>(null);
  const [editingKey, setEditingKey] = useState<AdminKeyDto | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editStatus, setEditStatus] = useState('active');
  const [editMaxUses, setEditMaxUses] = useState('1');
  const [editExpirationMode, setEditExpirationMode] = useState<'keep' | 'lifetime' | 'hours'>('keep');
  const [editExpirationHours, setEditExpirationHours] = useState('24');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const loadKeys = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ status: statusFilter, limit: '250' });
    if (search.trim()) params.set('search', search.trim());
    const res = await apiFetch<{ keys?: AdminKeyDto[] }>(`/api/fortress/keys?${params.toString()}`);
    if (res.ok && res.data.keys) {
      setKeys(res.data.keys);
    }
    setLoading(false);
  }, [search, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void loadKeys(), 220);
    return () => clearTimeout(timer);
  }, [loadKeys]);

  const filteredAndSorted = useMemo(() => {
    const now = Date.now();
    const list = keys.filter((k) => {
      const lifetime = isLifetimeExpiry(k.expiresAt);
      const exp = new Date(k.expiresAt).getTime();
      if (expiryFilter === 'lifetime') {
        return lifetime;
      }
      if (expiryFilter === 'expiring_24h') {
        return !lifetime && Number.isFinite(exp) && exp > now && exp - now <= 24 * 60 * 60 * 1000;
      }
      if (expiryFilter === 'active_future') {
        return lifetime || (Number.isFinite(exp) && exp > now);
      }
      if (expiryFilter === 'expired') {
        return !lifetime && Number.isFinite(exp) && exp <= now;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === 'expires_soon') {
        return new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
      }
      if (sortBy === 'status') {
        return a.status.localeCompare(b.status);
      }
      if (sortBy === 'usage') {
        return b.usageCount - a.usageCount;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [keys, expiryFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedKeys = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, safePage, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, expiryFilter, sortBy, pageSize]);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => keys.some((k) => k.id === id)));
  }, [keys]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectPage = () => {
    const pageIds = pagedKeys.map((k) => k.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkRevoke = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    const res = await apiFetch<{ revokedCount?: number; error?: string }>(
      '/api/fortress/keys/bulk-revoke',
      {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      }
    );
    if (res.ok) {
      toast({
        type: 'security',
        title: `Revoked ${res.data.revokedCount ?? 0} keys`,
        description: 'Selected keys are invalidated immediately.',
      });
      setSelectedIds([]);
      setConfirmBulkRevoke(false);
      await loadKeys();
    } else {
      toast({
        type: 'error',
        title: 'Bulk revoke failed',
        description: res.data.error || 'Unable to revoke selected keys.',
      });
    }
    setBulkBusy(false);
  };

  const handleRevoke = async () => {
    if (!confirmRevoke) return;
    setBusyId(confirmRevoke.id);
    const res = await apiFetch(`/api/fortress/keys/${confirmRevoke.id}/revoke`, {
      method: 'POST',
    });
    if (res.ok) {
      toast({ type: 'security', title: 'Key Revoked', description: confirmRevoke.keyPreview });
      setConfirmRevoke(null);
      if (inspectedKey?.id === confirmRevoke.id) {
        setInspectedKey((prev) => (prev ? { ...prev, status: 'revoked', rawStatus: 'revoked' } : null));
      }
      await loadKeys();
    } else {
      toast({ type: 'error', title: 'Revoke Failed' });
    }
    setBusyId(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingKey) return;
    setBusyId(editingKey.id);
    const payload: Record<string, unknown> = {
      notes: editNotes,
      status: editStatus,
      maxUses: Number(editMaxUses) || 0,
    };
    if (editExpirationMode === 'lifetime') {
      payload.lifetime = true;
      payload.expirationHours = 0;
    } else if (editExpirationMode === 'hours') {
      const hrs = Number(editExpirationHours);
      payload.expirationHours = Number.isFinite(hrs) && hrs === 0 ? 0 : Math.max(1, hrs || 24);
      if (payload.expirationHours === 0) payload.lifetime = true;
    }
    const res = await apiFetch(`/api/fortress/keys/${editingKey.id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      toast({ type: 'success', title: 'Key Updated', description: editingKey.keyPreview });
      setEditingKey(null);
      await loadKeys();
    } else {
      toast({ type: 'error', title: 'Update Failed' });
    }
    setBusyId(null);
  };

  const handleDelete = async (item: AdminKeyDto) => {
    setBusyId(item.id);
    const res = await apiFetch(`/api/fortress/keys/${item.id}`, { method: 'DELETE' });
    if (res.ok) {
      toast({ type: 'info', title: 'Key Deleted', description: item.keyPreview });
      setKeys((prev) => prev.filter((k) => k.id !== item.id));
      if (inspectedKey?.id === item.id) setInspectedKey(null);
    }
    setBusyId(null);
  };

  const exportCsv = () => {
    const header = 'id,keyPreview,tier,status,usageCount,maxUses,createdAt,expiresAt';
    const rows = filteredAndSorted.map((k) =>
      [
        k.id,
        k.keyPreview,
        k.tier,
        k.status,
        k.usageCount,
        k.maxUses,
        k.createdAt,
        isLifetimeExpiry(k.expiresAt) ? 'never' : k.expiresAt,
      ]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `naero-keys-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      type: 'success',
      title: 'Exported Safe Key Registry',
      description: `${filteredAndSorted.length} masked records exported.`,
    });
  };

  const toCardData = (item: AdminKeyDto): KeyCardData => ({
    id: item.id,
    keyPreview: item.keyPreview,
    tier: item.tier,
    status: item.status,
    maxUses: item.maxUses,
    usageCount: item.usageCount,
    username: item.username,
    redeemedUsername: item.redeemedUsername,
    notes: item.notes,
    allowedLoaderVersion: item.allowedLoaderVersion,
    createdAt: item.createdAt,
    expiresAt: item.expiresAt,
    redeemedAt: item.redeemedAt,
    lastValidatedAt: item.lastValidatedAt,
  });

  const allPageSelected =
    pagedKeys.length > 0 && pagedKeys.every((k) => selectedIds.includes(k.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Key Registry</h2>
          <p className="text-xs text-[#666A73] mt-0.5">
            Keys are hashed server-side; only masked previews are retained after issuance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View mode switcher */}
          <div className="inline-flex items-center p-0.5 rounded-[10px] border border-[#24262B] bg-[#16181F]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium transition-all cursor-pointer',
                viewMode === 'table'
                  ? 'bg-[#24262B] text-[#F2F1ED]'
                  : 'text-[#666A73] hover:text-[#D8D8D5]'
              )}
            >
              <List className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-label="Key Cards view"
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium transition-all cursor-pointer',
                viewMode === 'cards'
                  ? 'bg-[#24262B] text-[#F2F1ED]'
                  : 'text-[#666A73] hover:text-[#D8D8D5]'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Cards</span>
            </button>
          </div>

          {viewMode === 'cards' && (
            <div className="w-36">
              <NaeroDropdown
                value={cardVariant}
                onChange={(v) => setCardVariant(v as KeyCardVariant)}
                options={KEY_CARD_VARIANTS.map((v) => ({ value: v.id, label: v.label }))}
              />
            </div>
          )}

          <Button variant="secondary" size="sm" onClick={exportCsv}>
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void loadKeys()} aria-label="Refresh keys">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Filter & Sort toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search preview, owner, notes..."
          compact
          className="w-full sm:w-64"
        />
        <div className="w-36">
          <NaeroDropdown
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'active', label: 'Active' },
              { value: 'unclaimed', label: 'Unclaimed' },
              { value: 'redeemed', label: 'Redeemed' },
              { value: 'expired', label: 'Expired' },
              { value: 'revoked', label: 'Revoked' },
              { value: 'suspended', label: 'Suspended' },
            ]}
          />
        </div>
        <div className="w-40">
          <NaeroDropdown
            value={expiryFilter}
            onChange={setExpiryFilter}
            options={[
              { value: 'all', label: 'Any Expiration' },
              { value: 'lifetime', label: 'Lifetime Only (∞)' },
              { value: 'expiring_24h', label: 'Expiring ≤ 24h' },
              { value: 'active_future', label: 'Not Expired' },
              { value: 'expired', label: 'Expired Only' },
            ]}
          />
        </div>
        <div className="w-40">
          <NaeroDropdown
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: 'newest', label: 'Newest First' },
              { value: 'oldest', label: 'Oldest First' },
              { value: 'expires_soon', label: 'Expiring Soonest' },
              { value: 'usage', label: 'Most Used' },
              { value: 'status', label: 'Status A–Z' },
            ]}
          />
        </div>
        <span className="ml-auto text-[11px] font-mono text-[#666A73] tabular-nums">
          {filteredAndSorted.length} {filteredAndSorted.length === 1 ? 'key' : 'keys'}
        </span>
      </div>

      {/* Bulk action bar */}
      {selectedIds.length > 0 && (
        <div className="rounded-[12px] border border-[#4D5058] bg-[#141518]/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[#F2F1ED]">
            <span className="font-mono tabular-nums font-semibold">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[#666A73] hover:text-[#F2F1ED] transition-colors cursor-pointer"
            >
              Clear selection
            </button>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setConfirmBulkRevoke(true)}
          >
            <Ban className="w-3.5 h-3.5" />
            <span>Bulk Revoke ({selectedIds.length})</span>
          </Button>
        </div>
      )}

      {/* Registry content */}
      {loading ? (
        <div className={cn(viewMode === 'cards' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4' : 'space-y-2')}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-[14px] bg-[#141518]/80 border border-[#24262B] animate-pulse" />
          ))}
        </div>
      ) : pagedKeys.length === 0 ? (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] py-12 px-6 text-center">
          <KeyRound className="w-6 h-6 text-[#666A73] mx-auto mb-2.5" />
          <p className="text-xs font-medium text-[#F2F1ED]">No keys matched your current filters</p>
          <p className="text-[11px] text-[#666A73] mt-1">Try adjusting search, status, or expiration filters.</p>
        </div>
      ) : viewMode === 'cards' ? (
        <div
          className={cn(
            cardVariant === 'horizontal'
              ? 'space-y-2.5'
              : cardVariant === 'compact'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'
                : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'
          )}
        >
          {pagedKeys.map((item) => (
            <KeyCard
              key={item.id}
              data={toCardData(item)}
              variant={cardVariant}
              selected={selectedIds.includes(item.id)}
              onToggleSelect={toggleSelect}
              onInspect={() => setInspectedKey(item)}
              onRevoke={() => setConfirmRevoke(item)}
              onDelete={() => void handleDelete(item)}
              onRefresh={() => void loadKeys()}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-x-auto naero-ui-scroll">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-[#24262B] text-[11px] font-medium text-[#666A73]">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    aria-label="Select all visible keys"
                    className="w-4 h-4 rounded accent-[#D8D8D5] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">Key Preview</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Uses</th>
                <th className="py-3 px-4">Remaining</th>
                <th className="py-3 px-4">Owner</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24262B]/70 text-xs">
              {pagedKeys.map((item) => (
                <tr key={item.id} className="naero-table-row">
                  <td className="py-3 px-4">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelect(item.id)}
                      aria-label={`Select key ${item.keyPreview}`}
                      className="w-4 h-4 rounded accent-[#D8D8D5] cursor-pointer"
                    />
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setInspectedKey(item)}
                      className="text-left group cursor-pointer"
                    >
                      <div className="font-mono text-white group-hover:text-[#D8D8D5] transition-colors">
                        {item.keyPreview}
                      </div>
                      <div className="text-[11px] text-[#666A73]">
                        {item.tier}
                        {item.notes ? ` · ${item.notes}` : ''}
                      </div>
                    </button>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={cn(
                        'inline-flex px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize',
                        STATUS_BADGE[item.status] || 'bg-[#141518] border-[#24262B] text-[#F2F1ED]'
                      )}
                    >
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[#D8D8D5] tabular-nums">
                    {item.usageCount} / {item.maxUses === 0 ? '∞' : item.maxUses}
                  </td>
                  <td className="py-3 px-4 text-[#D8D8D5] font-mono tabular-nums text-[11px]">
                    {formatRemainingTime(item.expiresAt)}
                  </td>
                  <td className="py-3 px-4 text-[#F2F1ED]">
                    {item.redeemedUsername || item.username || '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setInspectedKey(item)}
                        aria-label={`Inspect key ${item.keyPreview}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingKey(item);
                          setEditNotes(item.notes || '');
                          setEditStatus(item.rawStatus);
                          setEditMaxUses(String(item.maxUses));
                          setEditExpirationMode('keep');
                          setEditExpirationHours('24');
                        }}
                        aria-label={`Edit key ${item.keyPreview}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      {item.status !== 'revoked' && (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setConfirmRevoke(item)}
                        >
                          Revoke
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleDelete(item)}
                        aria-label={`Delete key ${item.keyPreview}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#666A73] hover:text-[#B51F32]" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {filteredAndSorted.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-[#666A73]">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <div className="w-20">
              <NaeroDropdown
                value={String(pageSize)}
                onChange={(v) => setPageSize(Number(v) || 12)}
                options={[
                  { value: '12', label: '12' },
                  { value: '24', label: '24' },
                  { value: '48', label: '48' },
                ]}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Key Detail Side Drawer */}
      <SideDrawer
        open={Boolean(inspectedKey)}
        onClose={() => setInspectedKey(null)}
        title={inspectedKey?.keyPreview || 'Key Details'}
        subtitle={inspectedKey ? `${inspectedKey.tier} · ${inspectedKey.status}` : undefined}
        footer={
          inspectedKey ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingKey(inspectedKey);
                  setEditNotes(inspectedKey.notes || '');
                  setEditStatus(inspectedKey.rawStatus);
                  setEditMaxUses(String(inspectedKey.maxUses));
                  setEditExpirationMode('keep');
                  setEditExpirationHours('24');
                  setInspectedKey(null);
                }}
              >
                Edit Metadata
              </Button>
              {inspectedKey.status !== 'revoked' && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setConfirmRevoke(inspectedKey);
                  }}
                >
                  Revoke Key
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {inspectedKey && (
          <div className="space-y-4">
            <KeyCard data={toCardData(inspectedKey)} variant="premium" />
            <div className="rounded-[12px] border border-[#24262B] bg-[#16181F] p-4 space-y-2.5 text-xs">
              {[
                ['Key ID', inspectedKey.id],
                ['Tier', inspectedKey.tier],
                ['Status', inspectedKey.status],
                ['Usage', `${inspectedKey.usageCount} / ${inspectedKey.maxUses === 0 ? 'Unlimited' : inspectedKey.maxUses}`],
                ['Owner', inspectedKey.redeemedUsername || inspectedKey.username || 'Unassigned'],
                ['Loader Version', inspectedKey.allowedLoaderVersion || 'Any'],
                ['Created', new Date(inspectedKey.createdAt).toLocaleString()],
                ['Expires', isLifetimeExpiry(inspectedKey.expiresAt) ? 'Never (Lifetime)' : new Date(inspectedKey.expiresAt).toLocaleString()],
                ['Redeemed At', inspectedKey.redeemedAt ? new Date(inspectedKey.redeemedAt).toLocaleString() : '—'],
                ['Last Validated', inspectedKey.lastValidatedAt ? new Date(inspectedKey.lastValidatedAt).toLocaleString() : '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <span className="text-[#666A73]">{k}</span>
                  <span className="font-mono text-[#F2F1ED] text-right truncate max-w-[220px]">{v}</span>
                </div>
              ))}
            </div>
            {inspectedKey.notes && (
              <div className="rounded-[12px] border border-[#24262B] bg-[#16181F] p-4">
                <p className="text-[10px] uppercase tracking-[0.12em] font-mono text-[#666A73] mb-1">
                  Admin Notes
                </p>
                <p className="text-xs text-[#F2F1ED] leading-relaxed">{inspectedKey.notes}</p>
              </div>
            )}
          </div>
        )}
      </SideDrawer>

      {/* Bulk Revoke Modal */}
      <ConfirmationModal
        open={confirmBulkRevoke}
        onClose={() => setConfirmBulkRevoke(false)}
        onConfirm={() => void handleBulkRevoke()}
        title={`Revoke ${selectedIds.length} selected keys?`}
        description="Revoked keys immediately fail validation across all loader endpoints. This action is logged."
        confirmLabel={bulkBusy ? 'Revoking...' : `Revoke ${selectedIds.length} Keys`}
        destructive
      />

      {/* Revoke Confirmation Modal */}
      <Dialog
        open={Boolean(confirmRevoke)}
        onClose={() => setConfirmRevoke(null)}
        title="Confirm Key Revocation"
        subtitle="Revoked keys fail Lua validation immediately across all loader endpoints."
        maxWidthClass="max-w-md"
      >
        {confirmRevoke && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs">
              <p className="font-mono text-white">{confirmRevoke.keyPreview}</p>
              <p className="text-[#666A73] mt-1">Tier: {confirmRevoke.tier}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmRevoke(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busyId === confirmRevoke.id}
                onClick={() => void handleRevoke()}
              >
                Revoke Key
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Edit Metadata Modal */}
      <Dialog
        open={Boolean(editingKey)}
        onClose={() => setEditingKey(null)}
        title="Edit Key Metadata"
        subtitle={editingKey?.keyPreview}
        maxWidthClass="max-w-md"
      >
        {editingKey && (
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
            <NaeroDropdown
              label="Status"
              value={editStatus}
              onChange={setEditStatus}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'unclaimed', label: 'Unclaimed' },
                { value: 'suspended', label: 'Suspended' },
                { value: 'revoked', label: 'Revoked' },
              ]}
            />
            <Input
              label="Max Uses (0 = Unlimited)"
              type="number"
              min={0}
              value={editMaxUses}
              onChange={(e) => setEditMaxUses(e.target.value)}
            />
            <NaeroDropdown
              label="Expiration"
              value={editExpirationMode}
              onChange={(val) => setEditExpirationMode(val as 'keep' | 'lifetime' | 'hours')}
              options={[
                { value: 'keep', label: `Keep current (${isLifetimeExpiry(editingKey.expiresAt) ? 'Lifetime ∞' : formatRemainingTime(editingKey.expiresAt)})` },
                { value: 'lifetime', label: 'Lifetime — Never Expires (∞)' },
                { value: 'hours', label: 'Set Duration (Hours from now)' },
              ]}
            />
            {editExpirationMode === 'hours' && (
              <Input
                label="Expiration (Hours · 0 = ∞)"
                type="number"
                min={0}
                value={editExpirationHours}
                onChange={(e) => setEditExpirationHours(e.target.value)}
              />
            )}
            <Input
              label="Admin Notes"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Partner batch, promo, QA test..."
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setEditingKey(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={busyId === editingKey.id}>
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

export function FortressKeyGeneratorPanel() {
  const [count, setCount] = useState('5');
  const [prefix, setPrefix] = useState('NR');
  const [expirationHours, setExpirationHours] = useState('24');
  const [lifetime, setLifetime] = useState(false);
  const [maxUses, setMaxUses] = useState('1');
  const [planId, setPlanId] = useState('plan-24h');
  const [tier, setTier] = useState('Fortress');
  const [boundUserId, setBoundUserId] = useState('');
  const [allowedLoaderVersion, setAllowedLoaderVersion] = useState('');
  const [notes, setNotes] = useState('');
  const [plans, setPlans] = useState<AccessPlanDto[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<
    Array<{ id: string; plaintextKey: string; expiresAt: string; tier: string }>
  >([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    void apiFetch<{ plans?: AccessPlanDto[] }>('/api/fortress/plans').then((res) => {
      if (res.ok && res.data.plans) setPlans(res.data.plans);
    });
  }, []);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    const trimmedExp = expirationHours.trim();
    const parsedExp = trimmedExp === '' ? 24 : Number(trimmedExp);
    const isInf = lifetime || parsedExp === 0;
    const res = await apiFetch<{
      generated?: Array<{ id: string; plaintextKey: string; expiresAt: string; tier: string }>;
      error?: string;
    }>('/api/fortress/keys/generate', {
      method: 'POST',
      body: JSON.stringify({
        count: Number(count) || 1,
        prefix,
        expirationHours: isInf ? 0 : Math.max(1, Number.isFinite(parsedExp) ? parsedExp : 24),
        lifetime: isInf,
        maxUses: Number(maxUses ?? 1),
        planId: planId || null,
        tier,
        boundUserId: boundUserId.trim() || null,
        allowedLoaderVersion: allowedLoaderVersion.trim() || null,
        notes: notes.trim() || null,
      }),
    });
    if (res.ok && res.data.generated) {
      setGenerated(res.data.generated);
      toast({
        type: 'success',
        title: `Generated ${res.data.generated.length} Key${res.data.generated.length === 1 ? '' : 's'}`,
        description: 'Copy or export plaintext keys now — only hashes remain persisted.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Generation Failed',
        description: res.data.error || 'Could not issue keys.',
      });
    }
    setGenerating(false);
  };

  const copyAll = async () => {
    if (generated.length === 0) return;
    await navigator.clipboard.writeText(generated.map((g) => g.plaintextKey).join('\n'));
    toast({ type: 'success', title: 'Copied All Keys', description: `${generated.length} keys in clipboard.` });
  };

  const exportTxt = () => {
    if (generated.length === 0) return;
    const content = generated
      .map(
        (g) =>
          `${g.plaintextKey} | ${g.tier} | expires ${isLifetimeExpiry(g.expiresAt) ? 'never (lifetime)' : new Date(g.expiresAt).toISOString()}`
      )
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `naero-generated-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={(e) => void handleGenerate(e)}
        className="lg:col-span-5 rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4 h-fit"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-white">CSPRNG Key Generator</h2>
          <p className="text-xs text-[#666A73] mt-1">
            Mints cryptographically random keys hashed with HMAC-SHA256 before persistence.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Quantity (1–100)"
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
          <Input
            label="Key Prefix"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            maxLength={10}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Input
              label="Expiration (Hours · 0 = ∞)"
              type="number"
              min={0}
              disabled={lifetime}
              value={lifetime ? '0' : expirationHours}
              onChange={(e) => {
                setLifetime(e.target.value === '0');
                setExpirationHours(e.target.value);
              }}
            />
            <button
              type="button"
              onClick={() => {
                setLifetime((prev) => {
                  const next = !prev;
                  setExpirationHours(next ? '0' : '24');
                  return next;
                });
              }}
              className={cn(
                'inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-1 rounded-md border transition-colors cursor-pointer',
                lifetime
                  ? 'border-[#F2F1ED]/40 bg-[#F2F1ED]/10 text-[#F2F1ED]'
                  : 'border-[#24262B] bg-[#0D0E10] text-[#747A87] hover:text-[#D8D8D5] hover:border-[#383B42]'
              )}
            >
              <span>{lifetime ? '∞ Lifetime (Never Expires)' : 'Set Lifetime (∞)'}</span>
            </button>
          </div>
          <Input
            label="Max Uses (0 = ∞)"
            type="number"
            min={0}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <NaeroDropdown
            label="Access Plan"
            value={planId}
            onChange={setPlanId}
            options={[
              { value: '', label: 'Custom' },
              ...plans.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <Input label="Tier Label" value={tier} onChange={(e) => setTier(e.target.value)} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Bind User ID (Optional)"
            value={boundUserId}
            onChange={(e) => setBoundUserId(e.target.value)}
            placeholder="UUID..."
          />
          <Input
            label="Min/Exact Loader Ver"
            value={allowedLoaderVersion}
            onChange={(e) => setAllowedLoaderVersion(e.target.value)}
            placeholder="e.g. 1.0.0"
          />
        </div>

        <Input
          label="Admin Notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Creator batch, giveaway, internal..."
        />

        <Button
          type="submit"
          variant="premium"
          size="lg"
          loading={generating}
          loadingText="Generating..."
          className="w-full"
        >
          <Sparkles className="w-4 h-4" />
          <span>Generate Secure Keys</span>
        </Button>
      </form>

      <div className="lg:col-span-7 rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-base font-semibold text-white">One-Time Output Vault</h3>
            <p className="text-xs text-[#666A73] mt-0.5">
              Plaintext keys appear only immediately after generation.
            </p>
          </div>
          {generated.length > 0 && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void copyAll()}>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy All</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={exportTxt}>
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </Button>
            </div>
          )}
        </div>

        {generated.length === 0 ? (
          <div className="flex-1 min-h-[260px] rounded-xl border border-dashed border-[#24262B] flex flex-col items-center justify-center text-center p-6">
            <KeyRound className="w-7 h-7 text-[#666A73] mb-2.5" />
            <p className="text-xs font-medium text-[#F2F1ED]">Ready to mint cryptographic keys</p>
            <p className="text-[11px] text-[#666A73] mt-1 max-w-xs">
              Configure batch parameters on the left and click Generate Secure Keys.
            </p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {generated.map((g) => (
              <div
                key={g.id}
                className="rounded-xl bg-[#08090B] border border-[#24262B] px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex items-center gap-3">
                  <code className="font-mono text-xs text-white select-all truncate">{g.plaintextKey}</code>
                  <span className="text-[10px] font-mono text-[#747A87] shrink-0">
                    {isLifetimeExpiry(g.expiresAt) ? '∞ Lifetime' : formatRemainingTime(g.expiresAt)}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(g.plaintextKey);
                    setCopiedId(g.id);
                    setTimeout(() => setCopiedId(null), 1400);
                  }}
                >
                  {copiedId === g.id ? (
                    <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type LuaHttpAdapter = 'auto' | 'request_async';

function buildLuaValidatorScript(opts: {
  endpointUrl: string;
  keySample: string;
  loaderVersion: string;
  adapter: LuaHttpAdapter;
}): string {
  const safeEndpoint = opts.endpointUrl.replace(/"/g, '\\"');
  const safeKey = (opts.keySample || 'NR-XX-XXX-XX').replace(/"/g, '\\"');
  const safeVer = (opts.loaderVersion || '1.0.0').replace(/"/g, '\\"');

  const transportBlock =
    opts.adapter === 'request_async'
      ? `local function naeroPost(url, payloadJson)
    local res = HttpService:RequestAsync({
        Url = url,
        Method = "POST",
        Headers = { ["Content-Type"] = "application/json" },
        Body = payloadJson,
    })
    return { StatusCode = res.StatusCode, Body = res.Body }
end`
      : `local httpRequest = request or http_request or (syn and syn.request) or (fluxus and fluxus.request)

local function naeroPost(url, payloadJson)
    if httpRequest then
        local res = httpRequest({
            Url = url,
            Method = "POST",
            Headers = { ["Content-Type"] = "application/json" },
            Body = payloadJson,
        })
        return { StatusCode = res.StatusCode or 200, Body = res.Body or res.body }
    end
    local res = HttpService:RequestAsync({
        Url = url,
        Method = "POST",
        Headers = { ["Content-Type"] = "application/json" },
        Body = payloadJson,
    })
    return { StatusCode = res.StatusCode, Body = res.Body }
end`;

  return `-- Naero Website Key Validator (Luau)
local HttpService = game:GetService("HttpService")
local ENDPOINT = "${safeEndpoint}"
local LOADER_VERSION = "${safeVer}"
local USER_KEY = (_G.NAERO_KEY or "${safeKey}")

${transportBlock}

local function verifyNaeroKey(keyValue)
    local body = HttpService:JSONEncode({
        key = tostring(keyValue or ""),
        loaderVersion = LOADER_VERSION,
    })

    local ok, response = pcall(naeroPost, ENDPOINT, body)
    if not ok or not response then
        return false, { status = "network_error", message = "Unable to reach Naero website." }
    end

    local decodedOk, data = pcall(function()
        return HttpService:JSONDecode(response.Body)
    end)

    if not decodedOk or type(data) ~= "table" then
        return false, { status = "decode_error", message = "Invalid JSON response from server." }
    end

    if data.valid == true then
        print(string.format("[NAERO] Key verified | Tier: %s | Expires: %s", tostring(data.tier), tostring(data.expiresAt)))
        return true, data
    else
        warn(string.format("[NAERO] Rejected (%s): %s", tostring(data.status), tostring(data.message)))
        return false, data
    end
end

local passed, details = verifyNaeroKey(USER_KEY)
if not passed then
    return
end

-- Key passed verification against your website; execute script payload below
print("[NAERO] Launching authenticated module...")`;
}

export function FortressKeyValidatorPanel() {
  const defaultEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/keys/validate`
      : 'https://naero.cyou/api/keys/validate';

  const [endpointUrl, setEndpointUrl] = useState(defaultEndpoint);
  const [keyInput, setKeyInput] = useState('');
  const [loaderVersion, setLoaderVersion] = useState('1.0.0');
  const [adapter, setAdapter] = useState<LuaHttpAdapter>('auto');
  const [consumeUse, setConsumeUse] = useState(false);
  const [obfuscatedLua, setObfuscatedLua] = useState<string | null>(null);
  const [obfuscating, setObfuscating] = useState(false);
  const [copiedLua, setCopiedLua] = useState(false);
  const [testing, setTesting] = useState(false);
  const [luaLogs, setLuaLogs] = useState<string[]>([]);
  const [result, setResult] = useState<{
    valid: boolean;
    status: string;
    tier?: string | null;
    remainingUses?: number | null;
    expiresAt?: string | null;
    message?: string;
    latencyMs: number;
    httpCode: number;
  } | null>(null);
  const { toast } = useToast();

  const generatedLua = useMemo(
    () =>
      buildLuaValidatorScript({
        endpointUrl: endpointUrl.trim() || defaultEndpoint,
        keySample: keyInput.trim() || 'NR-XX-XXX-XX',
        loaderVersion: loaderVersion.trim() || '1.0.0',
        adapter,
      }),
    [adapter, defaultEndpoint, endpointUrl, keyInput, loaderVersion]
  );

  const displayedLua = obfuscatedLua ?? generatedLua;

  const handleTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) {
      toast({ type: 'warning', title: 'Key Required', description: 'Enter a license key to run Lua verification.' });
      return;
    }

    setTesting(true);
    const targetUrl = endpointUrl.trim() || defaultEndpoint;
    const t0 = performance.now();

    const logs: string[] = [
      `> _G.NAERO_KEY = "${keyInput.trim()}"`,
      `> [Naero Lua] HttpService:JSONEncode({ key = "...", loaderVersion = "${loaderVersion.trim() || '1.0.0'}" })`,
      `> [Naero Lua] POST ${consumeUse ? targetUrl : '/api/fortress/keys/test-validate (Dry-Run against Website DB)'}`,
    ];

    // If user entered an external origin URL, still validate cleanly via this website's endpoint
    const localRoute = consumeUse ? '/api/keys/validate' : '/api/fortress/keys/test-validate';
    const res = await apiFetch<{
      valid?: boolean;
      status?: string;
      tier?: string | null;
      remainingUses?: number | null;
      expiresAt?: string | null;
      message?: string;
      error?: string;
    }>(localRoute, {
      method: 'POST',
      body: JSON.stringify({
        key: keyInput.trim(),
        loaderVersion: loaderVersion.trim() || '1.0.0',
        consumeUse,
      }),
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const valid = Boolean(res.data?.valid);
    const status = res.data?.status || (valid ? 'valid' : 'invalid');
    const message = res.data?.message || res.data?.error || (valid ? 'Key verified.' : 'License key rejected.');

    logs.push(`> [HTTP ${res.status}] Body parsed cleanly in ${latencyMs}ms`);
    if (valid) {
      logs.push(
        `[NAERO] Key verified | Tier: ${res.data?.tier || 'Standard'} | Expires: ${res.data?.expiresAt || 'never'}`
      );
      logs.push(`[NAERO] Launching authenticated module...`);
    } else {
      logs.push(`[NAERO] Rejected (${status}): ${message}`);
    }

    setLuaLogs(logs);
    setResult({
      valid,
      status,
      tier: res.data?.tier ?? null,
      remainingUses: res.data?.remainingUses ?? null,
      expiresAt: res.data?.expiresAt ?? null,
      message,
      latencyMs,
      httpCode: res.status,
    });
    setTesting(false);
  };

  const handleCopyLua = async () => {
    await navigator.clipboard.writeText(displayedLua);
    setCopiedLua(true);
    toast({
      type: 'success',
      title: obfuscatedLua ? 'Obfuscated Lua Copied' : 'Lua Validator Script Copied',
      description: `Points directly to ${endpointUrl.trim() || defaultEndpoint}`,
    });
    window.setTimeout(() => setCopiedLua(false), 1500);
  };

  const handleDownloadLua = () => {
    const blob = new Blob([displayedLua], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = obfuscatedLua ? 'naero-validator-obfuscated.lua' : 'naero-validator.lua';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleObfuscate = async () => {
    if (obfuscatedLua) {
      setObfuscatedLua(null);
      return;
    }
    setObfuscating(true);
    const res = await apiFetch<{ code?: string; error?: string }>('/api/fortress/obfuscate', {
      method: 'POST',
      body: JSON.stringify({
        code: generatedLua,
        preset: 'high',
        version: loaderVersion.trim() || '1.0.0',
        includeAsciiBanner: false,
        robloxGuard: true,
        stripComments: true,
        controlFlowFlattening: true,
        opaquePredicates: true,
        antiTamper: true,
        shardCount: 3,
      }),
    });
    setObfuscating(false);

    if (res.ok && res.data?.code) {
      setObfuscatedLua(res.data.code);
      toast({
        type: 'success',
        title: 'Lua Validator Protected',
        description: 'Wrapped with Naero Cipher VM + anti-tamper.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Obfuscation Failed',
        description: res.data?.error || 'Could not protect Lua validator script.',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: Live Website Lua Test Runner */}
      <form
        onSubmit={(e) => void handleTest(e)}
        className="xl:col-span-5 rounded-[14px] bg-[#08090B] border border-[#24262B] p-6 space-y-4 h-fit"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Terminal className="w-4 h-4 text-white" />
            <span>Lua Website Key Validator</span>
          </h2>
          <p className="text-xs text-[#D8D8D5] mt-1 leading-relaxed">
            Verifies license keys through your website API using the exact Roblox / executor Luau
            HTTP handshake.
          </p>
        </div>

        <NaeroInput
          label="Website Validator URL"
          variant="copyable"
          value={endpointUrl}
          onValueChange={(v) => {
            setEndpointUrl(v);
            setObfuscatedLua(null);
          }}
          placeholder="https://naero.cyou/api/keys/validate"
          className="font-mono text-xs"
        />

        <NaeroInput
          label="License Key (_G.NAERO_KEY)"
          value={keyInput}
          onValueChange={(v) => setKeyInput(v.toUpperCase())}
          placeholder="NR-XX-XXX-XX"
          className="font-mono"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <NaeroInput
            label="Loader Version"
            value={loaderVersion}
            onValueChange={(v) => {
              setLoaderVersion(v);
              setObfuscatedLua(null);
            }}
            placeholder="1.0.0"
            className="font-mono"
          />

          <NaeroDropdown
            label="Lua HTTP Adapter"
            value={adapter}
            onChange={(val) => {
              setAdapter(val as LuaHttpAdapter);
              setObfuscatedLua(null);
            }}
            options={[
              {
                value: 'auto',
                label: 'Auto Executor + Roblox',
                description: 'request / http_request / RequestAsync',
              },
              {
                value: 'request_async',
                label: 'HttpService:RequestAsync',
                description: 'Pure Roblox Server / Studio',
              },
            ]}
          />
        </div>

        <NaeroToggle
          variant="settings"
          checked={consumeUse}
          onCheckedChange={setConsumeUse}
          label="Live Production Call"
          description="ON calls /api/keys/validate directly (consumes 1 use); OFF runs safe dry-run check."
        />

        <NaeroButton
          type="submit"
          variant="primary"
          size="md"
          loading={testing}
          loadingText="Running Lua Check..."
          leftIcon={<Play className="w-3.5 h-3.5" />}
          fullWidth
        >
          Verify Key via Lua
        </NaeroButton>

        {result && (
          <div
            className={cn(
              'rounded-[10px] border p-4 text-xs space-y-2',
              result.valid
                ? 'bg-[#141518] border-[#B51F32]/35 text-[#F2F1ED]'
                : 'bg-[#141518] border-[#B51F32]/35 text-[#B51F32]'
            )}
          >
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="inline-flex items-center gap-2">
                {result.valid ? (
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>Status: {result.status}</span>
              </span>
              <span className="font-mono text-[11px] opacity-85 tabular-nums">
                HTTP {result.httpCode} · {result.latencyMs}ms
              </span>
            </div>
            <p className="text-white/90">{result.message}</p>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono text-white/80 tabular-nums">
              {result.tier && <span>Tier: {result.tier}</span>}
              {result.remainingUses !== null && result.remainingUses !== undefined && (
                <span>Uses Left: {result.remainingUses}</span>
              )}
              {result.expiresAt && (
                <span className="col-span-2">
                  Expires: {new Date(result.expiresAt).toLocaleString()}
                </span>
              )}
            </div>
          </div>
        )}

        {luaLogs.length > 0 && (
          <div className="rounded-[10px] bg-[#08090B] border border-[#24262B] p-3.5 font-mono text-[11px] space-y-1 max-h-48 overflow-y-auto naero-ui-scroll">
            <p className="text-[#666A73] uppercase tracking-wider text-[10px] mb-1.5">
              Lua Output Console
            </p>
            {luaLogs.map((line, i) => (
              <p
                key={i}
                className={cn(
                  'leading-relaxed break-all',
                  line.includes('verified') || line.includes('Launching')
                    ? 'text-[#F2F1ED]'
                    : line.includes('Rejected')
                      ? 'text-[#B51F32]'
                      : 'text-[#D8D8D5]'
                )}
              >
                {line}
              </p>
            ))}
          </div>
        )}
      </form>

      {/* Right: Ready-to-Use Luau Validator Script Connected to Website */}
      <div className="xl:col-span-7 rounded-[14px] bg-[#08090B] border border-[#24262B] p-6 flex flex-col space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Code2 className="w-4 h-4 text-white" />
              <span>Luau Key Validator Script</span>
            </h3>
            <p className="text-xs text-[#D8D8D5] mt-0.5">
              Paste into your Roblox script or executor bootstrapper to verify keys directly with your
              website.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <NaeroButton
              size="sm"
              variant={obfuscatedLua ? 'primary' : 'outline'}
              loading={obfuscating}
              leftIcon={<Shield className="w-3.5 h-3.5" />}
              onClick={() => void handleObfuscate()}
            >
              {obfuscatedLua ? 'Show Raw Lua' : 'Obfuscate Lua'}
            </NaeroButton>
            <NaeroButton
              size="sm"
              variant="secondary"
              leftIcon={copiedLua ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
              onClick={() => void handleCopyLua()}
            >
              {copiedLua ? 'Copied' : 'Copy Lua'}
            </NaeroButton>
            <NaeroButton
              size="sm"
              variant="secondary"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleDownloadLua}
            >
              .lua
            </NaeroButton>
          </div>
        </div>

        <pre className="flex-1 min-h-[400px] max-h-[540px] rounded-[12px] bg-[#08090B] border border-[#24262B] p-4 font-mono text-[11.5px] text-[#F2F1ED] overflow-auto naero-ui-scroll leading-relaxed select-all">
          {displayedLua}
        </pre>
      </div>
    </div>
  );
}

