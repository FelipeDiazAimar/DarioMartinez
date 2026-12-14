import type { Estado, Lamina, Revision, Tipo } from '@/lib/revision-tipos';

export const NOMBRE_ESTADO: Record<Estado, string> = {
  pendiente: 'Pendiente',
  correcciones: 'Con correcciones',
  aprobado: 'Aprobada',
  desaprobado: 'Desaprobada',
  publicada: 'Publicada',
};

/** Primero lo que falta revisar. */
export const ORDEN_ESTADO: Record<Estado, number> = { pendiente: 0, correcciones: 1, desaprobado: 2, aprobado: 3, publicada: 4 };

/** Franja de la tarjeta (fondo lleno) y borde, para ver el estado de un vistazo. */
export const COLOR_ESTADO: Record<Estado, string> = {
  pendiente: 'bg-amber-400 text-amber-950',
  correcciones: 'bg-blue-700 text-white',
  aprobado: 'bg-green-700 text-white',
  desaprobado: 'bg-red-600 text-white',
  publicada: 'bg-purple-700 text-white',
};

export const BORDE_ESTADO: Record<Estado, string> = {
  pendiente: 'border-amber-400',
  correcciones: 'border-blue-700',
  aprobado: 'border-green-700',
  desaprobado: 'border-red-600',
  publicada: 'border-purple-700',
};

export const NOMBRE_TIPO: Record<Tipo, string> = { publicacion: 'Publicación', historia: 'Historia', video: 'Video', idea: 'Idea', portada: 'Portada web' };

export function hayTextoCorregido(revision: Revision) {
  return revision.descripcion !== null || Object.values(revision.textos).some((t) => Object.keys(t).length > 0);
}

const DISPOSITIVO = 'dm-revision-dispositivo';

/** Id al azar de este navegador: permite editar o borrar lo que se escribió desde acá. */
export function idDispositivo() {
  try {
    let id = localStorage.getItem(DISPOSITIVO);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DISPOSITIVO, id);
    }
    return id;
  } catch {
    return '';
  }
}

export const encabezados = (clave: string, extra: Record<string, string> = {}) => ({
  'x-revision-clave': clave,
  'x-revision-dispositivo': idDispositivo(),
  ...extra,
});

/** «hoy 14:32», «ayer 9:05» o «3/12 14:32». */
export function cuando(fecha: string) {
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return '';
  const hora = d.toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit' });
  const dia = (x: Date) => x.toDateString();
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86_400_000);
  if (dia(d) === dia(hoy)) return `hoy ${hora}`;
  if (dia(d) === dia(ayer)) return `ayer ${hora}`;
  return `${d.getDate()}/${d.getMonth() + 1} ${hora}`;
}

/** Para las tarjetas: cuántas correcciones faltan y si lo último es una respuesta. */
export function resumenHilo(revision: Revision) {
  const porCorregir = revision.comentarios.filter((c) => c.tipo === 'correccion' && !c.hecha).length;
  // Después de una versión nueva ya no cuenta como «respondida».
  const ultimo = revision.comentarios.at(-1);
  return { porCorregir, respondida: ultimo?.tipo === 'respuesta', mensajes: revision.comentarios.filter((c) => c.tipo !== 'version').length };
}

const descargas = new Map<string, Promise<string>>();

/** HTML de una lámina (se pide una sola vez por visita, con reintentos automáticos ante fallos transitorios). */
export function pedirHtml(lamina: Lamina, clave: string) {
  const ruta = lamina.html!;
  let pedido = descargas.get(ruta);
  if (!pedido) {
    const descargar = async (): Promise<string> => {
      let ultimoError: unknown;
      for (let intento = 0; intento < 3; intento++) {
        try {
          // `v` cambia con cada versión subida: sin él, el navegador sigue mostrando la que guardó.
          const r = await fetch(`/api/revision/lamina?id=${encodeURIComponent(lamina.id)}&v=${encodeURIComponent(ruta)}`, {
            headers: { 'x-revision-clave': clave },
          });
          const datos = await r.json();
          if (!r.ok) throw new Error(datos.error || 'No se pudo abrir la pieza.');
          return datos.html as string;
        } catch (err) {
          ultimoError = err;
          if (intento < 2) await new Promise((ok) => setTimeout(ok, 400 * (intento + 1)));
        }
      }
      throw ultimoError;
    };
    pedido = descargar();
    pedido.catch(() => descargas.delete(ruta));
    descargas.set(ruta, pedido);
  }
  return pedido;
}

/** Textos visibles de la pieza, en el orden en que aparecen en el documento. */
export function nodosDeTexto(doc: Document) {
  const recorrido = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  const nodos: Text[] = [];
  while (recorrido.nextNode()) {
    const nodo = recorrido.currentNode as Text;
    if (nodo.nodeValue?.trim() && !nodo.parentElement?.closest('style,script')) nodos.push(nodo);
  }
  return nodos;
}
