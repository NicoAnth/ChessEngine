/**
 * « Toutes les erreurs »: every Imprécision, Erreur and Grosse erreur of the game,
 * in order, with the engine's move, the winning chances it cost, whether the
 * opponent punished it and how long it took. The profile owner's errors first
 * when the game is theirs; a row opens the move in « Analyse ».
 */
import { useState } from 'react';
import { SIDE_NAME, formatChance, formatDuration, moveLabel, type Side } from '../../lib/display';
import type { GameError, MoveInsight } from '../../lib/types';
import { MINUS } from '../../lib/utils';
import ClassificationIcon from '../ClassificationIcon';
import { EmptyText, Section } from '../Page';

type Props = {
  errors: GameError[];
  moves: MoveInsight[];
  ownerSide: Side | null;
  onOpenPly: (ply: number) => void;
};

type Scope = 'all' | Side;

export function ErrorList({ errors, moves, ownerSide, onOpenPly }: Props) {
  const [chosen, setChosen] = useState<Scope | null>(null);
  const scope: Scope = chosen ?? ownerSide ?? 'all';
  const shown = scope === 'all' ? errors : errors.filter((e) => e.side === scope);
  const options: { value: Scope; label: string }[] = [
    { value: 'all', label: 'Tous' }, { value: 'White', label: SIDE_NAME.White }, { value: 'Black', label: SIDE_NAME.Black },
  ];

  return (
    <Section
      label="Toutes les erreurs"
      action={
        <div role="group" aria-label="Camp" className="flex items-center">
          {options.map((o) => (
            <button key={o.value} type="button" className="btn filter-choice" aria-pressed={scope === o.value}
              onClick={() => setChosen(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      }
    >
      {shown.length === 0 ? (
        <EmptyText>Aucune imprécision ni erreur{scope === 'all' ? '' : ` pour les ${SIDE_NAME[scope]}`}.</EmptyText>
      ) : (
        <ul className="-mx-3 my-0 flex list-none flex-col p-0">
          {shown.map((e) => {
            const move = moves[e.ply - 1];
            if (!move) return null;
            const detail = [
              move.best_move && `Stockfish : ${move.best_move}`,
              `${formatChance(e.win_before)} → ${formatChance(e.win_after)}`,
              e.missed ? 'occasion manquée' : '',
              e.serious ? (e.punished ? 'punie' : 'non punie') : '',
              typeof move.time_spent === 'number' ? `joué en ${formatDuration(move.time_spent)}` : '',
            ].filter(Boolean).join(' · ');
            return (
              <li key={e.ply} className="list-row">
                <button type="button" className="btn flex min-h-14 w-full items-center gap-3 px-3 py-1.5 text-left"
                  aria-label={`${moveLabel(move)}, ${move.classification} : voir dans l'analyse`} onClick={() => onOpenPly(e.ply)}>
                  <ClassificationIcon classification={move.classification} size={20} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-semibold">{moveLabel(move)} <span className="font-normal" style={{ color: 'var(--muted)' }}>· {move.classification}</span></span>
                    <span className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{detail}</span>
                  </span>
                  <span className="tabular shrink-0 text-right text-[15px] font-semibold" title="Chances de gain perdues">
                    {MINUS}{Math.round(e.loss)} %
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
