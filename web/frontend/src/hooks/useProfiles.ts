import { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api';
import type { ExternalGame, ProfileDetails, ProfileSummary } from '../lib/types';

/**
 * Local profiles (user_profiles/web on the backend): list, active profile and its
 * stats, Chess.com / Lichess linking. Imports read `activeProfileUsername` to attach
 * games, then call `refreshActiveProfile` so the stats reflect them.
 */
export function useProfiles() {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [activeProfileUsername, setActiveProfileUsername] = useState<string | null>(null);
  const [activeProfileDetails, setActiveProfileDetails] = useState<ProfileDetails | null>(null);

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

  const deleteProfile = useCallback(async (username: string): Promise<boolean> => {
    if (!username) return false;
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
  }, [activeProfileUsername, fetchProfiles]);

  const selectProfile = useCallback(async (username: string | null) => {
    setActiveProfileUsername(username);
    if (!username) {
      setActiveProfileDetails(null);
      return;
    }
    await fetchProfileDetails(username);
  }, [fetchProfileDetails]);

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
  };
}

/** Profiles state and actions, as the views receive them. */
export type Profiles = ReturnType<typeof useProfiles>;
