/** Orígenes (esquema, host y puerto) que pueden llamar a la API con credenciales. */
export function allowedOrigins(webUrl: string, extra: string): string[] {
  const urls = [webUrl, ...extra.split(",")].map((url) => url.trim()).filter(Boolean);
  // new URL() falla al arrancar si alguno está mal escrito, en vez de ignorarlo.
  return [...new Set(urls.map((url) => new URL(url).origin))];
}
