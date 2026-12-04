'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Columns2,
  Copy,
  Loader2,
  MessageSquareText,
  Printer,
  RotateCcw,
  Send,
  ThumbsDown,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { pideDecision } from '@/lib/revision-reglas';
import { ESTADOS, REVISION_VACIA, type Decision, type Estado, type Pieza as DatosPieza, type Revision } from '@/lib/revision-tipos';
import { Carrete } from './carrete';
import { Comparar } from './comparar';
import { NOMBRE_ESTADO, NOMBRE_TIPO, encabezados, resumenHilo } from './comun';
import { BotonDictado } from './dictado';
import { EditorMovil, useVentanaVisible } from './editor-movil';
import { MarcaEstado } from './estado';
import { Hilo } from './hilo';
import { imprimir } from './imprimir';
import { Pieza } from './lamina';

const AUTOR_GUARDADO = 'dm-revision-autor';
const MINIMO_DESAPROBAR = 10;
// PC con mouse: se escribe sobre la pieza. El resto (celular, tableta) usa el campo grande.
const ESCRITORIO = '(min-width: 1024px) and (pointer: fine)';

type Borrador = { textos: Revision['textos']; descripcion: string; mensaje: string };
/** Lo que se está cambiando en una pieza y todavía no se guardó. */
type Trabajo = Borrador & { historial: Borrador[]; base: string | null };
type Editando = { que: 'texto'; lamina: number; indice: number; original: string } | { que: 'descripcion' };
type Aviso = { texto: string; mal?: boolean };

type Props = {
  /** Las piezas entre las que se puede desplazar, en orden. */
  piezas: DatosPieza[];
  actual: string;
  revisiones: Record<string, Revision>;
  clave: string;
  /** Este dispositivo tiene el PIN de respuestas. */
  responder: boolean;
  alGuardar: (id: string, revision: Revision) => void;
  alIr: (id: string | null) => void;
  /** Ya se borró en el servidor: sacarla de la lista. */
  alBorrar: (id: string) => void;
};

const trabajoInicial = (pieza: DatosPieza, revision: Revision): Trabajo => ({
  textos: revision.textos,
  descripcion: revision.descripcion ?? pieza.descripcion ?? '',
  mensaje: '',
  historial: [],
  base: revision.contenidoActualizado,
});

const descripcionCambiada = (pieza: DatosPieza, descripcion: string) => (pieza.descripcion === null || descripcion === pieza.descripcion ? null : descripcion);

const contenidoDistinto = (pieza: DatosPieza, trabajo: Trabajo, revision: Revision) =>
  descripcionCambiada(pieza, trabajo.descripcion) !== revision.descripcion || JSON.stringify(trabajo.textos) !== JSON.stringify(revision.textos);

const difiere = (pieza: DatosPieza, trabajo: Trabajo, revision: Revision) => trabajo.mensaje.trim() !== '' || contenidoDistinto(pieza, trabajo, revision);

