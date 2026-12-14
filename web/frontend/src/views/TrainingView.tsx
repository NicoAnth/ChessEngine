/**
 * « Entraînement » tab: the active profile's own errors as « find the move »
 * cards, reviewed with spaced repetition (web/backend/services/training.py).
 * Overview (today's cards, the reserve, cards in progress, learned ones), then a
 * session: one card at a time on the board (components/trainer/FindTheMove), each
 * one reviewed as soon as it is over, and a summary at the end.
 */
import { ArrowRight } from 'lucide-react';
import { useTraining, type SessionItem } from '../hooks/useTraining';
import type { Profiles } from '../hooks/useProfiles';
import {
  CARD_KIND, chancesSentence, formatInterval, formatShortDate, moveLabel,
} from '../lib/display';
import type { ReviewRating, TrainingCard, TrainingSummary } from '../lib/types';
import ClassificationIcon from '../components/ClassificationIcon';
import { EmptyText, Page, Zone } from '../components/Page';
import { Figure } from '../components/profile/stats/StatParts';
import { FindTheMove } from '../components/trainer/FindTheMove';

type Props = {
  profiles: Profiles;
  /** The tab is shown: refresh the deck (a sync may have added cards). */
  active: boolean;
  /** Reopen a card's game in « Analyse », at the position of the card. */
  onOpenGame: (sourceKey: string, ply: number) => void;
  onShowProfile: () => void;
};

const PHASE: Record<TrainingCard['phase'], string> = { opening: 'Ouverture', middlegame: 'Milieu de partie', endgame: 'Finale' };
const cards = (n: number) => `${n} carte${n > 1 ? 's' : ''}`;

export function TrainingView({ profiles, active, onOpenGame, onShowProfile }: Props) {
  const username = profiles.activeProfileUsername;
  const training = useTraining(username, active);

  if (!username) {
    return (
      <Page title="Entraînement" subtitle="Vos propres erreurs, transformées en exercices et révisées au bon moment.">
        <div className="flex flex-col items-start gap-2">
          <EmptyText>Choisissez un profil : l'entraînement se nourrit des parties synchronisées de ce profil.</EmptyText>
          <button type="button" className="btn btn-link" onClick={onShowProfile}>Aller au profil</button>
        </div>
      </Page>
    );
  }

  if (training.finished && training.items) {
    return <SessionEnd items={training.items} summary={training.summary} onClose={training.stop} />;
  }

  const item = training.current;
  if (item && training.items) {
    const card = item.card;
    return (
      <Page
        eyebrow={`Séance d'entraînement · carte ${training.index + 1} sur ${training.items.length}`}
        title={CARD_KIND[card.kind]}
        subtitle={card.kind === 'missed'
          ? "L'adversaire venait de se tromper : il y avait mieux à jouer."
          : 'Le coup joué dans la partie a coûté cher. Retrouvez le bon.'}
      >
        <FindTheMove
          key={`${card.source_key}-${card.ply}-${training.index}`}
          fen={card.fen}
          side={card.side}
          played={card.move}
          previousUci={card.previous_uci}
          context={<CardContext card={card} item={item} />}
          onFinish={(rating) => void training.finishCard(rating)}
          next={
            <>
              <button type="button" className="btn btn-accent" onClick={training.nextCard}>
                {training.index + 1 < training.items.length ? 'Carte suivante' : 'Terminer la séance'}
                <ArrowRight size={20} strokeWidth={1.8} />
              </button>
              <button type="button" className="btn btn-text" onClick={() => onOpenGame(card.source_key, card.ply - 1)}>
                Revoir la partie
              </button>
              <NextReview item={item} />
            </>
          }
        />
        <div>
          <button type="button" className="btn btn-text" onClick={training.stop}>Arrêter la séance</button>
        </div>
        {training.error && <p className="m-0 text-[15px]" style={{ color: 'var(--danger)' }}>{training.error}</p>}
      </Page>
    );
  }

  return (
    <Page title="Entraînement" subtitle="Vos propres erreurs, transformées en exercices et révisées au bon moment.">
      <Overview summary={training.summary} loading={training.loading} onStart={() => void training.start()} />
      {training.error && <p className="m-0 text-[15px]" style={{ color: 'var(--danger)' }}>{training.error}</p>}
      <EmptyText>
        Chaque erreur et grosse erreur de vos parties synchronisées devient une carte : retrouvez le coup que vous auriez dû
        jouer. Trouvée du premier coup, la carte revient de plus en plus tard ; avec un indice ou après un essai manqué,
        elle revient plus tôt ; après la solution, elle revient le lendemain. Une carte dont la prochaine révision est à
        plus de deux mois est acquise et sort du paquet. Au plus 10 nouvelles cartes par jour.
      </EmptyText>
    </Page>
  );
}

