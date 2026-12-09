import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import PuzzleSolver from '../../components/puzzles/PuzzleSolver.jsx';
import { PUZZLE_DIFFICULTIES } from '../../data/puzzleTaxonomy.js';
import {
  getPuzzleCategory,
  getPuzzleCategoryCounts,
  getPuzzleCategoryState,
  getPuzzleProgress,
  getPuzzleResumeIndex,
  isPuzzleSolved,
  loadPuzzleCategory,
  markPuzzleSolved,
  recordLastPuzzle,
  setPuzzleCategoryFilter
} from '../../services/puzzleService.js';

function CategoryHub() {
  const [difficulty, setDifficulty] = useState('All');
  const categories = useMemo(() => getPuzzleCategoryCounts(difficulty), [difficulty]);

  return (
    <div className="mx-auto max-w-7xl text-white">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#FBBF24]">Tactical training</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">Puzzle Categories</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#A3A3A3]">Build pattern recognition one tactical theme at a time. Your solved progress is saved on this device.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter puzzle difficulty">
          {PUZZLE_DIFFICULTIES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setDifficulty(item)}
              aria-pressed={difficulty === item}
              className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition-colors ${difficulty === item ? 'border-[#FBBF24] bg-[#FBBF24] text-[#171717]' : 'border-[#333333] bg-[#242424] text-[#D4D4D4] hover:border-[#666]'}`}
            >
              {item}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => {
          const percent = category.total ? Math.round((category.solved / category.total) * 100) : 0;
          return (
            <article key={category.id} className="flex min-h-56 flex-col rounded-xl border border-[#333333] bg-[#242424] p-5 shadow-[0_8px_24px_rgba(0,0,0,.18)]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-bold">{category.label}</h2>
                <span className="rounded-md border border-[#333333] bg-[#131313] px-2 py-1 font-mono text-xs text-[#FBBF24]">{category.count}</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#A3A3A3]">{category.description}</p>
              <div className="mt-auto pt-5">
                <div className="mb-2 flex justify-between text-xs text-[#D4D4D4]">
                  <span>Solved {category.solved} / {category.total}</span>
                  <span>{percent}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#131313]" role="progressbar" aria-label={`${category.label} solved progress`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-[#10B981] transition-[width]" style={{ width: `${percent}%` }} />
                </div>
                <Link
                  to={`/puzzles/${category.id}`}
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[#FBBF24] px-4 text-sm font-bold text-[#171717] transition hover:brightness-110"
                >
                  Solve
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function CategorySolver({ categoryId }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const category = getPuzzleCategory(categoryId);
  const [puzzles, setPuzzles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [progressVersion, setProgressVersion] = useState(0);
  const [filter, setFilter] = useState(() => getPuzzleCategoryState(categoryId).filter || 'all');
  const [jumpTo, setJumpTo] = useState('');
  const requestedPuzzleId = searchParams.get('puzzleId');
  const solvedIds = useMemo(() => new Set(
    getPuzzleCategoryState(categoryId).solvedIds.map(String)
  ), [categoryId, progressVersion]);
  const categoryComplete = puzzles.length > 0 && puzzles.every((item) => isPuzzleSolved(item.id));
  const filteredPuzzles = useMemo(() => puzzles.filter((item) => {
    const solved = isPuzzleSolved(item.id) || solvedIds.has(String(item.id));
    if (filter === 'unsolved') return !solved;
    if (filter === 'solved') return solved;
    return true;
  }), [puzzles, filter, solvedIds]);
  const selectedIndex = useMemo(() => {
    if (!filteredPuzzles.length) return -1;
    const requestedIndex = filteredPuzzles.findIndex((item) => String(item.id) === requestedPuzzleId);
    if (requestedIndex >= 0) return requestedIndex;
    const resumeIndex = getPuzzleResumeIndex(categoryId, puzzles);
    const resumeId = puzzles[resumeIndex]?.id;
    const filteredIndex = filteredPuzzles.findIndex((item) => String(item.id) === String(resumeId));
    return filteredIndex >= 0 ? filteredIndex : 0;
  }, [filteredPuzzles, requestedPuzzleId, categoryId, puzzles]);
  const puzzle = selectedIndex >= 0 ? filteredPuzzles[selectedIndex] : null;
  const progress = useMemo(() => getPuzzleProgress(categoryId), [categoryId, progressVersion]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadPuzzleCategory(categoryId)
      .then((loaded) => {
        if (active) setPuzzles(loaded);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load this puzzle category.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [categoryId]);

  useEffect(() => {
    setFilter(getPuzzleCategoryState(categoryId).filter || 'all');
  }, [categoryId]);

  useEffect(() => {
    if (filter === 'unsolved' && puzzles.length && puzzles.every((item) => isPuzzleSolved(item.id))) {
      setFilter('all');
      setPuzzleCategoryFilter(categoryId, 'all');
      return;
    }
    if (puzzle && String(puzzle.id) !== requestedPuzzleId) {
      setSearchParams({ puzzleId: String(puzzle.id) }, { replace: true });
    }
    if (puzzle) recordLastPuzzle(categoryId, puzzle.id, puzzles);
  }, [categoryId, filter, puzzle, puzzles, requestedPuzzleId, setSearchParams]);

  const moveTo = (index) => {
    const target = filteredPuzzles[index];
    if (target) {
      setSearchParams({ puzzleId: String(target.id) });
      recordLastPuzzle(categoryId, target.id, puzzles);
    }
  };
  const previous = () => moveTo(selectedIndex - 1);
  const next = () => moveTo(selectedIndex + 1);
  const applyFilter = (nextFilter) => {
    setFilter(nextFilter);
    setPuzzleCategoryFilter(categoryId, nextFilter);
  };
  const handleJump = (event) => {
    event.preventDefault();
    const targetIndex = Number(jumpTo) - 1;
    if (Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < filteredPuzzles.length) {
      moveTo(targetIndex);
      setJumpTo('');
    }
  };

  if (!category) {
    return <div className="rounded-xl border border-[#333333] bg-[#242424] p-6 text-[#D4D4D4]">Unknown puzzle category. <Link className="text-[#FBBF24] underline" to="/puzzles">Return to categories</Link>.</div>;
  }
  if (loading) return <div className="rounded-xl border border-[#333333] bg-[#242424] p-6 text-[#D4D4D4]" role="status">Loading {category.label}…</div>;
  if (error) return <div className="rounded-xl border border-rose-500/40 bg-[#242424] p-6 text-rose-200" role="alert">{error}</div>;
  if (!puzzle) {
    return (
      <div className="rounded-xl border border-[#333333] bg-[#242424] p-6 text-[#D4D4D4]">
        <p>No puzzles match this filter yet.</p>
        <button type="button" onClick={() => applyFilter('all')} className="mt-3 min-h-10 rounded-md border border-[#FBBF24] px-3 text-xs text-[#FBBF24]">Show all puzzles</button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A3A3A3]">
        <Link to="/puzzles" className="rounded-md border border-[#333333] bg-[#242424] px-3 py-2 text-[#D4D4D4] hover:text-white">← Categories</Link>
        <div className="flex flex-wrap items-center gap-3">
          <span>{category.label}</span>
          <span>{progress.solved} / {progress.total} solved</span>
          <span className="rounded bg-[#242424] px-2 py-1 text-[#FBBF24]">#{selectedIndex + 1} · {isPuzzleSolved(puzzle.id) ? 'Solved ✓' : 'Unsolved'}</span>
          {puzzle.difficulty && <span className="rounded bg-[#242424] px-2 py-1 text-[#FBBF24]">{puzzle.difficulty}</span>}
        </div>
      </div>
      {categoryComplete && (
        <div className="mb-4 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-3 text-sm text-emerald-200">
          Category Complete — Review or Re-solve Any Puzzle.
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#333333] bg-[#242424] p-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter puzzles">
          {[
            { id: 'unsolved', label: 'Unsolved Only' },
            { id: 'all', label: 'All Puzzles' },
            { id: 'solved', label: 'Solved Only' }
          ].map((item) => (
            <button key={item.id} type="button" onClick={() => applyFilter(item.id)} aria-pressed={filter === item.id} className={`min-h-9 rounded-md border px-3 text-xs ${filter === item.id ? 'border-[#FBBF24] text-[#FBBF24]' : 'border-[#333333] text-[#A3A3A3]'}`}>
              {item.label}
            </button>
          ))}
        </div>
        <form onSubmit={handleJump} className="flex items-center gap-2">
          <span className="text-xs text-[#A3A3A3]">{filteredPuzzles.length ? `#${selectedIndex + 1} of ${filteredPuzzles.length}` : 'No puzzles'}</span>
          <label className="sr-only" htmlFor="puzzle-jump">Jump to puzzle number</label>
          <input id="puzzle-jump" type="number" min="1" max={filteredPuzzles.length} value={jumpTo} onChange={(event) => setJumpTo(event.target.value)} placeholder="#" className="h-9 w-16 rounded-md border border-[#333333] bg-[#131313] px-2 text-sm text-white" />
          <button type="submit" disabled={!filteredPuzzles.length} className="h-9 rounded-md border border-[#333333] px-3 text-xs text-[#D4D4D4] disabled:opacity-40">Go</button>
        </form>
      </div>
      <PuzzleSolver
        key={`${categoryId}-${puzzle.id}`}
        puzzle={puzzle}
        positionLabel={`${category.label} · ${selectedIndex + 1} of ${filteredPuzzles.length}`}
        onBack={() => navigate('/puzzles')}
        onPrevious={previous}
        onNext={next}
        hasPrevious={selectedIndex > 0}
        hasNext={selectedIndex < puzzles.length - 1}
        isSolved={isPuzzleSolved(puzzle.id)}
        onSolved={({ puzzleId }) => {
          markPuzzleSolved(puzzleId, categoryId);
          setProgressVersion((version) => version + 1);
        }}
      />
    </div>
  );
}

export default function PuzzlesPage() {
  const { category } = useParams();
  return category ? <CategorySolver categoryId={category} /> : <CategoryHub />;
}
