'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SpeechRecognitionResultItem {
  transcript: string;
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionResultItem;
}

interface SpeechRecognitionResultList {
  readonly length: number;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  readonly results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type Props = {
  valor: string;
  alCambiar: (texto: string) => void;
  alError?: (mensaje: string) => void;
  disabled?: boolean;
  className?: string;
};

function obtenerReconocimiento(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Botón de micrófono para dictar texto usando la Web Speech API (celular y PC). */
export function BotonDictado({ valor, alCambiar, alError, disabled, className }: Props) {
  const [escuchando, setEscuchando] = useState(false);
  const reconocimientoRef = useRef<SpeechRecognitionInstance | null>(null);
  const baseRef = useRef('');
  const alCambiarRef = useRef(alCambiar);
  const alErrorRef = useRef(alError);

  alCambiarRef.current = alCambiar;
  alErrorRef.current = alError;

  useEffect(() => {
    return () => {
      reconocimientoRef.current?.abort();
      reconocimientoRef.current = null;
    };
  }, []);

  function detener() {
    reconocimientoRef.current?.stop();
    setEscuchando(false);
  }

  function alternar() {
    if (escuchando) {
      detener();
      return;
    }

    const Reconocimiento = obtenerReconocimiento();
    if (!Reconocimiento) {
      alErrorRef.current?.('Tu navegador no soporta dictado por voz.');
      return;
    }

    const rec = new Reconocimiento();
    rec.lang = 'es-AR';
    rec.continuous = true;
    rec.interimResults = true;

    baseRef.current = valor;

    rec.onresult = (event) => {
      const partes: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        const texto = (event.results[i][0]?.transcript ?? '').trim();
        if (texto) partes.push(texto);
      }
      const limpio = partes.join(' ');
      if (!limpio) return;
      const base = baseRef.current;
      const separador = base && !/\s$/.test(base) ? ' ' : '';
      alCambiarRef.current(`${base}${separador}${limpio}`);
    };

    rec.onerror = (event) => {
      if (event.error === 'aborted' || event.error === 'no-speech') return;
      const mensajes: Record<string, string> = {
        'not-allowed': 'Permití el acceso al micrófono para dictar.',
        'service-not-allowed': 'Permití el acceso al micrófono para dictar.',
        'audio-capture': 'No se encontró un micrófono disponible.',
        network: 'Error de conexión con el dictado por voz.',
      };
      alErrorRef.current?.(mensajes[event.error] ?? 'No se pudo iniciar el dictado por voz.');
      setEscuchando(false);
    };

    rec.onend = () => {
      reconocimientoRef.current = null;
      setEscuchando(false);
    };

    try {
      reconocimientoRef.current = rec;
      rec.start();
      setEscuchando(true);
    } catch {
      reconocimientoRef.current = null;
      setEscuchando(false);
      alErrorRef.current?.('No se pudo iniciar el dictado por voz.');
    }
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={alternar}
      aria-pressed={escuchando}
      aria-label={escuchando ? 'Detener dictado por voz' : 'Dictar por voz'}
      title={escuchando ? 'Detener dictado' : 'Dictar por voz'}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-md shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        escuchando
          ? 'animate-pulse bg-red-600 text-white hover:bg-red-700'
          : 'bg-primary text-white hover:bg-primary/90',
        className,
      )}
    >
      {escuchando ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
    </button>
  );
}
