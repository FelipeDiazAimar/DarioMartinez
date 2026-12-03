'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, CornerDownRight, Pencil, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { Comentario } from '@/lib/revision-tipos';
import { cuando } from './comun';

type Props = {
  comentarios: Comentario[];
  /** Este dispositivo tiene el PIN de respuestas: puede marcar hechas y cambiar cualquier mensaje. */
  responder: boolean;
  ocupado: boolean;
  alMarcar: (id: string, hecha: boolean) => void;
  alEditar: (id: string, texto: string) => Promise<boolean>;
  alBorrar: (id: string) => void;
  className?: string;
};

/** El hilo de una pieza: correcciones del grupo, respuestas y avisos de versión nueva, del más viejo al más nuevo. */
export function Hilo({ comentarios, responder, ocupado, alMarcar, alEditar, alBorrar, className }: Props) {
  const final = useRef<HTMLDivElement>(null);
  // Al abrir o al llegar un mensaje nuevo, se ve lo último.
  useEffect(() => {
    final.current?.scrollIntoView({ block: 'end' });
  }, [comentarios.length]);

  if (!comentarios.length) {
    return (
      <div className={cn('grid place-items-center rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground', className)}>
        Todavía no hay correcciones.
      </div>
    );
  }
  return (
    <div className={cn('space-y-2.5 overflow-y-auto overscroll-contain', className)}>
      {comentarios.map((c) =>
        c.tipo === 'version' ? (
          <div key={c.id} className="flex items-center gap-2 py-1 text-xs font-semibold text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <Upload className="h-3.5 w-3.5" />
            {c.texto} {cuando(c.fecha)}
            <span className="h-px flex-1 bg-border" />
          </div>
        ) : (
          <Mensaje key={c.id} comentario={c} responder={responder} ocupado={ocupado} alMarcar={alMarcar} alEditar={alEditar} alBorrar={alBorrar} />
        ),
      )}
      <div ref={final} />
    </div>
  );
}

function Mensaje({ comentario: c, responder, ocupado, alMarcar, alEditar, alBorrar }: Omit<Props, 'comentarios' | 'className'> & { comentario: Comentario }) {
  const [editando, setEditando] = useState<string | null>(null);
  const [borrando, setBorrando] = useState(false);
  const esRespuesta = c.tipo === 'respuesta';
  const hecha = c.tipo === 'correccion' && c.hecha;
  const puedeCambiar = c.mio || responder;
  const encabezado = esRespuesta ? 'Respuesta' : c.tipo === 'comentario' ? `${c.autor || 'Comentario'}` : c.autor || 'Corrección';

  return (
    <article
      className={cn(
        'rounded-xl border p-3 text-sm',
        esRespuesta && 'ml-5 border-emerald-200 bg-emerald-50',
        c.tipo === 'correccion' && !hecha && 'border-l-4 border-blue-200 border-l-blue-700 bg-white',
        hecha && 'border-slate-200 bg-slate-50 text-muted-foreground',
        c.tipo === 'comentario' && 'border-slate-200 bg-white',
      )}
    >
      <header className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {esRespuesta && <CornerDownRight className="h-3.5 w-3.5 text-emerald-700" />}
        <span className={cn('font-semibold', esRespuesta ? 'text-emerald-800' : 'text-foreground')}>{encabezado}</span>
        <span className="text-muted-foreground">
          {cuando(c.fecha)}
          {c.editado && ' · editado'}
        </span>
        {c.tipo === 'correccion' && (
          <span
            className={cn(
              'ml-auto rounded-full px-2 py-0.5 font-semibold',
              hecha ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800',
            )}
          >
            {hecha ? 'Hecha' : 'Por corregir'}
          </span>
        )}
      </header>

      {editando !== null ? (
        <div className="space-y-2">
          <Textarea autoFocus value={editando} maxLength={4000} onChange={(e) => setEditando(e.target.value)} className="min-h-[80px] text-base" />
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="flex-1" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              className="flex-1"
              disabled={ocupado || !editando.trim()}
              onClick={async () => {
                if (await alEditar(c.id, editando)) setEditando(null);
              }}
            >
              Guardar
            </Button>
          </div>
        </div>
      ) : (
        <p className={cn('whitespace-pre-wrap break-words leading-snug', hecha && 'line-through decoration-slate-300')}>{c.texto}</p>
      )}

      {editando === null && (responder && c.tipo === 'correccion' || puedeCambiar) && (
        <footer className="mt-2 flex flex-wrap items-center gap-1.5">
          {responder && c.tipo === 'correccion' && (
            <Button
              size="sm"
              variant={hecha ? 'outline' : 'secondary'}
              className="h-8 gap-1 px-2.5"
              disabled={ocupado}
              onClick={() => alMarcar(c.id, !hecha)}
            >
              <Check className="h-3.5 w-3.5" />
              {hecha ? 'Volver a abrir' : 'Marcar hecha'}
            </Button>
          )}
          {puedeCambiar && !borrando && (
            <>
              <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-muted-foreground" onClick={() => setEditando(c.texto)}>
                <Pencil className="h-3.5 w-3.5" /> Editar
              </Button>
              <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-muted-foreground" onClick={() => setBorrando(true)}>
                <Trash2 className="h-3.5 w-3.5" /> Borrar
              </Button>
            </>
          )}
          {borrando && (
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              ¿Borrar este mensaje?
              <Button size="sm" variant="destructive" className="h-8 px-3" disabled={ocupado} onClick={() => alBorrar(c.id)}>
                Sí, borrar
              </Button>
              <Button size="sm" variant="outline" className="h-8 px-3" onClick={() => setBorrando(false)}>
                No
              </Button>
            </span>
          )}
        </footer>
      )}
    </article>
  );
}
