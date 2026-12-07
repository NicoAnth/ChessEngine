import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { ThemeContext, type Theme } from '../hooks/useTheme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    // Persist preference
    const saved = localStorage.getItem('chess-theme') as Theme | null;
    return saved === 'light' ? 'light' : 'dark';
  });

  // Apply data-theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('chess-theme', theme);

    // Update favicon
    const link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
    if (link) {
      link.href = theme === 'dark' ? '/Caissa.png' : '/CaissaNoire.png';
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, isDark: theme === 'dark' }}>
      {children}
    </ThemeContext.Provider>
  );
}
