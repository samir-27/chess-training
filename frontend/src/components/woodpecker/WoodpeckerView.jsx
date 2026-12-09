import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Play, RotateCw, Trash2, Zap } from 'lucide-react';
import PuzzleSolver from '../puzzles/PuzzleSolver.jsx';
import {
  deleteWoodpeckerCycle,
  getActiveWoodpeckerCycle,
  getWoodpeckerCycles,
  getWoodpeckerCycleStats,
  getWoodpeckerTargetDays,
  getLocalDateKey,
  prepareWoodpeckerExercises,
  recordWoodpeckerAttempt,
  startNextWoodpeckerCycle,
  startWoodpeckerCycle
} from '../../services/woodpeckerProgressService.js';

const TIER_OPTIONS = ['Easy', 'Intermediate', 'Hard'];
const SET_SIZES = [
  { value: '25', label: '25 exercises' },
  { value: '50', label: '50 exercises' },
  { value: '100', label: '100 exercises' },
  { value: 'full', label: 'Full tier' },
  { value: 'custom', label: 'Custom size' }
];

function formatTime(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours ? `${hours}h ${minutes}m` : `${minutes}m ${seconds}s`;
}

function Stat({ label, value }) {
  return (
    <div className="rounded-lg border border-[#333333] bg-[#131313] px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3]">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-white">{value}</p>
    </div>
  );
}

function DailyProgress({ cycle, stats, exerciseNumber, onKeepSolving, canKeepSolving, onChooseSet }) {
  const dose = stats.dailyDose;
  const solved = stats.solvedTodayCount;
  const percent = dose ? Math.round((solved / dose) * 100) : 0;
  const progress = Math.min(100, percent);
  const bonus = Math.max(0, solved - dose);
  const circumference = 2 * Math.PI * 37;
  const strokeOffset = circumference * (1 - progress / 100);
  const goalReached = solved >= dose && dose > 0;

  return (
    <section className="flex items-center gap-3 rounded-xl border border-[#333333] bg-[#242424] p-3">
      <svg className="h-[92px] w-[92px] shrink-0" viewBox="0 0 100 100" role="img" aria-label={`${solved} of ${dose} daily exercises solved, ${percent}%`}>
        <circle cx="50" cy="50" r="37" fill="none" stroke="#131313" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r="37"
          fill="none"
          stroke={goalReached ? '#10B981' : '#FBBF24'}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeOffset}
          transform="rotate(-90 50 50)"
          className="transition-[stroke-dashoffset] duration-300"
        />
        <text x="50" y="46" textAnchor="middle" fill="#F5F5F5" fontSize="16" fontWeight="700">{solved}/{dose}</text>
        <text x="50" y="64" textAnchor="middle" fill={goalReached ? '#10B981' : '#A3A3A3'} fontSize="10">{percent}%</text>
      </svg>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold">Today’s goal</h2>
          {goalReached && <span className="rounded-full border border-[#10B981]/40 bg-[#10B981]/10 px-2 py-1 text-[10px] font-semibold text-[#10B981]">Daily Goal Complete!</span>}
        </div>
        {bonus > 0 && <p className="mt-1 text-xs font-semibold text-[#10B981]">+{bonus} bonus</p>}
        <p className="mt-1 text-[11px] leading-relaxed text-[#A3A3A3]">Cycle {cycle.cycleNumber} of 7 · Exercise {exerciseNumber} / {cycle.puzzleIds.length} · Target: {cycle.targetDays}d</p>
        <p className="text-[11px] text-[#D4D4D4]">Daily target: {dose} · No daily limit</p>
        {goalReached && (
          <button type="button" onClick={onKeepSolving} disabled={!canKeepSolving} className="mt-2 min-h-9 rounded-md bg-[#10B981] px-3 text-xs font-bold text-[#071B15] disabled:opacity-40">
            Keep Solving (Bonus)
          </button>
        )}
        {onChooseSet && <button type="button" onClick={onChooseSet} className="ml-2 text-[11px] text-[#FBBF24] underline">Change set</button>}
      </div>
    </section>
  );
}

