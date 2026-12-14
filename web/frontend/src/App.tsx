/**
 * The app shell: header with the five tabs (Analyse, Rapport, Entraînement, Parties,
 * Profil) and the import progress overlays. Game state lives in useChessGame,
 * profiles in useProfiles; the views only read them and call their actions.
 *
 * Every view stays mounted (inactive ones are `hidden`), so a tab keeps its state,
 * e.g. the online games fetched in « Parties ».
 */
import { useMemo, useState } from 'react';
import { AppHeader, type Tab } from './components/AppHeader';
import { AnalysisProgressOverlay, BatchProgressOverlay } from './components/ProgressOverlay';
import { useChessGame } from './hooks/useChessGame';
import { useProfiles } from './hooks/useProfiles';
import { countPgnGames } from './lib/chess';
import { AnalysisView } from './views/AnalysisView';
import { GamesView } from './views/GamesView';
import { ProfileView } from './views/ProfileView';
import { ReportView } from './views/ReportView';
import { TrainingView } from './views/TrainingView';

function App() {
  const profiles = useProfiles();
  const game = useChessGame({
    profileUsername: profiles.activeProfileUsername,
    onProfileDataChanged: profiles.refreshActiveProfile,
  });
  const [tab, setTab] = useState<Tab>('analysis');

  /** One game → « Analyse »; several → « Parties », where the analysed games are listed. */
  const importPgn = async (text: string) => {
    const ok = await game.importGames(text);
    if (ok) setTab(countPgnGames(text) >= 2 ? 'games' : 'analysis');
  };

  const startNewGame = () => {
    setTab('analysis');
    void game.startNewGame();
  };

  const openPly = (ply: number) => {
    game.goToPly(ply);
    setTab('analysis');
  };

  /** A profile game, rebuilt from its stored moves, shown in « Analyse » at `ply`. */
  const openStoredGame = async (sourceKey: string, ply?: number) => {
    const username = profiles.activeProfileUsername;
    if (username && await game.openStoredGame(username, sourceKey, ply)) setTab('analysis');
  };

  // Every name the active profile plays under: its moves come first in the Rapport.
  const profile = profiles.activeProfileDetails?.profile;
  const ownerNames = useMemo(
    () => [profile?.username, profile?.chesscom_username, profile?.lichess_username]
      .filter((n): n is string => Boolean(n)).map((n) => n.trim().toLowerCase()),
    [profile?.username, profile?.chesscom_username, profile?.lichess_username],
  );

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader
        tab={tab}
        onTabChange={setTab}
        engineStatus={game.engineStatus}
        isBusy={game.isBusy}
        onNewGame={startNewGame}
        onImportPgn={(text) => void importPgn(text)}
      />

      <div hidden={tab !== 'analysis'} className="flex flex-1 flex-col">
        <AnalysisView game={game} onOpenReport={() => setTab('report')} />
      </div>
      <div hidden={tab !== 'report'} className="flex flex-1 flex-col">
        <ReportView game={game} ownerNames={ownerNames} onOpenPly={openPly} onBackToAnalysis={() => setTab('analysis')}
          profile={profile ? { username: profile.username, updatedAt: profile.updated_at } : null} />
      </div>
      <div hidden={tab !== 'training'} className="flex flex-1 flex-col">
        <TrainingView profiles={profiles} active={tab === 'training'}
          onOpenGame={(key, ply) => void openStoredGame(key, ply)} onShowProfile={() => setTab('profile')} />
      </div>
      <div hidden={tab !== 'games'} className="flex flex-1 flex-col">
        <GamesView game={game} profiles={profiles} onShowAnalysis={() => setTab('analysis')} onShowProfile={() => setTab('profile')}
          onOpenStoredGame={(key) => void openStoredGame(key)} />
      </div>
      <div hidden={tab !== 'profile'} className="flex flex-1 flex-col">
        <ProfileView profiles={profiles} />
      </div>

      {game.isBusy && game.analysisProgress !== null && <AnalysisProgressOverlay progress={game.analysisProgress} />}
      {game.batchActive && <BatchProgressOverlay progress={game.batchProgress} doneCount={game.batchResults?.length ?? 0} />}
    </div>
  );
}

export default App;
