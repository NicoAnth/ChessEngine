/**
 * « À vous de jouer »: a position where a move went wrong, to solve on the board.
 * Each try is judged by the backend exactly like a game move (POST /position/attempt):
 * a Meilleur coup, Super coup or Excellent solves it; otherwise the try is
 * explained and the piece goes back. The hint first names the motif to look for
 * (`motifHint`, when the error has one), then rings the piece to play; the
 * solution draws the engine's move and its line, then what the game move allowed.
 *
 * The outcome rates the exercise for the spaced repetition: `good` when found at
 * once, `hard` after a wrong try or the hint, `again` when the solution was shown.
 * Used by the Rapport's key moments and by every Entraînement card; give it a
 * `key` per exercise so its state starts over.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { Eye, Lightbulb } from 'lucide-react';
import { api } from '../../lib/api';
import { uciToMove } from '../../lib/chess';
import { SOLVED_CLASSIFICATIONS, getClassificationColor } from '../../lib/classifications';
import { SIDE_NAME, moveLabel, numberedLine, type Side } from '../../lib/display';
import type { MoveInsight, ReviewRating } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';
import { TrainingBoard } from '../board/TrainingBoard';

type Props = {
  /** Position before the move to find. */
  fen: string;
  side: Side;
  /** The move played in the game (the error): recognised, and its refutation shown. */
  played: MoveInsight;
  /** The opponent's move that led to the position, highlighted on the board. */
  previousUci?: string | null;
  /** Shown above the prompt (where the position comes from). */
  context?: ReactNode;
  /** Called once, when the exercise is solved or its solution shown. */
  onFinish?: (rating: ReviewRating) => void;
  /** Shown once the exercise is over (e.g. « Carte suivante »). */
  next?: ReactNode;
  /** Largest board width, in pixels. */
  boardMaxWidth?: number;
  /** First hint, before the piece: the motif to look for (« Cherchez une fourchette. »). */
  motifHint?: string;
};

type Status = 'thinking' | 'checking' | 'solved' | 'shown';
type Attempt = { uci: string; san: string; text: string; classification?: string };

const ICON = { size: 20, strokeWidth: 1.8 } as const;

function isSolved(insight: MoveInsight): boolean {
  return insight.player_move_rank === 0 || SOLVED_CLASSIFICATIONS.includes(insight.classification);
}

/** Why a try does not solve the position, in one sentence. */
function tryText(san: string, insight: MoveInsight | null, isGameMove: boolean): string {
  if (isGameMove) return `${san} est le coup joué dans la partie. Cherchez mieux.`;
  if (!insight) return `${san} n'est pas le coup de Stockfish (moteur indisponible pour juger ce coup).`;
  if (insight.classification === 'Bon coup') return `${san} est un bon coup, mais il y a plus fort.`;
  return `${san} serait ${insight.classification === 'Imprécision' ? 'une imprécision' : insight.classification === 'Erreur' ? 'une erreur' : 'une grosse erreur'}.`;
}