function DeleteCycleControl({ cycle, pendingId, onRequest, onCancel, onConfirm }) {
  if (pendingId === cycle.id) {
    return (
      <div className="mt-2 rounded-md border border-rose-500/30 bg-rose-500/5 p-2 text-xs">
        <p className="text-[#D4D4D4]">Delete this cycle and its progress?</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={onCancel} className="min-h-8 rounded border border-[#333333] px-2 text-[#D4D4D4]">Cancel</button>
          <button type="button" onClick={() => onConfirm(cycle.id)} className="min-h-8 rounded bg-rose-500 px-2 font-semibold text-white">Confirm</button>
        </div>
      </div>
    );
  }
  return (
    <button type="button" onClick={() => onRequest(cycle.id)} className="mt-2 inline-flex min-h-8 items-center gap-1 rounded border border-[#333333] px-2 text-xs text-[#A3A3A3] hover:border-rose-500/50 hover:text-rose-300">
      <Trash2 size={13} /> Delete Cycle
    </button>
  );
}

export default function WoodpeckerView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [exercises, setExercises] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tier, setTier] = useState('Easy');
  const [setSize, setSetSize] = useState('25');
  const [customSize, setCustomSize] = useState(25);
  const [cycle1Days, setCycle1Days] = useState(28);
  const [showSetPicker, setShowSetPicker] = useState(false);
  const [transitionBanner, setTransitionBanner] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const [calendarDate, setCalendarDate] = useState(() => getLocalDateKey());
  const [cycles, setCycles] = useState(() => getWoodpeckerCycles());
  const [cycle, setCycle] = useState(() => getActiveWoodpeckerCycle());

  useEffect(() => {
    let active = true;
    import('../../data/woodpeckerPuzzles.js')
      .then(({ woodpeckerPuzzles }) => {
        const prepared = prepareWoodpeckerExercises(woodpeckerPuzzles);
        if (active) {
          setExercises(prepared.exercises);
          setSkipped(prepared.skipped);
        }
      })
      .catch((error) => {
        if (active) setLoadError(error.message || 'Unable to load Woodpecker exercises.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!transitionBanner) return undefined;
    const timer = setTimeout(() => setTransitionBanner(''), 9000);
    return () => clearTimeout(timer);
  }, [transitionBanner]);

  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    const timer = setTimeout(() => setCalendarDate(getLocalDateKey()), nextMidnight.getTime() - now.getTime());
    return () => clearTimeout(timer);
  }, [calendarDate]);

  const tierPuzzles = useMemo(() => exercises.filter((exercise) => exercise.tier === tier), [exercises, tier]);
  const cyclePuzzles = useMemo(() => {
    if (!cycle) return [];
    const byId = new Map(exercises.map((exercise) => [String(exercise.id), exercise]));
    return cycle.puzzleIds.map((id) => byId.get(String(id))).filter(Boolean);
  }, [cycle, exercises]);
  const requestedId = searchParams.get('exerciseId');
  const currentIndex = useMemo(() => {
    if (!cyclePuzzles.length) return -1;
    const requestedIndex = cyclePuzzles.findIndex((puzzle) => String(puzzle.id) === requestedId);
    if (requestedIndex >= 0) return requestedIndex;
    const solved = new Set((cycle?.attempts || []).filter((attempt) => attempt.solved).map((attempt) => String(attempt.puzzleId)));
    const firstUnsolved = cyclePuzzles.findIndex((puzzle) => !solved.has(String(puzzle.id)));
    return firstUnsolved >= 0 ? firstUnsolved : 0;
  }, [cycle, cyclePuzzles, requestedId]);
  const currentPuzzle = currentIndex >= 0 ? cyclePuzzles[currentIndex] : null;
  const stats = cycle ? getWoodpeckerCycleStats(cycle) : null;
  const solvedIds = useMemo(() => new Set((cycle?.attempts || []).filter((attempt) => attempt.solved).map((attempt) => String(attempt.puzzleId))), [cycle]);
  const sizeValue = setSize === 'full'
    ? tierPuzzles.length
    : setSize === 'custom'
      ? Math.min(Number(customSize), tierPuzzles.length)
      : Math.min(Number(setSize), tierPuzzles.length);

  useEffect(() => {
    if (!cycle || !cyclePuzzles.length || (requestedId && cyclePuzzles.some((puzzle) => String(puzzle.id) === requestedId))) return;
    const solved = new Set((cycle.attempts || []).filter((attempt) => attempt.solved).map((attempt) => String(attempt.puzzleId)));
    const next = cyclePuzzles.find((puzzle) => !solved.has(String(puzzle.id))) || cyclePuzzles[0];
    if (next) setSearchParams({ exerciseId: String(next.id) }, { replace: true });
  }, [cycle, cyclePuzzles, requestedId, setSearchParams]);

  const refreshCycles = (updatedCycle = null) => {
    const nextCycles = getWoodpeckerCycles();
    setCycles(nextCycles);
    setCycle(updatedCycle || getActiveWoodpeckerCycle());
  };

  const handleStart = () => {
    const ids = tierPuzzles.slice(0, sizeValue).map((puzzle) => String(puzzle.id));
    if (!ids.length) return;
    const nextCycle = startWoodpeckerCycle({
      tier,
      setSize: setSize === 'full' ? 'full' : sizeValue,
      puzzleIds: ids,
      cycle1Days: Number(cycle1Days)
    });
    setCycle(nextCycle);
    setShowSetPicker(false);
    setCycles(getWoodpeckerCycles());
    setSearchParams({ exerciseId: ids[0] });
  };

  const navigateExercise = (index) => {
    const puzzle = cyclePuzzles[index];
    if (puzzle) setSearchParams({ exerciseId: String(puzzle.id) });
  };

  const recordAttempt = (attempt) => {
    if (!cycle) return;
    const updated = recordWoodpeckerAttempt(cycle.id, attempt);
    refreshCycles(updated);
  };

  const handleNextCycle = () => {
    if (!cycle || cycle.status !== 'completed') return;
    const nextCycle = startNextWoodpeckerCycle(cycle.id);
    if (!nextCycle) return;
    setCycle(nextCycle);
    setCycles(getWoodpeckerCycles());
    setShowSetPicker(false);
    const firstId = nextCycle.puzzleIds[0];
    setSearchParams(firstId ? { exerciseId: firstId } : {});
    const timeLabel = nextCycle.targetDays < cycle.targetDays
      ? `Target halved to ${nextCycle.targetDays} days`
      : `Target remains ${nextCycle.targetDays} day`;
    setTransitionBanner(`Cycle ${nextCycle.cycleNumber} started: ${timeLabel} · New daily goal: ${nextCycle.dailyDose}/day`);
  };

  const handleDeleteCycle = (cycleId) => {
    if (!deleteWoodpeckerCycle(cycleId)) return;
    setPendingDeleteId(null);
    setTransitionBanner('');
    refreshCycles();
    setSearchParams({});
  };

  if (loading) {
    return <div className="mx-auto max-w-7xl rounded-xl border border-[#333333] bg-[#242424] p-6 text-[#D4D4D4]" role="status">Loading Woodpecker exercises…</div>;
  }
  if (loadError) {
    return <div className="mx-auto max-w-7xl rounded-xl border border-rose-500/40 bg-[#242424] p-6 text-rose-200" role="alert">{loadError}</div>;
  }

  const dailyPanel = cycle && stats && currentPuzzle ? (
    <DailyProgress
      cycle={cycle}
      stats={stats}
      exerciseNumber={currentIndex + 1}
      key={calendarDate}
      onKeepSolving={() => navigateExercise(currentIndex + 1)}
      canKeepSolving={currentIndex < cyclePuzzles.length - 1}
      onChooseSet={() => setShowSetPicker(true)}
    />
  ) : null;

  return (
    <main className="mx-auto max-w-7xl text-white">
      {transitionBanner && <div role="status" className="mb-3 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-2 text-sm text-emerald-200">{transitionBanner}</div>}

      {cycle && !showSetPicker && currentPuzzle && cycle.status === 'active' && stats && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#333333] bg-[#242424] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <Zap size={14} className="shrink-0 text-[#FBBF24]" />
            <span className="truncate font-semibold text-[#FBBF24]">Cycle {cycle.cycleNumber} · {cycle.tier} · {cycle.puzzleIds.length} exercises</span>
            <span className="hidden text-[#A3A3A3] sm:inline">Target {cycle.targetDays}d · {cycle.dailyDose}/day</span>
          </div>
          <DeleteCycleControl
            cycle={cycle}
            pendingId={pendingDeleteId}
            onRequest={setPendingDeleteId}
            onCancel={() => setPendingDeleteId(null)}
            onConfirm={handleDeleteCycle}
          />
        </div>
      )}

      {cycle && !showSetPicker && currentPuzzle && cycle.status === 'active' && (
        <PuzzleSolver
          key={`${cycle.id}-${currentPuzzle.id}`}
          puzzle={currentPuzzle}
          positionLabel={`Cycle ${cycle.cycleNumber} · Exercise ${currentIndex + 1}/${cycle.puzzleIds.length}`}
          onPrevious={currentIndex > 0 ? () => navigateExercise(currentIndex - 1) : undefined}
          onNext={currentIndex < cyclePuzzles.length - 1 ? () => navigateExercise(currentIndex + 1) : undefined}
          hasPrevious={currentIndex > 0}
          hasNext={currentIndex < cyclePuzzles.length - 1}
          isSolved={solvedIds.has(String(currentPuzzle.id))}
          compact
          compactPanel={(
            <div className="space-y-2">
              {dailyPanel}
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Cycle time" value={formatTime(stats.totalTimeMs)} />
                <Stat label="Accuracy" value={`${stats.accuracy}%`} />
              </div>
              {stats.mistakeCount > 0 && (
                <details className="max-h-20 overflow-auto rounded-lg border border-[#333333] bg-[#131313] px-3 py-2 text-xs">
                  <summary className="cursor-pointer text-[#D4D4D4]">Mistake review · {stats.mistakeCount}</summary>
                  {(cycle.attempts || []).filter((attempt) => attempt.mistakes.length).map((attempt, index) => (
                    <p key={`${attempt.puzzleId}-${index}`} className="mt-1 text-[#A3A3A3]">Exercise {attempt.puzzleId}: {attempt.mistakes.map((mistake) => `${mistake.played} (expected ${mistake.expected})`).join('; ')}</p>
                  ))}
                </details>
              )}
            </div>
          )}
          onSolved={recordAttempt}
          onRevealed={recordAttempt}
        />
      )}

      {cycle && cycle.status === 'completed' && !showSetPicker && (
        <section className="space-y-4 rounded-xl border border-[#10B981]/40 bg-[#242424] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#10B981]">Cycle {cycle.cycleNumber} complete</p>
              <h1 className="mt-1 text-xl font-bold">All {cycle.puzzleIds.length} exercises solved</h1>
              <p className="mt-1 text-sm text-[#A3A3A3]">Time {formatTime(stats.totalTimeMs)} · Accuracy {stats.accuracy}% · Daily target {stats.dailyDose}/day</p>
            </div>
            <DeleteCycleControl
              cycle={cycle}
              pendingId={pendingDeleteId}
              onRequest={setPendingDeleteId}
              onCancel={() => setPendingDeleteId(null)}
              onConfirm={handleDeleteCycle}
            />
          </div>
          {cycle.cycleNumber < 7 ? (
            <button type="button" onClick={handleNextCycle} className="min-h-11 rounded-lg bg-[#10B981] px-4 text-sm font-bold text-[#071B15]">
              Start Cycle {cycle.cycleNumber + 1} · {getWoodpeckerTargetDays(cycle.cycleNumber + 1)} days · {Math.ceil(cycle.puzzleIds.length / getWoodpeckerTargetDays(cycle.cycleNumber + 1))}/day
            </button>
          ) : <p className="text-sm text-[#D4D4D4]">You have completed all seven cycles. Delete this cycle or choose a new tier/set to begin again.</p>}
        </section>
      )}

      {(!cycle || showSetPicker) && (
        <section className="space-y-5">
          <header className="rounded-xl border border-[#333333] bg-[#242424] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#FBBF24]"><Zap size={15} /> The Woodpecker Method</div>
            <h1 className="mt-2 text-2xl font-bold">Seven-cycle tactical training</h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#A3A3A3]">Repeat a focused set, solving each exercise faster on every pass. The daily dose is a goal, not a limit: keep training after reaching it.</p>
            <p className="mt-2 text-xs text-[#D4D4D4]">{exercises.length} valid exercises loaded · {skipped.length} skipped due to invalid FEN/SAN. Advanced source exercises map to Hard.</p>
          </header>

          {skipped.length > 0 && (
            <details className="rounded-xl border border-amber-500/30 bg-[#242424] px-4 py-3 text-xs text-[#D4D4D4]">
              <summary className="cursor-pointer text-amber-300">{skipped.length} source exercises skipped</summary>
              <ul className="mt-2 space-y-1">
                {skipped.map((item) => <li key={item.id}>Exercise {item.id}: {item.reason}</li>)}
              </ul>
            </details>
          )}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(280px,.9fr)]">
            <div className="rounded-xl border border-[#333333] bg-[#242424] p-5">
              <h2 className="text-lg font-bold">Choose your Woodpecker set</h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">Each cycle halves its target window, with a one-day floor.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[#D4D4D4]">
                  Difficulty tier
                  <select value={tier} onChange={(event) => setTier(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-white">
                    {TIER_OPTIONS.map((item) => <option key={item} value={item}>{item} · {exercises.filter((puzzle) => puzzle.tier === item).length}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#D4D4D4]">
                  Set size
                  <select value={setSize} onChange={(event) => setSetSize(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-white">
                    {SET_SIZES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#D4D4D4]">
                  Cycle 1 target (days)
                  <input type="number" min="1" max="365" value={cycle1Days} onChange={(event) => setCycle1Days(Number(event.target.value))} className="mt-2 min-h-11 w-full rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-white" />
                </label>
                {setSize === 'custom' && (
                  <label className="text-xs font-semibold text-[#D4D4D4] sm:col-span-2">
                    Custom exercise count
                    <input type="number" min="1" max={tierPuzzles.length} value={customSize} onChange={(event) => setCustomSize(Number(event.target.value))} className="mt-2 min-h-11 w-full rounded-lg border border-[#333333] bg-[#131313] px-3 text-sm text-white" />
                  </label>
                )}
              </div>
              <p className="mt-3 text-xs text-[#A3A3A3]">{sizeValue} available exercises · Cycle 1 target: {cycle1Days} days · Daily goal: {Math.ceil(sizeValue / cycle1Days) || 0}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" onClick={handleStart} disabled={!sizeValue || !Number.isInteger(cycle1Days) || cycle1Days < 1} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#FBBF24] px-5 text-sm font-bold text-[#171717] disabled:opacity-40">
                  {cycle ? <RotateCw size={16} /> : <Play size={16} />} Start selected set
                </button>
                {cycle && <button type="button" onClick={() => { setShowSetPicker(false); }} className="min-h-11 rounded-lg border border-[#333333] px-4 text-sm text-[#D4D4D4]">Resume current cycle</button>}
              </div>
            </div>

            <section className="rounded-xl border border-[#333333] bg-[#242424] p-5">
              <h2 className="text-lg font-bold">Cycle history</h2>
              {cycles.length === 0 ? <p className="mt-3 text-sm text-[#A3A3A3]">Your first cycle starts when you choose a tier and set size.</p> : (
                <div className="mt-3 max-h-[50vh] space-y-2 overflow-auto">
                  {[...cycles].reverse().map((item) => {
                    const itemStats = getWoodpeckerCycleStats(item);
                    return (
                      <div key={item.id} className="rounded-lg border border-[#333333] bg-[#131313] p-3">
                        <div className="flex justify-between gap-2 text-sm">
                          <span>Cycle {item.cycleNumber} · {item.tier}</span>
                          <span className={item.status === 'completed' ? 'text-[#10B981]' : 'text-[#FBBF24]'}>{item.status}</span>
                        </div>
                        <p className="mt-1 text-xs text-[#A3A3A3]">{itemStats.solvedCount}/{item.puzzleIds.length} solved · {itemStats.accuracy}% accuracy · {formatTime(itemStats.totalTimeMs)} · {item.targetDays}d · {item.dailyDose}/day</p>
                        <DeleteCycleControl
                          cycle={item}
                          pendingId={pendingDeleteId}
                          onRequest={setPendingDeleteId}
                          onCancel={() => setPendingDeleteId(null)}
                          onConfirm={handleDeleteCycle}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </section>
      )}
    </main>
  );
}
