import { useThemeStore } from "../lib/theme.js";
import { MoonIcon, SunIcon } from "./icons.js";

/** Alterna entre tema claro y oscuro. El icono muestra el tema al que se cambiará. */
export function ThemeToggle({ className = "theme-toggle" }: { className?: string }) {
  const theme = useThemeStore((s) => s.theme);
  const toggle = useThemeStore((s) => s.toggle);
  const label = theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro";

  return (
    <button type="button" className={className} title={label} aria-label={label} onClick={toggle}>
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
