'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Delete,
  Loader2,
  Lock,
  Printer,
  RotateCcw,
  Save,
  ThumbsDown,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { REVISION_VACIA, type Estado, type Pieza as DatosPieza, type Revision } from '@/lib/revision-tipos';
import { Carrete } from './carrete';
import { Comparar } from './comparar';
import { NOMBRE_ESTADO, NOMBRE_TIPO } from './comun';
import { EditorMovil } from './editor-movil';
import { MarcaEstado } from './estado';
import { imprimir } from './imprimir';
import { Pieza } from './lamina';

const AUTOR_GUARDADO = 'dm-revision-autor';
// PC con mouse: se escribe sobre la pieza. El resto (celular, tableta) usa el campo grande.
const ESCRITORIO = '(min-width: 1024px) and (pointer: fine)';

type Borrador = { textos: Revision['textos']; descripcion: string; nota: string };
/** Lo que se está cambiando en una pieza y todavía no se guardó. */
type Trabajo = Borrador & { historial: Borrador[]; base: string | null; /** Casilla «Con correcciones»; sin tocar, sigue lo que corresponde. */ marcar?: boolean };
type Editando = { que: 'texto'; lamina: number; indice: number; original: string } | { que: 'descripcion' } | { que: 'nota' };

type Props = {
  /** Las piezas entre las que se puede desplazar, en orden. */
  piezas: DatosPieza[];
  actual: string;
  revisiones: Record<string, Revision>;
  clave: string;
  alGuardar: (id: string, revision: Revision) => void;
  alIr: (id: string | null) => void;
};

const trabajoInicial = (pieza: DatosPieza, revision: Revision): Trabajo => ({
  textos: revision.textos,
  descripcion: revision.descripcion ?? pieza.descripcion ?? '',
  nota: revision.nota,
  historial: [],
  base: revision.actualizado,
});

const descripcionCambiada = (pieza: DatosPieza, descripcion: string) => (pieza.descripcion === null || descripcion === pieza.descripcion ? null : descripcion);

const difiere = (pieza: DatosPieza, trabajo: Trabajo, revision: Revision) =>
  (trabajo.marcar !== undefined && trabajo.marcar !== (revision.estado === 'correcciones')) ||
  trabajo.nota !== revision.nota ||
  descripcionCambiada(pieza, trabajo.descripcion) !== revision.descripcion ||
  JSON.stringify(trabajo.textos) !== JSON.stringify(revision.textos);

