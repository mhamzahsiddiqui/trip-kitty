import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Sheet from './Sheet';
import { api, ApiError, errorMessage } from '../api';
import { forgetTrip } from '../lib/local';
import { tripQueryKey } from '../lib/query';
import { useToast } from './toast-context';

import type { Trip } from '../../shared/types';

interface Props {
  trip: Pick<Trip, 'key' | 'name'>;
  expenseCount?: number;
  onDeleted: () => void;
  onClose: () => void;
}

/** Confirms, then deletes a trip and all its expenses for everyone who has the link. */
export default function DeleteTripSheet({ trip, expenseCount, onDeleted, onClose }: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await api.deleteTrip(trip.key);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        setError(errorMessage(e));
        setBusy(false);
        return;
      }
      // Already deleted by someone else: just clear it from this device.
    }
    forgetTrip(trip.key);
    toast(`"${trip.name}" deleted`);
    onDeleted();
    queryClient.removeQueries({ queryKey: tripQueryKey(trip.key) });
  }

  return (
    <Sheet title={`Delete "${trip.name}"?`} onClose={onClose}>
      <div className="form">
        <p>
          This deletes the trip and everything in it{expenseCount ? ` (${expenseCount} expense${expenseCount === 1 ? '' : 's'})` : ''} for <b>everyone</b> who
          has the link. It can't be undone.
        </p>
        <p className="hint">Settle up first if anyone still owes money, so nobody loses track of it.</p>
        <p className="status bad">{error}</p>
        <div className="sheet-actions">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn danger" onClick={confirm} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete trip'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
