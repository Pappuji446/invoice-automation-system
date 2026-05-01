import React from 'react';
import { Sun, Moon } from 'lucide-react';

export const ThemeToggle = () => {
  const toggleTheme = () => {
    const root = document.documentElement;
    const isDark = root.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
  };

  return (
    <button 
      onClick={toggleTheme}
      className="p-1.5 hover:bg-bg rounded-md text-textSecondary hover:text-textPrimary transition-colors border border-transparent hover:border-border"
      title="Toggle theme"
    >
      <div className="dark:hidden"><Moon size={16} /></div>
      <div className="hidden dark:block"><Sun size={16} /></div>
    </button>
  );
};
