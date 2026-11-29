import { create } from "zustand";

export type Theme = "light" | "dark";

const STORAGE_KEY = "localtex.theme";
const systemPrefersLight = window.matchMedia("(prefers-color-scheme: light)");

const systemTheme = (): Theme => (systemPrefersLight.matches ? "light" : "dark");

// localStorage puede no estar disponible (modo privado, almacenamiento bloqueado).
function readStored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

/** Elección explícita del usuario; null = seguir la preferencia del sistema. */
let chosen = readStored();

/** Las variables de color de styles.css dependen de este atributo. */
function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export const useThemeStore = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: chosen ?? systemTheme(),
  toggle: () => {
    const theme = get().theme === "dark" ? "light" : "dark";
    chosen = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // la elección solo dura lo que la pestaña
    }
    apply(theme);
    set({ theme });
  }
}));

apply(useThemeStore.getState().theme);

systemPrefersLight.addEventListener("change", () => {
  if (chosen) return;
  const theme = systemTheme();
  apply(theme);
  useThemeStore.setState({ theme });
});
