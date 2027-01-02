// Errores del servidor de la PC (contrato en docs/especificacion-completa-nc.md, sección 4).
export type ApiErrorKind =
  | 'invalid' // 400 datos inválidos
  | 'unauthorized' // 401 iniciar sesión
  | 'forbidden' // 403 sin permiso u origen distinto
  | 'not_found' // 404
  | 'conflict' // 409 versión, estado o clave duplicada
  | 'rate_limited' // 429 demasiados intentos
  | 'busy' // 503 base ocupada
  | 'server' // otro error del servidor
  | 'network' // sin conexión, certificado no confiable o PC apagada
  | 'timeout'; // el servidor no respondió a tiempo

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, status: number | null, message: string) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

// Errores 4xx (salvo 429) son una respuesta de la PC: reintentar igual no cambia nada.
export const refused = (error: ApiError) => error.status !== null && error.status >= 400 && error.status < 500 && error.status !== 429;

export function kindFromStatus(status: number): ApiErrorKind {
  switch (status) {
    case 400:
      return 'invalid';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 429:
      return 'rate_limited';
    case 503:
      return 'busy';
    default:
      return 'server';
  }
}

// Texto en español sencillo para mostrar en pantalla.
export function messageForUser(error: ApiError): string {
  switch (error.kind) {
    case 'invalid':
      return 'Revisa los datos: el servidor no los aceptó.';
    case 'unauthorized':
      return 'Usuario o contraseña incorrectos, o la sesión ya venció.';
    case 'forbidden':
      return 'Tu usuario no tiene permiso para esto.';
    case 'not_found':
      return 'No se encontró lo que buscabas.';
    case 'conflict':
      return 'Alguien más cambió esto antes. Vuelve a abrirlo.';
    case 'rate_limited':
      return 'Demasiados intentos. Espera un momento y vuelve a probar.';
    case 'busy':
      return 'La PC está ocupada. Intenta de nuevo en unos segundos.';
    case 'timeout':
      return 'La PC no respondió a tiempo. Revisa que esté encendida.';
    case 'network':
      return 'No se pudo conectar con la PC. Revisa que esté encendida, que el celular esté en el Wi-Fi de la casa y que el certificado esté instalado.';
    default:
      return 'El servidor tuvo un problema. Intenta de nuevo.';
  }
}