/** Vista de acotaciones: todo a la vista, debajo del encabezado del sitio y sin desplazarse hacia abajo. */
export function Detalle({ piezas, actual, revisiones, clave, alGuardar, alIr }: Props) {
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
  const [esAdmin, setEsAdmin] = useState(false);
  const [pinPendiente, setPinPendiente] = useState<'aprobado' | 'desaprobado' | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ id: string; texto: string; mal?: boolean } | null>(null);
  const mensaje = aviso?.id === pieza.id ? aviso : null;
  const setMensaje = (m: { texto: string; mal?: boolean } | null) => setAviso(m && { id: pieza.id, ...m });

  const { textos, descripcion, nota } = borrador;
  const llevaDescripcion = pieza.descripcion !== null;
  const nombreDescripcion = pieza.tipo === 'idea' ? 'Idea' : 'Descripción';
  const descripcionNueva = descripcionCambiada(pieza, descripcion);
  const sinGuardar = difiere(pieza, borrador, revision);
  const distintaDelOriginal = Object.keys(textos).length > 0 || descripcionNueva !== null;
  const comparacion = comparando === pieza.id;
  const pendientesDeGuardar = piezas.filter((p) => trabajos[p.id] && difiere(p, trabajos[p.id], revisionDe(p.id))).length;

  const fijar = (parte: Partial<Trabajo>) => setTrabajos((t) => ({ ...t, [pieza.id]: { ...(t[pieza.id] ?? trabajoInicial(pieza, revision)), ...parte } }));

  /** Un paso de "Deshacer" por cada campo tocado; lo que se escribe de corrido cuenta como uno solo. */
  function cambiar(parte: Partial<Borrador>, campo: string) {
    const ahora = Date.now();
    const grupo = `${pieza.id}:${campo}`;
    const nuevoPaso = ultimoPaso.current.grupo !== grupo || ahora - ultimoPaso.current.momento > 1200;
    ultimoPaso.current = { grupo, momento: ahora };
    fijar({ ...parte, ...(nuevoPaso && { historial: [...historial.slice(-99), { textos, descripcion, nota }] }) });
    setMensaje(null);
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
      const adminOk =
        sessionStorage.getItem('isAdminAuthenticated') === 'true' ||
        localStorage.getItem('isAdminAuthenticated') === 'true';
      setEsAdmin(adminOk);
    } catch {}
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    if (!pendientesDeGuardar) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [pendientesDeGuardar]);

  const cerrar = () => {
    const cuantas = pendientesDeGuardar === 1 ? 'una pieza' : `${pendientesDeGuardar} piezas`;
    if (pendientesDeGuardar && !window.confirm(`Hay cambios sin guardar en ${cuantas}. ¿Salir igual?`)) return;
    alIr(null);
  };

  // Escribir o cambiar una nota no cambia el estado. La pieza pasa a "con correcciones" si se corrigen
  // sus textos o si se marca la casilla; una desaprobada sigue desaprobada.
  const contenidoCambiado = JSON.stringify(textos) !== JSON.stringify(revision.textos) || descripcionNueva !== revision.descripcion;
  const marcar = borrador.marcar ?? (revision.estado === 'correcciones' || (contenidoCambiado && distintaDelOriginal));
  const estadoAlGuardar: Estado =
    revision.estado === 'desaprobado' ? 'desaprobado' : marcar ? 'correcciones' : revision.estado === 'aprobado' ? 'aprobado' : 'pendiente';

  async function guardar(estado: Estado, pinOverride?: string) {
    const requierePermiso = estado === 'aprobado' || estado === 'desaprobado';
    const pinUsado = (pinOverride ?? '').trim();

    if (requierePermiso && !esAdmin && !pinUsado) {
      setPinError('');
      setPinInput('');
      setPinPendiente(estado);
      return;
    }

    setGuardando(true);
    setMensaje(null);
    setPinError('');
    try {
      localStorage.setItem(AUTOR_GUARDADO, autor);
    } catch {}
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-revision-clave': clave,
      };
      if (pinUsado) {
        headers['x-revision-pin'] = pinUsado;
      }
      const respuesta = await fetch('/api/revision/pieza', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ id: pieza.id, estado, nota, descripcion: descripcionNueva, textos, autor, base: borrador.base }),
      });
      const datos = await respuesta.json();
      if (respuesta.status === 403 && datos?.requierePin) {
        setPinPendiente(estado === 'aprobado' || estado === 'desaprobado' ? estado : 'aprobado');
        setPinInput('');
        setPinError(datos.error || 'PIN incorrecto. Intentá de nuevo.');
        return;
      }
      if (respuesta.status === 409) {
        alGuardar(pieza.id, datos.actual);
        fijar({ base: datos.actual.actualizado });
        setMensaje({ texto: `${datos.error} Lo tuyo sigue acá: revisalo y volvé a guardar.`, mal: true });
        return;
      }
      if (!respuesta.ok) throw new Error(datos.error);
      setPinPendiente(null);
      setPinInput('');
      alGuardar(pieza.id, datos.revision);
      setTrabajos(({ [pieza.id]: _, ...resto }) => resto);
      setMensaje({ texto: estado === 'aprobado' ? 'Aprobada y guardada.' : `Guardada como "${NOMBRE_ESTADO[estado].toLowerCase()}".` });
    } catch (e) {
      setMensaje({ texto: e instanceof Error && e.message ? e.message : 'No se pudo guardar. Revisá la conexión.', mal: true });
    } finally {
      setGuardando(false);
    }
  }

  const tocarDigitoPin = (digito: string) => {
    if (guardando || !pinPendiente) return;
    setPinError('');
    setPinInput((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + digito;
      if (next.length === 4) {
        window.setTimeout(() => {
          guardar(pinPendiente, next);
        }, 120);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!pinPendiente) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        tocarDigitoPin(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinInput((prev) => prev.slice(0, -1));
        setPinError('');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPinPendiente(null);
        setPinInput('');
        setPinError('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const editables = pieza.laminas.some((l) => l.html);
  const imprimible = pieza.laminas.length > 0 && pieza.laminas.every((l) => !l.archivo?.mime.startsWith('video/'));
  const copiar = () => navigator.clipboard.writeText(descripcion).then(() => setMensaje({ texto: 'Copiado.' }));
  const laminaEditada = editando?.que === 'texto' ? pieza.laminas[editando.lamina] : null;

  return (
    <section aria-label={pieza.titulo} className="fixed inset-0 z-50 flex flex-col bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-1">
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
          <MarcaEstado estado={revision.estado} className="rounded-full px-3 py-1 text-sm" />
          <span className="min-w-0 flex-1 truncate pl-1 text-sm text-muted-foreground max-sm:invisible">{pieza.aporte?.autor ? `${NOMBRE_TIPO[pieza.tipo]} de ${pieza.aporte.autor}` : NOMBRE_TIPO[pieza.tipo]}</span>
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{posicion + 1} de {piezas.length}</span>
          {imprimible && (
            <Button
              variant="outline"
              size="sm"
              aria-label="Imprimir"
              className="hidden sm:inline-flex"
              onClick={() => imprimir(pieza, textos, clave).catch(() => setMensaje({ texto: 'No se pudo preparar la impresión.', mal: true }))}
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
        <div className="grid grid-cols-3 gap-2">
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
            className="gap-1.5 px-1.5"
            aria-pressed={comparacion}
            disabled={!comparacion && !distintaDelOriginal}
            title={distintaDelOriginal ? 'Ver el original al lado de tu copia' : 'Se activa cuando cambies algo'}
            onClick={() => setComparando(comparacion ? null : pieza.id)}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{comparacion ? 'Cerrar' : 'Comparar'}</span>
          </Button>
        </div>

        {/* Celular: botón compacto para descripción si existe */}
        {llevaDescripcion && (
          <div className="lg:hidden">
            <Button variant="secondary" size="sm" className="w-full" onClick={() => setEditando({ que: 'descripcion' })}>
              Editar {nombreDescripcion.toLowerCase()}
            </Button>
          </div>
        )}

        {llevaDescripcion && (
          <div className="hidden min-h-0 flex-[2] flex-col gap-1 lg:flex">
            <div className="flex items-center justify-between">
              <label htmlFor="descripcion" className="text-sm font-semibold">{nombreDescripcion}</label>
              <Button variant="ghost" size="sm" className="h-7" onClick={copiar}><Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar</Button>
            </div>
            <Textarea id="descripcion" value={descripcion} maxLength={4000} onChange={(e) => cambiar({ descripcion: e.target.value }, 'descripcion')} className="min-h-0 flex-1 resize-none" />
          </div>
        )}

        <div className="flex min-h-0 flex-col gap-1 lg:flex-1">
          <label htmlFor="nota" className="hidden text-sm font-semibold lg:block">Nota</label>
          <Textarea
            id="nota"
            rows={2}
            value={nota}
            maxLength={4000}
            placeholder="Agregar nota, corrección o comentario..."
            onChange={(e) => cambiar({ nota: e.target.value }, 'nota')}
            className="min-h-[54px] resize-none text-sm lg:min-h-0 lg:flex-1"
          />
        </div>

        {(mensaje || sinGuardar) && (
          <p role="status" className={cn('text-sm text-muted-foreground', mensaje?.mal && 'font-semibold text-destructive')}>
            {mensaje?.texto ?? 'Cambios sin guardar.'}
          </p>
        )}

        {revision.estado !== 'desaprobado' && (
          <label className="flex cursor-pointer select-none items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={marcar}
              onChange={(e) => {
                fijar({ marcar: e.target.checked });
                setMensaje(null);
              }}
              className="h-4 w-4 shrink-0 accent-primary"
            />
            Marcar «Con correcciones»
          </label>
        )}

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="outline"
            className="gap-1.5 border-rose-200 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            disabled={guardando}
            onClick={() => guardar('desaprobado')}
          >
            <ThumbsDown className="h-4 w-4 shrink-0" />
            <span className="truncate">Desaprobar</span>
          </Button>
          <Button
            className="gap-1.5 px-2"
            disabled={guardando || !sinGuardar}
            onClick={() => guardar(estadoAlGuardar)}
          >
            <Save className="h-4 w-4 shrink-0" />
            <span className="truncate">Guardar</span>
          </Button>
          <Button
            className="gap-1.5 bg-green-700 px-2 text-white hover:bg-green-800"
            disabled={guardando}
            onClick={() => guardar('aprobado')}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="truncate">Aprobar</span>
          </Button>
        </div>
      </div>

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
      {editando?.que === 'nota' && (
        <EditorMovil titulo="Nota" maximo={4000} valor={nota} alCambiar={(v) => cambiar({ nota: v }, 'nota')} alCerrar={() => setEditando(null)} />
      )}
      {pinPendiente && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Teclado PIN de aprobación"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-[330px] overflow-hidden rounded-[2rem] border border-primary/15 bg-white shadow-[0_32px_70px_-20px_rgba(4,17,51,0.55)]">
            {/* Cabecera del teclado PIN */}
            <div className="relative bg-gradient-to-br from-[#041133] via-[#002878] to-[#1D44B2] px-6 pb-5 pt-5 text-white">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-3 top-3 h-8 w-8 rounded-full text-white/75 hover:bg-white/15 hover:text-white"
                onClick={() => {
                  setPinPendiente(null);
                  setPinInput('');
                  setPinError('');
                }}
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </Button>

              <div className="flex flex-col items-center text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
                  {guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lock className="h-5 w-5" />}
                </span>
                <h3 className="mt-3 font-headline text-lg font-extrabold tracking-tight">
                  {pinPendiente === 'aprobado' ? 'Confirmar aprobación' : 'Confirmar desaprobación'}
                </h3>
                <p className="mt-0.5 text-xs text-blue-100/85">Ingresá el PIN de 4 dígitos</p>

                {/* 4 indicadores de dígitos */}
                <div className="mt-4 flex items-center justify-center gap-3.5">
                  {[0, 1, 2, 3].map((i) => {
                    const filled = i < pinInput.length;
                    return (
                      <span
                        key={i}
                        className={cn(
                          'h-4 w-4 rounded-full border-2 transition-all duration-150',
                          pinError
                            ? 'border-rose-300 bg-rose-400/30'
                            : filled
                              ? 'scale-110 border-amber-300 bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.75)]'
                              : 'border-white/40 bg-white/10',
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Cuerpo: error + teclado numérico 3×4 */}
            <div className="p-5">
              <div className="mb-3 min-h-[18px] text-center">
                {pinError && <p className="text-xs font-semibold text-rose-600">{pinError}</p>}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={guardando}
                    onClick={() => tocarDigitoPin(d)}
                    className="flex h-14 items-center justify-center rounded-2xl border border-primary/12 bg-[#F6F9FF] font-headline text-2xl font-bold text-foreground shadow-2xs transition-all duration-150 hover:border-primary/40 hover:bg-[#EBF2FF] hover:text-primary active:scale-95 active:bg-primary active:text-white disabled:opacity-50"
                  >
                    {d}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={guardando || pinInput.length === 0}
                  onClick={() => {
                    setPinInput('');
                    setPinError('');
                  }}
                  className="flex h-14 items-center justify-center rounded-2xl border border-border bg-white text-xs font-bold uppercase tracking-wider text-muted-foreground transition-all hover:bg-muted active:scale-95 disabled:opacity-40"
                >
                  Borrar
                </button>

                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => tocarDigitoPin('0')}
                  className="flex h-14 items-center justify-center rounded-2xl border border-primary/12 bg-[#F6F9FF] font-headline text-2xl font-bold text-foreground shadow-2xs transition-all duration-150 hover:border-primary/40 hover:bg-[#EBF2FF] hover:text-primary active:scale-95 active:bg-primary active:text-white disabled:opacity-50"
                >
                  0
                </button>

                <button
                  type="button"
                  disabled={guardando || pinInput.length === 0}
                  onClick={() => {
                    setPinInput((prev) => prev.slice(0, -1));
                    setPinError('');
                  }}
                  aria-label="Borrar último dígito"
                  className="flex h-14 items-center justify-center rounded-2xl border border-border bg-white text-foreground transition-all hover:bg-muted active:scale-95 disabled:opacity-40"
                >
                  <Delete className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
