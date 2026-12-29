import { useAuthStore } from '@/features/auth/store'

// Existing persisted drafts have only an email. Keep their original retry keys.
export interface GuestDraftOwner {
  accountId?: string
  accountEmail?: string | null
}

export function guestDraftOwner(): GuestDraftOwner {
  const user = useAuthStore.getState().userData

  return user?.id ? { accountId: user.id } : { accountEmail: user?.email ?? null }
}

export function ownsGuestDraft(draft: GuestDraftOwner): boolean {
  const user = useAuthStore.getState().userData

  return draft.accountId !== undefined
    ? draft.accountId === user?.id
    : draft.accountEmail === (user?.email ?? null)
}
