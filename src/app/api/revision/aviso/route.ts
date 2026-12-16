import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CORREOS_MAXIMOS, contarPendientes, correoConfigurado, enviarAviso, guardarAviso, leerAviso } from '@/lib/revision-aviso';
import { puedeResponder } from '@/lib/revision-servidor';

export const dynamic = 'force-dynamic';

// Entre un aviso y otro, para que un doble toque no mande dos veces.
const ESPERA_MS = 2 * 60 * 1000;

const error = (mensaje: string, status: number) => NextResponse.json({ error: mensaje }, { status });
const sinPermiso = () => error('No tenés permiso para avisar desde este dispositivo.', 403);

/** Todo lo de acá pide el PIN de respuestas: la lista de correos no se muestra sin él. */
export async function GET(request: Request) {
  if (!puedeResponder(request)) return sinPermiso();
  try {
    const [aviso, pendientes] = await Promise.all([leerAviso(), contarPendientes()]);
    return NextResponse.json({ ...aviso, pendientes, configurado: correoConfigurado() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[revision] no se pudo leer el aviso', e);
    return error('No se pudo cargar la lista de correos.', 500);
  }
}

/** Guarda la lista de correos. */
export async function PUT(request: Request) {
  if (!puedeResponder(request)) return sinPermiso();
  const datos = z
    .object({ correos: z.array(z.string().trim().toLowerCase().email().max(120)).max(CORREOS_MAXIMOS) })
    .safeParse(await request.json().catch(() => null));
  if (!datos.success) return error('Revisá que el correo esté bien escrito.', 400);
  try {
    const aviso = { ...(await leerAviso()), correos: [...new Set(datos.data.correos)] };
    await guardarAviso(aviso);
    return NextResponse.json({ correos: aviso.correos });
  } catch (e) {
    console.error('[revision] no se pudo guardar el aviso', e);
    return error('No se pudo guardar la lista.', 500);
  }
}

/** Manda el aviso a los correos guardados. */
export async function POST(request: Request) {
  if (!puedeResponder(request)) return sinPermiso();
  try {
    const [aviso, pendientes] = await Promise.all([leerAviso(), contarPendientes()]);
    if (!correoConfigurado()) return error('Falta configurar la cuenta de correo.', 503);
    if (!aviso.correos.length) return error('Cargá al menos un correo.', 400);
    if (!pendientes) return error('No hay piezas pendientes.', 409);
    if (aviso.ultimoEnvio && Date.now() - Date.parse(aviso.ultimoEnvio) < ESPERA_MS) {
      return error('Se avisó recién. Esperá un par de minutos.', 429);
    }

    const fallaron = await enviarAviso(aviso.correos, pendientes, new URL('/revision?estado=pendiente', request.url).href);
    const enviados = aviso.correos.length - fallaron.length;
    if (!enviados) return error('No se pudo enviar. Revisá la cuenta de correo y su contraseña de aplicación.', 502);

    const ultimoEnvio = new Date().toISOString();
    // Si no se puede anotar la hora, los mails ya salieron: no se informa como error.
    await guardarAviso({ ...aviso, ultimoEnvio }).catch((e) => console.error('[revision] no se anotó el envío', e));
    return NextResponse.json({ enviados, fallaron, ultimoEnvio });
  } catch (e) {
    console.error('[revision] no se pudo avisar', e);
    return error('No se pudo enviar el aviso.', 500);
  }
}
