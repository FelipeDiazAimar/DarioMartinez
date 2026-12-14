// Aviso por mail de que hay piezas pendientes: la lista de correos y el envío por Gmail.
// Solo se usa desde rutas del servidor. La lista se guarda en el almacén privado (el repositorio es público).
import nodemailer from 'nodemailer';
import { almacen, leerPiezas, leerRevisiones, leerTexto } from '@/lib/revision-servidor';

export const CORREOS_MAXIMOS = 20;
const ENLACE = 'https://dariomartinezcomputacion.com.ar/revision';

export type Aviso = { correos: string[]; ultimoEnvio: string | null };

// Igual que los estados: cada guardado crea un archivo nuevo, porque el almacén cachea las descargas.
async function archivos() {
  const { data, error } = await almacen().list('aviso', { limit: 100, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  return (data ?? []).map((a) => a.name).filter((n) => n.endsWith('.json')).sort();
}

export async function leerAviso(): Promise<Aviso> {
  const ultimo = (await archivos()).at(-1);
  return ultimo ? (JSON.parse(await leerTexto(`aviso/${ultimo}`)) as Aviso) : { correos: [], ultimoEnvio: null };
}

export async function guardarAviso(aviso: Aviso) {
  const anteriores = await archivos();
  const { error } = await almacen().upload(`aviso/${Date.now()}.json`, JSON.stringify(aviso), { contentType: 'application/json' });
  if (error) throw error;
  const sobran = anteriores.slice(0, -4).map((n) => `aviso/${n}`);
  if (sobran.length) await almacen().remove(sobran);
}

export async function contarPendientes() {
  const [piezas, revisiones] = await Promise.all([leerPiezas(), leerRevisiones()]);
  return piezas.filter((p) => (revisiones[p.id]?.estado ?? 'pendiente') === 'pendiente').length;
}

function cuenta() {
  const user = process.env.REVISION_GMAIL_USUARIO?.trim();
  // Google muestra la contraseña de aplicación en grupos de cuatro; los espacios no son parte de ella.
  const pass = process.env.REVISION_GMAIL_CLAVE?.replace(/\s/g, '');
  return user && pass ? { user, pass } : null;
}

export const correoConfigurado = () => cuenta() !== null;

/** Un mail por persona, para que nadie vea las direcciones de los demás. Devuelve los que fallaron. */
export async function enviarAviso(correos: string[], pendientes: number): Promise<string[]> {
  const auth = cuenta();
  if (!auth) throw new Error('Falta configurar la cuenta de correo.');
  const transporte = nodemailer.createTransport({ service: 'gmail', auth });

  const cantidad = pendientes === 1 ? '1 pieza pendiente' : `${pendientes} piezas pendientes`;
  const texto = `Hola:\n\nHay ${cantidad} de revisión.\n\nPara verlas: ${ENLACE}\n\nDarío Martínez Computación`;

  const resultados = await Promise.allSettled(
    correos.map((to) =>
      transporte.sendMail({
        from: { name: 'Darío Martínez Computación', address: auth.user },
        to,
        subject: `Hay ${cantidad} de revisión`,
        text: texto,
      }),
    ),
  );
  return resultados.flatMap((r, i) => {
    if (r.status === 'fulfilled') return [];
    console.error('[revision] no se pudo enviar un aviso', r.reason);
    return [correos[i]];
  });
}
