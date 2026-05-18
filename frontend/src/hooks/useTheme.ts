import { useState, useEffect } from 'react';

export const useTheme = () => {
  // We want to know if the actual rendered theme is dark.
  const [isDark, setIsDark] = useState<boolean>(document.documentElement.classList.contains('dark'));

  useEffect(() => {
    const handleThemeChange = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };

    // Listen to theme-change from themeManager
    window.addEventListener('theme-change', handleThemeChange);
    
    // Listen to system changes if theme is system
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', handleThemeChange);

    return () => {
      window.removeEventListener('theme-change', handleThemeChange);
      mediaQuery.removeEventListener('change', handleThemeChange);
    };
  }, []);

  return { isDark };
};
