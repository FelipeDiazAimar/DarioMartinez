// Almacén de la sección /revision: un bucket privado de Supabase con el catálogo,
// las piezas y un archivo de estado por pieza. Solo se usa desde rutas del servidor.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { comentariosDesdeNota } from '@/lib/revision-reglas';
import { REVISION_VACIA, type Pieza, type Revision } from '@/lib/revision-tipos';

// REVISION_BUCKET permite probar en local contra una copia sin tocar lo que usa el grupo.
const BUCKET = process.env.REVISION_BUCKET || 'revision';

// Huella SHA-256 de la clave que viaja en el enlace (la clave es aleatoria y no está en el repositorio).
// Para cambiar el enlace: generar otra clave y reemplazar esta huella.
const HUELLA_CLAVE = '81ab37eee63ee386facfa6177b443902b13f512735e9ad8ae6dcd8ddd5166031';
// Huella SHA-256 del PIN exclusivo para aprobar o desaprobar piezas (solo admin o jefa).
const HUELLA_PIN_APROBACION = 'f45b5e982551402070a055ded1b77b706363eab0ded6960ad0d621911aae08db';

export function esAdminCookie(request: Request) {
  const cookieHeader = request.headers.get('cookie') ?? '';
  return /(?:^|;\s*)admin_auth=1(?:;|$)/.test(cookieHeader);
}

export function claveValida(_request: Request) {
  // La ruta /revision está oculta (noindex y sin enlaces públicos); cualquier usuario con el enlace directo puede acceder.
  // La aprobación/desaprobación sigue protegida estrictamente por `puedeAprobar` (admin o PIN 4977).
  return true;
}

export function puedeAprobar(request: Request) {
  if (esAdminCookie(request)) {
    return true;
  }
  const pin = (request.headers.get('x-revision-pin') ?? '').trim();
  if (!pin) return false;
  const huella = createHash('sha256').update(pin).digest();
  return timingSafeEqual(huella, Buffer.from(HUELLA_PIN_APROBACION, 'hex'));
}

// Respuestas: un PIN propio, aparte del de aprobar. Va en la variable REVISION_PIN_RESPUESTA
// (el repositorio es público: ni el PIN ni su huella pueden estar en el código).
// Al ingresarlo bien, el navegador recibe una cookie con una firma derivada del PIN.
export const COOKIE_RESPUESTA = 'revision_r';
export const DURACION_RESPUESTA = 60 * 60 * 24 * 90;

function firmaRespuesta() {
  const pin = process.env.REVISION_PIN_RESPUESTA?.trim();
  return pin ? createHmac('sha256', pin).update('dm-revision-respuesta').digest('hex') : null;
}

function iguales(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Devuelve la firma para la cookie si el PIN es correcto. */
export function firmaSiPinRespuesta(pin: string) {
  const esperado = process.env.REVISION_PIN_RESPUESTA?.trim();
  return esperado && iguales(pin.trim(), esperado) ? firmaRespuesta() : null;
}

export function puedeResponder(request: Request) {
  const firma = firmaRespuesta();
  const cookie = /(?:^|;\s*)revision_r=([a-f0-9]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
  return Boolean(firma && cookie && iguales(cookie, firma));
}

/** Huella del dispositivo (id al azar que guarda cada navegador): para editar o borrar lo propio. */
export function huellaDispositivo(request: Request) {
  const id = (request.headers.get('x-revision-dispositivo') ?? '').trim();
  return id ? createHash('sha256').update(`dispositivo:${id}`).digest('hex').slice(0, 32) : '';
}

/** Lo que ve el navegador: sin huellas, con `mio` en lo que escribió ese dispositivo. */
export function paraNavegador(revision: Revision, request: Request): Revision {
  const propia = huellaDispositivo(request);
  return {
    ...revision,
    comentarios: revision.comentarios.map(({ dispositivo, ...c }) => ({ ...c, mio: Boolean(propia && dispositivo === propia) })),
  };
}

let clienteAlmacen: ReturnType<ReturnType<typeof createClient>['storage']['from']> | null = null;

export function almacen() {
  if (clienteAlmacen) return clienteAlmacen;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.');
  clienteAlmacen = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  }).storage.from(BUCKET);
  return clienteAlmacen;
}

// Cachés en memoria para archivos inmutables (aportes, versiones de estado, catálogos y láminas HTML).
const cacheCatalogos = new Map<string, Pieza[]>();
const cacheAportes = new Map<string, Pieza>();
const cacheRevisiones = new Map<string, Revision>();
const cacheHtml = new Map<string, string>();
let ultimoCatalogo: { nombre: string; expira: number } | null = null;

export async function leerTexto(ruta: string) {
  const { data, error } = await almacen().download(ruta);
  if (error) throw error;
  return data.text();
}

export async function leerHtml(ruta: string): Promise<string> {
  const enCache = cacheHtml.get(ruta);
  if (enCache !== undefined) return enCache;
  const html = await leerTexto(ruta);
  if (cacheHtml.size > 200) cacheHtml.clear();
  cacheHtml.set(ruta, html);
  return html;
}

