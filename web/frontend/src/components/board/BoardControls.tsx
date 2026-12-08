import type { ReactNode } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, SkipBack, SkipForward, Undo2, Zap } from 'lucide-react';

type Props = {
  currentPly: number;
  maxPly: number;
  isBusy: boolean;
  onGoToPly: (ply: number) => void;
  onFlip: () => void;
  onUndo: () => void;
  onEngineMove: () => void;
};

const ICON = { size: 20, strokeWidth: 1.8 } as const;

/** Under the board: step through the game (left), then flip / undo / engine move (right). */
export function BoardControls({ currentPly, maxPly, isBusy, onGoToPly, onFlip, onUndo, onEngineMove }: Props) {
  const atStart = currentPly <= 0;
  const atEnd = currentPly >= maxPly;
  return (
    <div className="flex flex-wrap items-center gap-1 pl-[22px]">
      <IconButton label="Début de la partie" disabled={atStart} onClick={() => onGoToPly(0)}><SkipBack {...ICON} /></IconButton>
      <IconButton label="Coup précédent" disabled={atStart} onClick={() => onGoToPly(currentPly - 1)}><ChevronLeft {...ICON} /></IconButton>
      <IconButton label="Coup suivant" disabled={atEnd} onClick={() => onGoToPly(currentPly + 1)}><ChevronRight {...ICON} /></IconButton>
      <IconButton label="Fin de la partie" disabled={atEnd} onClick={() => onGoToPly(maxPly)}><SkipForward {...ICON} /></IconButton>
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <IconButton label="Retourner l'échiquier" onClick={onFlip}><ArrowDownUp {...ICON} /></IconButton>
        <IconButton label="Annuler le dernier coup" disabled={isBusy || maxPly === 0} onClick={onUndo}><Undo2 {...ICON} /></IconButton>
        <button type="button" className="btn btn-text" style={{ color: 'var(--accent)' }} disabled={isBusy} onClick={onEngineMove}>
          <Zap {...ICON} />
          Coup du moteur
        </button>
      </div>
    </div>
  );
}

function IconButton({ label, disabled, onClick, children }: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="btn btn-icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