/** Vista de acotaciones: todo a la vista, debajo del encabezado del sitio y sin desplazarse hacia abajo. */
export function Detalle({ piezas, actual, revisiones, clave, responder, alGuardar, alIr, alBorrar }: Props) {
  const [escritorio] = useState(() => window.matchMedia(ESCRITORIO).matches);
  const posicion = Math.max(0, piezas.findIndex((p) => p.id === actual));
  const pieza = piezas[posicion];
  const revisionDe = (id: string) => revisiones[id] ?? REVISION_VACIA;
  const revision = revisionDe(pieza.id);

  // Cada pieza conserva sus cambios al pasar a otra.
  const [trabajos, setTrabajos] = useState<Record<string, Trabajo>>({});
  const trabajoDe = (p: DatosPieza) => trabajos[p.id] ?? trabajoInicial(p, revisionDe(p.id));
  const borrador = trabajoDe(pieza);
  const { historial } = borrador;
  const ultimoPaso = useRef({ grupo: '', momento: 0 });
  const [editando, setEditando] = useState<Editando | null>(null);
  // Pieza que se está comparando con su original.
  const [comparando, setComparando] = useState<string | null>(null);
  const [autor, setAutor] = useState('');
  const [decidiendo, setDecidiendo] = useState(false);
  const [borrando, setBorrando] = useState<string | null>(null);
  const [eligiendoEstado, setEligiendoEstado] = useState<string | null>(null);
  const [hilo, setHilo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<(Aviso & { id: string }) | null>(null);
  const mensajeEstado = aviso?.id === pieza.id ? aviso : null;
  const avisar = (m: Aviso | null) => setAviso(m && { id: pieza.id, ...m });

  const { textos, descripcion, mensaje } = borrador;
  const llevaDescripcion = pieza.descripcion !== null;
  const nombreDescripcion = pieza.tipo === 'idea' ? 'Idea' : 'Descripción';
  const descripcionNueva = descripcionCambiada(pieza, descripcion);
  const sinGuardar = difiere(pieza, borrador, revision);
  const contenidoCambiado = contenidoDistinto(pieza, borrador, revision);
  const hayMensaje = mensaje.trim() !== '';
  const distintaDelOriginal = Object.keys(textos).length > 0 || descripcionNueva !== null;
  const comparacion = comparando === pieza.id;
  const pendientesDeGuardar = piezas.filter((p) => trabajos[p.id] && difiere(p, trabajos[p.id], revisionDe(p.id))).length;
  const resumen = resumenHilo(revision);

  const fijar = (parte: Partial<Trabajo>) => setTrabajos((t) => ({ ...t, [pieza.id]: { ...(t[pieza.id] ?? trabajoInicial(pieza, revision)), ...parte } }));

  /** Un paso de "Deshacer" por cada campo tocado; lo que se escribe de corrido cuenta como uno solo. */
  function cambiar(parte: Partial<Borrador>, campo: string) {
    const ahora = Date.now();
    const grupo = `${pieza.id}:${campo}`;
    const nuevoPaso = ultimoPaso.current.grupo !== grupo || ahora - ultimoPaso.current.momento > 1200;
    ultimoPaso.current = { grupo, momento: ahora };
    fijar({ ...parte, ...(nuevoPaso && { historial: [...historial.slice(-99), { textos, descripcion, mensaje }] }) });
    avisar(null);
  }

  function cambiarTextos(laminaId: string, cambios: Record<string, string>) {
    const antes = textos[laminaId] ?? {};
    const tocado = [...new Set([...Object.keys(antes), ...Object.keys(cambios)])].find((i) => antes[i] !== cambios[i]);
    if (tocado === undefined) return;
    const nuevos = { ...textos };
    if (Object.keys(cambios).length) nuevos[laminaId] = cambios;
    else delete nuevos[laminaId];
    cambiar({ textos: nuevos }, `${laminaId}:${tocado}`);
  }

  function deshacer() {
    const previo = historial.at(-1);
    if (!previo) return;
    fijar({ ...previo, historial: historial.slice(0, -1) });
    ultimoPaso.current = { grupo: '', momento: 0 };
  }

  /** Vuelve la pieza a como se produjo. También se puede deshacer. */
  function deshacerTodo() {
    ultimoPaso.current = { grupo: '', momento: 0 };
    cambiar({ textos: {}, descripcion: pieza.descripcion ?? '' }, 'todo');
    ultimoPaso.current = { grupo: '', momento: 0 };
  }

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    try {
      setAutor(localStorage.getItem(AUTOR_GUARDADO) ?? '');
    } catch {}
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    if (!pendientesDeGuardar) return;
    const alSalir = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, [pendientesDeGuardar]);

  const cerrar = () => {
    const cuantas = pendientesDeGuardar === 1 ? 'una pieza' : `${pendientesDeGuardar} piezas`;
    if (pendientesDeGuardar && !window.confirm(`Hay cambios sin enviar en ${cuantas}. ¿Salir igual?`)) return;
    alIr(null);
  };

  /** Llama al servidor. Devuelve la revisión nueva, o null si algo salió mal (ya avisado). */
  async function llamar(cuerpo: Record<string, unknown>): Promise<Revision | null> {
    setGuardando(true);
    avisar(null);
    try {
      const respuesta = await fetch('/api/revision/pieza', {
        method: 'POST',
        headers: encabezados(clave, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id: pieza.id, ...cuerpo }),
      });
      const datos = await respuesta.json();
      if (respuesta.status === 409 && datos?.requiereDecision) {
        alGuardar(pieza.id, { ...revision, estado: datos.estado });
        setDecidiendo(true);
        return null;
      }
      if (respuesta.status === 409 && datos?.actual) {
        alGuardar(pieza.id, datos.actual);
        fijar({ base: datos.actual.contenidoActualizado });
        avisar({ texto: `${datos.error} Lo tuyo sigue acá: revisalo y volvé a enviar.`, mal: true });
        return null;
      }
      if (!respuesta.ok) throw new Error(datos?.error);
      alGuardar(pieza.id, datos.revision);
      return datos.revision as Revision;
    } catch (e) {
      avisar({ texto: e instanceof Error && e.message ? e.message : 'No se pudo guardar. Revisá la conexión.', mal: true });
      return null;
    } finally {
      setGuardando(false);
    }
  }

  const recordarAutor = () => {
    try {
      localStorage.setItem(AUTOR_GUARDADO, autor.trim());
    } catch {}
  };

  const contenido = () => ({ descripcion: descripcionNueva, textos, autor: autor.trim(), base: borrador.base });

  /** Lo ya enviado sale del borrador; lo demás queda. */
  const limpiar = (r: Revision, sinMensaje: boolean) =>
    setTrabajos((t) => {
      const { [pieza.id]: previo, ...resto } = t;
      if (!previo) return resto;
      const nuevo = { ...previo, ...(sinMensaje && { mensaje: '' }), base: r.contenidoActualizado };
      return difiere(pieza, nuevo, r) ? { ...resto, [pieza.id]: nuevo } : resto;
    });

  /** Botón principal: manda la corrección (o la respuesta) y los textos cambiados. */
  async function enviar(decision?: Decision) {
    recordarAutor();
    if (responder && hayMensaje) {
      const r = await llamar({ accion: 'responder', texto: mensaje, hechas: [] });
      if (!r) return;
      limpiar(r, true);
      if (!contenidoCambiado) {
        avisar({ texto: 'Respuesta enviada.' });
        setHilo(false);
        return;
      }
    }
    const texto = responder ? '' : mensaje;
    if (pideDecision(revision.estado) && !decision) {
      setDecidiendo(true);
      return;
    }
    const r = await llamar({ accion: 'corregir', texto, ...contenido(), ...(decision && { decision }) });
    if (!r) return;
    setDecidiendo(false);
    limpiar(r, true);
    setHilo(false);
    avisar({ texto: r.estado === 'correcciones' ? 'Enviado. La pieza quedó «Con correcciones».' : `Enviado. La pieza sigue «${NOMBRE_ESTADO[r.estado]}».` });
  }

  async function aprobarODesaprobar(accion: 'aprobar' | 'desaprobar') {
    if (accion === 'desaprobar' && mensaje.trim().length < MINIMO_DESAPROBAR) {
      avisar({ texto: `Escribí una nota de al menos ${MINIMO_DESAPROBAR} caracteres para desaprobar.`, mal: true });
      if (!escritorio) setHilo(true);
      return;
    }
    recordarAutor();
    const r = await llamar({ accion, texto: mensaje, ...contenido() });
    if (!r) return;
    limpiar(r, true);
    setHilo(false);
    avisar({ texto: accion === 'aprobar' ? 'Aprobada.' : 'Desaprobada.' });
  }

  async function editarMensaje(comentario: string, texto: string) {
    return Boolean(await llamar({ accion: 'editar', comentario, texto }));
  }

  const editables = pieza.laminas.some((l) => l.html);
  const imprimible = pieza.laminas.length > 0 && pieza.laminas.every((l) => !l.archivo?.mime.startsWith('video/'));
  const copiar = () => navigator.clipboard.writeText(descripcion).then(() => avisar({ texto: 'Copiado.' }));
  const laminaEditada = editando?.que === 'texto' ? pieza.laminas[editando.lamina] : null;

  // Qué va a pasar al tocar el botón principal, dicho antes de tocarlo.
  const etiquetaEnviar = responder && hayMensaje ? 'Responder' : hayMensaje ? 'Enviar corrección' : contenidoCambiado ? 'Guardar cambios' : 'Enviar';
  const consecuencia = !sinGuardar
    ? null
    : responder && hayMensaje && !contenidoCambiado
      ? 'Las respuestas no cambian el estado.'
      : revision.estado === 'pendiente'
        ? 'Al enviar, la pieza pasa a «Con correcciones».'
        : revision.estado === 'correcciones'
          ? 'La pieza sigue «Con correcciones».'
          : `Está ${NOMBRE_ESTADO[revision.estado].toLowerCase()}: al enviar vas a elegir si sigue así.`;

  const hiloProps = {
    comentarios: revision.comentarios,
    responder,
    ocupado: guardando,
    alMarcar: (comentario: string, hecha: boolean) => void llamar({ accion: 'marcar', comentario, hecha }),
    alEditar: editarMensaje,
    alBorrar: (comentario: string) => void llamar({ accion: 'borrar', comentario }),
  };

  const redactor = (grande: boolean) => (
    <div className="space-y-1.5">
      {!responder && (
        <input
          value={autor}
          maxLength={60}
          onChange={(e) => setAutor(e.target.value)}
          onBlur={recordarAutor}
          placeholder="Tu nombre"
          aria-label="Tu nombre"
          autoComplete="name"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-base lg:h-9 lg:text-sm"
        />
      )}
      <div className="relative">
        <Textarea
          value={mensaje}
          maxLength={4000}
          rows={grande ? 4 : 3}
          onChange={(e) => cambiar({ mensaje: e.target.value }, 'mensaje')}
          placeholder={responder ? 'Escribí una respuesta…' : 'Escribí qué hay que corregir…'}
          aria-label={responder ? 'Respuesta' : 'Corrección'}
          // 16 px en el celular: con menos, iPhone acerca la pantalla al escribir.
          className="resize-none pr-11 text-base lg:text-sm"
        />
        <BotonDictado
          key={pieza.id}
          valor={mensaje}
          alCambiar={(texto) => cambiar({ mensaje: texto }, 'mensaje')}
          alError={(texto) => avisar({ texto, mal: true })}
          disabled={guardando}
          className="absolute right-1.5 top-1.5"
        />
      </div>
    </div>
  );

  const botonEnviar = (className?: string) => (
    <Button className={cn('gap-1.5 px-2', className)} disabled={guardando || !sinGuardar} onClick={() => enviar()}>
      {guardando ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Send className="h-4 w-4 shrink-0" />}
      <span className="truncate">{etiquetaEnviar}</span>
    </Button>
  );

  const lineaEstado = (mensajeEstado || consecuencia) && (
    <p role="status" className={cn('text-sm text-muted-foreground', mensajeEstado?.mal && 'font-semibold text-destructive')}>
      {mensajeEstado?.texto ?? consecuencia}
    </p>
  );

  const textoResumen = resumen.mensajes
    ? [`${resumen.mensajes} ${resumen.mensajes === 1 ? 'mensaje' : 'mensajes'}`, resumen.porCorregir && `${resumen.porCorregir} por corregir`].filter(Boolean).join(' · ')
    : 'Sin correcciones todavía';

  return (
    <section aria-label={pieza.titulo} className="fixed inset-0 z-50 flex flex-col bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-1">
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{
          backgroundColor: '#F3F6FC',
          backgroundImage: 'radial-gradient(rgba(0, 48, 143, 0.18) 1.25px, transparent 1.25px)',
          backgroundSize: '18px 18px',
        }}
      >
        <div className="flex items-center gap-1 border-b bg-white px-2 py-1.5">
          <Button variant="ghost" size="icon" onClick={cerrar} aria-label="Volver a la lista"><X /></Button>
          {responder ? (
            <button type="button" aria-label="Cambiar estado" title="Cambiar estado" onClick={() => setEligiendoEstado(pieza.id)} className="flex items-center rounded-full">
              <MarcaEstado estado={revision.estado} className="rounded-full px-3 py-1 text-sm" />
              <ChevronDown aria-hidden className="-ml-0.5 h-4 w-4 text-muted-foreground" />
            </button>
          ) : (
            <MarcaEstado estado={revision.estado} className="rounded-full px-3 py-1 text-sm" />
          )}
          <span className="min-w-0 flex-1 truncate pl-1 text-sm text-muted-foreground max-sm:invisible">{pieza.aporte?.autor ? `${NOMBRE_TIPO[pieza.tipo]} de ${pieza.aporte.autor}` : NOMBRE_TIPO[pieza.tipo]}</span>
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{posicion + 1} de {piezas.length}</span>
          {responder && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Borrar pieza"
              title="Borrar pieza"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setBorrando(pieza.id)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
          {imprimible && (
            <Button
              variant="outline"
              size="sm"
              aria-label="Imprimir"
              className="hidden sm:inline-flex"
              onClick={() => imprimir(pieza, textos, clave).catch(() => avisar({ texto: 'No se pudo preparar la impresión.', mal: true }))}
            >
              <Printer className="h-4 w-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Imprimir</span>
            </Button>
          )}
          <div className="ml-1 flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              disabled={posicion === 0}
              onClick={() => {
                setComparando(null);
                alIr(piezas[posicion - 1].id);
              }}
              aria-label="Pieza anterior"
              className="h-9 w-9 rounded-full border-primary/35 bg-[#EEF4FF] text-primary shadow-xs hover:bg-primary hover:text-white disabled:opacity-30"
            >
              <ChevronUp className="h-5 w-5 stroke-[2.5]" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              disabled={posicion === piezas.length - 1}
              onClick={() => {
                setComparando(null);
                alIr(piezas[posicion + 1].id);
              }}
              aria-label="Pieza siguiente"
              className="h-9 w-9 rounded-full border-primary/35 bg-[#EEF4FF] text-primary shadow-xs hover:bg-primary hover:text-white disabled:opacity-30"
            >
              <ChevronDown className="h-5 w-5 stroke-[2.5]" />
            </Button>
          </div>
        </div>

        <p className="px-3 py-2 text-center text-sm text-muted-foreground max-lg:hidden">
          {comparacion
            ? 'El original queda como se produjo. Los cambios van en tu copia.'
            : distintaDelOriginal
              ? 'Estás viendo tu copia con cambios. El original no se modifica.'
              : editables
                ? escritorio
                  ? 'Clic en un texto para editar una copia. Rueda o flechas para bajar a la siguiente.'
                  : 'Tocá un texto para editar una copia. Deslizá hacia arriba para ver la siguiente.'
                : 'Los cambios se hacen sobre una copia; el original no se modifica.'}
        </p>

        {comparacion ? (
          <Comparar
            key={pieza.id}
            pieza={pieza}
            clave={clave}
            escritorio={escritorio}
            textos={textos}
            descripcion={descripcion}
            alCambiar={cambiarTextos}
            alTocar={(lamina, indice, original) => setEditando({ que: 'texto', lamina, indice, original })}
          />
        ) : (
          <Carrete
            piezas={piezas}
            actual={posicion}
            alElegir={(i) => {
              setEditando(null);
              setComparando(null);
              alIr(piezas[i].id);
            }}
            clave={clave}
            escritorio={escritorio}
            textosDe={(p) => trabajoDe(p).textos}
            descripcionDe={(p) => trabajoDe(p).descripcion}
            alCambiar={cambiarTextos}
            alTocar={(lamina, indice, original) => setEditando({ que: 'texto', lamina, indice, original })}
          />
        )}
      </div>

      <div className="flex min-h-0 flex-col gap-2 border-t bg-white p-3 lg:gap-3 lg:border-l lg:border-t-0 lg:p-4">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          <Button variant="outline" size="sm" className="gap-1.5 px-1.5" disabled={!historial.length} onClick={deshacer}>
            <Undo2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Deshacer</span>
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5 px-1.5" disabled={!distintaDelOriginal} onClick={deshacerTodo}>
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Todo</span>
          </Button>
          <Button
            variant={comparacion ? 'default' : 'outline'}
            size="sm"
            className="hidden gap-1.5 px-1.5 lg:inline-flex"
            aria-pressed={comparacion}
            disabled={!comparacion && !distintaDelOriginal}
            title={distintaDelOriginal ? 'Ver el original al lado de tu copia' : 'Se activa cuando cambies algo'}
            onClick={() => setComparando(comparacion ? null : pieza.id)}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{comparacion ? 'Cerrar' : 'Comparar'}</span>
          </Button>
        </div>

        {llevaDescripcion && (
          <div className="lg:hidden">
            <Button variant="secondary" size="sm" className="w-full" onClick={() => setEditando({ que: 'descripcion' })}>
              Editar {nombreDescripcion.toLowerCase()}
            </Button>
          </div>
        )}

        {llevaDescripcion && (
          <div className="hidden max-h-[28%] min-h-[7rem] shrink-0 flex-col gap-1 lg:flex">
            <div className="flex items-center justify-between">
              <label htmlFor="descripcion" className="text-sm font-semibold">{nombreDescripcion}</label>
              <Button variant="ghost" size="sm" className="h-7" onClick={copiar}><Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar</Button>
            </div>
            <Textarea id="descripcion" value={descripcion} maxLength={4000} onChange={(e) => cambiar({ descripcion: e.target.value }, 'descripcion')} className="min-h-0 flex-1 resize-none" />
          </div>
        )}

        {/* Celular: el hilo se abre en una hoja a pantalla completa. */}
        <button
          type="button"
          onClick={() => setHilo(true)}
          className={cn(
            'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left lg:hidden',
            hayMensaje ? 'border-primary bg-[#EEF4FF]' : 'border-border bg-white',
          )}
        >
          <MessageSquareText className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{hayMensaje ? 'Tenés un mensaje sin enviar' : 'Correcciones'}</span>
            <span className="block truncate text-xs text-muted-foreground">{textoResumen}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
        </button>

        {/* PC: el hilo y el campo para escribir, en el panel. */}
        <div className="hidden min-h-0 flex-[3] flex-col gap-2 lg:flex">
          <h2 className="text-sm font-semibold">Correcciones</h2>
          <Hilo {...hiloProps} className="min-h-0 flex-1" />
          {redactor(false)}
        </div>

        {lineaEstado}

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="outline"
            className="gap-1.5 border-rose-200 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            disabled={guardando}
            onClick={() => aprobarODesaprobar('desaprobar')}
          >
            <ThumbsDown className="h-4 w-4 shrink-0 max-sm:hidden" />
            <span className="truncate">Desaprobar</span>
          </Button>
          {/* En el celular, sin nada para enviar, este botón abre el hilo para escribir. */}
          {!sinGuardar && (
            <Button variant="default" className="gap-1.5 px-2 lg:hidden" onClick={() => setHilo(true)}>
              <MessageSquareText className="h-4 w-4 shrink-0" />
              <span className="truncate">{responder ? 'Responder' : 'Corregir'}</span>
            </Button>
          )}
          {botonEnviar(cn(!sinGuardar && 'max-lg:hidden'))}
          <Button className="gap-1.5 bg-green-700 px-2 text-white hover:bg-green-800" disabled={guardando} onClick={() => aprobarODesaprobar('aprobar')}>
            <CheckCircle2 className="h-4 w-4 shrink-0 max-sm:hidden" />
            <span className="truncate">Aprobar</span>
          </Button>
        </div>
      </div>

      {hilo && (
        <HojaHilo titulo={pieza.titulo} alCerrar={() => setHilo(false)}>
          {revision.comentarios.length > 0 && <Hilo {...hiloProps} className="min-h-0 flex-1 p-3" />}
          <div className="space-y-2 border-t bg-white p-3">
            {redactor(false)}
            {lineaEstado}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="h-11 gap-1.5 border-rose-200 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                disabled={guardando}
                onClick={() => aprobarODesaprobar('desaprobar')}
              >
                <ThumbsDown className="h-4 w-4 shrink-0" />
                <span className="truncate">Desaprobar</span>
              </Button>
              {botonEnviar('h-11 w-full text-sm')}
            </div>
          </div>
        </HojaHilo>
      )}

      {editando?.que === 'texto' && laminaEditada && (
        <EditorMovil
          titulo="Texto de la imagen"
          maximo={600}
          valor={textos[laminaEditada.id]?.[editando.indice] ?? editando.original}
          alCambiar={(valor) => {
            const cambios = { ...textos[laminaEditada.id] };
            if (valor === editando.original) delete cambios[editando.indice];
            else cambios[editando.indice] = valor;
            cambiarTextos(laminaEditada.id, cambios);
          }}
          alCerrar={() => setEditando(null)}
        >
          <Pieza
            lamina={laminaEditada}
            clave={clave}
            nombre={pieza.titulo}
            cambios={textos[laminaEditada.id]}
            activo={editando.indice}
            alTocar={(n, original) => setEditando({ ...editando, indice: n, original })}
          />
        </EditorMovil>
      )}
      {editando?.que === 'descripcion' && (
        <EditorMovil titulo={nombreDescripcion} maximo={4000} valor={descripcion} alCambiar={(v) => cambiar({ descripcion: v }, 'descripcion')} alCerrar={() => setEditando(null)} />
      )}

      {eligiendoEstado === pieza.id && (
        <ElegirEstado
          actual={revision.estado}
          ocupado={guardando}
          alCerrar={() => setEligiendoEstado(null)}
          alElegir={async (estado) => {
            if (estado === revision.estado) return setEligiendoEstado(null);
            if (await llamar({ accion: 'estado', estado })) {
              setEligiendoEstado(null);
              avisar({ texto: `Quedó «${NOMBRE_ESTADO[estado]}».` });
            }
          }}
        />
      )}
      {borrando === pieza.id && (
        <Borrar
          titulo={pieza.titulo}
          clave={clave}
          id={pieza.id}
          alCerrar={() => setBorrando(null)}
          alBorrar={() => {
            setBorrando(null);
            alBorrar(pieza.id);
          }}
        />
      )}
      {decidiendo && (
        <Decidir
          estado={revision.estado === 'desaprobado' ? 'desaprobado' : revision.estado === 'publicada' ? 'publicada' : 'aprobado'}
          ocupado={guardando}
          alElegir={(d) => enviar(d)}
          alCerrar={() => setDecidiendo(false)}
        />
      )}
    </section>
  );
}

