// Masesstory_HL v2 · archivos de salida (Excel con formato de tabla y TXT de Aportes).
//
// Port de las descargas del «Validador de Historias Laborales». Igual que hl-core.ts:
// sin imports en tiempo de ejecución (ExcelJS se inyecta) para probarlo con node --test.
// Cada función devuelve los bytes; la pantalla decide cómo descargarlos.

import type * as ExcelJSNs from 'exceljs';
import {
  ASEGURADORAS, COMPONENTE_DE, ES, REFERENCIA_SUB, SECCIONES, SUBCOMPONENTES, UMBRALES,
  partesTxt, stem,
  type Aplicado, type ClaveSeccion, type ClaveUmbral, type EstadoAportes, type Evaluacion, type Fondo,
  type MovimientoES, type ResultadoAportes, type Umbral,
} from './hl-core';

type ExcelJSModule = typeof ExcelJSNs;

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface Archivo { nombre: string; tipo: string; datos: Uint8Array | Uint8Array[]; }

/** Contexto común de las descargas. */
export interface Contexto {
  /** Nombre del consolidado («Consolidado de 120 archivos» o el nombre del archivo cargado). */
  fuente: string;
  sel: Set<Fondo>;
  ahora?: Date;
}

/* ---------------- textos compartidos con la pantalla ---------------- */

export const SEC_LABEL: Record<ClaveSeccion, string> = { aportes: 'Calidad de Aportes', completitud: 'Completitud', consistencia: 'Consistencia' };
export const ESTADOS_APORTES: Record<EstadoAportes, string> = {
  completo: 'Completo',
  parcial: 'Con periodos faltantes',
  sin_periodos: 'Sin periodos en Aportes',
  ausente: 'No está en Aportes',
};

export const afpTxt = (sel: Set<Fondo>): string =>
  [...sel].map((k) => (k === 'alt' ? 'Skandia Alternativo' : 'Skandia')).join(' y ');
export const esAseg = (regla: string): boolean => /^(Entrada|Salida) de aseguradora/.test(regla);
export const esInfo = (regla: string): boolean =>
  esAseg(regla) || regla.startsWith('Diferencia de valor') || regla.startsWith('Mensaje sin hallazgo');
export const compDe = (sec: ClaveSeccion): Umbral => UMBRALES.find((u) => u.k === COMPONENTE_DE[sec]) as Umbral;
export const cumpleComp = (u: Evaluacion, sec: ClaveSeccion): boolean => {
  const x = compDe(sec);
  const v = u.vals[x.k];
  return v != null && v >= x.min;
};
const mismaAfp = (a: string, b: string) => String(a).toLowerCase().trim() === String(b).toLowerCase().trim();

/** Evaluación de umbrales del cliente para esa AFP (si hay varias, la que no cumple). */
export function evalDe(v: Aplicado, clave: string, afp: string): Evaluacion | null {
  const c = v.clientes.get(clave);
  const evs = c ? c.umbrales.filter((u) => mismaAfp(u.afp, afp)) : [];
  return evs.find((u) => u.resultado === 'NO CUMPLE') || evs[0] || null;
}

export const money = (n: number | null | undefined): string =>
  (n == null ? '—' : '$' + Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 }));
