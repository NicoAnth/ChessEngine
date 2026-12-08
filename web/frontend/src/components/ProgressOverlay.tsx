/**
 * Full-screen progress shown while an import is analysed (the app is busy, so the
 * page behind is dimmed). Calm on purpose: a --panel surface, a thin accent bar,
 * the last analysed move. No particles, pulsing rings or blinking dots.
 */
import type { ReactNode } from 'react';
import type { AnalysisProgress, BatchProgress } from '../lib/types';
import { CaissaLogo } from './CaissaLogo';
import ClassificationIcon from './ClassificationIcon';

function ProgressOverlay({ title, detail, fraction, children }: {
  title: string;
  detail: string;
  /** 0-1, or null while the total is not known yet. */
  fraction: number | null;
  children?: ReactNode;
}) {
  const percent = fraction === null ? null : Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(0, 0, 0, 0.55)' }}>
      <div role="status" aria-live="polite" className="flex w-full max-w-[440px] flex-col gap-5 rounded-[28px] p-10"
        style={{ background: 'var(--panel)' }}>
        <CaissaLogo className="h-12 w-12 object-contain" />
        <div className="flex flex-col gap-1">
          <h2 className="font-display m-0 text-[28px] font-bold leading-tight">{title}</h2>
          <span className="text-sm" style={{ color: 'var(--text-2)' }}>{detail}</span>
        </div>
        <div className="flex flex-col gap-2">
          <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--raise)' }}>
            <div className="h-full rounded-full" style={{
              width: `${percent ?? 0}%`, background: 'var(--accent)', transition: 'width 0.3s ease',
            }} />
          </div>
          <span className="tabular text-[13px]" style={{ color: 'var(--muted)' }}>
            {percent === null ? 'Préparation…' : `${percent} %`}
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The API counts plies (half-moves); players count full moves. */
function fullMoves(plies: number): number {
  return Math.ceil(plies / 2);
}

/** One game being imported: move counter and the last analysed move with its verdict. */
export function AnalysisProgressOverlay({ progress }: { progress: AnalysisProgress | null }) {
  const fraction = progress && progress.total ? progress.current / progress.total : null;
  return (
    <ProgressOverlay
      title="Analyse en cours"
      detail={progress ? `Coup ${fullMoves(progress.current)} sur ${fullMoves(progress.total)}` : 'Lecture de la partie…'}
      fraction={fraction}
    >
      {progress?.san && (
        <div className="flex items-center gap-2.5 text-[15px]">
          <span className="tabular" style={{ color: 'var(--muted)' }}>
            {fullMoves(progress.current)}{progress.side === 'Black' ? '…' : '.'}
          </span>
          <span className="font-semibold">{progress.san}</span>
          {progress.classification && (
            <>
              <ClassificationIcon classification={progress.classification} size={18} />
              <span style={{ color: 'var(--text-2)' }}>{progress.classification}</span>
            </>
          )}
        </div>
      )}
    </ProgressOverlay>
  );
}

/** Several games being imported: games done, then the current game's moves. */
export function BatchProgressOverlay({ progress, doneCount }: { progress: BatchProgress | null; doneCount: number }) {
  const fraction = progress && progress.gameTotal ? doneCount / progress.gameTotal : null;
  return (
    <ProgressOverlay
      title="Analyse des parties"
      detail={progress ? `${doneCount} partie${doneCount > 1 ? 's' : ''} sur ${progress.gameTotal} analysée${doneCount > 1 ? 's' : ''}` : 'Lecture du fichier…'}
      fraction={fraction}
    >
      {progress && (
        <div className="flex flex-col gap-0.5 text-[15px]">
          <span className="truncate font-semibold">{progress.gameLabel || `Partie ${progress.gameCurrent}`}</span>
          <span className="tabular text-[13px]" style={{ color: 'var(--muted)' }}>
            Position {progress.moveCurrent} sur {progress.moveTotal}
          </span>
        </div>
      )}
    </ProgressOverlay>
  );
}
