export const ESTADOS = ['pendiente', 'correcciones', 'aprobado', 'desaprobado', 'publicada'] as const;
export type Estado = (typeof ESTADOS)[number];
export type Tipo = 'publicacion' | 'historia' | 'video' | 'idea' | 'portada';

/** Lo que el grupo puede cargar desde la sección. */
export const TIPOS_APORTE = ['historia', 'publicacion', 'video', 'idea'] as const;
export type TipoAporte = (typeof TIPOS_APORTE)[number];

export const FORMATOS_APORTE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};
export const PESO_MAXIMO = 50 * 1024 * 1024;
export const ARCHIVOS_MAXIMOS = 10;

export type Lamina = {
  id: string;
  ancho: number;
  alto: number;
  /** Ruta del HTML editable (piezas producidas). */
  html?: string;
  /** Archivo cargado por el grupo. */
  archivo?: { ruta: string; mime: string; url?: string };
};

export type Pieza = {
  id: string;
  tipo: Tipo;
  titulo: string;
  /** Fecha de publicación (AAAA-MM-DD) o null. */
  dia: string | null;
  hora: string | null;
  laminas: Lamina[];
  /** Descripción de la publicación o texto de la idea; null si no lleva. */
  descripcion: string | null;
  /** Quién la cargó, si la subió el grupo. */
  aporte?: { autor: string; creado: string };
};

/**
 * Un mensaje del hilo de una pieza.
 * - correccion: lo que pide el grupo. Queda abierta hasta que se marca como hecha.
 * - comentario: algo que no pide cambios (por ejemplo, al aprobar).
 * - respuesta: contestación con el PIN de respuestas. Nunca cambia el estado.
 * - version: aviso automático de que se subió una versión nueva.
 */
export const TIPOS_COMENTARIO = ['correccion', 'comentario', 'respuesta', 'version'] as const;
export type TipoComentario = (typeof TIPOS_COMENTARIO)[number];

export type Comentario = {
  id: string;
  tipo: TipoComentario;
  texto: string;
  /** Nombre que escribió quien lo mandó; vacío en respuestas y avisos. */
  autor: string;
  fecha: string;
  /** Solo correcciones: ya se resolvió. */
  hecha?: boolean;
  /** Fecha de la última edición, si se editó. */
  editado?: string;
  /** Huella del dispositivo que lo escribió (solo en el servidor; al navegador llega `mio`). */
  dispositivo?: string;
  /** Lo calcula el servidor al leer: lo escribió este dispositivo y puede editarlo o borrarlo. */
  mio?: boolean;
};

export type Revision = {
  estado: Estado;
  comentarios: Comentario[];
  /** Descripción corregida; null si queda la original. */
  descripcion: string | null;
  /** Textos corregidos: lámina → número de texto → texto nuevo. */
  textos: Record<string, Record<string, string>>;
  autor: string;
  actualizado: string | null;
  /** Última vez que cambiaron los textos o la descripción (para no pisar cambios ajenos). */
  contenidoActualizado: string | null;
};

export const REVISION_VACIA: Revision = {
  estado: 'pendiente',
  comentarios: [],
  descripcion: null,
  textos: {},
  autor: '',
  actualizado: null,
  contenidoActualizado: null,
};

/** Qué hacer con una pieza aprobada o desaprobada cuando llega una corrección. */
export type Decision = 'mantener' | 'corregir';
