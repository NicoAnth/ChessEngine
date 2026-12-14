import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ProfileStats, StatsFilters } from '../lib/types';

/**
 * Statistics of a profile for the chosen filters (GET /profiles/{u}/stats).
 * Refetches when the filters change and when `version` does (the profile's
 * updated_at, which moves after each synced or imported game). The previous
 * stats stay on screen while the next ones load (`loading`), so nothing jumps.
 */
export function useProfileStats(username: string | null, filters: StatsFilters, version?: string) {
  const [loaded, setLoaded] = useState<{ key: string; username: string | null; stats: ProfileStats | null; failed: boolean }>(
    { key: '', username: null, stats: null, failed: false });
  const key = username ? JSON.stringify([username, filters.days, filters.cadence, filters.platform, version]) : '';

  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    api.profileStats(username, filters)
      .then((stats) => { if (!cancelled) setLoaded({ key, username, stats, failed: false }); })
      .catch((e) => {
        console.error('Failed to fetch profile stats', e);
        if (!cancelled) setLoaded((prev) => ({ ...prev, key, failed: true }));
      });
    return () => { cancelled = true; };
    // `key` covers username, every filter and version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Another profile's stats are never shown, not even while this one's load.
  const stats = loaded.username === username ? loaded.stats : null;
  return { stats, loading: loaded.key !== key, failed: loaded.failed && loaded.key === key };
}
