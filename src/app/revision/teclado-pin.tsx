'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Delete, Loader2, Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Props = {
  titulo: string;
  /** Cantidad de dígitos: al completarlos se envía solo. */
  digitos: number;
  ocupado: boolean;
  error: string;
  alCompletar: (pin: string) => void;
  alCerrar: () => void;
};

const TECLA =
  'flex h-14 items-center justify-center rounded-2xl border border-primary/12 bg-[#F6F9FF] font-headline text-2xl font-bold text-foreground shadow-2xs transition-all duration-150 hover:border-primary/40 hover:bg-[#EBF2FF] hover:text-primary active:scale-95 active:bg-primary active:text-white disabled:opacity-50';
const TECLA_SECUNDARIA =
  'flex h-14 items-center justify-center rounded-2xl border border-border bg-white text-foreground transition-all hover:bg-muted active:scale-95 disabled:opacity-40';

/** Teclado numérico en pantalla. Funciona también con el teclado de la PC. */
export function TecladoPin({ titulo, digitos, ocupado, error, alCompletar, alCerrar }: Props) {
  const [pin, setPin] = useState('');

  // Si vuelve con error, se empieza de nuevo.
  useEffect(() => {
    if (error) setPin('');
  }, [error]);

  const tocar = (d: string) => {
    if (ocupado) return;
    setPin((antes) => {
      if (antes.length >= digitos) return antes;
      const siguiente = antes + d;
      if (siguiente.length === digitos) window.setTimeout(() => alCompletar(siguiente), 120);
      return siguiente;
    });
  };

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        tocar(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPin((p) => p.slice(0, -1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        alCerrar();
      }
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  });

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
      <div className="w-full max-w-[330px] overflow-hidden rounded-[2rem] border border-primary/15 bg-white shadow-[0_32px_70px_-20px_rgba(4,17,51,0.55)]">
        <div className="relative bg-gradient-to-br from-[#041133] via-[#002878] to-[#1D44B2] px-6 pb-5 pt-5 text-white">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 h-8 w-8 rounded-full text-white/75 hover:bg-white/15 hover:text-white"
            onClick={alCerrar}
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </Button>
          <div className="flex flex-col items-center text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              {ocupado ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lock className="h-5 w-5" />}
            </span>
            <h3 className="mt-3 font-headline text-lg font-extrabold tracking-tight">{titulo}</h3>
            <p className="mt-0.5 text-xs text-blue-100/85">Ingresá el PIN de {digitos} dígitos</p>
            <div className="mt-4 flex items-center justify-center gap-3">
              {Array.from({ length: digitos }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-4 w-4 rounded-full border-2 transition-all duration-150',
                    error
                      ? 'border-rose-300 bg-rose-400/30'
                      : i < pin.length
                        ? 'scale-110 border-amber-300 bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.75)]'
                        : 'border-white/40 bg-white/10',
                  )}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="p-5">
          <div className="mb-3 min-h-[18px] text-center">{error && <p className="text-xs font-semibold text-rose-600">{error}</p>}</div>
          <div className="grid grid-cols-3 gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" disabled={ocupado} onClick={() => tocar(d)} className={TECLA}>
                {d}
              </button>
            ))}
            <button type="button" disabled={ocupado || !pin} onClick={() => setPin('')} className={cn(TECLA_SECUNDARIA, 'text-xs font-bold uppercase tracking-wider text-muted-foreground')}>
              Borrar
            </button>
            <button type="button" disabled={ocupado} onClick={() => tocar('0')} className={TECLA}>
              0
            </button>
            <button type="button" disabled={ocupado || !pin} onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Borrar último dígito" className={TECLA_SECUNDARIA}>
              <Delete className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