const numPer = (p: string | undefined): string | number => (/^\d{6}$/.test(p || '') ? +(p as string) : p || '');
const periodoReal = (r: { periodo: string; periodoMsg: string }) => r.periodoMsg || r.periodo;
const stamp = (d: Date) => d.toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' });
const pl = (n: number, a: string, b: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? a : b}`;

/* ---------------- Excel con formato de tabla ---------------- */

type Valor = string | number | null;
interface Columna {
  header: string; width: number; wrap?: boolean; pct?: boolean; money?: boolean;
  color?: (v: Valor, fila: Valor[]) => string | null;
}
interface Hoja { name: string; table: string; title: string; subtitle: string; columns: Columna[]; rows: Valor[][]; }

const VERDE = 'FF00802A', ROJO = 'FFA3231A', AMBAR = 'FF8A5B00', AZUL = 'FF1F5FA8';

/** Quita caracteres de control que Excel rechaza (los textos vienen de archivos de usuarios). */
const limpio = (v: Valor): Valor => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') : v);

async function libro(ExcelJS: ExcelJSModule, sheets: Hoja[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Nova · Masesstory_HL';
  wb.created = new Date();
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name, { views: [{ state: 'frozen', ySplit: 4 }] });
    ws.getCell('A1').value = sh.title;
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1E2124' } };
    ws.getCell('A2').value = sh.subtitle;
    ws.getCell('A2').font = { size: 10, color: { argb: 'FF5F6670' } };
    ws.getRow(1).height = 22;
    const rows = (sh.rows.length ? sh.rows : [sh.columns.map((_, i) => (i === 0 ? 'Sin registros' : null))]).map((r) => r.map(limpio));
    // ExcelJS escribe los textos como texto (un «=…» no se vuelve fórmula).
    ws.addTable({
      name: sh.table, ref: 'A4', headerRow: true,
      style: { theme: 'TableStyleMedium7', showRowStripes: true },
      columns: sh.columns.map((c) => ({ name: c.header, filterButton: true })),
      rows,
    });
    sh.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
    ws.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(4).height = 20;
    for (let r = 0; r < rows.length; r++) {
      const row = ws.getRow(5 + r);
      sh.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.alignment = { vertical: 'top', wrapText: !!c.wrap };
        if (c.pct && typeof cell.value === 'number') cell.numFmt = '0.00%';
        if (c.money && typeof cell.value === 'number') cell.numFmt = '#,##0.00';
        if (c.color) {
          const argb = c.color(rows[r][i], rows[r]);
          if (argb) cell.font = { bold: true, color: { argb } };
        }
      });
    }
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const xlsx = (nombre: string, datos: Uint8Array): Archivo => ({ nombre, tipo: XLSX_MIME, datos });
const colorPct = (min: number) => (v: Valor) => (typeof v === 'number' ? (v * 100 < min ? ROJO : VERDE) : null);
const colorSiNo = (v: Valor) => (v === 'No' ? ROJO : v === 'Sí' ? VERDE : null);
const colorReglas = (x: Valor) => {
  const r = String(x).split('; ');
  return x === 'Correcto' ? VERDE : r.every(esAseg) ? AZUL : r.every(esInfo) ? AMBAR : ROJO;
};

/* ---------------- 1. Consolidado ---------------- */

export async function consolidado(libroConsolidado: ExcelJSNs.Workbook): Promise<Archivo> {
  return xlsx('HL_CALIFICADA_CONSOLIDADO.xlsx', new Uint8Array(await libroConsolidado.xlsx.writeBuffer()));
}

/* ---------------- 2. Umbrales (HL_CALIFICADA_EVALUADA) ---------------- */

function hojaMensajesEvaluados(v: Aplicado, ctx: Contexto): Hoja {
  const rows: Valor[][] = [];
  for (const c of v.clientes.values()) {
    for (const sec of ['aportes', 'completitud', 'consistencia'] as const) {
      for (const r of c[sec]) {
        const u = evalDe(v, c.clave, r.afp);
        const x = compDe(sec);
        const val = u ? u.vals[x.k] : null;
        rows.push([c.archivo, c.datos.identificacion, c.datos.nombre, r.afp, u ? u.resultado : 'Sin evaluación', SEC_LABEL[sec],
          x.label, val == null ? null : val / 100, u ? (cumpleComp(u, sec) ? 'Sí' : 'No') : '',
          numPer(r.periodo), numPer(r.periodoMsg), r.criterio, r.codigo, r.mensaje]);
      }
    }
  }
  return {
    name: 'MENSAJES', table: 'MensajesEvaluados', title: 'Mensajes enriquecidos por afiliado',
    subtitle: `${ctx.fuente} · AFP: ${afpTxt(ctx.sel)} · Calidad de Aportes, Completitud y Consistencia`,
    columns: [{ header: 'Archivo', width: 16 }, { header: 'Identificación', width: 15 }, { header: 'Nombre', width: 30, wrap: true },
      { header: 'AFP', width: 20 }, { header: 'Resultado umbrales', width: 18, color: (x) => (x === 'OK' ? VERDE : String(x).includes('NO CUMPLE') ? ROJO : null) },
      { header: 'Tabla', width: 18 }, { header: 'Componente', width: 18 }, { header: 'Valor componente', width: 14, pct: true },
      { header: 'Cumple componente', width: 14, color: colorSiNo },
      { header: 'Periodo', width: 12 }, { header: 'Periodo en el mensaje', width: 18, wrap: true },
      { header: 'Criterio de evaluación', width: 22, wrap: true }, { header: 'Código', width: 12 }, { header: 'Mensaje', width: 90, wrap: true }],
    rows,
  };
}

export async function umbrales(ExcelJS: ExcelJSModule, v: Aplicado, ctx: Contexto): Promise<Archivo> {
  const val = (u: Evaluacion, k: ClaveUmbral | (typeof SUBCOMPONENTES)[number]['k']) => {
    const x = u.vals[k];
    return x == null ? null : x / 100;
  };
  const cols: Columna[] = [
    { header: 'Archivo', width: 16 }, { header: 'Identificación', width: 15 }, { header: 'Nombre', width: 30, wrap: true },
    { header: 'Género', width: 11 }, { header: 'Nacimiento', width: 13 }, { header: 'Consolidación HL', width: 18 },
    { header: 'Primera efectividad RAIS', width: 16 }, { header: 'AFP', width: 20 }, { header: 'Estado', width: 16 },
    { header: 'Fecha calificación', width: 14 },
    { header: 'Resultado', width: 16, color: (x) => (x === 'OK' ? VERDE : x === 'NO CUMPLE' ? ROJO : AMBAR) },
    ...UMBRALES.map((u): Columna => ({ header: u.label, width: 13, pct: true, color: colorPct(u.min) })),
    ...SUBCOMPONENTES.map((s): Columna => ({ header: s.label, width: 13, pct: true,
      color: (x) => (typeof x === 'number' && x * 100 < REFERENCIA_SUB ? ROJO : null) })),
    { header: 'Motivo', width: 60, wrap: true },
  ];
  const fila = (u: Evaluacion): Valor[] => [u.archivo, u.datos.identificacion, u.datos.nombre, u.datos.genero, u.datos.nacimiento,
    u.datos.consolidacion, u.datos.rais, u.afp, u.estado, u.fecha, u.resultado,
    ...UMBRALES.map((x) => val(u, x.k)), ...SUBCOMPONENTES.map((x) => val(u, x.k)), u.motivo];
  const ahora = ctx.ahora ?? new Date();
  const hoja = (nombre: string, tabla: string, res: string): Hoja => ({
    name: nombre, table: tabla, columns: cols,
    title: `Evaluación de umbrales · ${nombre}`,
    subtitle: `${ctx.fuente} · AFP: ${afpTxt(ctx.sel)} · Generado: ${stamp(ahora)}`,
    rows: v.umbrales.filter((u) => u.resultado === res).map(fila),
  });
  return xlsx('HL_CALIFICADA_EVALUADA.xlsx', await libro(ExcelJS, [
    hoja('OK', 'UmbralesOK', 'OK'),
    hoja('NO CUMPLE', 'UmbralesNoCumple', 'NO CUMPLE'),
    hojaMensajesEvaluados(v, ctx),
    {
      name: 'VALIDACION', table: 'Reglas', title: 'Reglas de validación', subtitle: 'Umbrales fijos de la calificación',
      columns: [{ header: 'Regla', width: 30 }, { header: 'Criterio', width: 80, wrap: true }],
      rows: [...UMBRALES.map((u) => [u.label, `Cumple con un valor mayor o igual a ${u.min}%.`]),
        ['Resultado general', 'OK solo si los cuatro componentes cumplen al mismo tiempo.'],
        ['Subcomponentes de Consistencia', `Si Consistencia total no cumple, se reportan Saldos, Movimientos o Valorización por debajo de ${REFERENCIA_SUB}%.`],
        ['AFP incluidas', afpTxt(ctx.sel)]],
    },
  ]));
}

/* ---------------- 3. Mensajes por tabla ---------------- */

const DEF_SECCION: Record<ClaveSeccion, { archivo: string; tabla: string; cols: [string, number, boolean?][];
  fila: (r: Aplicado['aportes'][number]) => Valor[] }> = {
  aportes: { archivo: 'mensajes_calidad_aportes.xlsx', tabla: 'MensajesCalidadAportes',
    cols: [['archivo', 16], ['AFP calificada', 20], ['Período AAAAMM', 16], ['Tipo de mensaje', 16], ['Código de mensaje', 18], ['Mensaje', 90, true]],
    fila: (r) => [r.doc, r.afp, +r.periodo, r.tipo, r.codigo, r.mensaje] },
  completitud: { archivo: 'mensajes_completitud.xlsx', tabla: 'MensajesCompletitud',
    cols: [['archivo', 16], ['AFP calificada', 20], ['Período AAAAMM', 16], ['Periodo en el mensaje', 18, true], ['Criterio de evaluación', 26, true], ['Código de mensaje', 18], ['Mensaje', 80, true]],
    fila: (r) => [r.doc, r.afp, numPer(r.periodo), numPer(r.periodoMsg), r.criterio, r.codigo, r.mensaje] },
  consistencia: { archivo: 'mensajes_consistencia.xlsx', tabla: 'MensajesConsistencia',
    cols: [['archivo', 16], ['AFP calificada', 20], ['Periodo', 14], ['Periodo en el mensaje', 18, true], ['Código del mensaje', 18], ['Mensaje', 90, true]],
    fila: (r) => [r.doc, r.afp, numPer(r.periodo), numPer(r.periodoMsg), r.codigo, r.mensaje] },
};

export async function seccion(ExcelJS: ExcelJSModule, v: Aplicado, k: ClaveSeccion, ctx: Contexto): Promise<Archivo> {
  const d = DEF_SECCION[k], regs = v[k], x = compDe(k);
  const extra = (r: Aplicado['aportes'][number]): Valor[] => {
    const u = evalDe(v, r.clave, r.afp);
    const val = u ? u.vals[x.k] : null;
    return [val == null ? null : val / 100, u ? (cumpleComp(u, k) ? 'Sí' : 'No') : 'Sin evaluación'];
  };
  const resumen = new Map<string, { doc: string; n: number; p: Set<string>; c: Set<string> }>();
  for (const r of regs) {
    if (!resumen.has(r.clave)) resumen.set(r.clave, { doc: r.doc, n: 0, p: new Set(), c: new Set() });
    const y = resumen.get(r.clave) as { doc: string; n: number; p: Set<string>; c: Set<string> };
    y.n++; y.p.add(periodoReal(r)); if (r.codigo) y.c.add(r.codigo);
  }
  return xlsx(d.archivo, await libro(ExcelJS, [
    {
      name: 'Mensajes', table: d.tabla, title: `Mensajes de ${SECCIONES[k].titulo}`,
      subtitle: `${ctx.fuente} · AFP: ${afpTxt(ctx.sel)} · Generado: ${stamp(ctx.ahora ?? new Date())} · ${pl(regs.length, 'mensaje', 'mensajes')}`,
      columns: [...d.cols.map(([header, width, wrap]): Columna => ({ header, width, wrap })),
        { header: `${x.label} (≥ ${x.min}%)`, width: 16, pct: true, color: colorPct(x.min) },
        { header: 'Cumple umbral', width: 14, color: colorSiNo }],
      rows: regs.map((r) => [...d.fila(r), ...extra(r)]),
    },
    {
      name: 'Resumen por cliente', table: d.tabla + 'Resumen', title: 'Resumen por cliente', subtitle: ctx.fuente,
      columns: [{ header: 'Documento', width: 16 }, { header: 'Mensajes', width: 12 }, { header: 'Periodos', width: 60, wrap: true }, { header: 'Códigos', width: 26, wrap: true }],
      rows: [...resumen.values()].map((y) => [y.doc, y.n, [...y.p].sort().join(', '), [...y.c].join(', ')]),
    },
  ]));
}

/* ---------------- 4. Entradas y Salidas ---------------- */

export async function entradasSalidas(ExcelJS: ExcelJSModule, v: Aplicado, ctx: Contexto): Promise<Archivo> {
  const lado = (m: MovimientoES | null): Valor[] => (m ? [m.fecha || m.fechaTxt, m.afp, m.origen || m.aseg || '', m.valor] : [null, null, null, null]);
  return xlsx('entradas_salidas.xlsx', await libro(ExcelJS, [
    {
      name: 'Hallazgos', table: 'HallazgosES', title: 'Entradas y Salidas · Web Service de Movimientos',
      subtitle: `${ctx.fuente} · Destino: ${afpTxt(ctx.sel)} · Tolerancia de valor: $${ES.TOLERANCIA} · Máximo ${ES.DIAS_MAX} días · Generado: ${stamp(ctx.ahora ?? new Date())}`,
      columns: [{ header: 'Documento', width: 15 }, { header: 'Nombre', width: 28, wrap: true }, { header: 'Fondo destino', width: 18 },
        { header: 'Hallazgo', width: 46, wrap: true, color: colorReglas },
        { header: 'Fecha salida', width: 13 }, { header: 'AFP reporta salida', width: 16 }, { header: 'Origen salida', width: 16 }, { header: 'Valor salida', width: 16, money: true },
        { header: 'Fecha entrada', width: 13 }, { header: 'AFP reporta entrada', width: 18 }, { header: 'Origen entrada', width: 16 }, { header: 'Valor entrada', width: 16, money: true },
        { header: 'Diferencia valor', width: 15, money: true }, { header: 'Diferencia días', width: 12 },
        { header: 'Coincide con mensaje', width: 12 }, { header: 'Mensaje', width: 80, wrap: true }],
      rows: v.es.map((h) => [h.doc, h.datos.nombre, h.fondo, h.reglas.join('; '), ...lado(h.salida), ...lado(h.entrada),
        h.difValor, h.difDias, h.mensaje ? 'Sí' : 'No', h.mensaje]),
    },
    {
      name: 'Movimientos', table: 'MovimientosES', title: 'Movimientos analizados (destino Skandia / Skandia Alternativo)',
      subtitle: 'Ordenados de la fecha más antigua a la más reciente por afiliado',
      columns: [{ header: 'Documento', width: 15 }, { header: 'AFP Reporta WS', width: 18 }, { header: 'Tipo de Movimiento', width: 12 },
        { header: 'Nit Entidad Origen', width: 14 }, { header: 'Entidad origen del pago', width: 18 }, { header: 'Nit Entidad Destino', width: 14 },
        { header: 'Entidad destino del pago', width: 20 }, { header: 'Fecha del pago', width: 13 }, { header: 'Valor del pago afiliado', width: 16, money: true },
        { header: 'Valor Unidad Moderado', width: 14 }, { header: 'Valor Unidad Conservador', width: 14 }, { header: 'Valor Unidad Mayor Riesgo', width: 14 },
        { header: 'Cant Unidad Moderado', width: 13 }, { header: 'Aseguradora', width: 30, wrap: true }, { header: 'Pareja', width: 30 },
        { header: 'Resultado', width: 46, wrap: true, color: colorReglas }],
      rows: v.esMovs.map((m) => [m.doc, m.afp, m.tipo, m.nitO, m.origen, m.nitD, m.destino, m.fecha || m.fechaTxt, m.valor, m.vuMod, m.vuCons, m.vuMay, m.cant, m.aseg || '',
        m.aseg ? 'No aplica (aseguradora)' : m.pareja ? `${m.pareja.tipo} ${m.pareja.fecha} ${money(m.pareja.valor)}` : 'Sin pareja', m.desc]),
    },
    {
      name: 'Criterios', table: 'CriteriosES', title: 'Criterios de Entradas y Salidas', subtitle: 'Reglas aplicadas a la tabla Web Service de Movimientos de Entradas y Salidas',
      columns: [{ header: 'Regla', width: 34 }, { header: 'Criterio', width: 90, wrap: true }],
      rows: [['Alcance', 'Movimientos con Entidad destino del pago SKANDIA o SKANDIA ALTERNATIVO (fondos distintos).'],
        ['Emparejamiento', 'Cada Entrada se empareja con una Salida del mismo fondo destino (SKANDIA con SKANDIA, SKANDIA ALTERNATIVO con SKANDIA ALTERNATIVO), de la fecha más antigua a la más reciente.'],
        ['Origen y destino iguales', 'Error si origen y destino tienen el mismo nombre (aunque el NIT sea distinto) o el mismo NIT (aunque el nombre sea distinto). SKANDIA a SKANDIA ALTERNATIVO es válido. HORIZONTE se trata como PORVENIR.'],
        ['Entidad vacía', 'Error si la entidad origen o destino está vacía.'],
        ['Valor no coincide', `Error si la diferencia entre entrada y salida supera $${ES.TOLERANCIA}. Si es de $${ES.TOLERANCIA} o menos se informa como diferencia dentro de la tolerancia.`],
        ['Fechas', `Error si entre la salida y la entrada hay más de ${ES.DIAS_MAX} días corridos (se buscan parejas con el mismo valor hasta ${ES.VENTANA} días).`],
        ['Sin pareja', 'Error si una Entrada no tiene Salida o una Salida no tiene Entrada.'],
        ['Aseguradoras', 'Los movimientos con NIT de origen ' + ASEGURADORAS.map((a) => `${a.nit} (${a.nombre})`).join(', ') + ' se clasifican como movimientos de aseguradora: no se emparejan ni se marcan como entidad origen vacía.'],
        ['Mensaje', 'Se enlaza el mensaje de Entradas y Salidas cuya fecha coincide con la fecha de la salida o de la entrada.']],
    },
  ]));
}

/* ---------------- 5. Aportes ---------------- */

export async function faltantes(ExcelJS: ExcelJSModule, a: ResultadoAportes, archivoAportes: string, ctx: Contexto): Promise<Archivo> {
  return xlsx('periodos_no_encontrados.xlsx', await libro(ExcelJS, [
    {
      name: 'No encontrados', table: 'PeriodosNoEncontrados', title: 'Periodos no encontrados en Aportes',
      subtitle: `Aportes: ${archivoAportes} · ${ctx.fuente} · AFP: ${afpTxt(ctx.sel)} · Generado: ${stamp(ctx.ahora ?? new Date())}`,
      columns: [{ header: 'Documento', width: 16 }, { header: 'Periodo', width: 12 }, { header: 'Motivo', width: 40 }],
      rows: a.faltantes.map((f) => [f.doc, +f.periodo, f.motivo]),
    },
    {
      name: 'Resumen por cliente', table: 'ResumenAportes', title: 'Resumen por cliente', subtitle: `Aportes: ${archivoAportes}`,
      columns: [{ header: 'Documento', width: 16 }, { header: 'Estado', width: 26 }, { header: 'Periodos esperados', width: 12 },
        { header: 'Encontrados', width: 12 }, { header: 'No encontrados', width: 14 }, { header: 'Periodos no encontrados', width: 50, wrap: true },
        { header: 'Líneas extraídas', width: 14 }],
      rows: a.clientes.map((k) => [k.doc, ESTADOS_APORTES[k.estado], k.esperados.length, k.encontrados.length, k.noEncontrados.length, k.noEncontrados.join(', '), k.lineas]),
    },
  ]));
}

export function lineasTxt(bytes: Uint8Array, a: ResultadoAportes, archivoAportes: string): Archivo {
  return { nombre: `${stem(archivoAportes)} (periodos identificados).txt`, tipo: 'text/plain', datos: partesTxt(bytes, a.salida, a.crlf) };
}
