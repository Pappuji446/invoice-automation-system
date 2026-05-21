/* ðŸ“ ArchitectUX Theme Manager - Valeron */

export type Theme = 'light' | 'dark' | 'system';

class ThemeManager {
  private static instance: ThemeManager;
  private currentTheme: Theme = 'system';

  private constructor() {
    this.currentTheme = (localStorage.getItem('theme') as Theme) || 'system';
    this.applyTheme(this.currentTheme);
    
    // Listen for system changes
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (this.currentTheme === 'system') {
        this.applyTheme('system');
      }
    });
  }

  public static getInstance(): ThemeManager {
    if (!ThemeManager.instance) {
      ThemeManager.instance = new ThemeManager();
    }
    return ThemeManager.instance;
  }

  public getTheme(): Theme {
    return this.currentTheme;
  }

  public applyTheme(theme: Theme): void {
    const root = document.documentElement;
    this.currentTheme = theme;

    if (theme === 'system') {
      const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.classList.toggle('dark', systemDark);
      localStorage.removeItem('theme');
      this.updateMetaThemeColor(systemDark);
    } else {
      const isDark = theme === 'dark';
      root.classList.toggle('dark', isDark);
      localStorage.setItem('theme', theme);
      this.updateMetaThemeColor(isDark);
    }

    // Trigger custom event for components to listen to
    window.dispatchEvent(new CustomEvent('theme-change', { detail: theme }));
  }

  private updateMetaThemeColor(isDark: boolean): void {
    // 1. Update theme-color meta tag for mobile browser chrome
    const metaThemeColor = document.getElementById('meta-theme-color') as HTMLMetaElement
      ?? (() => {
        const m = document.createElement('meta');
        m.setAttribute('name', 'theme-color');
        m.id = 'meta-theme-color';
        document.head.appendChild(m);
        return m;
      })();
    metaThemeColor.setAttribute('content', isDark ? '#0B0B0D' : '#FAFAF8');

    // 2. Dynamically swap SVG favicon â€” append cache-busting version param
    //    so the browser re-fetches and doesn't serve the stale cached icon
    const faviconLink = document.getElementById('favicon-main') as HTMLLinkElement
      ?? (document.querySelector("link[rel='icon'][type='image/svg+xml']") as HTMLLinkElement);
    if (faviconLink) {
      // The single favicon.svg handles both themes via CSS media query internally.
      // Force a reload by toggling the href with a timestamp so the browser
      // picks up the correct rendered version after a JS-triggered theme change.
      const base = '/favicon.svg';
      faviconLink.href = `${base}?v=${Date.now()}&theme=${isDark ? 'dark' : 'light'}`;
    }
  }
}

export const themeManager = ThemeManager.getInstance();
