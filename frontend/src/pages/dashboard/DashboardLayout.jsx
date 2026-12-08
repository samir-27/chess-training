import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams
} from 'react-router-dom';
import { storage } from '../../services/storageService.js';
import { getOverallStats } from '../../services/trainingStatsService.js';
import { getLastAnalysisId } from '../../services/analysisRepository.js';
import { getCurrentUser, logoutAccount } from '../../services/authService.js';
import AccountModal from '../../components/layout/AccountModal.jsx';
import SidebarNav from './SidebarNav.jsx';
import MobileNav from './MobileNav.jsx';
import { NAV_ITEMS, TAB_PATHS } from './navigationConstants.js';

// Pages
import HomePage from '../home/HomePage.jsx';
import WoodpeckerPage from '../woodpecker/WoodpeckerPage.jsx';
import GameAnalysisPage from '../gameanalysis/GameAnalysisPage.jsx';
import SettingPage from '../setting/SettingPage.jsx';
import AboutPage from '../about/AboutPage.jsx';
import WeaknessInsightsPanel from '../../components/analysis/WeaknessInsightsPanel.jsx';

function getActiveTab(pathname) {
  if (pathname === '/' || pathname === '/dashboard' || pathname === '/home') return 'home';
  if (pathname.startsWith('/woodpecker') || pathname.startsWith('/training')) return 'woodpecker';
  if (pathname.startsWith('/insights') || pathname.startsWith('/weaknesses')) return 'insights';
  if (pathname.startsWith('/analysis') || pathname.startsWith('/gameanalysis') || pathname.startsWith('/history')) return 'gameanalysis';
  if (pathname.startsWith('/about')) return 'about_app';
  if (pathname.startsWith('/setting')) return 'setting';
  return 'home';
}

function AnalysisRouteWrapper({
  savedChessComUsername,
  onAnalysisCreated,
  onNewAnalysis,
  onSelectAnalysis
}) {
  const { analysisId } = useParams();
  const [searchParams] = useSearchParams();
  const historyId = searchParams.get('historyId');

  return (
    <GameAnalysisPage
      analysisId={analysisId || null}
      historyId={historyId || null}
      savedChessComUsername={savedChessComUsername}
      onAnalysisCreated={onAnalysisCreated}
      onNewAnalysis={onNewAnalysis}
      onSelectAnalysis={onSelectAnalysis}
    />
  );
}

function NotFoundRouteWrapper({ onGoHome }) {
  return (
    <div className="max-w-3xl mx-auto px-6 py-20 text-center">
      <h1 className="text-2xl font-bold text-white">Page not found</h1>
      <p className="mt-2 text-sm text-slate-400">This Chess Wizards route does not exist.</p>
      <button
        type="button"
        onClick={onGoHome}
        className="mt-5 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-sm font-bold cursor-pointer"
      >
        Go to dashboard
      </button>
    </div>
  );
}

