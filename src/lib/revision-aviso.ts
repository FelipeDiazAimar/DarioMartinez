// Aviso por mail de que hay piezas pendientes: la lista de correos y el envío por Gmail.
// Solo se usa desde rutas del servidor. La lista se guarda en el almacén privado (el repositorio es público).
import nodemailer from 'nodemailer';
import { almacen, leerPiezas, leerRevisiones, leerTexto } from '@/lib/revision-servidor';

export const CORREOS_MAXIMOS = 20;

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
export async function enviarAviso(correos: string[], pendientes: number, enlace: string): Promise<string[]> {
  const auth = cuenta();
  if (!auth) throw new Error('Falta configurar la cuenta de correo.');
  const transporte = nodemailer.createTransport({ service: 'gmail', auth });

  const esUna = pendientes === 1;
  const asunto = esUna ? 'Nueva pieza para revisar (1)' : `Nuevas piezas para revisar (${pendientes})`;
  const frase = esUna
    ? 'Ya hay 1 pieza pendiente lista para revisar. Podés verla, aprobarla o dejar comentarios desde acá:'
    : `Ya hay ${pendientes} piezas pendientes listas para revisar. Podés verlas, aprobarlas o dejar comentarios desde acá:`;
  const texto = `Hola,\n\n${frase}\n\n${enlace}\n\nDarío Martínez Computación`;
  const escapar = (s: string) => s.replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]!);
  const enlaceSeguro = escapar(enlace);
  const logoSeguro = escapar(new URL('/LOGO_CLARO.png', enlace).href);
  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;max-width:480px;color:#0f172a;font-size:15px;line-height:1.5;">',
    '<p style="margin:0 0 14px;">Hola,</p>',
    `<p style="margin:0 0 22px;">${frase.replace(/(\d+ piezas? pendientes?)/, '<strong>$1</strong>')}</p>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>',
    `<td valign="middle"><a href="${enlaceSeguro}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 22px;border-radius:999px;white-space:nowrap;">Ver ${esUna ? 'pieza pendiente' : 'piezas pendientes'}</a></td>`,
    `<td valign="middle" align="right" style="padding-left:16px;"><img src="${logoSeguro}" alt="Darío Martínez Computación" height="64" style="display:block;height:64px;width:auto;margin-left:auto;" /></td>`,
    '</tr></table>',
    '</div>',
  ].join('');

  const resultados = await Promise.allSettled(
    correos.map((to) =>
      transporte.sendMail({
        from: { name: 'Darío Martínez Computación', address: auth.user },
        to,
        subject: asunto,
        text: texto,
        html,
      }),
    ),
  );
  return resultados.flatMap((r, i) => {
    if (r.status === 'fulfilled') return [];
    console.error('[revision] no se pudo enviar un aviso', r.reason);
    return [correos[i]];
  });
}
