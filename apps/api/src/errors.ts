/** Base para errores de dominio con un status HTTP asociado. Ver server.ts para el error handler global que las traduce a respuesta. */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = new.target.name;
  }
}
