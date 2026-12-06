import {
  LayoutDashboard,
  Zap,
  Activity,
  Settings,
  HelpCircle
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'home', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'woodpecker', label: 'Woodpecker Method', icon: Zap },
  { id: 'gameanalysis', label: 'Game Analysis', icon: Activity },
  { id: 'about_app', label: 'About the App', icon: HelpCircle },
  { id: 'setting', label: 'Settings', icon: Settings },
];

export const TAB_PATHS = {
  home: '/',
  dashboard: '/',
  woodpecker: '/woodpecker',
  gameanalysis: '/analysis',
  analysis: '/analysis',
  about_app: '/about',
  about: '/about',
  setting: '/settings',
  settings: '/settings',
  training: '/training'
};
