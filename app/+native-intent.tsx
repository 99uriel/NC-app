// Enlaces que llegan de fuera (otra app o una página web, como ncapp://ticket/12): siempre abren
// Inicio. La app no usa enlaces externos; así nadie abre desde fuera una pantalla que hace algo al
// abrirse (el ticket se emite en la PC) y la dirección del enlace ni siquiera se interpreta.
export function redirectSystemPath(_options: { path: string; initial: boolean }): string {
  return '/';
}
