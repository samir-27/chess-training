import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, Lightbulb, RotateCcw } from 'lucide-react';
import { isExpectedPuzzleMove, playPuzzleMove } from '../../services/puzzleMoveService.js';

function createChess(fen) {
  try {
    return new Chess(fen);
  } catch {
    return null;
  }
}

function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function PuzzleSolver({
  puzzle,
  positionLabel,
  onBack,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
  isSolved = false,
  compact = false,
  compactPanel = null,
  onSolved,
  onRevealed
}) {
  const [game, setGame] = useState(() => createChess(puzzle.fen));
  const [moveIndex, setMoveIndex] = useState(0);
  const [orientation] = useState(() => puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white');
  const [boardWidth, setBoardWidth] = useState(480);
  const [container, setContainer] = useState(null);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [squareStyles, setSquareStyles] = useState({});
  const [hintStep, setHintStep] = useState(0);
  const [mistakes, setMistakes] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [isAnimating, setIsAnimating] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [elapsedMs, setElapsedMs] = useState(0);
  const timerRef = useRef(null);
  const startTimeRef = useRef(Date.now());
  const recordedRef = useRef(false);
  const solution = useMemo(() => puzzle.solution || [], [puzzle]);

  useEffect(() => {
    if (!container) return undefined;
    const resize = () => setBoardWidth(Math.min(container.clientWidth || 480, 560));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [container]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!isComplete) setElapsedMs(Date.now() - startTimeRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [isComplete]);

  const recordAttempt = useCallback((solved, revealed) => {
    if (recordedRef.current) return;
    recordedRef.current = true;
    const result = {
      puzzleId: puzzle.id,
      solved,
      revealed,
      durationMs: Date.now() - startTimeRef.current,
      mistakes,
      moveCount: moveIndex
    };
    if (solved) onSolved?.(result);
    if (revealed) onRevealed?.(result);
  }, [puzzle.id, mistakes, moveIndex, onSolved, onRevealed]);

  const showError = useCallback((message) => {
    setLoadError(message);
    setFeedback(message);
  }, []);

  const complete = useCallback(() => {
    setIsComplete(true);
    setShowDetails(true);
    setIsAnimating(false);
    setFeedback('Puzzle solved.');
    recordAttempt(true, false);
  }, [recordAttempt]);

  const playSolutionFrom = useCallback((startGame, startIndex, revealed) => {
    setIsRevealed(revealed);
    setShowDetails(true);
    setIsAnimating(true);
    setFeedback('Showing the complete solution…');
    let replayIndex = startIndex;
    const replay = () => {
      if (replayIndex >= solution.length) {
        setIsAnimating(false);
        setIsComplete(true);
        setFeedback(revealed ? 'Solution revealed.' : 'Puzzle solved.');
        if (revealed) recordAttempt(false, true);
        else recordAttempt(true, false);
        return;
      }
      try {
        const san = solution[replayIndex];
        const move = playPuzzleMove(startGame, san, puzzle.solutionUci?.[replayIndex]);
        if (!move) throw new Error(`Invalid solution move: ${san}`);
        setGame(new Chess(startGame.fen()));
        setMoveIndex(replayIndex + 1);
        replayIndex += 1;
        timerRef.current = setTimeout(replay, 350);
      } catch (error) {
        setIsAnimating(false);
        showError(error.message || 'The puzzle solution could not be replayed.');
      }
    };
    replay();
  }, [solution, puzzle.solutionUci, recordAttempt, showError]);

  const makeMove = useCallback((from, to) => {
    if (!game || isComplete || isAnimating || isRevealed) return false;
    const nextGame = new Chess(game.fen());
    let move;
    try {
      move = nextGame.move({ from, to, promotion: 'q' });
    } catch {
      return false;
    }
    if (!move) return false;

    const expected = solution[moveIndex];
    const expectedUci = puzzle.solutionUci?.[moveIndex] || '';
    if (!isExpectedPuzzleMove(game, expected, move, expectedUci)) {
      const mistake = { played: move.san, expected: expected || 'No move expected' };
      setMistakes((previous) => [...previous, mistake]);
      setFeedback('That move is legal, but it does not match the solution. Try again.');
      setSelectedSquare(null);
      setSquareStyles({});
      return false;
    }

    setGame(nextGame);
    setFeedback('');
    setSelectedSquare(null);
    setSquareStyles({});
    const replyIndex = moveIndex + 1;
    if (replyIndex >= solution.length) {
      setMoveIndex(replyIndex);
      complete();
      return true;
    }

    setIsAnimating(true);
    timerRef.current = setTimeout(() => {
      try {
        const replyGame = new Chess(nextGame.fen());
        const reply = playPuzzleMove(replyGame, solution[replyIndex], puzzle.solutionUci?.[replyIndex]);
        if (!reply) throw new Error(`Invalid opponent reply: ${solution[replyIndex]}`);
        setGame(replyGame);
        setMoveIndex(replyIndex + 1);
        setSquareStyles({
          [reply.from]: { backgroundColor: 'rgba(251, 191, 36, 0.35)' },
          [reply.to]: { backgroundColor: 'rgba(251, 191, 36, 0.58)' }
        });
        setIsAnimating(false);
        if (replyIndex + 1 >= solution.length) complete();
      } catch (error) {
        setIsAnimating(false);
        showError(error.message || 'The opponent reply could not be played.');
      }
    }, 350);
    return true;
  }, [game, isComplete, isAnimating, isRevealed, solution, moveIndex, puzzle.solutionUci, complete, showError]);

  const onSquareClick = (square) => {
    if (!game || isComplete || isAnimating || isRevealed) return;
    const piece = game.get(square);
    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        setSquareStyles({});
      } else if (piece?.color === game.turn()) {
        setSelectedSquare(square);
      } else {
        makeMove(selectedSquare, square);
      }
      return;
    }
    if (piece?.color === game.turn()) {
      const destinations = game.moves({ square, verbose: true });
      setSelectedSquare(square);
      setSquareStyles({
        [square]: { boxShadow: 'inset 0 0 0 3px #FBBF24' },
        ...Object.fromEntries(destinations.map((move) => [move.to, {
          background: move.captured
            ? 'radial-gradient(circle, rgba(239,68,68,.55) 25%, transparent 26%)'
            : 'radial-gradient(circle, rgba(251,191,36,.55) 22%, transparent 23%)',
          borderRadius: '50%'
        }]))
      });
    }
  };

  const handleHint = () => {
    if (!game || isComplete || isAnimating) return;
    if (hintStep === 0) {
      setFeedback(puzzle.hint || 'Look for the most forcing continuation.');
      setHintStep(1);
      return;
    }
    const expectedSan = solution[moveIndex];
    const expectedUci = puzzle.solutionUci?.[moveIndex];
    try {
      const expected = expectedUci
        ? {
            from: expectedUci.slice(0, 2),
            to: expectedUci.slice(2, 4)
          }
        : playPuzzleMove(new Chess(game.fen()), expectedSan);
      if (!expected) throw new Error('No current solution move is available.');
      setSquareStyles({
        [expected.from]: { boxShadow: 'inset 0 0 0 4px #FBBF24', backgroundColor: 'rgba(251,191,36,.25)' }
      });
      setFeedback('The highlighted square contains the piece to move.');
      setHintStep(2);
    } catch (error) {
      showError(error.message || 'Could not highlight the solution move.');
    }
  };

  const handleRetry = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const freshGame = createChess(puzzle.fen);
    if (!freshGame) {
      showError('This puzzle has an invalid starting position.');
      return;
    }
    setGame(freshGame);
    setMoveIndex(0);
    setSelectedSquare(null);
    setSquareStyles({});
    setHintStep(0);
    setMistakes([]);
    setFeedback('');
    setIsAnimating(false);
    setIsComplete(false);
    setIsRevealed(false);
    setShowDetails(false);
    setLoadError('');
    recordedRef.current = false;
    startTimeRef.current = Date.now();
    setElapsedMs(0);
  };

  if (!game) {
    return <div className="p-6 rounded-xl bg-[#242424] border border-[#333333] text-rose-300">This puzzle has an invalid FEN and cannot be played.</div>;
  }

  const orientationLabel = orientation === 'white' ? 'White to move' : 'Black to move';
  const shownDescription = showDetails
    ? puzzle.description
    : 'Find the best tactical continuation. Solve it before revealing the theme and solution.';

  return (
    <section className={`mx-auto text-white ${compact ? 'max-w-none' : 'max-w-6xl'}`}>
      {!compact && <header className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#333333] pb-4">
        <div className="flex items-center gap-3">
          {onBack && <button type="button" onClick={onBack} className="rounded-lg border border-[#333333] bg-[#242424] p-2 text-[#D4D4D4] hover:text-white" aria-label="Back to puzzles"><ArrowLeft size={17} /></button>}
          <div>
            <p className="text-xs uppercase tracking-widest text-[#FBBF24]">{positionLabel || 'Tactical puzzle'}</p>
            <h1 className="mt-1 text-xl font-bold">{puzzle.title} {isSolved && <span className="text-sm font-semibold text-[#10B981]">Solved ✓</span>}</h1>
          </div>
        </div>
        <div className="flex gap-2">
          {onPrevious && <button type="button" onClick={onPrevious} disabled={!hasPrevious} className="rounded-lg border border-[#333333] bg-[#242424] p-2 text-[#D4D4D4] disabled:opacity-40" aria-label="Previous puzzle"><ChevronLeft size={18} /></button>}
          {onNext && <button type="button" onClick={onNext} disabled={!hasNext} className="rounded-lg border border-[#333333] bg-[#242424] p-2 text-[#D4D4D4] disabled:opacity-40" aria-label="Next puzzle"><ChevronRight size={18} /></button>}
        </div>
      </header>}

      <div className={`grid items-start ${compact ? 'gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(300px,.78fr)]' : 'gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,.85fr)]'}`}>
        <div className="min-w-0">
          <div className={`mb-1 flex items-center justify-between gap-2 text-xs text-[#D4D4D4] ${compact ? 'min-h-6' : 'mb-2'}`}>
            <span className="truncate">{compact ? `${positionLabel || puzzle.title} · ${isSolved ? 'Solved ✓' : ''}` : orientationLabel}</span>
            <span className="shrink-0">{orientationLabel} · {formatDuration(elapsedMs)}</span>
          </div>
          <div
            ref={setContainer}
            className={`mx-auto w-full overflow-hidden rounded-lg border border-[#333333] shadow-xl ${compact ? 'max-w-full lg:max-w-[min(520px,calc(100vh-210px))]' : 'max-w-[560px]'}`}
            style={compact ? { maxWidth: 'min(100%, 520px, calc(100vh - 210px))' } : undefined}
          >
            <Chessboard
              position={game.fen()}
              boardOrientation={orientation}
              boardWidth={boardWidth}
              customDarkSquareStyle={{ backgroundColor: '#4B7399' }}
              customLightSquareStyle={{ backgroundColor: '#EAE9D2' }}
              customSquareStyles={squareStyles}
              arePiecesDraggable={!isComplete && !isAnimating && !isRevealed}
              isDraggablePiece={({ piece }) => piece?.[0] === game.turn() && !isComplete && !isAnimating && !isRevealed}
              onPieceDrop={makeMove}
              onSquareClick={onSquareClick}
              animationDuration={180}
              autoPromoteToQueen
            />
          </div>
        </div>

        <aside className="space-y-3">
          {compactPanel}
          {feedback && (
            <div aria-live="polite" className={`rounded-lg border p-3 text-sm ${loadError ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : isComplete ? 'border-[#10B981]/40 bg-[#10B981]/10 text-emerald-200' : 'border-[#333333] bg-[#131313] text-[#D4D4D4]'}`}>
              {feedback}
            </div>
          )}
          <div className="space-y-2 rounded-xl border border-[#333333] bg-[#242424] p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">Exercise</h2>
            <p className="text-sm leading-relaxed text-[#F5F5F5]">{shownDescription}</p>
            <div className="flex gap-2 text-xs">
              <span className="rounded-md bg-[#131313] px-2 py-1 text-[#D4D4D4]">Mistakes {mistakes.length}</span>
              {puzzle.rating && <span className="rounded-md bg-[#131313] px-2 py-1 text-[#D4D4D4]">Rating {puzzle.rating}</span>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handleHint} disabled={isComplete || isAnimating} className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-3 text-sm text-[#FBBF24] disabled:opacity-50"><Lightbulb size={16} /> Hint {hintStep > 0 ? `${hintStep}/2` : ''}</button>
            <button type="button" onClick={() => playSolutionFrom(new Chess(puzzle.fen), 0, true)} disabled={isComplete || isAnimating} className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-[#D4D4D4] disabled:opacity-50"><Eye size={16} /> Show solution</button>
            <button type="button" onClick={handleRetry} className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-[#D4D4D4]">{isSolved ? 'Practice Again' : <><RotateCcw size={16} /> Retry</>}</button>
            {onNext && <button type="button" onClick={onNext} disabled={!hasNext} className="flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#10B981] px-3 text-sm font-bold text-[#071B15] disabled:opacity-40"><ChevronRight size={16} /> Next Exercise</button>}
          </div>

          <div className={`rounded-xl border border-[#333333] bg-[#242424] p-3 ${compact ? 'h-32 overflow-y-auto' : ''}`}>
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">{showDetails ? 'Solution line' : 'Exercise'}</h2>
            {showDetails ? (
              <>
                <p className="text-sm leading-relaxed text-white">{puzzle.description}</p>
                <p className="mt-2 text-sm leading-relaxed text-white">{solution.join(' ') || 'No solution moves available.'}</p>
                {Array.isArray(puzzle.themes) && puzzle.themes.length > 0 && <p className="mt-2 text-xs text-[#10B981]">{puzzle.themes.join(' · ')}</p>}
              </>
            ) : <p className="text-sm leading-relaxed text-[#D4D4D4]">{shownDescription}</p>}
          </div>

          {mistakes.length > 0 && !compact && (
            <div className="rounded-xl border border-[#333333] bg-[#131313] p-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#A3A3A3]">Mistake review</h2>
              <ul className="space-y-1 text-xs text-[#D4D4D4]">
                {mistakes.map((mistake, index) => <li key={`${index}-${mistake.played}`}>Played {mistake.played}; expected {mistake.expected}</li>)}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
