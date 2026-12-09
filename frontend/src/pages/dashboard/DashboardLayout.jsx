import { lazy, Suspense, useState, useEffect, useMemo, useCallback } from 'react';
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
import GameAnalysisPage from '../gameanalysis/GameAnalysisPage.jsx';
import SettingPage from '../setting/SettingPage.jsx';
import AboutPage from '../about/AboutPage.jsx';
const WoodpeckerPage = lazy(() => import('../woodpecker/WoodpeckerPage.jsx'));
const PuzzlesPage = lazy(() => import('../puzzles/PuzzlesPage.jsx'));
const WeaknessInsightsPanel = lazy(() => import('../../components/analysis/WeaknessInsightsPanel.jsx'));

function RouteLoading() {
  return <div className="rounded-xl border border-[#333333] bg-[#242424] p-5 text-sm text-[#D4D4D4]" role="status">Loading…</div>;
}

function getActiveTab(pathname) {
  if (pathname === '/' || pathname === '/dashboard' || pathname === '/home') return 'home';
  if (pathname.startsWith('/woodpecker') || pathname.startsWith('/training')) return 'woodpecker';
  if (pathname.startsWith('/puzzles')) return 'puzzles';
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

  const handleStartTraining = useCallback(({ lesson } = {}) => {
    const query = lesson?.id ? `?exerciseId=${encodeURIComponent(lesson.id)}` : '';
    navigate(`/woodpecker${query}`);
  }, [navigate]);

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
              element={<Suspense fallback={<RouteLoading />}><WoodpeckerPage /></Suspense>}
            />

            <Route path="/training" element={<Navigate to="/woodpecker" replace />} />
            <Route path="/puzzles" element={<Suspense fallback={<RouteLoading />}><PuzzlesPage /></Suspense>} />
            <Route path="/puzzles/:category" element={<Suspense fallback={<RouteLoading />}><PuzzlesPage /></Suspense>} />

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
                <Suspense fallback={<RouteLoading />}>
                  <WeaknessInsightsPanel
                    savedChessComUsername={user?.chessComUsername || ''}
                    onNavigateAnalysis={() => navigate('/analysis')}
                    onOpenWoodpeckerPuzzle={(puzzleId, categoryId) => {
                      if (categoryId && puzzleId) {
                        navigate(`/puzzles/${categoryId}?puzzleId=${encodeURIComponent(puzzleId)}`);
                      } else {
                        navigate('/puzzles');
                      }
                    }}
                  />
                </Suspense>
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
