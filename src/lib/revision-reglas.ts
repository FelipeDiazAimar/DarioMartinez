// Reglas de estado de /revision. Sin dependencias: se usan en el servidor (que decide)
// y en el navegador (que solo anticipa lo que va a pasar para decirlo en el botón).
import type { Comentario, Decision, Estado } from '@/lib/revision-tipos';

/** Las aprobadas, desaprobadas y publicadas no cambian solas: hay que elegir en la ventana. */
export const pideDecision = (estado: Estado) => estado === 'aprobado' || estado === 'desaprobado' || estado === 'publicada';

/**
 * Estado después de una corrección (texto en el hilo o cambio de textos/descripción).
 * Devuelve null si la pieza está aprobada o desaprobada y no se eligió qué hacer.
 */
export function estadoAlCorregir(estado: Estado, decision?: Decision): Estado | null {
  if (!pideDecision(estado)) return 'correcciones';
  if (!decision) return null;
  return decision === 'corregir' ? 'correcciones' : estado;
}

export const abiertas = (comentarios: Comentario[]) => comentarios.filter((c) => c.tipo === 'correccion' && !c.hecha);

/** Al marcar como hechas todas las correcciones, una pieza «con correcciones» vuelve a pendiente para revisarla. */
export function estadoAlResolver(estado: Estado, comentarios: Comentario[]): Estado {
  return estado === 'correcciones' && abiertas(comentarios).length === 0 ? 'pendiente' : estado;
}

/** Texto automático del hilo cuando alguien corrige textos o la descripción. */
export function textoCambios(cambioTextos: boolean, cambioDescripcion: boolean, nombreDescripcion: string) {
  const partes = [cambioTextos && 'los textos de la imagen', cambioDescripcion && `la ${nombreDescripcion.toLowerCase()}`].filter(Boolean);
  return partes.length ? `Corrigió ${partes.join(' y ')}.` : '';
}

/**
 * Pasa la nota única de antes al hilo. Cada párrafo es un mensaje: los que empiezan con ✅
 * son respuestas y el resto correcciones; una corrección seguida de una respuesta queda hecha.
 */
export function comentariosDesdeNota(nota: string, autor: string, fecha: string): Comentario[] {
  const parrafos = nota
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const ultimaRespuesta = parrafos.map((p) => p.startsWith('✅')).lastIndexOf(true);
  return parrafos.map((p, i) => {
    const respuesta = p.startsWith('✅');
    return {
      id: `antes-${i + 1}`,
      tipo: respuesta ? 'respuesta' : 'correccion',
      texto: respuesta ? p.replace(/^✅\s*/, '') : p,
      autor: respuesta ? '' : autor,
      fecha,
      ...(!respuesta && { hecha: i < ultimaRespuesta }),
    } satisfies Comentario;
  });
}
