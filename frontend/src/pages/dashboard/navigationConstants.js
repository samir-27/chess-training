import {
  LayoutDashboard,
  Zap,
  Activity,
  Brain,
  Puzzle,
  Settings,
  HelpCircle
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'home', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'woodpecker', label: 'Woodpecker Method', icon: Zap },
  { id: 'puzzles', label: 'Puzzles', icon: Puzzle },
  { id: 'gameanalysis', label: 'Game Analysis', icon: Activity },
  { id: 'insights', label: 'Insights', icon: Brain },
  { id: 'about_app', label: 'About the App', icon: HelpCircle },
  { id: 'setting', label: 'Settings', icon: Settings },
];

export const TAB_PATHS = {
  home: '/',
  dashboard: '/',
  woodpecker: '/woodpecker',
  puzzles: '/puzzles',
  gameanalysis: '/analysis',
  analysis: '/analysis',
  insights: '/insights',
  weaknesses: '/insights',
  about_app: '/about',
  about: '/about',
  setting: '/settings',
  settings: '/settings',
  training: '/training'
};
