import { motion } from 'framer-motion';
import {
  CalendarRange,
  CheckSquare,
  Home,
  MessageCircle,
  User,
} from 'lucide-react';
import type { NavPage } from '../types/wakeel';

interface BottomNavProps {
  activePage: NavPage;
  openTaskCount: number;
  pendingReviewCount: number;
  onNavigate: (page: NavPage) => void;
}

const ITEMS: Array<{ id: NavPage; label: string; icon: typeof Home; match: NavPage[] }> = [
  { id: 'dashboard', label: 'Home', icon: Home, match: ['dashboard'] },
  { id: 'chat', label: 'Chat', icon: MessageCircle, match: ['chat'] },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, match: ['tasks'] },
  {
    id: 'plans',
    label: 'Plans',
    icon: CalendarRange,
    match: ['plans', 'dependencies', 'reminders', 'calendar'],
  },
  {
    id: 'profile',
    label: 'Profile',
    icon: User,
    match: ['profile', 'settings', 'documents', 'drafts', 'activity'],
  },
];

export function BottomNav({
  activePage,
  openTaskCount,
  pendingReviewCount,
  onNavigate,
}: BottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="liquid-glass-edge mx-2.5 mb-[calc(8px+env(safe-area-inset-bottom,0px))] shrink-0 rounded-[26px] border lg:hidden"
      style={{
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto grid max-w-lg grid-cols-5 px-1.5 py-1.5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.match.includes(activePage);
          const badge =
            item.id === 'tasks' && openTaskCount > 0
              ? openTaskCount
              : item.id === 'dashboard' && pendingReviewCount > 0
              ? pendingReviewCount
              : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              aria-label={badge > 0 ? `${item.label}, ${badge} pending` : item.label}
              className="relative flex h-[52px] min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 transition-colors"
              style={{
                color: active ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              {active && (
                <motion.span
                  layoutId="shield-bottom-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="glass-active-pill absolute inset-x-1 inset-y-0.5 rounded-[18px]"
                  style={{ backgroundColor: 'var(--accent-soft)' }}
                />
              )}
              <span className="relative z-10 flex items-center justify-center" aria-hidden="true">
                <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.2 : 1.8} />
                {badge > 0 && (
                  <span
                    className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9.5px] font-bold tabular-nums"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                    }}
                  >
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </span>
              <span
                className="relative z-10 text-[10.5px] leading-tight"
                style={{ fontWeight: active ? 600 : 500 }}
                aria-hidden="true"
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