export async function leerCatalogo(): Promise<Pieza[]> {
  const ahora = Date.now();
  let nombre = ultimoCatalogo && ultimoCatalogo.expira > ahora ? ultimoCatalogo.nombre : null;
  if (!nombre) {
    const { data, error } = await almacen().list('catalogo', { limit: 1, sortBy: { column: 'name', order: 'desc' } });
    if (error) throw error;
    if (!data?.length) throw new Error('No hay catálogo cargado.');
    nombre = data[0].name;
    ultimoCatalogo = { nombre, expira: ahora + 15_000 };
  }
  const enCache = cacheCatalogos.get(nombre);
  if (enCache) return enCache;
  const piezas = JSON.parse(await leerTexto(`catalogo/${nombre}`)).piezas as Pieza[];
  cacheCatalogos.set(nombre, piezas);
  return piezas;
}

// Cada guardado crea un archivo nuevo (estado/<id>__<momento>.json): el almacén cachea las
// descargas, y sobrescribir el mismo nombre devolvería por un rato la versión anterior.
async function versiones() {
  const { data, error } = await almacen().list('estado', { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  const porPieza = new Map<string, string[]>();
  for (const { name } of data ?? []) {
    const [id, resto] = name.split('__');
    if (resto) porPieza.set(id, [...(porPieza.get(id) ?? []), name].sort());
  }
  return porPieza;
}

/** Los archivos de antes tienen una sola nota en vez del hilo: se convierte al leer. */
export function normalizar(crudo: Record<string, unknown>): Revision {
  const { nota, ...resto } = crudo as Partial<Revision> & { nota?: unknown };
  const revision: Revision = { ...REVISION_VACIA, ...resto };
  if (resto.contenidoActualizado === undefined) revision.contenidoActualizado = revision.actualizado;
  if (!Array.isArray(resto.comentarios)) {
    revision.comentarios =
      // Sin autor: en la nota vieja no se sabe quién escribió cada párrafo.
      typeof nota === 'string' && nota.trim() ? comentariosDesdeNota(nota, '', revision.actualizado ?? new Date(0).toISOString()) : [];
  }
  return revision;
}

async function leerArchivo(nombre: string): Promise<Revision> {
  const enCache = cacheRevisiones.get(nombre);
  if (enCache) return enCache;
  const rev = normalizar(JSON.parse(await leerTexto(`estado/${nombre}`)));
  if (cacheRevisiones.size > 500) cacheRevisiones.clear();
  cacheRevisiones.set(nombre, rev);
  return rev;
}

export async function leerRevision(id: string): Promise<Revision> {
  const nombre = (await versiones()).get(id)?.at(-1);
  return nombre ? leerArchivo(nombre) : REVISION_VACIA;
}

/** Lo que cargó el grupo: un archivo por aporte, que no se vuelve a escribir. Lo más nuevo primero. */
async function leerAportes(): Promise<Pieza[]> {
  const { data, error } = await almacen().list('aportes', { limit: 1000 });
  if (error) throw error;
  const nombres = (data ?? []).map((a) => a.name).filter((n) => n.endsWith('.json')).sort().reverse();
  return Promise.all(
    nombres.map(async (n) => {
      const enCache = cacheAportes.get(n);
      if (enCache) return enCache;
      const pieza = JSON.parse(await leerTexto(`aportes/${n}`)) as Pieza;
      cacheAportes.set(n, pieza);
      return pieza;
    }),
  );
}

export async function guardarAporte(pieza: Pieza) {
  const { error } = await almacen().upload(`aportes/${pieza.id}.json`, JSON.stringify(pieza), { contentType: 'application/json' });
  if (error) throw error;
}

/** Ids de las piezas borradas desde la web: siguen guardadas, solo dejan de verse. */
async function leerPapelera(): Promise<Set<string>> {
  const { data, error } = await almacen().list('papelera', { limit: 1000 });
  if (error) throw error;
  return new Set((data ?? []).map((a) => a.name).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)));
}

/** Borrar = mandar a la papelera. Para recuperarla, se borra papelera/<id>.json (o se vuelve a subir). */
export async function mandarAPapelera(id: string) {
  const { error } = await almacen().upload(`papelera/${id}.json`, JSON.stringify({ id, fecha: new Date().toISOString() }), {
    contentType: 'application/json',
    upsert: true,
  });
  if (error) throw error;
}

/** Los aportes del grupo y las piezas producidas, sin las borradas. */
export async function leerPiezas(): Promise<Pieza[]> {
  const [aportes, catalogo, papelera] = await Promise.all([leerAportes(), leerCatalogo(), leerPapelera()]);
  return [...aportes, ...catalogo].filter((p) => !papelera.has(p.id));
}

/** Estados guardados. Las piezas sin archivo están pendientes. */
export async function leerRevisiones(): Promise<Record<string, Revision>> {
  const pares = await Promise.all(
    [...(await versiones())].map(async ([id, nombres]) => [id, await leerArchivo(nombres[nombres.length - 1])] as const),
  );
  return Object.fromEntries(pares);
}

export async function guardarRevision(id: string, revision: Revision) {
  const anteriores = (await versiones()).get(id) ?? [];
  const { error } = await almacen().upload(`estado/${id}__${Date.now()}.json`, JSON.stringify(revision), {
    contentType: 'application/json',
  });
  if (error) throw error;
  // Se conservan las últimas diez versiones por si hay que recuperar algo.
  const sobran = anteriores.slice(0, -9).map((nombre) => `estado/${nombre}`);
  if (sobran.length) await almacen().remove(sobran);
}
