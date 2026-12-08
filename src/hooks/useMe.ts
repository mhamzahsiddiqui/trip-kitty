import { useCallback, useState } from 'react';
import { getMe, setMe } from '../lib/local';
import type { MemberId } from '../../shared/types';

/** "Which one is you?" for a trip, remembered on this device. */
export function useMe(tripKey: string) {
  const [me, setMeState] = useState(() => getMe(tripKey));
  const chooseMe = useCallback(
    (id: MemberId | null) => {
      setMeState(id);
      setMe(tripKey, id);
    },
    [tripKey],
  );
  return [me, chooseMe] as const;
}
