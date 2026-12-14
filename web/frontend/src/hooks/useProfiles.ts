import { useState, useEffect, useCallback, useRef } from 'react';
import { ApiError, api } from '../lib/api';
import type { ExternalGame, ProfileDetails, ProfileSummary, SyncOutcome, SyncProgress } from '../lib/types';

/**
 * Local profiles (user_profiles/web on the backend): list, active profile and its
 * stats, Chess.com / Lichess linking, and the sync that analyses the linked
 * accounts' new games. Imports read `activeProfileUsername` to attach games, then
 * call `refreshActiveProfile` so the stats reflect them.
 */
export function useProfiles() {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [activeProfileUsername, setActiveProfileUsername] = useState<string | null>(null);
  const [activeProfileDetails, setActiveProfileDetails] = useState<ProfileDetails | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncOutcome, setSyncOutcome] = useState<SyncOutcome | null>(null);
  // The running sync: which profile, and how to stop its stream.
  const syncRun = useRef<{ username: string; controller: AbortController } | null>(null);
  // Read by the sync's callbacks, which outlive the render that started them.
  const activeName = useRef<string | null>(null);
  useEffect(() => { activeName.current = activeProfileUsername; }, [activeProfileUsername]);

  const fetchProfiles = useCallback(async () => {
    try {
      setProfiles(await api.listProfiles());
    } catch (e) {
      console.error('Failed to fetch profiles', e);
    }
  }, []);

  const fetchProfileDetails = useCallback(async (username: string) => {
    try {
      setActiveProfileDetails(await api.getProfile(username));
    } catch (e) {
      console.error('Failed to fetch profile details', e);
      setActiveProfileDetails(null);
    }
  }, []);

  const refreshActiveProfile = useCallback(async () => {
    if (!activeProfileUsername) return;
    await fetchProfileDetails(activeProfileUsername);
    await fetchProfiles();
  }, [activeProfileUsername, fetchProfileDetails, fetchProfiles]);

  const createProfile = useCallback(async (username: string): Promise<boolean> => {
    const trimmed = username.trim();
    if (!trimmed) return false;
    try {
      await api.createProfile(trimmed);
      setActiveProfileUsername(trimmed);
      await fetchProfiles();
      await fetchProfileDetails(trimmed);
      return true;
    } catch (e) {
      console.error('Failed to create profile', e);
      return false;
    }
  }, [fetchProfiles, fetchProfileDetails]);

  /** Stop the running sync (the games already analysed stay in the profile). */
  const stopSync = useCallback(() => {
    const run = syncRun.current;
    if (!run) return;
    run.controller.abort();
    api.cancelSync(run.username).catch(() => { /* the stream is closed anyway */ });
  }, []);

  /**
   * Analyse up to `limit` games of the active profile's linked accounts that it does
   * not have yet, newest first. The stats refresh after each game, so the profile
   * fills in while the sync runs.
   */
  const syncProfile = useCallback(async (limit: number) => {
    const username = activeProfileUsername;
    if (!username || syncRun.current) return;
    const controller = new AbortController();
    syncRun.current = { username, controller };
    const warnings: string[] = [];
    let added = 0;
    let refreshed = 0;
    let outcome: SyncOutcome = { added: 0, refreshed: 0, failed: 0, total: 0, cancelled: false, warnings };
    setSyncOutcome(null);
    setSyncProgress({ phase: 'fetching', gameCurrent: 0, gameTotal: 0, label: '', source: null, moveCurrent: 0, moveTotal: 0, added: 0, refreshed: 0 });
    try {
      await api.syncProfileStream(username, limit, (e) => {
        if (e.type === 'warning') warnings.push(e.message);
        else if (e.type === 'sync_start') setSyncProgress((p) => p && { ...p, phase: 'analysing', gameTotal: e.total });
        else if (e.type === 'sync_progress') {
          setSyncProgress({
            phase: 'analysing', gameCurrent: e.game_current, gameTotal: e.game_total, label: e.label,
            source: e.source, moveCurrent: e.move_current, moveTotal: e.move_total, added, refreshed,
          });
        } else if (e.type === 'game_done' && e.stored) {
          if (e.refreshed) refreshed += 1;
          else added += 1;
          setSyncProgress((p) => p && { ...p, added, refreshed });
          if (activeName.current === username) void fetchProfileDetails(username);
        } else if (e.type === 'done') outcome = { ...e, warnings };
      }, controller.signal);
    } catch (e) {
      if (controller.signal.aborted) outcome = { added, refreshed, failed: 0, total: 0, cancelled: true, warnings };
      else {
        console.error('Profile sync failed', e);
        outcome = {
          added, refreshed, failed: 0, total: 0, cancelled: false, warnings,
          error: e instanceof ApiError && e.status === 503 ? e.message : 'La synchronisation a échoué. Réessayez dans un instant.',
        };
      }
    } finally {
      syncRun.current = null;
      setSyncProgress(null);
    }
    await fetchProfiles();
    if (activeName.current !== username) return; // the profile was switched meanwhile
    setSyncOutcome(outcome);
    await fetchProfileDetails(username);
  }, [activeProfileUsername, fetchProfileDetails, fetchProfiles]);

  const deleteProfile = useCallback(async (username: string): Promise<boolean> => {
    if (!username) return false;
    if (syncRun.current?.username === username) stopSync();
    try {
      await api.deleteProfile(username);
      if (activeProfileUsername === username) {
        setActiveProfileUsername(null);
        setActiveProfileDetails(null);
      }
      await fetchProfiles();
      return true;
    } catch (e) {
      console.error('Failed to delete profile', e);
      return false;
    }
  }, [activeProfileUsername, fetchProfiles, stopSync]);

  const selectProfile = useCallback(async (username: string | null) => {
    // A sync belongs to the profile on screen: switching profile stops it.
    if (syncRun.current && syncRun.current.username !== username) stopSync();
    setSyncOutcome(null);
    setActiveProfileUsername(username);
    if (!username) {
      setActiveProfileDetails(null);
      return;
    }
    await fetchProfileDetails(username);
  }, [fetchProfileDetails, stopSync]);

  // Link calls rethrow: the profile modal shows the failure to the user.
  const linkChessComProfile = useCallback(async (username: string, chesscomUsername: string) => {
    if (!username) return;
    await api.linkChessCom(username, chesscomUsername);
    await fetchProfileDetails(username);
  }, [fetchProfileDetails]);

  const linkLichessProfile = useCallback(async (username: string, lichessUsername: string) => {
    if (!username) return;
    await api.linkLichess(username, lichessUsername);
    await fetchProfileDetails(username);
  }, [fetchProfileDetails]);

  const fetchChessComGames = useCallback(
    (username: string): Promise<ExternalGame[]> => api.chessComGames(username), []);
  const fetchLichessGames = useCallback(
    (username: string): Promise<ExternalGame[]> => api.lichessGames(username), []);

  // Initial load (state is set in the promise callback, never synchronously in the effect).
  useEffect(() => {
    let cancelled = false;
    api.listProfiles()
      .then((list) => { if (!cancelled) setProfiles(list); })
      .catch((e) => console.error('Failed to fetch profiles', e));
    return () => { cancelled = true; };
  }, []);

  return {
    profiles,
    activeProfileUsername,
    activeProfileDetails,
    refreshActiveProfile,
    createProfile,
    deleteProfile,
    selectProfile,
    linkChessComProfile,
    linkLichessProfile,
    fetchChessComGames,
    fetchLichessGames,
    syncProgress,
    syncOutcome,
    syncProfile,
    stopSync,
  };
}

/** Profiles state and actions, as the views receive them. */
export type Profiles = ReturnType<typeof useProfiles>;
