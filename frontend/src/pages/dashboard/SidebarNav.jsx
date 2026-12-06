import { Flame, PanelLeftClose, PanelLeftOpen, Wand2 } from 'lucide-react';
import UserAccountCard from './UserAccountCard.jsx';

export default function SidebarNav({
  navItems,
  activeTab,
  onTabChange,
  stats,
  user,
  onOpenAccountModal,
  onLogout,
  isLoggingOut,
  authError,
  slim = false,
  onToggleSlim
}) {
  return (
    <aside
      data-testid="sidebar-nav"
      className={`${
        slim ? 'w-16 p-2.5' : 'w-64 p-5'
      } bg-[#131313] border-r border-[#333333] flex flex-col justify-between hidden md:flex shrink-0 z-20 transition-all duration-200`}
    >
      <div>
        {/* Logo & Brand */}
        <div className={`flex items-center ${slim ? 'justify-center mb-5' : 'justify-between px-1 mb-8'}`}>
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-[12px] bg-[#FBBF24] flex items-center justify-center shadow-lg shrink-0">
              <Wand2 size={20} className="text-[#17110A] font-bold" />
            </div>
            {!slim && (
              <div>
                <span className="font-display font-bold text-white block text-sm tracking-tight">CHESS WIZARDS</span>
                <span className="text-[10px] text-[#A3A3A3] font-medium uppercase tracking-wider block">Professional Training</span>
              </div>
            )}
          </div>
          {!slim && onToggleSlim && (
            <button
              type="button"
              onClick={onToggleSlim}
              className="p-1.5 rounded-[10px] text-[#A3A3A3] hover:text-white hover:bg-[#242424] transition-colors cursor-pointer"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>

        {slim && onToggleSlim && (
          <button
            type="button"
            onClick={onToggleSlim}
            className="w-full flex items-center justify-center p-2 mb-3 rounded-[10px] bg-[#242424] border border-[#333333] text-[#D4D4D4] hover:text-white hover:bg-[#262626] transition-colors cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen size={16} />
          </button>
        )}

        {/* Vertical Navigation Links */}
        <nav className="space-y-1.5" aria-label="Main Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                title={slim ? item.label : undefined}
                aria-label={item.label}
                className={`w-full flex items-center ${
                  slim ? 'justify-center px-2 py-2.5' : 'gap-3 px-4 py-2.5'
                } rounded-[12px] font-medium text-xs transition-all duration-200 cursor-pointer ${
                  isActive
                    ? 'bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/40'
                    : 'text-[#A3A3A3] hover:text-white hover:bg-[#242424]'
                }`}
              >
                <Icon size={18} className="shrink-0" />
                {!slim && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* User Mini Card */}
      {slim ? (
        <div className="flex flex-col items-center gap-2 py-2 bg-[#242424] rounded-[12px] border border-[#333333]">
          <div className="flex items-center gap-1 text-[11px] font-mono font-bold text-[#FBBF24]" title={`${stats.streaks.currentStreak} Day Streak`}>
            <Flame size={14} />
            <span>{stats.streaks.currentStreak}</span>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-[#242424] rounded-2xl border border-[#333333] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 text-[#D4D4D4]">
              <Flame size={14} className="text-[#FBBF24]" />
              <span className="font-bold">{stats.streaks.currentStreak} Day Streak</span>
            </div>
          </div>
          <div className="w-full bg-[#131313] h-1.5 rounded-full overflow-hidden">
            <div className="bg-[#FBBF24] h-full rounded-full" style={{ width: `${stats.today.percent}%` }} />
          </div>
          <UserAccountCard
            user={user}
            onOpenAccountModal={onOpenAccountModal}
            onLogout={onLogout}
            isLoggingOut={isLoggingOut}
            authError={authError}
          />
        </div>
      )}
    </aside>
  );
}
