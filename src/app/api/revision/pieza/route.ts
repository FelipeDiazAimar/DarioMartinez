import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  claveValida,
  guardarRevision,
  huellaDispositivo,
  leerPiezas,
  leerRevision,
  mandarAPapelera,
  paraNavegador,
  puedeResponder,
} from '@/lib/revision-servidor';
import { estadoAlCorregir, estadoAlResolver, textoCambios } from '@/lib/revision-reglas';
import { ESTADOS, type Comentario, type Estado, type Revision } from '@/lib/revision-tipos';

export const dynamic = 'force-dynamic';

const contenido = {
  /** Texto nuevo para el hilo; puede ir vacío si solo se corrigieron textos. */
  texto: z.string().max(4000),
  descripcion: z.string().max(4000).nullable(),
  textos: z.record(z.record(z.string().max(600))),
  autor: z.string().max(60),
  /** Fecha del estado que el navegador tenía a la vista. */
  base: z.string().nullable(),
};

const cuerpo = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('corregir'), id: z.string().max(100), ...contenido, decision: z.enum(['mantener', 'corregir']).optional() }),
  z.object({ accion: z.literal('aprobar'), id: z.string().max(100), ...contenido }),
  z.object({ accion: z.literal('desaprobar'), id: z.string().max(100), ...contenido }),
  z.object({ accion: z.literal('responder'), id: z.string().max(100), texto: z.string().max(4000), hechas: z.array(z.string().max(80)).max(200) }),
  z.object({ accion: z.literal('marcar'), id: z.string().max(100), comentario: z.string().max(80), hecha: z.boolean() }),
  z.object({ accion: z.literal('editar'), id: z.string().max(100), comentario: z.string().max(80), texto: z.string().max(4000) }),
  z.object({ accion: z.literal('borrar'), id: z.string().max(100), comentario: z.string().max(80) }),
  z.object({ accion: z.literal('estado'), id: z.string().max(100), estado: z.enum(ESTADOS) }),
  z.object({ accion: z.literal('publicar'), id: z.string().max(100) }),
]);

