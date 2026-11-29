/** Fondo raster propio para QA: no intercepta API/Socket.IO ni altera datos. */
import { Map as MapaLibre } from 'maplibre-gl';
export function instalarTeselasLocales() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const pincel = canvas.getContext('2d')!; pincel.fillStyle = '#edf2f7'; pincel.fillRect(0, 0, 256, 256);
  const tesela = canvas.toDataURL('image/png'), original = window.fetch.bind(window);
  const esTesela = (url: string) => url.startsWith('https://tile.openstreetmap.org/');
  window.fetch = (recurso, opciones) => {
    const url = typeof recurso === 'string' ? recurso : recurso instanceof URL ? recurso.href : recurso.url;
    return esTesela(url) ? original(tesela) : original(recurso, opciones);
  };
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...descriptor, set(this: HTMLImageElement, url: string) { descriptor.set!.call(this, esTesela(url) ? tesela : url); } });
  const emitir = MapaLibre.prototype.fire;
  Object.defineProperty(MapaLibre.prototype, 'fire', { configurable: true, writable: true, value(this: MapaLibre, evento: unknown, ...args: unknown[]) {
    if (evento && typeof evento === 'object' && 'type' in evento && ['load', 'moveend'].includes(String(evento.type))) document.documentElement.dataset.camara = JSON.stringify({ centro: this.getCenter().toArray(), zoom: this.getZoom() });
    return Reflect.apply(emitir, this, [evento, ...args]);
  } });
}
