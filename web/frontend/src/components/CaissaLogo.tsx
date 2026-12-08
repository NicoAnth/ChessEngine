import { useTheme } from '../hooks/useTheme';

/** The Caissa logo for the current theme (transparent PNGs in public/). */
export function CaissaLogo({ className }: { className?: string }) {
  const { isDark } = useTheme();
  return <img src={isDark ? '/Caissa.png' : '/CaissaNoire.png'} alt="" className={className} />;
}
