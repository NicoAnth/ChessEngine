import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ReviewRating, ReviewResult, TrainingCard, TrainingSummary } from '../lib/types';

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

type Run = { username: string; items: SessionItem[]; index: number };

/**
 * The training deck of a profile (web/backend/services/training.py): its summary,
 * and a session of today's cards played one after another. Each finished card is
 * reviewed at once (stopping half-way loses nothing); a card whose solution had to
 * be shown comes back once at the end of the session, unrated.
 * `active` refetches the summary when the tab is shown (a sync may have added cards).
 * Another profile's summary or session is never shown.
 */
export function useTraining(username: string | null, active: boolean) {
  const [loaded, setLoaded] = useState<{ username: string; summary: TrainingSummary } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!username || !active) return;
    let cancelled = false;
    api.trainingSummary(username)
      .then((summary) => { if (!cancelled) { setLoaded({ username, summary }); setError(''); } })
      .catch((e) => {
        console.error('Training summary failed', e);
        if (!cancelled) setError("Impossible de charger l'entraînement.");
      });
    return () => { cancelled = true; };
  }, [username, active]);

  const session = run && run.username === username ? run : null;

  const start = useCallback(async () => {
    if (!username) return;
    setLoading(true);
    setError('');
    try {
      const { cards, summary } = await api.trainingSession(username);
      setLoaded({ username, summary });
      setRun({ username, index: 0, items: cards.map((card) => ({ card, rating: null, result: null, repeat: false })) });
    } catch (e) {
      console.error('Training session failed', e);
      setError('Impossible de préparer la séance.');
    } finally {
      setLoading(false);
    }
  }, [username]);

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
        setLoaded({ username: session.username, summary: result.summary });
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
  }, [session]);

  const nextCard = useCallback(() => setRun((r) => (r ? { ...r, index: r.index + 1 } : r)), []);
  const stop = useCallback(() => setRun(null), []);

  return {
    summary: loaded && loaded.username === username ? loaded.summary : null,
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
