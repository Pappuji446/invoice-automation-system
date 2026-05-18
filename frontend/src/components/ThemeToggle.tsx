import { useEffect, useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { themeManager } from '../utils/theme-manager';
import type { Theme } from '../utils/theme-manager';

export const ThemeToggle = () => {
  const [currentTheme, setCurrentTheme] = useState<Theme>(themeManager.getTheme());

  useEffect(() => {
    const handleThemeChange = (e: any) => {
      setCurrentTheme(e.detail);
    };

    window.addEventListener('theme-change', handleThemeChange);
    return () => window.removeEventListener('theme-change', handleThemeChange);
  }, []);

  const themes: { id: Theme; icon: any; label: string }[] = [
    { id: 'light', icon: Sun, label: 'Light' },
    { id: 'dark', icon: Moon, label: 'Dark' },
    { id: 'system', icon: Monitor, label: 'System' },
  ];

  return (
    <div className="theme-toggle-group" role="radiogroup" aria-label="Theme selection">
      {themes.map(({ id, icon: Icon, label }) => (
        <button
          key={id}
          onClick={() => themeManager.applyTheme(id)}
          className={`theme-toggle-btn ${currentTheme === id ? 'active' : ''}`}
          role="radio"
          aria-checked={currentTheme === id}
          title={label}
        >
          <Icon size={14} />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
};
