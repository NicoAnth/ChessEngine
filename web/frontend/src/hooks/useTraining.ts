import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ReviewRating, ReviewResult, TrainingCard, TrainingOverview } from '../lib/types';

/** One card of the running session and how it went. */
export type SessionItem = {
  card: TrainingCard;
  /** Rating given to it (null while unsolved). */
  rating: ReviewRating | null;
  /** Next review, as scheduled by the backend (null for a repeat or a failed save). */
  result: ReviewResult | null;
  /** A failed card shown again at the end of the session: practice, not rated twice. */
  repeat: boolean;
};

type Run = { username: string; items: SessionItem[]; index: number; theme: string | null };

/**
 * The training deck of a profile (web/backend/services/training.py): its overview
 * (summary, themes, diagnosis, conversion, progress), and a session played one card
 * after another: today's cards, or one theme's (`start(theme)`). Each finished card
 * is reviewed at once (stopping half-way loses nothing); a card whose solution had
 * to be shown comes back once at the end of the session, unrated.
 * `active` refetches the overview when the tab is shown (a sync may have added
 * cards), and so does the end of a session. Another profile's data is never shown.
 */
export function useTraining(username: string | null, active: boolean) {
  const [loaded, setLoaded] = useState<{ username: string; overview: TrainingOverview } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!username || !active) return;
    let cancelled = false;
    api.trainingOverview(username)
      .then((overview) => { if (!cancelled) { setLoaded({ username, overview }); setError(''); } })
      .catch((e) => {
        console.error('Training overview failed', e);
        if (!cancelled) setError("Impossible de charger l'entraînement.");
      });
    return () => { cancelled = true; };
  }, [username, active, version]);

  const setSummary = useCallback((user: string, summary: TrainingOverview['summary']) => {
    setLoaded((prev) => (prev && prev.username === user ? { ...prev, overview: { ...prev.overview, summary } } : prev));
  }, []);

  const session = run && run.username === username ? run : null;

  /** Start today's session, or a themed one ('motif:fork', 'situation:convert'…). */
  const start = useCallback(async (theme: string | null = null) => {
    if (!username) return;
    setLoading(true);
    setError('');
    try {
      const { cards, summary } = await api.trainingSession(username, theme);
      setSummary(username, summary);
      setRun({ username, index: 0, theme, items: cards.map((card) => ({ card, rating: null, result: null, repeat: false })) });
    } catch (e) {
      console.error('Training session failed', e);
      setError('Impossible de préparer la séance.');
    } finally {
      setLoading(false);
    }
  }, [username, setSummary]);

  /** The current card is over: review it (first showing only), and show it again at
   *  the end of the session when its solution had to be shown. */
  const finishCard = useCallback(async (rating: ReviewRating) => {
    if (!session) return;
    const item = session.items[session.index];
    if (!item || item.rating) return;
    let result: ReviewResult | null = null;
    if (!item.repeat) {
      try {
        result = await api.reviewCard(session.username, item.card.source_key, item.card.ply, rating);
        setSummary(session.username, result.summary);
      } catch (e) {
        console.error('Review failed', e);
        setError("La révision n'a pas pu être enregistrée.");
      }
    }
    setRun((r) => {
      if (!r || r.username !== session.username) return r;
      const items = r.items.map((it, i) => (i === r.index ? { ...it, rating, result } : it));
      if (rating === 'again' && !item.repeat) items.push({ card: item.card, rating: null, result: null, repeat: true });
      return { ...r, items };
    });
  }, [session, setSummary]);

  const nextCard = useCallback(() => setRun((r) => (r ? { ...r, index: r.index + 1 } : r)), []);
  const stop = useCallback(() => {
    setRun(null);
    setVersion((v) => v + 1); // the reviews changed the themes and the progress
  }, []);

  const overview = loaded && loaded.username === username ? loaded.overview : null;
  return {
    overview,
    summary: overview?.summary ?? null,
    theme: session?.theme ?? null,
    items: session?.items ?? null,
    index: session?.index ?? 0,
    current: session?.items[session.index] ?? null,
    finished: session !== null && session.index >= session.items.length,
    loading,
    error,
    start,
    finishCard,
    nextCard,
    stop,
  };
}

export type Training = ReturnType<typeof useTraining>;
