/**
 * Top of every page: logo and wordmark, the five tabs, the engine status as plain
 * text (no pill, no blinking dot), the theme switch, « Nouvelle partie » and the one
 * filled button, « Importer un PGN ».
 */
import { useRef, type ChangeEvent } from 'react';
import { Cpu, Moon, Sun, Upload } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';
import { CaissaLogo } from './CaissaLogo';
import type { EngineStatus } from '../lib/types';

export type Tab = 'analysis' | 'report' | 'training' | 'games' | 'profile';

const TABS: { id: Tab; label: string }[] = [
  { id: 'analysis', label: 'Analyse' },
  { id: 'report', label: 'Rapport' },
  { id: 'training', label: 'Entraînement' },
  { id: 'games', label: 'Parties' },
  { id: 'profile', label: 'Profil' },
];

const ENGINE_TEXT: Record<EngineStatus, string> = {
  checking: 'Connexion à Stockfish…',
  ready: 'Stockfish prêt',
  offline: 'Stockfish indisponible',
};

type Props = {
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  engineStatus: EngineStatus;
  isBusy: boolean;
  onNewGame: () => void;
  /** Text of the chosen .pgn file (one game or several). */
  onImportPgn: (pgnText: string) => void;
};

const ICON = { size: 20, strokeWidth: 1.8 } as const;

export function AppHeader({ tab, onTabChange, engineStatus, isBusy, onNewGame, onImportPgn }: Props) {
  const { isDark, toggleTheme } = useTheme();
  const fileInput = useRef<HTMLInputElement>(null);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again must re-trigger the import
    if (file) onImportPgn(await file.text());
  };

  return (
    <header className="flex flex-wrap items-center gap-x-7 gap-y-2 px-8 py-5">
      <div className="flex items-center gap-3">
        <CaissaLogo className="h-10 w-10 object-contain" />
        <span className="font-display text-[22px] font-bold">Caissa</span>
      </div>

      <nav aria-label="Navigation principale" className="flex flex-wrap items-center">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="btn nav-tab"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => onTabChange(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="inline-flex items-center gap-2 pr-2 text-sm" style={{ color: 'var(--text-2)' }} role="status">
          <Cpu {...ICON} aria-hidden="true" />
          {ENGINE_TEXT[engineStatus]}
        </span>
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Changer de thème"
          title={isDark ? 'Passer au thème clair' : 'Passer au thème sombre'}
          onClick={toggleTheme}
        >
          {isDark ? <Sun {...ICON} /> : <Moon {...ICON} />}
        </button>
        <button type="button" className="btn btn-text" disabled={isBusy} onClick={onNewGame}>
          Nouvelle partie
        </button>
        <input ref={fileInput} type="file" accept=".pgn,text/plain" className="hidden" onChange={handleFile} />
        <button type="button" className="btn btn-accent" disabled={isBusy} onClick={() => fileInput.current?.click()}>
          <Upload {...ICON} />
          Importer un PGN
        </button>
      </div>
    </header>
  );
}