function Overview({ summary, loading, onStart }: { summary: TrainingSummary | null; loading: boolean; onStart: () => void }) {
  if (!summary) return <EmptyText>Chargement de vos cartes…</EmptyText>;
  if (summary.total === 0 && summary.retired === 0) {
    return (
      <EmptyText>
        Aucune carte pour l'instant. Synchronisez vos parties dans le Profil : leurs erreurs deviendront vos exercices.
      </EmptyText>
    );
  }
  const today = summary.due + summary.new_today;
  return (
    <Zone>
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
        <Figure label="Aujourd'hui" value={String(today)} accent
          detail={`${summary.due} à revoir · ${summary.new_today} nouvelle${summary.new_today > 1 ? 's' : ''}`} />
        <Figure label="En réserve" value={String(summary.new - summary.new_today)} detail="nouvelles cartes des jours suivants" />
        <Figure label="En cours" value={String(summary.learning)}
          detail={summary.next_due ? `prochaine le ${formatShortDate(summary.next_due)}` : 'aucune programmée'} />
        <Figure label="Acquises" value={String(summary.retired)} detail="sorties du paquet" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-accent" disabled={today === 0 || loading} onClick={onStart}>
          {loading ? 'Préparation…' : today ? `Commencer la séance (${cards(today)})` : 'Rien à revoir aujourd’hui'}
        </button>
        {today === 0 && <span className="text-[15px]" style={{ color: 'var(--muted)' }}>Revenez demain, ou synchronisez de nouvelles parties.</span>}
      </div>
    </Zone>
  );
}

function CardContext({ card, item }: { card: TrainingCard; item: SessionItem }) {
  const where = [
    card.opponent && `contre ${card.opponent}`,
    formatShortDate(card.played_at),
    card.time_control,
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-1">
      <span className="section-label flex items-center gap-2">
        <ClassificationIcon classification={card.move.classification} size={16} />
        {item.repeat ? 'Deuxième essai' : card.is_new ? 'Nouvelle carte' : `Révision n° ${card.reviews + 1}`}
        {' · '}{PHASE[card.phase]}
      </span>
      {where && <span className="text-[15px]">{where}</span>}
      {card.opening && <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{card.opening}</span>}
      <span className="text-[13px]" style={{ color: 'var(--muted)' }}>
        {moveLabel(card.move)} · {chancesSentence(card.side, card.win_before, card.win_after)}
      </span>
    </div>
  );
}

const RATING_TEXT: Record<ReviewRating, string> = {
  good: 'Trouvée du premier coup',
  easy: 'Trouvée du premier coup',
  hard: 'Trouvée avec de l’aide',
  again: 'À revoir',
};

function NextReview({ item }: { item: SessionItem }) {
  if (!item.rating) return null;
  let text = RATING_TEXT[item.rating];
  if (item.repeat) text = 'Deuxième essai, non compté';
  else if (item.result?.retired) text += ' : carte acquise, elle sort du paquet';
  else if (item.result) text += ` : prochaine révision ${formatInterval(item.result.interval_days)}`;
  return <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{text}.</span>;
}

function SessionEnd({ items, summary, onClose }: { items: SessionItem[]; summary: TrainingSummary | null; onClose: () => void }) {
  const rated = items.filter((i) => !i.repeat);
  const count = (r: ReviewRating[]) => rated.filter((i) => i.rating && r.includes(i.rating)).length;
  const retired = rated.filter((i) => i.result?.retired).length;
  return (
    <Page title="Séance terminée" subtitle={`${cards(rated.length)} révisée${rated.length > 1 ? 's' : ''}.`}>
      <Zone>
        <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
          <Figure label="Du premier coup" value={String(count(['good', 'easy']))} accent detail="espacées davantage" />
          <Figure label="Avec de l'aide" value={String(count(['hard']))} detail="reviennent un peu plus tôt" />
          <Figure label="À revoir" value={String(count(['again']))} detail="reviennent demain" />
          <Figure label="Acquises" value={String(retired)} detail="sorties du paquet" />
        </div>
        {summary && (
          <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>
            {summary.due + summary.new_today > 0
              ? `Il reste ${cards(summary.due + summary.new_today)} pour aujourd'hui.`
              : `Plus rien pour aujourd'hui. ${summary.next_due ? `Prochaine révision le ${formatShortDate(summary.next_due)}.` : ''}`}
          </p>
        )}
      </Zone>
      <div><button type="button" className="btn btn-accent" onClick={onClose}>Retour à l'entraînement</button></div>
    </Page>
  );
}
