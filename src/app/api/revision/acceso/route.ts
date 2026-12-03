import { NextResponse } from 'next/server';
import { z } from 'zod';
import { COOKIE_RESPUESTA, DURACION_RESPUESTA, firmaSiPinRespuesta } from '@/lib/revision-servidor';

export const dynamic = 'force-dynamic';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Activa las respuestas en este dispositivo si el PIN es correcto. */
export async function POST(request: Request) {
  const datos = z.object({ pin: z.string().max(40) }).safeParse(await request.json().catch(() => null));
  const firma = datos.success ? firmaSiPinRespuesta(datos.data.pin) : null;
  if (!firma) {
    // Frena a quien pruebe PIN al azar.
    await esperar(1500);
    return NextResponse.json({ error: 'PIN incorrecto.' }, { status: 403 });
  }
  const respuesta = NextResponse.json({ ok: true });
  respuesta.cookies.set(COOKIE_RESPUESTA, firma, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: DURACION_RESPUESTA,
  });
  return respuesta;
}

/** Lo desactiva en este dispositivo. */
export function DELETE() {
  const respuesta = NextResponse.json({ ok: true });
  respuesta.cookies.set(COOKIE_RESPUESTA, '', { path: '/', maxAge: 0 });
  return respuesta;
}
