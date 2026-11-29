const ALLOWED = /^(PATH|LANG|LANGUAGE|LC_[A-Z_]+|TZ|TEXMF[A-Z]*|SOURCE_DATE_EPOCH)$/;

/**
 * Entorno de las herramientas que procesan documentos de usuarios: solo lo que
 * TeX necesita, nunca la configuración del worker. (La barrera principal es que
 * el contenedor no reciba secretos: ver docker-compose.yml.)
 */
export function toolEnv(home: string): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(([name]) => ALLOWED.test(name));
  return { ...Object.fromEntries(inherited), HOME: home };
}

/** Un fichero llamado "-algo" no debe interpretarse como una opción. */
export function fileArgument(path: string): string {
  return path.startsWith("-") ? `./${path}` : path;
}
