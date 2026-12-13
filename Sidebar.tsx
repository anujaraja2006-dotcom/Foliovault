import React from 'react';
import {
  FileText,
  FolderOpen,
  FolderLock,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Moon,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ThemeMode } from '../hooks/useTheme';
import { formatBytes } from '../lib/validation';
import type { LibraryStats, SidebarView, User } from '../types';

interface SidebarProps {
  user: User;
  activeView: SidebarView;
  stats: LibraryStats;
  theme: ThemeMode;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectView: (view: SidebarView) => void;
  onOpenUpload: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

const STORAGE_SOFT_CAP_BYTES = 500 * 1024 * 1024; // 500 MB visual reference bar

export function Sidebar({
  user,
  activeView,
  stats,
  theme,
  mobileOpen,
  onCloseMobile,
  onSelectView,
  onOpenUpload,
  onToggleTheme,
  onLogout,
}: SidebarProps) {
  const navItems: Array<{
    id: SidebarView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'all', label: 'All Files', icon: FolderOpen, count: stats.totalActive },
    { id: 'photos', label: 'Photos', icon: ImageIcon, count: stats.photoCount },
    { id: 'pdfs', label: 'PDFs', icon: FileText, count: stats.pdfCount },
    { id: 'favorites', label: 'Favorites', icon: Star, count: stats.favoriteCount },
    { id: 'trash', label: 'Trash', icon: Trash2, count: stats.trashCount },
  ];

  const storagePercent = Math.min(
    100,
    Math.round((stats.totalBytes / STORAGE_SOFT_CAP_BYTES) * 100)
  );

  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const handleNavClick = (view: SidebarView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800/90">
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
            <FolderLock className="w-4 h-4" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Raja Realstate
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Upload Trigger */}
      <div className="px-4 pt-4 pb-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenUpload();
          }}
          className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>Upload Files</span>
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="File categories" className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive
                      ? 'text-blue-700 dark:text-blue-300 font-medium'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Storage Summary */}
      <div className="px-4 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2 shrink-0">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">Storage used</span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {formatBytes(stats.totalBytes)}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
            style={{ width: `${Math.max(stats.totalBytes > 0 ? 3 : 0, storagePercent)}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          <span>Photos {formatBytes(stats.photoBytes)}</span>
          <span>PDFs {formatBytes(stats.pdfBytes)}</span>
        </div>
      </div>

      {/* Theme Toggle & User Account */}
      <div className="px-3 py-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-500" />
            )}
            <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </span>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            {theme === 'dark' ? 'Dark' : 'Light'}
          </span>
        </button>

        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center shrink-0">
              {initials || 'U'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {user.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/60 dark:hover:bg-slate-700/70 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
