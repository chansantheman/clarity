import { useClerk, useUser } from '@clerk/expo';
import { useMutation } from 'convex/react';

import { api } from '@/convex/_generated/api';
import { BACKEND_ENABLED } from '@/constants/backend';

/**
 * Account hooks that are safe without a backend. `BACKEND_ENABLED` is constant
 * for the process, so choosing the implementation at module load keeps every
 * component's hook order stable. Without a backend there is no user and nothing
 * remote to delete.
 */
type AccountUser = ReturnType<typeof useUser>['user'];

export const useAccountUser: () => { user: AccountUser | null } = BACKEND_ENABLED
  ? useUser
  : () => ({ user: null });

export const useAccountSignOut: () => { signOut: () => Promise<void> } = BACKEND_ENABLED
  ? () => {
      const { signOut } = useClerk();
      return { signOut: () => signOut() };
    }
  : () => ({ signOut: async () => {} });

export const useDeleteRemoteBatch = BACKEND_ENABLED
  ? () => useMutation(api.account.deleteAll)
  : () => async (..._args: unknown[]): Promise<never> => {
      throw new Error('No account backend is configured.');
    };