export function FindTheMove({ fen, side, played, previousUci, context, onFinish, next, boardMaxWidth = 540, motifHint }: Props) {
  const [status, setStatus] = useState<Status>('thinking');
  const [shownFen, setShownFen] = useState(fen);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  // 0 = no hint, 1 = the motif (when there is one), 2 = the piece to play.
  const [hintLevel, setHintLevel] = useState(0);
  const hint = hintLevel > 0;
  const pieceShown = hintLevel >= 2 || (hintLevel === 1 && !motifHint);
  const [found, setFound] = useState<MoveInsight | null>(null);

  const best = played.lines?.[0] ?? null;
  const bestUci = played.best_move_uci || best?.uci[0] || '';
  const orientation = side === 'White' ? 'white' : 'black';
  const over = status === 'solved' || status === 'shown';

  const finish = (end: Status, rating: ReviewRating) => {
    setStatus(end);
    onFinish?.(rating);
  };

  const afterMove = (uci: string): string | null => {
    try {
      const board = new Chess(fen);
      board.move(uciToMove(uci));
      return board.fen();
    } catch {
      return null;
    }
  };

  const sanOf = (uci: string) => {
    try {
      return new Chess(fen).move(uciToMove(uci)).san;
    } catch {
      return uci;
    }
  };

  const wrong = (attempt: Attempt) => {
    setAttempts((list) => [...list, attempt]);
    setShownFen(fen);
    setStatus('thinking');
  };

  const tryMove = (uci: string): boolean => {
    if (status !== 'thinking') return false;
    const after = afterMove(uci);
    if (!after) return false;
    const san = sanOf(uci);
    if (uci === played.uci) {
      setAttempts((list) => [...list, { uci, san, text: tryText(san, null, true), classification: played.classification }]);
      return false;
    }
    setShownFen(after);
    setStatus('checking');
    api.attempt(fen, uci)
      .then((insight) => {
        if (isSolved(insight)) {
          setFound(insight);
          finish('solved', attempts.length === 0 && !hint ? 'good' : 'hard');
        } else {
          wrong({ uci, san, text: tryText(san, insight, false), classification: insight.classification });
        }
      })
      .catch(() => {
        // No engine: only the engine's own choice can be recognised.
        if (uci === bestUci) {
          finish('solved', attempts.length === 0 && !hint ? 'good' : 'hard');
        } else {
          wrong({ uci, san, text: tryText(san, null, false) });
        }
      });
    return true;
  };

  const showSolution = () => {
    setShownFen(fen);
    finish('shown', 'again');
  };

  const line = useMemo(() => (best ? numberedLine(fen, best.san) : played.best_move ?? ''), [best, fen, played.best_move]);
  const refutation = played.refutation?.san.length
    ? numberedLine(afterMove(played.uci) ?? fen, played.refutation.san)
    : '';

  return (
    <div className="grid items-start gap-x-10 gap-y-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))' }}>
      <div className="mx-auto w-full" style={{ maxWidth: boardMaxWidth }}>
        <TrainingBoard
          fen={shownFen}
          orientation={orientation}
          canMove={status === 'thinking'}
          lastMoveUci={over && status === 'solved' && found ? found.uci : status === 'checking' ? null : previousUci}
          hintSquare={pieceShown && !over && bestUci ? bestUci.slice(0, 2) : null}
          arrowUci={status === 'shown' ? bestUci : null}
          onMove={tryMove}
        />
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        {context}
        <div className="flex flex-col gap-1.5">
          <span className="font-display text-[28px] font-bold leading-tight">
            {over ? (status === 'solved' ? 'Trouvé !' : 'La solution') : `Les ${SIDE_NAME[side]} jouent`}
          </span>
          <span className="text-[15px]" style={{ color: 'var(--text-2)' }}>
            Dans la partie : <span className="font-semibold" style={{ color: getClassificationColor(played.classification) }}>
              {moveLabel(played)}
            </span>, {played.classification.toLowerCase()}. Trouvez mieux.
          </span>
        </div>

        {attempts.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-live="polite">
            {attempts.map((a, i) => (
              <li key={`${a.uci}-${i}`} className="flex items-start gap-2.5 text-[15px]">
                {a.classification && <ClassificationIcon classification={a.classification} size={18} style={{ marginTop: 2 }} />}
                <span>{a.text}</span>
              </li>
            ))}
          </ul>
        )}

        {status === 'checking' && <p className="m-0 text-[15px]" style={{ color: 'var(--muted)' }} role="status">Stockfish vérifie votre coup…</p>}
        {hint && !over && motifHint && <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>Indice : {motifHint}</p>}
        {pieceShown && !over && <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>Indice : la pièce à jouer est entourée.</p>}

        {over && (
          <div className="flex flex-col gap-3" aria-live="polite">
            {status === 'solved' && found && (
              <p className="m-0 flex items-center gap-2.5 text-[15px] font-semibold">
                <ClassificationIcon classification={found.classification} size={20} />
                {sanOf(found.uci)} : {found.player_move_rank === 0 ? 'le coup de Stockfish' : found.classification.toLowerCase()}.
              </p>
            )}
            {line && (
              <p className="m-0 text-[15px]">
                <span style={{ color: 'var(--muted)' }}>{status === 'solved' && found?.player_move_rank === 0 ? 'La suite : ' : 'Stockfish jouait : '}</span>
                <span className="tabular font-semibold">{line}</span>
              </p>
            )}
            {refutation && (
              <p className="m-0 text-[15px]">
                <span style={{ color: 'var(--muted)' }}>Après {played.san}, l'adversaire avait : </span>
                <span className="tabular font-semibold">{refutation}</span>
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!over && (
            <>
              <button type="button" className="btn btn-text" disabled={pieceShown || !bestUci || status !== 'thinking'}
                onClick={() => setHintLevel((level) => (motifHint ? level + 1 : 2))}>
                <Lightbulb {...ICON} />
                {hint && !pieceShown ? 'Indice suivant' : 'Indice'}
              </button>
              <button type="button" className="btn btn-text" disabled={status !== 'thinking'} onClick={showSolution}>
                <Eye {...ICON} />
                Voir la solution
              </button>
            </>
          )}
          {over && next}
        </div>
      </div>
    </div>
  );
}
