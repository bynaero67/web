import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type { AdminUserDto } from '../../types/naero';
import { Button } from '../ui/Button';
import { SearchBar } from '../ui/Controls';
import { Dialog } from '../ui/Overlay';
import { useToast } from '../ui/Toast';

export function FortressUsersPanel() {
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'suspend' | 'activate' | 'revoke-keys';
    user: AdminUserDto;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    const res = await apiFetch<{ users?: AdminUserDto[] }>(`/api/fortress/users?${params.toString()}`);
    if (res.ok && res.data.users) setUsers(res.data.users);
    setLoading(false);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => void loadUsers(), 200);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const executeConfirm = async () => {
    if (!confirmAction) return;
    setBusy(true);
    const { type, user } = confirmAction;
    if (type === 'revoke-keys') {
      const res = await apiFetch<{ revokedCount?: number }>(
        `/api/fortress/users/${user.id}/revoke-keys`,
        { method: 'POST' }
      );
      if (res.ok) {
        toast({
          type: 'info',
          title: 'User Keys Revoked',
          description: `${res.data.revokedCount ?? 0} keys revoked for ${user.username}.`,
        });
      }
    } else {
      const nextStatus = type === 'suspend' ? 'suspended' : 'active';
      const res = await apiFetch<{ error?: string }>(`/api/fortress/users/${user.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        toast({
          type: type === 'suspend' ? 'warning' : 'success',
          title: type === 'suspend' ? 'Account Suspended' : 'Account Reactivated',
          description: user.username,
        });
      } else {
        toast({ type: 'error', title: 'Action Rejected', description: res.data.error });
      }
    }
    setBusy(false);
    setConfirmAction(null);
    await loadUsers();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">User Administration</h2>
          <p className="text-xs text-[#666A73] mt-0.5">
            Inspect verified accounts, key ownership, verification history, and enforce suspensions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search username or email..."
            compact
            className="w-full sm:w-60"
          />
          <Button variant="ghost" size="sm" onClick={() => void loadUsers()}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-[#24262B] text-[11px] font-medium text-[#666A73]">
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">Email Verified</th>
              <th className="py-3 px-4">Role / Status</th>
              <th className="py-3 px-4">Keys</th>
              <th className="py-3 px-4">Verifications</th>
              <th className="py-3 px-4">Joined</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#24262B]/70 text-xs">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[#666A73]">
                  Loading users...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[#666A73]">
                  No user accounts found.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-[#24262B]/60 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-medium text-white">{u.username}</div>
                    <div className="text-[11px] text-[#666A73] font-mono">{u.id.slice(0, 12)}…</div>
                  </td>
                  <td className="py-3 px-4">
                    {u.emailVerified ? (
                      <span className="inline-flex items-center gap-1 text-[#F2F1ED]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Verified
                      </span>
                    ) : (
                      <span className="text-[#666A73]">Pending</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span className="text-[#F2F1ED] capitalize mr-2">{u.role}</span>
                    <span
                      className={cn(
                        'inline-flex px-2 py-0.5 rounded border text-[11px] capitalize',
                        u.status === 'suspended'
                          ? 'bg-[#B51F32]/12 border-[#B51F32]/35 text-[#B51F32]'
                          : 'bg-[#F2F1ED]/10 border-[#B51F32]/30 text-[#F2F1ED]'
                      )}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-white tabular-nums">{u.keyCount}</td>
                  <td className="py-3 px-4 font-mono text-[#D8D8D5] tabular-nums">
                    {u.verificationCount}
                  </td>
                  <td className="py-3 px-4 text-[#D8D8D5] tabular-nums">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmAction({ type: 'revoke-keys', user: u })}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Revoke Keys</span>
                      </Button>
                      {u.status === 'suspended' ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setConfirmAction({ type: 'activate', user: u })}
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Reactivate</span>
                        </Button>
                      ) : (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setConfirmAction({ type: 'suspend', user: u })}
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={
          confirmAction?.type === 'suspend'
            ? 'Suspend Account'
            : confirmAction?.type === 'activate'
              ? 'Reactivate Account'
              : 'Revoke All User Keys'
        }
        subtitle={confirmAction?.user.username}
        maxWidthClass="max-w-md"
      >
        {confirmAction && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-[#D8D8D5] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#92949A] shrink-0 mt-0.5" />
              <p>
                {confirmAction.type === 'suspend'
                  ? 'Suspending this account immediately terminates active sessions and blocks sign-in.'
                  : confirmAction.type === 'activate'
                    ? 'Reactivating restores sign-in and verification privileges.'
                    : 'Every active license key owned by or bound to this user will be revoked.'}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmAction.type === 'activate' ? 'primary' : 'danger'}
                size="sm"
                loading={busy}
                onClick={() => void executeConfirm()}
              >
                Confirm Action
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