export default function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [stats, setStats] = useState(() => getOverallStats());

  const [trainingContext, setTrainingContext] = useState(() => {
    const course = storage.getCourseById('course-woodpecker-method');
    return course && course.chapters[0]?.lessons[0]
      ? {
          course,
          chapter: course.chapters[0],
          lesson: course.chapters[0].lessons[0],
          cycleId: null
        }
      : null;
  });

  const [lastAnalysisId, setLastAnalysisId] = useState(() => getLastAnalysisId());
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState('');

  const activeTab = useMemo(() => getActiveTab(location.pathname), [location.pathname]);
  const isAnalysisRoute = activeTab === 'gameanalysis';

  useEffect(() => {
    return storage.subscribe(() => setStats(getOverallStats()));
  }, []);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (active) {
          setUser(currentUser);
          if (!currentUser) setLastAnalysisId(getLastAnalysisId());
        }
      })
      .catch((error) => {
        if (active) setAuthError(error.message || 'Unable to verify your account.');
      });
    return () => {
      active = false;
    };
  }, []);

  const navigateToTab = useCallback((tab) => {
    if (tab === 'gameanalysis' || tab === 'analysis') {
      navigate('/analysis');
      return;
    }
    navigate(TAB_PATHS[tab] || '/');
  }, [navigate]);

  // Launch training workspace with specific course/chapter/lesson
  const handleStartTraining = useCallback(({ course, chapter, lesson, cycleId = null }) => {
    setTrainingContext({
      course,
      chapter,
      lesson,
      cycleId
    });
    navigate('/training');
  }, [navigate]);

  // Stepper: navigate to next lesson in chapter or cycle
  const handleNextLesson = useCallback(() => {
    if (!trainingContext) return;
    const { course, chapter, lesson, cycleId } = trainingContext;

    if (cycleId) {
      const cycle = storage.getAllCycles().find((c) => c.id === cycleId);
      if (cycle && cycle.puzzleIds) {
        const curIdx = cycle.puzzleIds.findIndex((id) => String(id) === String(lesson.id));
        if (curIdx >= 0 && curIdx < cycle.puzzleIds.length - 1) {
          const nextId = cycle.puzzleIds[curIdx + 1];
          for (const ch of course.chapters) {
            const nextL = ch.lessons.find((l) => String(l.id) === String(nextId));
            if (nextL) {
              setTrainingContext({ course, chapter: ch, lesson: nextL, cycleId });
              return;
            }
          }
        } else if (curIdx >= cycle.puzzleIds.length - 1) {
          // Completed the final puzzle in the cycle (Puzzle 700)! Return to Woodpecker dashboard
          navigate('/woodpecker');
          return;
        }
      }
    }

    const curIdx = chapter.lessons.findIndex((l) => l.id === lesson.id);
    if (curIdx >= 0 && curIdx < chapter.lessons.length - 1) {
      setTrainingContext({
        course,
        chapter,
        lesson: chapter.lessons[curIdx + 1],
        cycleId
      });
      return;
    }

    const chIdx = course.chapters.findIndex((c) => c.id === chapter.id);
    if (chIdx >= 0 && chIdx < course.chapters.length - 1) {
      const nextCh = course.chapters[chIdx + 1];
      if (nextCh.lessons[0]) {
        setTrainingContext({
          course,
          chapter: nextCh,
          lesson: nextCh.lessons[0],
          cycleId
        });
      }
    }
  }, [trainingContext, navigate]);

  // Stepper: navigate to previous lesson
  const handlePrevLesson = useCallback(() => {
    if (!trainingContext) return;
    const { course, chapter, lesson, cycleId } = trainingContext;

    const curIdx = chapter.lessons.findIndex((l) => l.id === lesson.id);
    if (curIdx > 0) {
      setTrainingContext({
        course,
        chapter,
        lesson: chapter.lessons[curIdx - 1],
        cycleId
      });
      return;
    }

    const chIdx = course.chapters.findIndex((c) => c.id === chapter.id);
    if (chIdx > 0) {
      const prevCh = course.chapters[chIdx - 1];
      const lastLesson = prevCh.lessons[prevCh.lessons.length - 1];
      if (lastLesson) {
        setTrainingContext({
          course,
          chapter: prevCh,
          lesson: lastLesson,
          cycleId
        });
      }
    }
  }, [trainingContext]);

  const hasNext = Boolean(trainingContext);
  const hasPrev = Boolean(trainingContext);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logoutAccount();
      setUser(null);
      setAuthError('');
      setLastAnalysisId(getLastAnalysisId());
      navigate('/');
    } catch (error) {
      setAuthError(error.message || 'Unable to log out.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleAuthenticated = (authenticatedUser) => {
    setUser(authenticatedUser);
    setAuthError('');
    setLastAnalysisId(getLastAnalysisId());
    setAccountModalOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#171717] text-white flex font-sans selection:bg-[#FBBF24]/30 selection:text-[#F3DCAE]">
      {/* Desktop Vertical Navbar */}
      <SidebarNav
        navItems={NAV_ITEMS}
        activeTab={location.pathname === '/training' ? 'woodpecker' : activeTab}
        onTabChange={navigateToTab}
        stats={stats}
        user={user}
        onOpenAccountModal={() => setAccountModalOpen(true)}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
        authError={authError}
        slim={isAnalysisRoute && !sidebarExpanded}
        onToggleSlim={isAnalysisRoute ? () => setSidebarExpanded((v) => !v) : undefined}
      />

      {/* Main App Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Mobile Header & Drawer */}
        <MobileNav
          isOpen={mobileMenuOpen}
          setIsOpen={setMobileMenuOpen}
          navItems={NAV_ITEMS}
          activeTab={location.pathname === '/training' ? 'woodpecker' : activeTab}
          onTabChange={navigateToTab}
          stats={stats}
          user={user}
          onOpenAccountModal={() => setAccountModalOpen(true)}
          onLogout={handleLogout}
          isLoggingOut={isLoggingOut}
          authError={authError}
        />

        {/* Dynamic Pages Area via React Router */}
        <main className={`flex-1 overflow-y-auto scrollbar-thin ${isAnalysisRoute ? 'p-2 md:p-4' : 'p-4 md:p-8'}`}>
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  onStartTraining={handleStartTraining}
                  onNavigateWoodpecker={() => navigateToTab('woodpecker')}
                  onNavigateAnalysis={() => navigateToTab('gameanalysis')}
                />
              }
            />
            <Route path="/home" element={<Navigate to="/" replace />} />
            <Route path="/dashboard" element={<Navigate to="/" replace />} />

            <Route
              path="/woodpecker"
              element={
                <WoodpeckerPage
                  isTraining={false}
                  onStartTraining={handleStartTraining}
                />
              }
            />

            <Route
              path="/training"
              element={
                <WoodpeckerPage
                  isTraining={true}
                  trainingContext={trainingContext}
                  onStartTraining={handleStartTraining}
                  onBack={() => navigate('/woodpecker')}
                  onNext={handleNextLesson}
                  onPrev={handlePrevLesson}
                  hasNext={hasNext}
                  hasPrev={hasPrev}
                />
              }
            />

            <Route
              path="/analysis"
              element={
                <AnalysisRouteWrapper
                  savedChessComUsername={user?.chessComUsername || ''}
                  onAnalysisCreated={(analysisId) => {
                    setLastAnalysisId(analysisId);
                    navigate(`/analysis/${analysisId}`);
                  }}
                  onNewAnalysis={() => navigate('/analysis')}
                  onSelectAnalysis={(analysisId) => navigate(`/analysis/${analysisId}`)}
                />
              }
            />
            <Route
              path="/analysis/:analysisId"
              element={
                <AnalysisRouteWrapper
                  savedChessComUsername={user?.chessComUsername || ''}
                  onAnalysisCreated={(analysisId) => {
                    setLastAnalysisId(analysisId);
                    navigate(`/analysis/${analysisId}`);
                  }}
                  onNewAnalysis={() => navigate('/analysis')}
                  onSelectAnalysis={(analysisId) => navigate(`/analysis/${analysisId}`)}
                />
              }
            />
            <Route path="/gameanalysis" element={<Navigate to="/analysis" replace />} />
            <Route path="/history" element={<Navigate to="/analysis" replace />} />
            <Route path="/weaknesses" element={<Navigate to="/insights" replace />} />
            <Route
              path="/insights"
              element={
                <WeaknessInsightsPanel
                  savedChessComUsername={user?.chessComUsername || ''}
                  onNavigateAnalysis={() => navigate('/analysis')}
                  onOpenWoodpeckerPuzzle={(puzzleId) => {
                    const course = storage.getCourseById('course-woodpecker-method');
                    const chapter = course?.chapters?.[0];
                    const lesson = chapter?.lessons?.find((l) => l.id === puzzleId) || chapter?.lessons?.[0];
                    if (course && chapter && lesson) {
                      handleStartTraining({ course, chapter, lesson, cycleId: null });
                    } else {
                      navigate('/woodpecker');
                    }
                  }}
                />
              }
            />

            <Route path="/settings" element={<SettingPage />} />
            <Route path="/setting" element={<Navigate to="/settings" replace />} />

            <Route
              path="/about"
              element={
                <AboutPage
                  onNavigateWoodpecker={() => navigateToTab('woodpecker')}
                  onNavigateAnalysis={() => navigateToTab('gameanalysis')}
                />
              }
            />

            <Route path="*" element={<NotFoundRouteWrapper onGoHome={() => navigate('/')} />} />
          </Routes>
        </main>
      </div>

      {/* Account Login/Register Modal */}
      <AccountModal
        isOpen={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
