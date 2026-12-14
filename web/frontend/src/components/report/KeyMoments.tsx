/**
 * « Moments clés »: the 3 to 5 moves where the winning chances fell the most
 * (GET /game/{id}/insights `key_moments`), each one to solve on the board before
 * the solution is shown (components/trainer/FindTheMove). When the profile owner
 * played this game, their own moves come first; « Toute la partie » shows both sides.
 */
import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { replayGame } from '../../lib/chess';
import { SIDE_NAME, chancesSentence, formatChance, moveLabel, type Side } from '../../lib/display';
import type { KeyMoment, KeyMoments as Moments, MoveInsight } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';
import { EmptyText, Section } from '../Page';
import { FindTheMove } from '../trainer/FindTheMove';

type Props = {
  initialFen: string;
  moves: MoveInsight[];
  moments: Moments;
  /** The side the active profile played in this game, when it is theirs. */
  ownerSide: Side | null;
  /** Show the position before that ply in « Analyse ». */
  onOpenPly: (ply: number) => void;
};

export function KeyMoments({ initialFen, moves, moments, ownerSide, onOpenPly }: Props) {
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const mine = ownerSide ? moments[ownerSide === 'White' ? 'white' : 'black'] : null;
  const shown: KeyMoment[] = scope === 'mine' && mine ? mine : moments.all;
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  const selected = shown.find((m) => m.ply === selectedPly) ?? shown[0] ?? null;

  const fenBefore = useMemo(() => {
    if (!selected) return null;
    return replayGame(initialFen, moves.slice(0, selected.ply - 1).map((m) => m.uci)).fen();
  }, [initialFen, moves, selected]);

  const scopeChoice = mine && (
    <div role="group" aria-label="Coups montrés" className="flex items-center">
      <button type="button" className="btn filter-choice" aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>
        Vos coups ({SIDE_NAME[ownerSide!]})
      </button>
      <button type="button" className="btn filter-choice" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
        Toute la partie
      </button>
    </div>
  );

  if (!selected || !fenBefore) {
    return (
      <Section label="Moments clés" action={scopeChoice}>
        <EmptyText>
          {moves.length ? 'Aucune imprécision ni erreur : rien n’a fait basculer la partie.' : 'Les moments clés apparaissent une fois la partie analysée.'}
        </EmptyText>
      </Section>
    );
  }

  const index = shown.indexOf(selected);
  const move = moves[selected.ply - 1];
  const nextMoment = shown[index + 1];

  return (
    <Section label="Moments clés" action={scopeChoice}>
      <p className="m-0 max-w-2xl text-[15px]" style={{ color: 'var(--text-2)' }}>
        Les coups qui ont fait basculer la partie. Pour chacun, cherchez le bon coup sur l'échiquier avant de voir la réponse.
      </p>
      <div className="-ml-2.5 flex flex-wrap gap-x-1.5 gap-y-0.5">
        {shown.map((m) => (
          <button key={m.ply} type="button" className="btn moment" aria-current={m.ply === selected.ply ? 'step' : undefined}
            onClick={() => setSelectedPly(m.ply)}>
            <ClassificationIcon classification={moves[m.ply - 1].classification} size={16} />
            <span className="tabular font-semibold">{moveLabel(moves[m.ply - 1])}</span>
            <span className="tabular" style={{ color: 'var(--muted)' }}>{formatChance(m.win_before)} → {formatChance(m.win_after)}</span>
          </button>
        ))}
      </div>
      <FindTheMove
        key={`${moves.length}-${moves[moves.length - 1]?.uci}-${scope}-${selected.ply}`}
        fen={fenBefore}
        side={selected.side}
        played={move}
        boardMaxWidth={440}
        previousUci={selected.ply > 1 ? moves[selected.ply - 2].uci : null}
        context={
          <div className="flex flex-col gap-1">
            <span className="section-label">Moment {index + 1} sur {shown.length}{selected.missed ? ' · occasion manquée' : ''}</span>
            <span className="text-[15px]">{chancesSentence(selected.side, selected.win_before, selected.win_after)}</span>
          </div>
        }
        next={
          <>
            {nextMoment && (
              <button type="button" className="btn btn-text" style={{ color: 'var(--accent)' }} onClick={() => setSelectedPly(nextMoment.ply)}>
                Moment suivant
                <ArrowRight size={20} strokeWidth={1.8} />
              </button>
            )}
            <button type="button" className="btn btn-text" onClick={() => onOpenPly(selected.ply - 1)}>
              Voir dans l'analyse
            </button>
          </>
        }
      />
    </Section>
  );
}
