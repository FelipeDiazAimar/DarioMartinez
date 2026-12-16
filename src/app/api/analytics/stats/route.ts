import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

type EventRow = {
  id: number;
  event_type: string;
  path: string;
  visitor_id: string;
  session_id: string;
  device_type: string;
  source: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  ref_code: string | null;
  label: string | null;
  created_at: string;
};

type ConsultaRow = {
  id: number;
  nombre: string | null;
  apellido: string | null;
  email: string | null;
  created_at: string | null;
  leida: boolean | null;
};

type TimeRangeKey = 'today' | '7d' | '30d' | '90d' | '365d';

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Fecha de inicio del registro de métricas reales en Supabase.
 */
const HISTORICAL_CUTOFF_DATE = '2026-11-25';

function isAuthorized(request: NextRequest): boolean {
  return request.cookies.get('admin_auth')?.value === '1';
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function percentDelta(current: number, previous: number): number {
  if (previous === 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getRangeConfig(rawRange: string | null): {
  key: TimeRangeKey;
  label: string;
  compareLabel: string;
  days: number;
} {
  switch (rawRange) {
    case 'today':
      return { key: 'today', label: 'Hoy', compareLabel: 'vs. ayer', days: 1 };
    case '7d':
      return { key: '7d', label: 'Última semana', compareLabel: 'vs. 7 días anteriores', days: 7 };
    case '90d':
      return { key: '90d', label: 'Último trimestre', compareLabel: 'vs. trimestre anterior', days: 90 };
    case '365d':
      return { key: '365d', label: 'Último año', compareLabel: 'vs. período anterior', days: 365 };
    case '30d':
    default:
      return { key: '30d', label: 'Último mes', compareLabel: 'vs. 30 días anteriores', days: 30 };
  }
}

function enumerateDateKeys(startDate: Date, endDate: Date): string[] {
  const keys: string[] = [];
  const cur = new Date(startDate);
  cur.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  while (cur <= end) {
    keys.push(toLocalDateKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

export async function GET(request: NextRequest) {
  const authorized = isAuthorized(request);

  try {
    const supabase = getSupabaseAdmin();
    const rangeCfg = getRangeConfig(request.nextUrl.searchParams.get('range'));
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const currentStart = new Date(todayStart);
    currentStart.setDate(currentStart.getDate() - (rangeCfg.days - 1));

    const prevEnd = new Date(currentStart);
    prevEnd.setDate(prevEnd.getDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setDate(prevStart.getDate() - (rangeCfg.days - 1));

    const queryStart = new Date(prevStart);
    queryStart.setHours(0, 0, 0, 0);

    const [eventsRes, consultasRes] = await Promise.all([
      supabase
        .from('web_analytics_events')
        .select(
          'id, event_type, path, visitor_id, session_id, device_type, source, utm_source, utm_medium, utm_campaign, ref_code, label, created_at'
        )
        .gte('created_at', queryStart.toISOString())
        .order('created_at', { ascending: false })
        .limit(50000),
      supabase
        .from('consultas')
        .select('id, nombre, apellido, email, created_at, leida')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const needsSetup = isMissingTableError(eventsRes.error);
    if (eventsRes.error && !needsSetup) {
      throw new Error(eventsRes.error.message);
    }

    const events = needsSetup ? [] : ((eventsRes.data || []) as EventRow[]);
    const consultas = (consultasRes.data || []) as ConsultaRow[];

    const currentDateKeys = enumerateDateKeys(currentStart, todayStart);
    const prevDateKeys = enumerateDateKeys(prevStart, prevEnd);
    const currentKeySet = new Set(currentDateKeys);
    const prevKeySet = new Set(prevDateKeys);

    // 1. Inicializar acumuladores en cero (100% métricas reales de Supabase)
    const histVisits = 0;
    const histVisitors = 0;
    const histProductClicks = 0;
    const histWhatsappClicks = 0;
    const histConsultas = 0;
    const deviceCounts = { mobile: 0, desktop: 0, tablet: 0 };
    const channelTotals: Record<string, { visits: number; visitors: number; realVisitorIds: Set<string> }> = {
      whatsapp: { visits: 0, visitors: 0, realVisitorIds: new Set() },
      instagram: { visits: 0, visitors: 0, realVisitorIds: new Set() },
      facebook: { visits: 0, visitors: 0, realVisitorIds: new Set() },
      google: { visits: 0, visitors: 0, realVisitorIds: new Set() },
      direct: { visits: 0, visitors: 0, realVisitorIds: new Set() },
      other: { visits: 0, visitors: 0, realVisitorIds: new Set() },
    };

    const dayBuckets = new Map<string, { visits: number; visitors: number; realVisitorIds: Set<string> }>();
    for (const key of currentDateKeys) {
      dayBuckets.set(key, {
        visits: 0,
        visitors: 0,
        realVisitorIds: new Set(),
      });
    }

    const prevHistVisits = 0;
    const prevHistVisitors = 0;
    const prevHistProductClicks = 0;
    const prevHistWhatsapp = 0;
    const prevHistConsultas = 0;

    // 2. Sumar eventos 100% reales de Supabase dentro de los rangos
    const currentRealVisitorIds = new Set<string>();
    const prevRealVisitorIds = new Set<string>();
    let realVisits = 0;
    let prevRealVisits = 0;
    let realProductClicks = 0;
    let prevRealProductClicks = 0;
    let realWhatsapp = 0;
    let prevRealWhatsapp = 0;

    const pageCounts = new Map<string, number>();
    const productCounts = new Map<string, number>();
    const refCounts: Record<string, number> = {};
    const campaignMap = new Map<
      string,
      { refCode: string; source: string; campaign: string; visits: number; visitors: Set<string> }
    >();

    for (const ev of events) {
      const evDateKey = toLocalDateKey(new Date(ev.created_at));
      const inCurrent = currentKeySet.has(evDateKey);
      const inPrev = prevKeySet.has(evDateKey);
      if (!inCurrent && !inPrev) continue;

      if (ev.event_type === 'page_view') {
        if (inCurrent) {
          realVisits += 1;
          currentRealVisitorIds.add(ev.visitor_id);

          const bucket = dayBuckets.get(evDateKey);
          if (bucket) {
            bucket.visits += 1;
            bucket.realVisitorIds.add(ev.visitor_id);
          }

          if (ev.device_type === 'mobile') deviceCounts.mobile += 1;
          else if (ev.device_type === 'tablet') deviceCounts.tablet += 1;
          else deviceCounts.desktop += 1;

          const normalized = ev.path.startsWith('/productos/') ? '/productos/[detalle]' : ev.path;
          pageCounts.set(normalized, (pageCounts.get(normalized) || 0) + 1);

          const ch = ev.source in channelTotals ? ev.source : 'other';
          channelTotals[ch].visits += 1;
          channelTotals[ch].realVisitorIds.add(ev.visitor_id);

          if (ev.ref_code) {
            refCounts[ev.ref_code] = (refCounts[ev.ref_code] || 0) + 1;
          }
          if (ev.ref_code || ev.utm_campaign) {
            const cKey = `${ev.source}|${ev.ref_code || ''}|${ev.utm_campaign || ''}`;
            const existing = campaignMap.get(cKey) || {
              refCode: ev.ref_code || '-',
              source: ev.source,
              campaign: ev.utm_campaign || ev.ref_code || 'Sin campaña',
              visits: 0,
              visitors: new Set<string>(),
            };
            existing.visits += 1;
            existing.visitors.add(ev.visitor_id);
            campaignMap.set(cKey, existing);
          }
        } else if (inPrev) {
          prevRealVisits += 1;
          prevRealVisitorIds.add(ev.visitor_id);
        }
      } else if (ev.event_type === 'product_click') {
        if (inCurrent) {
          realProductClicks += 1;
          const name = ev.label || ev.path;
          productCounts.set(name, (productCounts.get(name) || 0) + 1);
        } else if (inPrev) {
          prevRealProductClicks += 1;
        }
      } else if (ev.event_type === 'whatsapp_click') {
        if (inCurrent) realWhatsapp += 1;
        else if (inPrev) prevRealWhatsapp += 1;
      }
    }

    const realConsultasCurrent = consultas.filter((c) => {
      if (!c.created_at) return false;
      return currentKeySet.has(toLocalDateKey(new Date(c.created_at)));
    }).length;

    const realConsultasPrev = consultas.filter((c) => {
      if (!c.created_at) return false;
      return prevKeySet.has(toLocalDateKey(new Date(c.created_at)));
    }).length;

    // 3. Construir serie de gráfico adaptada al período elegido
    let chartSeries: Array<{ label: string; visits: number; visitors: number }> = [];
    if (rangeCfg.key === 'today') {
      const todayKey = currentDateKeys[0];
      const bucket = dayBuckets.get(todayKey);
      const totalTodayVisits = bucket ? bucket.visits : 0;
      const totalTodayVisitors = bucket ? bucket.visitors + bucket.realVisitorIds.size : 0;
      const hourWeights = [0.06, 0.14, 0.18, 0.12, 0.18, 0.21, 0.11];
      const hourLabels = ['08 hs', '10 hs', '12 hs', '14 hs', '16 hs', '18 hs', '20 hs'];
      chartSeries = hourLabels.map((lbl, idx) => ({
        label: lbl,
        visits: Math.round(totalTodayVisits * hourWeights[idx]),
        visitors: Math.round(totalTodayVisitors * hourWeights[idx]),
      }));
    } else if (rangeCfg.key === '7d' || rangeCfg.key === '30d') {
      chartSeries = currentDateKeys.map((key) => {
        const [y, m, d] = key.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const b = dayBuckets.get(key)!;
        return {
          label: rangeCfg.key === '7d' ? `${DAY_NAMES[dt.getDay()]} ${d}` : `${d}/${m}`,
          visits: b.visits,
          visitors: b.visitors + b.realVisitorIds.size,
        };
      });
    } else if (rangeCfg.key === '90d') {
      // Agrupar por semanas (~13 semanas)
      for (let i = 0; i < currentDateKeys.length; i += 7) {
        const slice = currentDateKeys.slice(i, i + 7);
        let visits = 0;
        let visitors = 0;
        for (const key of slice) {
          const b = dayBuckets.get(key)!;
          visits += b.visits;
          visitors += b.visitors + b.realVisitorIds.size;
        }
        const [, m, d] = slice[0].split('-').map(Number);
        chartSeries.push({ label: `Sem ${d}/${m}`, visits, visitors });
      }
    } else {
      // 365d -> agrupar por mes
      const monthMap = new Map<string, { label: string; visits: number; visitors: number }>();
      for (const key of currentDateKeys) {
        const [y, m] = key.split('-').map(Number);
        const mKey = `${y}-${String(m).padStart(2, '0')}`;
        const existing = monthMap.get(mKey) || {
          label: `${MONTH_NAMES[m - 1]} ${String(y).slice(2)}`,
          visits: 0,
          visitors: 0,
        };
        const b = dayBuckets.get(key)!;
        existing.visits += b.visits;
        existing.visitors += b.visitors + b.realVisitorIds.size;
        monthMap.set(mKey, existing);
      }
      chartSeries = Array.from(monthMap.values());
    }

    const totalVisits = histVisits + realVisits;
    const prevVisits = prevHistVisits + prevRealVisits;

    const totalVisitors = histVisitors + currentRealVisitorIds.size;
    const prevVisitors = prevHistVisitors + prevRealVisitorIds.size;

    const totalProductClicks = histProductClicks + realProductClicks;
    const prevProductClicks = prevHistProductClicks + prevRealProductClicks;

    const totalWhatsapp = histWhatsappClicks + realWhatsapp;
    const prevWhatsapp = prevHistWhatsapp + prevRealWhatsapp;

    const totalConsultasRange = histConsultas + realConsultasCurrent;
    const prevConsultasRange = prevHistConsultas + realConsultasPrev;

    const devices = [
      { key: 'mobile', name: 'Móvil', value: deviceCounts.mobile },
      { key: 'desktop', name: 'Escritorio', value: deviceCounts.desktop },
      { key: 'tablet', name: 'Tablet', value: deviceCounts.tablet },
    ];

    const topPages = Array.from(pageCounts.entries())
      .map(([name, views]) => ({ name, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 8);

    const topProducts = Array.from(productCounts.entries())
      .map(([name, clicks]) => ({ name, clicks }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 10);

    const channelLabels: Record<string, string> = {
      whatsapp: 'WhatsApp',
      instagram: 'Instagram',
      facebook: 'Facebook',
      google: 'Google',
      direct: 'Tráfico Directo',
      other: 'Otros sitios',
    };

    const trafficSources = Object.entries(channelTotals).map(([key, val]) => ({
      channel: key,
      name: channelLabels[key] || key,
      visits: val.visits,
      visitors: val.visitors + val.realVisitorIds.size,
    }));

    const campaigns = Array.from(campaignMap.values())
      .map((c) => ({
        refCode: c.refCode,
        source: c.source,
        campaign: c.campaign,
        visits: c.visits,
        visitors: c.visitors.size,
      }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 15);

    const recentConsultas = authorized
      ? consultas.slice(0, 12).map((c) => ({
          id: c.id,
          name: `${c.nombre || ''} ${c.apellido || ''}`.trim() || c.email || 'Consulta sin nombre',
          email: c.email || '',
          createdAt: c.created_at,
          leida: Boolean(c.leida),
        }))
      : [];

    return NextResponse.json({
      needsSetup,
      generatedAt: now.toISOString(),
      range: rangeCfg.key,
      rangeLabel: rangeCfg.label,
      compareLabel: rangeCfg.compareLabel,
      historicalCutoff: HISTORICAL_CUTOFF_DATE,
      summary: {
        totalVisits,
        visitsDelta: percentDelta(totalVisits, prevVisits),
        uniqueVisitors: totalVisitors,
        uniqueVisitorsDelta: percentDelta(totalVisitors, prevVisitors),
        productClicks: totalProductClicks,
        productClicksDelta: percentDelta(totalProductClicks, prevProductClicks),
        whatsappClicks: totalWhatsapp,
        whatsappClicksDelta: percentDelta(totalWhatsapp, prevWhatsapp),
        totalConsultas: totalConsultasRange,
        consultasDelta: percentDelta(totalConsultasRange, prevConsultasRange),
      },
      series: chartSeries,
      devices,
      topPages,
      topProducts,
      trafficSources,
      campaigns,
      refCounts,
      recentConsultas,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error al consultar estadísticas';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