/** Panel inferior para el hilo y las notas en el celular; deja visible la publicación arriba y se acomoda al teclado. */
function HojaHilo({ titulo, alCerrar, children }: { titulo: string; alCerrar: () => void; children: React.ReactNode }) {
  const caja = useVentanaVisible();
  return createPortal(
    <div
      role="dialog"
      aria-label={`Correcciones de ${titulo}`}
      className="pointer-events-none fixed inset-x-0 z-[60] flex flex-col justify-end"
      style={caja ? { top: caja.top, height: caja.alto } : { top: 0, bottom: 0 }}
    >
      <div className="pointer-events-auto flex max-h-[60%] flex-col overflow-hidden rounded-t-2xl border-t bg-slate-50 shadow-[0_-12px_32px_rgba(15,23,42,0.18)]">
        <div className="flex items-center gap-2 border-b bg-white px-3 py-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold">Correcciones</h3>
            <p className="truncate text-xs text-muted-foreground">{titulo}</p>
          </div>
          <Button size="sm" variant="outline" onClick={alCerrar}>
            Cerrar
          </Button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Modo personal: pasar la pieza a cualquier estado. */
function ElegirEstado({ actual, ocupado, alElegir, alCerrar }: { actual: Estado; ocupado: boolean; alElegir: (e: Estado) => void; alCerrar: () => void }) {
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Cambiar estado" className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 p-3 sm:items-center" onClick={alCerrar}>
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="space-y-1">
          <h3 className="font-headline text-lg font-extrabold">Cambiar estado</h3>
          <p className="text-sm text-muted-foreground">No escribe nada en las correcciones.</p>
        </div>
        <div className="grid gap-2">
          {ESTADOS.map((e) => (
            <button
              key={e}
              type="button"
              disabled={ocupado}
              onClick={() => alElegir(e)}
              aria-current={e === actual}
              className={cn('flex h-12 items-center justify-between rounded-2xl border-2 px-2 transition disabled:opacity-50', e === actual ? 'border-foreground' : 'border-transparent hover:bg-muted')}
            >
              <MarcaEstado estado={e} className="rounded-full px-3 py-1 text-sm" />
              {e === actual && <span className="pr-2 text-xs font-semibold text-muted-foreground">Ahora</span>}
            </button>
          ))}
          <Button variant="ghost" className="h-11" disabled={ocupado} onClick={alCerrar}>
            Cancelar
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Confirmación para borrar: la pieza deja de verse para todos (queda guardada en la papelera del almacén). */
function Borrar({ titulo, clave, id, alBorrar, alCerrar }: { titulo: string; clave: string; id: string; alBorrar: () => void; alCerrar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [falla, setFalla] = useState('');
  const confirmar = async () => {
    setOcupado(true);
    setFalla('');
    try {
      const r = await fetch(`/api/revision/pieza?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: encabezados(clave) });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok && r.status !== 404) throw new Error(datos.error);
      alBorrar();
    } catch (e) {
      setFalla(e instanceof Error && e.message ? e.message : 'No se pudo borrar. Probá de nuevo.');
      setOcupado(false);
    }
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Borrar pieza" className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 p-3 sm:items-center">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 shadow-2xl">
        <div className="space-y-1">
          <h3 className="font-headline text-lg font-extrabold">¿Borrar esta pieza?</h3>
          <p className="text-sm font-medium">{titulo}</p>
          <p className="text-sm text-muted-foreground">Deja de verse para todos, con sus correcciones.</p>
          {falla && <p className="text-sm font-semibold text-destructive">{falla}</p>}
        </div>
        <div className="grid gap-2">
          <Button className="h-12 gap-2 bg-red-600 text-base text-white hover:bg-red-700" disabled={ocupado} onClick={confirmar}>
            {ocupado ? <Loader2 className="h-5 w-5 animate-spin" /> : <Trash2 className="h-5 w-5" />}
            Borrar
          </Button>
          <Button variant="ghost" className="h-11" disabled={ocupado} onClick={alCerrar}>
            Cancelar
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Una aprobada, desaprobada o publicada no cambia sola: se elige acá, con dos botones grandes. */
function Decidir({ estado, ocupado, alElegir, alCerrar }: { estado: 'aprobado' | 'desaprobado' | 'publicada'; ocupado: boolean; alElegir: (d: Decision) => void; alCerrar: () => void }) {
  const nombre = estado === 'aprobado' ? 'aprobada' : estado === 'desaprobado' ? 'desaprobada' : 'publicada';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Qué pasa con la pieza" className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 p-3 sm:items-center">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-5 shadow-2xl">
        <div className="space-y-1">
          <h3 className="font-headline text-lg font-extrabold">Esta pieza está {nombre}</h3>
          <p className="text-sm text-muted-foreground">Lo que escribiste se guarda igual. ¿Cómo queda la pieza?</p>
        </div>
        <div className="grid gap-2">
          <Button
            className={cn(
              'h-12 justify-start gap-2 text-base text-white',
              estado === 'aprobado'
                ? 'bg-green-700 hover:bg-green-800'
                : estado === 'publicada'
                  ? 'bg-purple-700 hover:bg-purple-800'
                  : 'bg-red-600 hover:bg-red-700',
            )}
            disabled={ocupado}
            onClick={() => alElegir('mantener')}
          >
            {estado === 'desaprobado' ? <ThumbsDown className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
            Sigue {nombre}
          </Button>
          <Button className="h-12 justify-start gap-2 bg-blue-700 text-base text-white hover:bg-blue-800" disabled={ocupado} onClick={() => alElegir('corregir')}>
            <MessageSquareText className="h-5 w-5" />
            Pasa a «Con correcciones»
          </Button>
          <Button variant="ghost" className="h-11" disabled={ocupado} onClick={alCerrar}>
            Cancelar
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
