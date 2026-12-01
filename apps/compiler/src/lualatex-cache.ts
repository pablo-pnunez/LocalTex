import { existsSync } from "node:fs";
import { cp } from "node:fs/promises";

// Se prepara al construir la imagen (ver compiler.Dockerfile); fuera de Docker no existe.
const SEED_HOME = "/opt/localtex/lualatex-home";

/**
 * luaotfload solo lee su índice de fuentes de una caché en la que pueda
 * escribir, y el HOME de cada compilación (el workspace) empieza vacío: sin
 * esta copia lo regenera cada vez, unos 10 s. Cada job recibe la suya porque la
 * caché contiene código Lua: compartida y escribible, un documento podría
 * alterar las compilaciones de los demás.
 *
 * No sobrescribe ficheros del proyecto. Si falla, solo se compila más despacio.
 */
export async function seedLualatexCache(home: string): Promise<void> {
  if (!existsSync(SEED_HOME)) return;
  try {
    await cp(SEED_HOME, home, { recursive: true, force: false });
  } catch (err) {
    console.warn(`[compiler] no se pudo copiar la caché de LuaLaTeX a ${home}:`, err);
  }
}