const error = (texto: string, status: number, extra: object = {}) => NextResponse.json({ error: texto, ...extra }, { status });
const nuevoId = () => `c-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

/** La versión anterior de la página mandaba PUT: avisar que hay que recargar. */
export function PUT() {
  return error('Hay una versión nueva de esta página. Recargala para seguir (lo que escribiste no se guardó).', 409, { recargar: true });
}

/** Borra una pieza (va a la papelera del almacén). Solo con el PIN de respuestas. */
export async function DELETE(request: Request) {
  if (!puedeResponder(request)) return error('No tenés permiso para borrar piezas desde este dispositivo.', 403);
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[\w.-]{1,100}$/.test(id)) return error('Pieza no válida.', 400);
  try {
    if (!(await leerPiezas()).some((p) => p.id === id)) return error('Esa pieza ya no está.', 404);
    await mandarAPapelera(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[revision] no se pudo borrar', e);
    return error('No se pudo borrar. Probá de nuevo.', 500);
  }
}

/** Guarda lo que se hizo en una pieza. Las reglas de estado se deciden acá, no en el navegador. */
export async function POST(request: Request) {
  if (!claveValida(request)) return error('Enlace no válido.', 401);

  const datos = cuerpo.safeParse(await request.json().catch(() => null));
  if (!datos.success) return error('No se pudo guardar: datos incompletos o demasiado largos.', 400);
  const pedido = datos.data;

  if ((pedido.accion === 'responder' || pedido.accion === 'marcar' || pedido.accion === 'estado' || pedido.accion === 'publicar') && !puedeResponder(request)) {
    return error('No tenés permiso para responder desde este dispositivo.', 403);
  }

  try {
    const pieza = (await leerPiezas()).find((p) => p.id === pedido.id);
    if (!pieza) return error('Esa pieza no existe.', 404);
    const actual = await leerRevision(pedido.id);
    const dispositivo = huellaDispositivo(request);
    const ahora = new Date().toISOString();
    let comentarios: Comentario[] = actual.comentarios.map((c) => ({ ...c }));
    let estado: Estado = actual.estado;
    let { textos, descripcion, autor, contenidoActualizado } = actual;

    if (pedido.accion === 'corregir' || pedido.accion === 'aprobar' || pedido.accion === 'desaprobar') {
      const descripcionNueva = pieza.descripcion === null ? null : pedido.descripcion;
      const cambioTextos = JSON.stringify(pedido.textos) !== JSON.stringify(actual.textos);
      const cambioDescripcion = descripcionNueva !== actual.descripcion;
      // Si otra persona cambió los textos mientras tanto, no pisar lo suyo. Lo del hilo se suma sin problema.
      if ((cambioTextos || cambioDescripcion) && actual.contenidoActualizado !== pedido.base) {
        return error(`${actual.autor || 'Otra persona'} guardó cambios en esta pieza mientras la tenías abierta.`, 409, {
          actual: paraNavegador(actual, request),
        });
      }
      const automatico = textoCambios(cambioTextos, cambioDescripcion, pieza.tipo === 'idea' ? 'idea' : 'descripción');
      const texto = [pedido.texto.trim(), automatico].filter(Boolean).join('\n');

      if (pedido.accion === 'corregir') {
        if (!texto) return error('No hay nada para guardar.', 400);
        const siguiente = estadoAlCorregir(actual.estado, pedido.decision);
        if (!siguiente) return error('Hay que elegir qué pasa con la pieza.', 409, { requiereDecision: true, estado: actual.estado });
        estado = siguiente;
      } else {
        if (pedido.accion === 'desaprobar' && pedido.texto.trim().length < 10) {
          return error('Escribí una nota de al menos 10 caracteres para desaprobar.', 400);
        }
        estado = pedido.accion === 'aprobar' ? 'aprobado' : 'desaprobado';
      }
      if (texto) {
        // Al aprobar, lo escrito es un comentario; si además se cambiaron textos, es algo para corregir.
        const tipo = pedido.accion === 'aprobar' && !automatico ? 'comentario' : 'correccion';
        comentarios.push({ id: nuevoId(), tipo, texto, autor: pedido.autor.trim(), fecha: ahora, dispositivo, ...(tipo === 'correccion' && { hecha: false }) });
      }
      if (cambioTextos || cambioDescripcion) contenidoActualizado = ahora;
      textos = pedido.textos;
      descripcion = descripcionNueva;
      autor = pedido.autor.trim();
    } else if (pedido.accion === 'estado') {
      // Modo personal: cualquier estado, sin reglas ni mensajes en el hilo.
      estado = pedido.estado;
    } else if (pedido.accion === 'publicar') {
      estado = 'publicada';
    } else if (pedido.accion === 'responder') {
      if (!pedido.texto.trim() && !pedido.hechas.length) return error('Escribí una respuesta o marcá algo como hecho.', 400);
      comentarios = comentarios.map((c) => (c.tipo === 'correccion' && pedido.hechas.includes(c.id) ? { ...c, hecha: true } : c));
      if (pedido.texto.trim()) comentarios.push({ id: nuevoId(), tipo: 'respuesta', texto: pedido.texto.trim(), autor: '', fecha: ahora, dispositivo });
      estado = estadoAlResolver(estado, comentarios);
    } else {
      const idComentario = pedido.comentario;
      const comentario = comentarios.find((c) => c.id === idComentario);
      if (!comentario) return error('Ese mensaje ya no está. Recargá la página.', 404);
      if (pedido.accion === 'marcar') {
        if (comentario.tipo !== 'correccion') return error('Solo se marcan las correcciones.', 400);
        comentario.hecha = pedido.hecha;
        estado = pedido.hecha ? estadoAlResolver(estado, comentarios) : estado === 'pendiente' ? 'correcciones' : estado;
      } else {
        const propio = Boolean(dispositivo && comentario.dispositivo === dispositivo);
        if (!propio && !puedeResponder(request)) return error('Solo se puede cambiar lo que escribiste desde este dispositivo.', 403);
        if (comentario.tipo === 'version') return error('Ese aviso no se puede cambiar.', 400);
        if (pedido.accion === 'editar') {
          if (!pedido.texto.trim()) return error('El mensaje no puede quedar vacío. Para sacarlo, usá «Borrar».', 400);
          comentario.texto = pedido.texto.trim();
          comentario.editado = ahora;
        } else {
          comentarios = comentarios.filter((c) => c !== comentario);
          estado = estadoAlResolver(estado, comentarios);
        }
      }
    }

    const revision: Revision = { estado, comentarios, descripcion, textos, autor, actualizado: ahora, contenidoActualizado };
    await guardarRevision(pedido.id, revision);
    return NextResponse.json({ revision: paraNavegador(revision, request) });
  } catch (e) {
    console.error('[revision] no se pudo guardar', e);
    return error('No se pudo guardar. Probá de nuevo.', 500);
  }
}
