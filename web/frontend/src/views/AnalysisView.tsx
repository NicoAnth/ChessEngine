/**
 * « Analyse » tab, the main page: the board column (players, eval bar, board, eval
 * chart, controls) and the analysis panel (opening, evaluation, last move verdict,
 * accuracy, move list). Layout of the validated mockup: the panel is a lighter
 * surface with a rounded top-left corner; it wraps under the board on narrow screens.
 */
import { useMemo } from 'react';
import type { ChessGame } from '../hooks/useChessGame';
import { SIDE_NAME, openingStatus, playerName, type Side } from '../lib/display';
import { AccuracySummary } from '../components/analysis/AccuracySummary';
import { EvalChart } from '../components/analysis/EvalChart';
import { EvalReadout } from '../components/analysis/EvalReadout';
import { GameHeading } from '../components/analysis/GameHeading';
import { LastMoveVerdict } from '../components/analysis/LastMoveVerdict';
import { MoveList } from '../components/analysis/MoveList';
import { BoardControls } from '../components/board/BoardControls';
import { EvalBar } from '../components/board/EvalBar';
import { GameBoard } from '../components/board/GameBoard';
import { PlayerLine } from '../components/board/PlayerLine';

type Props = {
  game: ChessGame;
  onOpenReport: () => void;
};

/** Board + its column never get taller than the window (header and player lines included). */
const BOARD_COLUMN_MAX_WIDTH = 'clamp(440px, calc(100vh - 150px), 680px)';

export function AnalysisView({ game, onOpenReport }: Props) {
  const flipped = game.boardOrientation === 'black';
  const insight = game.currentPly > 0 ? game.moveInsights[game.currentPly - 1] ?? null : null;
  const opening = useMemo(
    () => openingStatus(game.moveInsights, game.currentPly, game.lastOpening),
    [game.moveInsights, game.currentPly, game.lastOpening],
  );
  const hasStats = Boolean(game.whiteStats.total_moves || game.blackStats.total_moves);

  const playerLine = (side: Side) => {
    const elo = side === 'White' ? game.gameInfo?.whiteElo : game.gameInfo?.blackElo;
    const name = playerName(game.gameInfo, side);
    // An unknown player is already shown as « Blancs » / « Noirs »: don't repeat the side.
    const sideLabel = name === SIDE_NAME[side] ? null : SIDE_NAME[side];
    return (
      <PlayerLine
        name={name}
        detail={[sideLabel, elo].filter(Boolean).join(' · ')}
        toMove={!game.isGameOver && game.turn === side}
      />
    );
  };

  return (
    <main className="flex flex-1 flex-wrap items-stretch">
      <section aria-label="Échiquier" className="min-w-0 px-8 pb-10 pt-2" style={{ flex: '999 1 600px' }}>
        <div className="mx-auto flex flex-col gap-5" style={{ maxWidth: BOARD_COLUMN_MAX_WIDTH }}>
          <div className="flex flex-col gap-3">
            {playerLine(flipped ? 'White' : 'Black')}
            <div className="flex items-stretch gap-3">
              <EvalBar score={game.displayedAnalysisScore} flipped={flipped} />
              <GameBoard
                fen={game.fen}
                orientation={game.boardOrientation}
                insight={insight}
                isReviewMode={game.isReviewMode}
                needsPromotionChoice={game.needsPromotionChoice}
                onMove={game.makeMove}
              />
            </div>
            {playerLine(flipped ? 'Black' : 'White')}
          </div>

          <div className="pl-[22px]">
            <EvalChart
              insights={game.moveInsights}
              evalChart={game.evalChart}
              currentPly={game.currentPly}
              onSelectPly={game.goToPly}
            />
          </div>

          <BoardControls
            currentPly={game.currentPly}
            maxPly={game.maxPly}
            isBusy={game.isBusy}
            onGoToPly={game.goToPly}
            onFlip={game.flipBoard}
            onUndo={game.undoMove}
            onEngineMove={game.playComputerMove}
          />
        </div>
      </section>

      <aside
        aria-label="Analyse"
        className="flex min-w-0 flex-col gap-8 p-10"
        style={{ flex: '1 1 520px', borderRadius: '32px 0 0 0', background: 'var(--panel)' }}
      >
        <GameHeading
          gameInfo={game.gameInfo}
          opening={opening}
          hasMoves={game.moveInsights.length > 0}
          error={game.analysisError}
        />
        <div className="grid gap-x-6 gap-y-7" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
          <EvalReadout
            score={game.displayedAnalysisScore}
            depth={game.displayedAnalysisDepth}
            bestMoveUci={game.displayedAnalysisBestMove}
            fen={game.fen}
            engineStatus={game.engineStatus}
            isReviewMode={game.isReviewMode}
          />
          <LastMoveVerdict insight={insight} />
        </div>
        {hasStats && <AccuracySummary gameInfo={game.gameInfo} whiteStats={game.whiteStats} blackStats={game.blackStats} />}
        <MoveList
          insights={game.moveInsights}
          currentPly={game.currentPly}
          onSelectPly={game.goToPly}
          onOpenReport={onOpenReport}
        />
      </aside>
    </main>
  );
}
