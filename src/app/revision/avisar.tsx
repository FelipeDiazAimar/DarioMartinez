'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mail, Send, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cuando } from './comun';

type Datos = { correos: string[]; ultimoEnvio: string | null; pendientes: number; configurado: boolean };

/** Lista de correos y botón para avisar que hay piezas pendientes. */
export function Avisar({ alCerrar }: { alCerrar: () => void }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [nuevo, setNuevo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [listo, setListo] = useState('');

  const pedir = useCallback(async (method: 'GET' | 'PUT' | 'POST', cuerpo?: unknown) => {
    const r = await fetch('/api/revision/aviso', {
      method,
      cache: 'no-store',
      headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const respuesta = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(respuesta.error || 'No se pudo completar.');
    return respuesta;
  }, []);

  async function intentar(accion: () => Promise<void>) {
    setOcupado(true);
    setError('');
    setListo('');
    try {
      await accion();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar.');
    } finally {
      setOcupado(false);
    }
  }

  useEffect(() => {
    pedir('GET')
      .then(setDatos)
      .catch((e) => setError(e.message));
  }, [pedir]);

  const guardar = (correos: string[]) =>
    intentar(async () => {
      const r = await pedir('PUT', { correos });
      setDatos((d) => d && { ...d, correos: r.correos });
      setNuevo('');
    });

  const enviar = () =>
    intentar(async () => {
      const r = await pedir('POST');
      setDatos((d) => d && { ...d, ultimoEnvio: r.ultimoEnvio });
      setListo(
        r.fallaron.length
          ? `Enviado a ${r.enviados}. No salió a: ${r.fallaron.join(', ')}.`
          : `Aviso enviado a ${r.enviados} ${r.enviados === 1 ? 'correo' : 'correos'}.`,
      );
    });

  const puedeEnviar = Boolean(datos && datos.configurado && datos.correos.length && datos.pendientes) && !ocupado;

  return (
    <div role="dialog" aria-modal="true" aria-label="Avisar por mail" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4" onClick={alCerrar}>
      <div className="flex max-h-[85dvh] w-full max-w-sm flex-col gap-4 overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-headline text-lg font-bold">
              <Mail className="h-5 w-5 text-primary" />
              Avisar por mail
            </h2>
            {datos && (
              <p className="mt-1 text-sm text-muted-foreground">
                {datos.pendientes} {datos.pendientes === 1 ? 'pieza pendiente' : 'piezas pendientes'}
                {datos.ultimoEnvio ? ` · último aviso ${cuando(datos.ultimoEnvio)}` : ''}
              </p>
            )}
          </div>
          <Button variant="ghost" size="icon" className="rounded-full" onClick={alCerrar} aria-label="Cerrar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        {!datos && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}

        {datos && (
          <>
            {datos.correos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay correos cargados.</p>
            ) : (
              <ul className="divide-y divide-border rounded-2xl border border-border">
                {datos.correos.map((correo) => (
                  <li key={correo} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1">
                    <span className="min-w-0 break-all text-sm">{correo}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 rounded-full text-muted-foreground hover:text-destructive"
                      disabled={ocupado}
                      onClick={() => guardar(datos.correos.filter((c) => c !== correo))}
                      aria-label={`Quitar ${correo}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (nuevo.trim()) guardar([...datos.correos, nuevo.trim()]);
              }}
            >
              <Input type="email" autoCapitalize="none" autoComplete="off" placeholder="correo@ejemplo.com" aria-label="Correo para agregar" value={nuevo} onChange={(e) => setNuevo(e.target.value)} />
              <Button type="submit" variant="outline" disabled={ocupado || !nuevo.trim()}>
                Agregar
              </Button>
            </form>

            {!datos.configurado && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Todavía no está configurada la cuenta que envía.</p>}
          </>
        )}

        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
        {listo && <p role="status" className="text-sm font-medium text-emerald-700">{listo}</p>}

        <Button size="lg" className="rounded-full" disabled={!puedeEnviar} onClick={enviar}>
          <Send className="mr-2 h-4 w-4" />
          {ocupado ? 'Un momento…' : datos?.correos.length ? `Enviar aviso a ${datos.correos.length}` : 'Enviar aviso'}
        </Button>
      </div>
    </div>
  );
}
