// Masesstory_HL v2 · lógica de validación de Historias Laborales.
//
// Port a TypeScript del CORE del «Validador de Historias Laborales» que entregó
// Afiliaciones y Traslados (validador_historias_laborales.py, 2026-12). Todo se
// procesa en el navegador: los archivos no se envían al servidor.
//
// Este archivo no importa nada en tiempo de ejecución (ExcelJS se inyecta) y solo
// usa sintaxis de TypeScript que se puede borrar, para que las pruebas corran con
// `node --test` sin compilar (ver tests/masesstory-hl/).
//
// Pasos:
//   1. consolidar(): une los Excel individuales en el consolidado (hojas Resumen,
//      Detalle mensajes y, si aplica, Web Services AFP), conservando el formato.
//   2. parsear() + aplicar(): lee el consolidado, evalúa los umbrales, extrae los
//      mensajes enriquecidos y revisa Entradas y Salidas.
//   3. analizarAportes(): cruza los periodos de Calidad de Aportes con Aportes.txt.

import type * as ExcelJSNs from 'exceljs';

type ExcelJSModule = typeof ExcelJSNs;
type Worksheet = ExcelJSNs.Worksheet;

/* ======================= TIPOS ======================= */

export type ClaveUmbral = 'datos_basicos' | 'aportes_afp' | 'completitud' | 'consistencia_total';
export type ClaveSub = 'saldos' | 'movimientos' | 'valorizacion';
export type ClaveSeccion = 'aportes' | 'completitud' | 'consistencia';
export type Fondo = 'skandia' | 'alt';
export type Resultado = 'OK' | 'NO CUMPLE' | 'NO DETERMINADO';
/** Celda leída: texto, número, fecha o vacía. */
export type Celda = string | number | boolean | Date | null | undefined;
export type Fila = Celda[];

export interface Umbral { k: ClaveUmbral; label: string; min: number; }
export interface Subcomponente { k: ClaveSub; label: string; }

export interface DatosBasicos {
  identificacion: string; nombre: string; genero: string;
  nacimiento: string; consolidacion: string; rais: string;
}

export interface FilaEstado {
  afp: string; estado: string; fecha: string;
  vals: Record<ClaveUmbral | ClaveSub, number | null>;
}

export interface Mensaje {
  afp: string; periodo: string; periodoMsg: string;
  tipo: string; criterio: string; codigo: string; mensaje: string;
}

export interface MovimientoWS {
  afp: string; tipo: 'Entrada' | 'Salida';
  nitO: string; origen: string; nitD: string; destino: string;
  fecha: string; fechaTxt: string; valor: number | null;
  vuMod: string; vuCons: string; vuMay: string; cant: string;
}

export interface Bloque {
  archivo: string; nombreArchivo: string;
  fase: 'resumen' | 'detalle' | 'ws';
  ws: MovimientoWS[]; tieneWS: boolean;
  secciones: Record<ClaveSeccion, Mensaje[]>;
  tieneES: boolean; tieneResumen: boolean; tieneDetalle: boolean;
  datos: DatosBasicos;
  estado: { error?: string; filas: FilaEstado[] };
}

export interface Parseado { bloques: Bloque[]; }

export type EstadoWS = 'incluida' | 'no_aplica' | 'falta';
export interface InformeArchivo {
  archivo: string; resumen: boolean; detalle: boolean; ws: EstadoWS;
  estado: 'completo' | 'incompleto' | 'error'; nota: string;
}

/** Lo mínimo de un File que se necesita (sirve también en Node para las pruebas). */
export interface ArchivoEntrada { name: string; arrayBuffer(): Promise<ArrayBuffer>; }

export interface Evaluacion extends FilaEstado {
  clave: string; archivo: string; datos: DatosBasicos;
  resultado: Resultado; motivo: string;
}

export interface MensajeCliente extends Mensaje { doc: string; clave: string; }

export interface MovimientoES extends MovimientoWS { id: number; fondo: Fondo; aseg: string | null; }

export interface Hallazgo {
  fondo: string; reglas: string[]; error: boolean; aseg?: string;
  salida: MovimientoES | null; entrada: MovimientoES | null;
  difValor: number | null; difDias: number | null; mensaje: string; fechaOrden: string;
}
export interface HallazgoCliente extends Hallazgo { doc: string; clave: string; datos: DatosBasicos; }

export interface MovimientoAnalizado extends MovimientoES { pareja: MovimientoES | null; desc: string; }
export interface MovimientoCliente extends MovimientoAnalizado { doc: string; clave: string; }

export interface Cliente {
  clave: string; archivo: string; datos: DatosBasicos;
  umbrales: Evaluacion[];
  aportes: MensajeCliente[]; completitud: MensajeCliente[]; consistencia: MensajeCliente[];
  es: HallazgoCliente[]; tieneWS: boolean;
}

export interface DocAportes { clave: string; doc: string; registros: MensajeCliente[]; periodos: Set<string>; }

export interface Aplicado {
  umbrales: Evaluacion[];
  aportes: MensajeCliente[]; completitud: MensajeCliente[]; consistencia: MensajeCliente[];
  es: HallazgoCliente[]; esMovs: MovimientoCliente[];
  porDoc: Map<string, DocAportes>; clientes: Map<string, Cliente>;
  ok: number; noCumple: number; noDet: number;
}

export interface LineaAportes { s: number; e: number; clave: string; tipo: string; }
export type EstadoAportes = 'completo' | 'parcial' | 'sin_periodos' | 'ausente';
export interface ClienteAportes {
  clave: string; doc: string; esperados: string[]; encontrados: string[];
  noEncontrados: string[]; estado: EstadoAportes; lineas: number;
}
export interface Faltante { doc: string; clave: string; periodo: string; motivo: string; }
export interface ResultadoAportes {
  salida: LineaAportes[]; clientes: ClienteAportes[]; faltantes: Faltante[];
  lineasLeidas: number; lineasCliente: number; crlf: boolean;
  pEncontrados: number; pNoEncontrados: number; pClienteAusente: number;
}

export type OnProgress = (fraccion: number, nombre?: string) => void | Promise<void>;

/* ======================= CONSTANTES ======================= */

const TITULO_SECCION = 'detalle de mensajes enriquecidos generados en la calificacion de';
const TIPOS_DOC = ['CC', 'CE', 'TI', 'PA', 'PE', 'PT', 'RC', 'CD', 'SC', 'NU', 'MS', 'AS'];
const RE_ARCHIVO = /^\s*ARCHIVO\s*:\s*(.+?)\s*$/i;
const RE_CLIENTE = new RegExp('^(\\d{1,19})(' + TIPOS_DOC.join('|') + ')(\\d+)[A-Za-z\\u00C0-\\u00FF]');
const RE_DETALLE = /^(\d{20,})[A-Z]{2}/;
const MAX_FILAS = 1048576;

/** Umbrales fijos: nunca se toman de los archivos. */
export const UMBRALES: readonly Umbral[] = [
  { k: 'datos_basicos', label: 'Datos básicos', min: 90 },
  { k: 'aportes_afp', label: 'Aportes AFP', min: 100 },
  { k: 'completitud', label: 'Completitud', min: 90 },
  { k: 'consistencia_total', label: 'Consistencia total', min: 85 },
];
export const SUBCOMPONENTES: readonly Subcomponente[] = [
  { k: 'saldos', label: 'Saldos' },
  { k: 'movimientos', label: 'Movimientos' },
  { k: 'valorizacion', label: 'Valorización' },
];
export const REFERENCIA_SUB = 30;

/** Entradas y Salidas (hoja «Web Services AFP»). */
export const ES = { TOLERANCIA: 1, DIAS_MAX: 5, VENTANA: 30 } as const;
const ALIAS_NOMBRE: [RegExp, string][] = [[/horizonte/, 'porvenir']]; // Horizonte se fusionó con Porvenir
const ALIAS_NIT: Record<string, string> = { '800231967': '800144331' }; // NIT Horizonte -> NIT Porvenir
/** Aseguradoras que reportan movimientos a Skandia (NIT con dígito de verificación). */
export const ASEGURADORAS: readonly { nit: string; nombre: string }[] = [
  { nit: '8600021821', nombre: 'Global Seguros de Vida S.A. - Royal & SunAlliance' },
  { nit: '8300549046', nombre: 'Mapfre Seguros' },
  { nit: '8600025032', nombre: 'Seguros Bolívar' },
];

interface DefSeccion { titulo: string; req: string[]; estricto?: boolean; }
export const SECCIONES: Record<ClaveSeccion, DefSeccion> = {
  aportes: { titulo: 'Calidad de Aportes', req: ['afp', 'periodo', 'tipo', 'codigo', 'mensaje'], estricto: true },
  completitud: { titulo: 'Completitud de la Historia Laboral', req: ['afp', 'periodo', 'criterio', 'codigo', 'mensaje'] },
  consistencia: { titulo: 'Consistencia de la Historia Laboral', req: ['afp', 'periodo', 'codigo', 'mensaje'] },
};

/** Componente de umbral que corresponde a cada tabla de mensajes. */
export const COMPONENTE_DE: Record<ClaveSeccion, ClaveUmbral> = {
  aportes: 'aportes_afp', completitud: 'completitud', consistencia: 'consistencia_total',
};

/* ======================= UTILIDADES ======================= */

export const normalizar = (t: unknown): string => String(t ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();

export function aTexto(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  if (v instanceof Date) {
    // +12 h evita que la zona horaria corra la fecha un día
    const d = new Date(v.getTime() + 12 * 3600e3), p = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

export function periodoValido(p: string): boolean {
  if (!/^\d{6}$/.test(p)) return false;
  const y = +p.slice(0, 4), m = +p.slice(4);
  return y >= 1990 && y <= 2100 && m >= 1 && m <= 12;
}

export const limpiarDoc = (d: unknown): string => String(d).replace(/\D/g, '').replace(/^0+/, '');

export function stem(nombre: string): string {
  const base = String(nombre).split(/[\\/]/).pop() ?? '';
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(0, i) : base;
}

/** Porcentaje 0–100. Si viene como fracción (0–1) se multiplica por 100. */
export function pct(v: unknown): number | null {
  if (v == null || String(v).trim() === '') return null;
  let n: number;
  if (typeof v === 'number') n = v;
  else {
    const m = String(v).replace('%', '').match(/-?\d+(?:[.,]\d+)?/);
    if (!m) return null;
    n = parseFloat(m[0].replace(',', '.'));
  }
  if (n >= 0 && n <= 1) n *= 100;
  return Math.round(n * 1e4) / 1e4;
}

/** 'skandia', 'alt' o null según la AFP. */
export function tipoAfp(afp: unknown): Fondo | null {
  const n = normalizar(afp);
  if (!n.includes('skandia')) return null;
  return n.includes('alternativ') ? 'alt' : 'skandia';
}

export function aseguradoraDe(nit: unknown): string | null {
  const d = String(nit || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!d) return null;
  const a = ASEGURADORAS.find((x) => d === x.nit || d === x.nit.slice(0, -1));
  return a ? a.nombre : null;
}

export const esMensajeES = (m: unknown): boolean => normalizar(m).startsWith('entradas y salidas');

/* ======================= CONSOLIDACIÓN ======================= */

type ValorExcel = ExcelJSNs.CellValue;

function valorPlano(v: ValorExcel): Celda {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o['richText'])) return (o['richText'] as { text: string }[]).map((t) => t.text).join('');
    if ('result' in o) return valorPlano(o['result'] as ValorExcel);
    if ('formula' in o || 'sharedFormula' in o) return null;
    if (o['text'] != null) return valorPlano(o['text'] as ValorExcel);
    if (o['error']) return String(o['error']);
    return null;
  }
  return v as Celda;
}

function valorDestino(v: ValorExcel): ValorExcel {
  if (v && typeof v === 'object' && !(v instanceof Date) && ('formula' in v || 'sharedFormula' in v)) {
    return ((v as { result?: ValorExcel }).result ?? null) as ValorExcel;
  }
  return v;
}

function decodificarRango(ref: string): { r1: number; c1: number; r2: number; c2: number } | null {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ''));
  if (!m) return null;
  const col = (s: string) => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
  return { r1: +m[2], c1: col(m[1]), r2: +m[4], c2: col(m[3]) };
}

const buscarHoja = (wb: ExcelJSNs.Workbook, nombre: string): Worksheet | undefined =>
  wb.worksheets.find((w) => normalizar(w.name) === normalizar(nombre));

/**
 * Une los Excel individuales en un consolidado con el formato del proceso original:
 * franja amarilla «ARCHIVO : nombre», hoja Resumen, franja gris «DETALLE MENSAJES»,
 * hoja Detalle mensajes, la hoja Web Services AFP (franja naranja) si hay mensajes
 * de Entradas y Salidas de Skandia, y 3 filas de espacio. Devuelve el libro, las
 * filas (para parsear sin releer el libro) y el informe por archivo.
 */
export async function consolidar(ExcelJS: ExcelJSModule, archivos: ArchivoEntrada[], onProgress?: OnProgress)
  : Promise<{ libro: ExcelJSNs.Workbook; hojas: Fila[][]; informe: InformeArchivo[] }> {
  const relleno = (argb: string): ExcelJSNs.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const AMARILLO = relleno('FFFFF200'), GRIS = relleno('FFD9D9D9'), NARANJA = relleno('FFFFC000');
  const FUENTE = { bold: true, size: 12 };
  const out = new ExcelJS.Workbook();
  let ws = out.addWorksheet('Hoja1');
  const hojas: Fila[][] = [[]];
  let fila = 1;
  const informe: InformeArchivo[] = [];
  const anchos = new Map<number, number>();

  const nuevaHojaSiHaceFalta = (necesarias: number) => {
    if (fila + necesarias >= MAX_FILAS) {
      ws = out.addWorksheet('Hoja' + (hojas.length + 1));
      hojas.push([]);
      fila = 1;
    }
  };
  const filaAnalisis = (n: number, vals: Fila) => { hojas[hojas.length - 1][n - 1] = vals; };
  const banda = (texto: string, fill: ExcelJSNs.Fill) => {
    for (let c = 1; c <= 20; c++) ws.getCell(fila, c).fill = fill;
    ws.mergeCells(fila, 1, fila, 20);
    const celda = ws.getCell(fila, 1);
    celda.value = texto; celda.font = FUENTE; celda.alignment = { horizontal: 'center' };
    filaAnalisis(fila, [texto]);
    fila++;
  };
  const copiarHoja = (src: Worksheet): Fila[] => {
    const inicio = fila;
    let ultima = 0;
    const copiadas: Fila[] = [];
    src.eachRow({ includeEmpty: false }, (row, r) => {
      ultima = Math.max(ultima, r);
      const destino = ws.getRow(inicio + r - 1);
      if (row.height) destino.height = row.height;
      const vals: Fila = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        const esEsclava = cell.isMerged && cell.master && cell.master !== cell;
        const d = destino.getCell(c);
        if (!esEsclava && cell.value != null) {
          d.value = valorDestino(cell.value);
          vals[c - 1] = valorPlano(cell.value);
        }
        if (cell.style && Object.keys(cell.style).length) d.style = JSON.parse(JSON.stringify(cell.style));
      });
      filaAnalisis(inicio + r - 1, vals);
      copiadas[r - 1] = vals;
    });
    const merges = (src.model as unknown as { merges?: string[] }).merges || [];
    for (const ref of merges) {
      const g = decodificarRango(ref);
      if (!g) continue;
      ultima = Math.max(ultima, g.r2);
      try { ws.mergeCells(inicio + g.r1 - 1, g.c1, inicio + g.r2 - 1, g.c2); } catch { /* rango ya combinado */ }
    }
    (src.columns || []).forEach((col, i) => {
      if (col && col.width) anchos.set(i + 1, Math.max(anchos.get(i + 1) || 0, col.width));
    });
    fila = inicio + ultima;
    return Array.from({ length: ultima }, (_, i) => copiadas[i] || []);
  };

  const ordenados = [...archivos].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (let i = 0; i < ordenados.length; i++) {
    const f = ordenados[i];
    if (onProgress) await onProgress(i / ordenados.length, f.name);
    let wb: ExcelJSNs.Workbook;
    try {
      wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
    } catch {
      informe.push({ archivo: f.name, resumen: false, detalle: false, ws: 'no_aplica', estado: 'error', nota: 'No se pudo abrir el archivo' });
      continue;
    }
    const res = buscarHoja(wb, 'Resumen');
    const det = buscarHoja(wb, 'Detalle mensajes');
    const hojaWS = buscarHoja(wb, 'Web Services AFP') || wb.worksheets.find((w) => normalizar(w.name).includes('web service'));
    const necesarias = (res ? res.rowCount : 0) + (det ? det.rowCount : 0) + (hojaWS ? hojaWS.rowCount + 2 : 0) + 6;
    nuevaHojaSiHaceFalta(necesarias);
    banda(`ARCHIVO : ${f.name}`, AMARILLO);
    if (res) copiarHoja(res);
    fila += 1;
    banda('DETALLE MENSAJES', GRIS);
    const filasDet = det ? copiarHoja(det) : [];
    // Hoja «Web Services AFP»: solo si hay mensajes de Entradas y Salidas de Skandia / Skandia Alternativo
    const conES = tieneErrorES(filasDet);
    let estadoWS: EstadoWS = 'no_aplica';
    if (conES && hojaWS) {
      fila += 1;
      banda('WEB SERVICES AFP', NARANJA);
      copiarHoja(hojaWS);
      estadoWS = 'incluida';
    } else if (conES) estadoWS = 'falta';
    fila += 3;
    const notas: string[] = [];
    if (!(res && det)) notas.push(`Falta la hoja ${!res && !det ? 'Resumen y Detalle mensajes' : !res ? 'Resumen' : 'Detalle mensajes'}`);
    if (estadoWS === 'falta') notas.push('Tiene errores de Entradas y Salidas pero no la hoja Web Services AFP');
    informe.push({ archivo: f.name, resumen: !!res, detalle: !!det, ws: estadoWS, estado: res && det ? 'completo' : 'incompleto', nota: notas.join('. ') });
  }
  for (const w of out.worksheets) for (const [c, a] of anchos) w.getColumn(c).width = a;
  if (onProgress) await onProgress(1, '');
  return { libro: out, hojas, informe };
}

/* ======================= LECTURA DEL CONSOLIDADO ======================= */

function claveSeccion(texto: string): ClaveSeccion | null {
  if (texto.includes('calidad de aportes')) return 'aportes';
  if (texto.includes('completitud')) return 'completitud';
  if (texto.includes('consistencia')) return 'consistencia';
  return null; // otras calificaciones (por ejemplo, Datos Básicos) se ignoran
}

type MapaCols = Record<string, number>;

function encabezadoMensajes(celdas: string[], req: string[]): MapaCols | null {
  const mapa: MapaCols = {};
  celdas.forEach((c, i) => {
    const n = normalizar(c);
    if (!n) return;
    for (const campo of ['afp', 'periodo', 'tipo', 'criterio', 'codigo', 'mensaje']) {
      if (n.startsWith(campo) && !(campo in mapa)) mapa[campo] = i;
    }
  });
  return req.every((k) => k in mapa) ? mapa : null;
}

/** Periodos AAAAMM tomados de las fechas del texto: «fecha 2008/01/21», «fecha 20100409». */
export function periodosDelMensaje(mensaje: string): string {
  const re = /fecha\s*(?:de\s*)?(\d{4})[\/\-.]?(\d{2})(?:[\/\-.]?\d{2})?/gi;
  const encontrados = [...String(mensaje).matchAll(re)].map((m) => m[1] + m[2]).filter(periodoValido);
  return [...new Set(encontrados)].join(', ');
}

function filaMensaje(celdas: string[], col: MapaCols, sec: DefSeccion): Mensaje | null {
  const v = (k: string) => (k in col ? celdas[col[k]] || '' : '');
  const afp = v('afp');
  let periodo = v('periodo');
  const dig = periodo.replace(/\D/g, '');
  if (sec.estricto) {
    if (!periodoValido(dig)) return null;
    periodo = dig;
  } else if (periodoValido(dig)) periodo = dig;
  const codigo = v('codigo');
  const mensaje = v('mensaje') || celdas.slice(col['codigo'] + 1).filter(Boolean).join(' ');
  if (!afp || (!sec.estricto && !codigo && !mensaje)) return null;
  return {
    afp, periodo, periodoMsg: periodoValido(periodo) ? '' : periodosDelMensaje(mensaje),
    tipo: v('tipo'), criterio: v('criterio'), codigo, mensaje,
  };
}

/** ¿Las filas de «Detalle mensajes» traen mensajes de Entradas y Salidas de Skandia? */
export function tieneErrorES(filasDetalle: Fila[]): boolean {
  if (!filasDetalle.length) return false;
  const p = parsear([[['ARCHIVO : x'], ['DETALLE MENSAJES'], ...filasDetalle]]);
  return p.bloques[0].secciones.consistencia.some((r) => tipoAfp(r.afp) && esMensajeES(r.mensaje));
}

const COLS_WS: Record<string, (n: string) => boolean> = {
  afp: (n) => n.includes('afp reporta'),
  tipo: (n) => n.startsWith('tipo de mov'),
  nitO: (n) => n.includes('nit entidad origen'),
  origen: (n) => n.includes('entidad origen del pago'),
  nitD: (n) => n.includes('nit entidad destino'),
  destino: (n) => n.includes('entidad destino del pago'),
  fecha: (n) => n.includes('fecha del pago'),
  valor: (n) => n.includes('valor del pago'),
  vuMod: (n) => n.startsWith('valor unidad moderado'),
  vuCons: (n) => n.startsWith('valor unidad conserv'),
  vuMay: (n) => n.startsWith('valor unidad mayor'),
  cant: (n) => n.startsWith('cant'),
};

function encabezadoWS(celdas: string[]): MapaCols | null {
  const mapa: MapaCols = {};
  celdas.forEach((c, i) => {
    const n = normalizar(c);
    if (!n) return;
    for (const [k, prueba] of Object.entries(COLS_WS)) if (!(k in mapa) && prueba(n)) { mapa[k] = i; break; }
  });
  return ['tipo', 'origen', 'destino', 'fecha', 'valor'].every((k) => k in mapa) ? mapa : null;
}

/** Número con separadores colombianos o anglosajones («1.234.567,89», «1,234,567.89», «$ 1234»). */
export function numero(v: unknown): number | null {
  if (v == null || v === '') return null;
  let t = String(v).replace(/[$\s]/g, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(',', '.');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

export function fechaISO(v: unknown): string {
  const m = /^(\d{4})[-\/.]?(\d{2})[-\/.]?(\d{2})/.exec(String(v || '').trim());
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = /^(\d{2})[-\/.](\d{2})[-\/.](\d{4})/.exec(String(v || '').trim());
  return d ? `${d[3]}-${d[2]}-${d[1]}` : '';
}

function filaWS(celdas: string[], col: MapaCols): MovimientoWS | null {
  const v = (k: string) => (k in col ? celdas[col[k]] || '' : '');
  const t = normalizar(v('tipo'));
  if (!t.startsWith('entrada') && !t.startsWith('salida')) return null;
  return {
    afp: v('afp'), tipo: t.startsWith('entrada') ? 'Entrada' : 'Salida',
    nitO: v('nitO'), origen: v('origen'), nitD: v('nitD'), destino: v('destino'),
    fecha: fechaISO(v('fecha')), fechaTxt: v('fecha'), valor: numero(v('valor')),
    vuMod: v('vuMod'), vuCons: v('vuCons'), vuMay: v('vuMay'), cant: v('cant'),
  };
}

function columna(cab: string[], prueba: (n: string) => boolean): number | null {
  const i = cab.findIndex((c) => prueba(normalizar(c)));
  return i < 0 ? null : i;
}

export function datosBasicos(filas: string[][]): DatosBasicos {
  const d: DatosBasicos = { identificacion: '', nombre: '', genero: '', nacimiento: '', consolidacion: '', rais: '' };
  for (const f of filas) {
    f.forEach((valor, i) => {
      const et = normalizar(valor);
      if (!et) return;
      const despues = f.slice(i + 1).filter(Boolean);
      if (et.includes('cedula') && despues.length && !d.identificacion) {
        const partes = despues[0].split(/\s+/);
        d.identificacion = partes[0];
        d.nombre = partes.slice(1).join(' ');
      } else if (et.includes('fecha de nacimiento') && despues.length && !d.nacimiento) d.nacimiento = despues[0];
      else if (et.includes('fecha hora de consolidacion') && despues.length && !d.consolidacion) d.consolidacion = despues[0];
      else if (et.includes('fecha primera efectividad rais') && despues.length && !d.rais) d.rais = despues[0];
      if ((et === 'masculino' || et === 'femenino') && !d.genero) d.genero = String(valor).trim();
    });
  }
  return d;
}

/** Tabla «Estado de la calificación» de la hoja Resumen (todas las AFP, sin filtrar). */
export function tablaEstado(filas: string[][]): { error?: string; filas: FilaEstado[] } {
  const idx = filas.findIndex((f) => columna(f, (n) => n.startsWith('afp')) != null &&
    columna(f, (n) => n.includes('calificacion') && n.includes('datos')) != null);
  if (idx < 0) return { error: 'No se identificó la tabla "Estado de la calificación" en la hoja Resumen.', filas: [] };
  const cab = filas[idx];
  const esSub = (n: string) => n.includes('saldo') || n.includes('movimiento') || n.includes('valorizacion');
  const cols: Record<'afp' | 'estado' | 'fecha' | ClaveUmbral | ClaveSub, number | null> = {
    afp: columna(cab, (n) => n.startsWith('afp')),
    estado: columna(cab, (n) => n.includes('estado')),
    fecha: columna(cab, (n) => n.includes('fecha')),
    datos_basicos: columna(cab, (n) => n.includes('calificacion') && n.includes('datos')),
    aportes_afp: columna(cab, (n) => n.includes('aportes') && !n.includes('consistencia')),
    completitud: columna(cab, (n) => n.includes('completitud')),
    consistencia_total: columna(cab, (n) => n.includes('consistencia') && n.includes('total'))
      ?? columna(cab, (n) => n.includes('consistencia') && !esSub(n)),
    saldos: columna(cab, (n) => n.includes('saldo')),
    movimientos: columna(cab, (n) => n.includes('movimiento')),
    valorizacion: columna(cab, (n) => n.includes('valorizacion')),
  };
  const get = (f: string[], k: keyof typeof cols): string => {
    const c = cols[k];
    return c != null ? f[c] || '' : '';
  };
  const salida: FilaEstado[] = [];
  for (let i = idx + 1; i < filas.length; i++) {
    const f = filas[i];
    const afp = get(f, 'afp');
    const vals = {} as FilaEstado['vals'];
    for (const k of [...UMBRALES.map((u) => u.k), ...SUBCOMPONENTES.map((s) => s.k)]) vals[k] = pct(get(f, k));
    const estado = get(f, 'estado');
    const hayDatos = estado || Object.values(vals).some((v) => v != null);
    if (!afp || !hayDatos) { if (salida.length) break; continue; }
    salida.push({ afp, estado, fecha: get(f, 'fecha'), vals });
  }
  return { filas: salida };
}

const dec = (n: number) => n.toFixed(2).replace('.', ',');

export function evaluar(fila: FilaEstado): { resultado: Resultado; motivo: string } {
  const n = normalizar(fila.estado);
  const valido = (n.includes('calificada') || n.includes('calificado exitosamente')) && !/\bno calific/.test(n);
  if (!valido) {
    return { resultado: 'NO DETERMINADO', motivo: fila.estado ? `Estado de la calificación: ${fila.estado}.` : 'Sin estado de calificación.' };
  }
  const faltan = UMBRALES.filter((u) => fila.vals[u.k] == null);
  if (faltan.length) return { resultado: 'NO DETERMINADO', motivo: 'Faltan valores: ' + faltan.map((u) => u.label).join(', ') + '.' };
  const fallas = UMBRALES.filter((u) => (fila.vals[u.k] as number) < u.min);
  if (!fallas.length) return { resultado: 'OK', motivo: 'Los cuatro componentes cumplen sus umbrales.' };
  let motivo = fallas.map((u) => `${u.label}: ${dec(u.min - (fila.vals[u.k] as number))} pp por debajo del ${u.min}%`).join('; ');
  if (fallas.some((u) => u.k === 'consistencia_total')) {
    const bajos = SUBCOMPONENTES.filter((s) => fila.vals[s.k] != null && (fila.vals[s.k] as number) < REFERENCIA_SUB);
    motivo += bajos.length ? `; subcomponentes por debajo de ${REFERENCIA_SUB}%: ${bajos.map((s) => s.label).join(', ')}`
      : '; ningún subcomponente está por debajo de 30%, la caída es distribuida entre los tres';
  }
  return { resultado: 'NO CUMPLE', motivo: motivo + '.' };
}

interface BloqueEnConstruccion extends Omit<Bloque, 'tieneES' | 'tieneResumen' | 'tieneDetalle' | 'datos' | 'estado'> {
  resumen: string[][];
}

/** Recorre el consolidado (todas sus hojas) y separa cada bloque ARCHIVO. No filtra AFP. */
export function parsear(hojas: Fila[][]): Parseado {
  const bloques: BloqueEnConstruccion[] = [];
  let b: BloqueEnConstruccion | null = null;
  let sec: ClaveSeccion | null = null, cols: MapaCols | null = null, enWS = false, colsWS: MapaCols | null = null;
  const cerrar = () => { sec = null; cols = null; enWS = false; colsWS = null; };
  for (const filas of hojas) {
    for (const fila of filas) {
      const celdas = Array.from(fila || [], aTexto);
      const noVacias = celdas.filter(Boolean);
      if (!noVacias.length) {
        if (cols || colsWS) cerrar();
        if (b && b.fase === 'resumen') b.resumen.push(celdas);
        continue;
      }
      const unido = noVacias.join(' ');
      const m = RE_ARCHIVO.exec(unido);
      if (m) {
        b = {
          archivo: stem(m[1]), nombreArchivo: m[1], fase: 'resumen', resumen: [], ws: [], tieneWS: false,
          secciones: { aportes: [], completitud: [], consistencia: [] },
        };
        bloques.push(b);
        cerrar();
        continue;
      }
      if (!b) continue;
      const texto = normalizar(unido);
      if (b.fase === 'resumen') {
        if (texto === 'detalle mensajes') { b.fase = 'detalle'; continue; }
        b.resumen.push(celdas);
        continue;
      }
      if (texto === 'web services afp') { b.fase = 'ws'; b.tieneWS = true; cerrar(); continue; }
      if (b.fase === 'ws') {
        if (texto.includes('web service de movimientos de entradas y salidas')) { enWS = true; colsWS = null; continue; }
        if (!enWS) continue;
        if (!colsWS) { colsWS = encabezadoWS(celdas); continue; }
        const mv = filaWS(celdas, colsWS);
        if (!mv) { enWS = false; colsWS = null; continue; }
        b.ws.push(mv);
        continue;
      }
      if (texto.includes(TITULO_SECCION)) { sec = claveSeccion(texto); cols = null; continue; }
      if (!sec) continue;
      if (!cols) { cols = encabezadoMensajes(celdas, SECCIONES[sec].req); continue; }
      const r = filaMensaje(celdas, cols, SECCIONES[sec]);
      if (!r) { cerrar(); continue; }
      b.secciones[sec].push(r);
    }
  }
  return {
    bloques: bloques.map(({ resumen, ...x }) => ({
      ...x,
      tieneES: x.secciones.consistencia.some((r) => !!tipoAfp(r.afp) && esMensajeES(r.mensaje)),
      tieneResumen: resumen.some((f) => f.some(Boolean)),
      tieneDetalle: x.fase === 'detalle',
      datos: datosBasicos(resumen),
      estado: tablaEstado(resumen),
    })),
  };
}

const canonNombre = (n: string) => { let t = normalizar(n); for (const [re, c] of ALIAS_NOMBRE) if (re.test(t)) t = c; return t; };
const canonNit = (n: string) => { const d = String(n || '').replace(/\D/g, '').replace(/^0+/, ''); return ALIAS_NIT[d] || d; };
const diasEntre = (a: string, b: string): number | null =>
  (a && b ? Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / 864e5) : null);
function fechasDelMensaje(m: string): string[] {
  return [...String(m).matchAll(/fecha\s*(?:de\s*)?(\d{4})[\/\-.]?(\d{2})[\/\-.]?(\d{2})/gi)].map((x) => `${x[1]}-${x[2]}-${x[3]}`);
}

interface FilaPar { salida: MovimientoES | null; entrada: MovimientoES | null; aseg?: string; }

/**
 * Revisa la tabla «Web Service de Movimientos de Entradas y Salidas» de un afiliado.
 * Solo movimientos con Entidad destino SKANDIA o SKANDIA ALTERNATIVO (según la selección).
 */
export function analizarES(b: Bloque, sel: Set<Fondo>, mensajes: Mensaje[])
  : { hallazgos: Hallazgo[]; movimientos: MovimientoAnalizado[] } {
  const fondoTxt: Record<Fondo, string> = { skandia: 'Skandia', alt: 'Skandia Alternativo' };
  const movs: MovimientoES[] = b.ws
    .map((m, i) => ({ ...m, id: i, fondo: tipoAfp(m.destino) as Fondo, aseg: aseguradoraDe(m.nitO) }))
    .filter((m) => m.fondo) // se emparejan ambos fondos; la selección solo filtra lo que se muestra
    .sort((x, y) => (x.fecha || '9999').localeCompare(y.fecha || '9999') || (x.tipo === 'Salida' ? -1 : 1));
  // Los movimientos de aseguradoras no se emparejan: se clasifican aparte.
  const deAseg = movs.filter((m) => m.aseg);
  const salidas = movs.filter((m) => !m.aseg && m.tipo === 'Salida');
  const entradas = movs.filter((m) => !m.aseg && m.tipo === 'Entrada');

  // Emparejamiento por etapas, solo dentro del mismo fondo destino: 1) valor y fecha OK, 2) misma ventana
  // de 5 días aunque el valor difiera, 3) mismo valor con más de 5 días (hasta la ventana).
  const usadas = new Set<MovimientoES>();
  const pares: FilaPar[] = [];
  const etapas: ((d: number, dv: number) => boolean)[] = [
    (d, dv) => d <= ES.DIAS_MAX && dv <= ES.TOLERANCIA,
    (d) => d <= ES.DIAS_MAX,
    (d, dv) => dv <= ES.TOLERANCIA && d <= ES.VENTANA,
  ];
  let libres = [...entradas];
  for (const ok of etapas) {
    const resto: MovimientoES[] = [];
    for (const e of libres) {
      let mejor: MovimientoES | null = null, puntaje = Infinity;
      for (const s of salidas) {
        if (usadas.has(s) || s.fondo !== e.fondo) continue; // Skandia y Skandia Alternativo son fondos distintos
        const d = diasEntre(s.fecha, e.fecha);
        if (d == null || s.valor == null || e.valor == null) continue;
        const dv = Math.abs(s.valor - e.valor);
        if (!ok(d, dv)) continue;
        const distintoOrigen = e.origen && s.origen && canonNombre(e.origen) !== canonNombre(s.origen);
        const p = (distintoOrigen ? 1e16 : 0) + d * 1e12 + dv;
        if (p < puntaje) { puntaje = p; mejor = s; }
      }
      if (mejor) { usadas.add(mejor); pares.push({ salida: mejor, entrada: e }); } else resto.push(e);
    }
    libres = resto;
  }
  const filas: FilaPar[] = [
    ...deAseg.map((m) => (m.tipo === 'Entrada'
      ? { salida: null, entrada: m, aseg: m.aseg as string }
      : { salida: m, entrada: null, aseg: m.aseg as string })),
    ...pares,
    ...libres.map((e) => ({ salida: null, entrada: e })),
    ...salidas.filter((s) => !usadas.has(s)).map((s) => ({ salida: s, entrada: null })),
  ];

  const fechasMsg = mensajes.map((m) => ({ m, fechas: fechasDelMensaje(m.mensaje) }));
  const mensajeDe = (f: FilaPar) => {
    const x = fechasMsg.find((y) => y.fechas.some((d) => d === (f.salida && f.salida.fecha) || d === (f.entrada && f.entrada.fecha)));
    return x ? x.m : null;
  };
  // Mismo nombre (aunque el NIT cambie) o mismo NIT (aunque el nombre cambie) es error.
  const mismoNombre = (m: MovimientoES) => !!m.origen && !!m.destino && canonNombre(m.origen) === canonNombre(m.destino);
  const mismoNit = (m: MovimientoES) => !!canonNit(m.nitO) && !!canonNit(m.nitD) && canonNit(m.nitO) === canonNit(m.nitD);

  const hallazgos: Hallazgo[] = [];
  const estadoMov = new Map<number, { pareja: MovimientoES | null; desc: string }>();
  for (const f of filas) {
    const reglas: string[] = [], info: string[] = [];
    const lados = [f.salida, f.entrada].filter((m): m is MovimientoES => !!m);
    for (const m of lados) {
      if (mismoNombre(m)) reglas.push(`Origen y destino con el mismo nombre (${m.tipo})`);
      if (mismoNit(m)) reglas.push(`Origen y destino con el mismo NIT (${m.tipo})`);
      if (!m.destino) reglas.push(`Entidad destino vacía (${m.tipo})`);
      else if (!m.origen && !m.aseg) reglas.push(`Entidad origen vacía (${m.tipo})`);
      if (!m.fecha) reglas.push(`Fecha del pago vacía (${m.tipo})`);
    }
    let difValor: number | null = null, difDias: number | null = null;
    if (f.aseg) info.push(`${f.entrada ? 'Entrada' : 'Salida'} de aseguradora: ${f.aseg}`);
    else if (f.salida && f.entrada) {
      difValor = Math.round(((f.entrada.valor as number) - (f.salida.valor as number)) * 100) / 100;
      difDias = diasEntre(f.salida.fecha, f.entrada.fecha);
      if (Math.abs(difValor) > ES.TOLERANCIA) reglas.push('Valor no coincide');
      else if (difValor !== 0) info.push(`Diferencia de valor dentro de la tolerancia ($${ES.TOLERANCIA})`);
      if (difDias != null && difDias > ES.DIAS_MAX) reglas.push(`Más de ${ES.DIAS_MAX} días entre fechas`);
    } else if (f.entrada) reglas.push('Entrada sin salida');
    else reglas.push('Salida sin entrada');
    const desc = reglas.length ? reglas.join('; ') : info.length ? info.join('; ') : 'Correcto';
    for (const m of lados) {
      estadoMov.set(m.id, { pareja: f.salida && f.entrada ? (m === f.salida ? f.entrada : f.salida) : null, desc });
    }
    if (!reglas.length && !info.length) continue;
    const msg = mensajeDe(f);
    const fondo = (f.entrada || f.salida as MovimientoES).fondo;
    if (!sel.has(fondo)) continue;
    hallazgos.push({
      fondo: fondoTxt[fondo], reglas: [...reglas, ...info], error: reglas.length > 0, aseg: f.aseg || '',
      salida: f.salida, entrada: f.entrada, difValor, difDias, mensaje: msg ? msg.mensaje : '',
      fechaOrden: [f.salida && f.salida.fecha, f.entrada && f.entrada.fecha].filter(Boolean).sort()[0] || '',
    });
  }
  // Mensajes de Entradas y Salidas cuya fecha no coincide con ningún hallazgo
  for (const { m, fechas } of fechasMsg) {
    if (hallazgos.some((h) => h.mensaje === m.mensaje)) continue;
    const f = tipoAfp(m.afp);
    hallazgos.push({
      fondo: f ? fondoTxt[f] : m.afp, reglas: [b.tieneWS ? 'Mensaje sin hallazgo en el Web Service' : 'Sin hoja Web Services AFP'],
      error: !b.tieneWS, salida: null, entrada: null, difValor: null, difDias: null, mensaje: m.mensaje, fechaOrden: fechas[0] || '',
    });
  }
  hallazgos.sort((x, y) => x.fechaOrden.localeCompare(y.fechaOrden));
  const movimientos = movs.filter((m) => sel.has(m.fondo))
    .map((m) => ({ ...m, ...(estadoMov.get(m.id) || { pareja: null, desc: '' }) }));
  return { hallazgos, movimientos };
}

/** Aplica el filtro de AFP (Set con 'skandia' y/o 'alt') y arma todos los resultados. */
export function aplicar(parsed: Parseado, sel: Set<Fondo>): Aplicado {
  const incluye = (afp: string) => { const t = tipoAfp(afp); return !!t && sel.has(t); };
  const umbrales: Evaluacion[] = [], aportes: MensajeCliente[] = [], completitud: MensajeCliente[] = [],
    consistencia: MensajeCliente[] = [], es: HallazgoCliente[] = [], esMovs: MovimientoCliente[] = [];
  const clientes = new Map<string, Cliente>();
  let noDet = 0;
  for (const b of parsed.bloques) {
    const clave = limpiarDoc(b.archivo) || b.archivo;
    if (!clientes.has(clave)) {
      clientes.set(clave, { clave, archivo: b.archivo, datos: b.datos, umbrales: [], aportes: [], completitud: [], consistencia: [], es: [], tieneWS: false });
    }
    const c = clientes.get(clave) as Cliente;
    const base = { clave, archivo: b.archivo, datos: b.datos };
    // Los casos NO DETERMINADO (estado distinto de Calificada, valores faltantes o tabla
    // no encontrada) no se reportan: solo se cuentan.
    if (b.estado.error) noDet++;
    else {
      for (const f of b.estado.filas) {
        if (!incluye(f.afp)) continue;
        const u: Evaluacion = { ...base, ...f, ...evaluar(f) };
        if (u.resultado === 'NO DETERMINADO') { noDet++; continue; }
        umbrales.push(u); c.umbrales.push(u);
      }
    }
    const listas: [ClaveSeccion, MensajeCliente[]][] = [['aportes', aportes], ['completitud', completitud], ['consistencia', consistencia]];
    for (const [k, lista] of listas) {
      for (const r of b.secciones[k]) {
        if (!incluye(r.afp)) continue;
        const x: MensajeCliente = { doc: b.archivo, clave, ...r };
        lista.push(x); c[k].push(x);
      }
    }
    // Entradas y Salidas
    const msgsES = b.secciones.consistencia.filter((r) => incluye(r.afp) && esMensajeES(r.mensaje));
    if (msgsES.length || b.ws.length) {
      const r = analizarES(b, sel, msgsES);
      c.tieneWS = c.tieneWS || b.tieneWS;
      for (const h of r.hallazgos) { const x: HallazgoCliente = { doc: b.archivo, clave, datos: b.datos, ...h }; es.push(x); c.es.push(x); }
      for (const m of r.movimientos) esMovs.push({ doc: b.archivo, clave, ...m });
    }
  }
  const porDoc = new Map<string, DocAportes>();
  for (const r of aportes) {
    if (!porDoc.has(r.clave)) porDoc.set(r.clave, { clave: r.clave, doc: r.doc, registros: [], periodos: new Set() });
    const d = porDoc.get(r.clave) as DocAportes;
    d.registros.push(r); d.periodos.add(r.periodo);
  }
  const cuenta = (res: Resultado) => umbrales.filter((u) => u.resultado === res).length;
  return {
    umbrales, aportes, completitud, consistencia, es, esMovs, porDoc, clientes,
    ok: cuenta('OK'), noCumple: cuenta('NO CUMPLE'), noDet,
  };
}

/* ======================= CRUCE CON APORTES ======================= */

function documentoDeLinea(num: string, porDoc: Map<string, DocAportes>): string | null {
  for (const cand of [num.replace(/^0+/, ''), num.slice(0, -1).replace(/^0+/, '')]) {
    if (cand && porDoc.has(cand)) return cand;
  }
  return null;
}

/**
 * Recorre Aportes.txt (bytes, sin decodificar) y extrae la línea de cada cliente y
 * las líneas de aporte de los periodos que aparecen en Calidad de Aportes.
 * La línea del cliente solo se incluye si el cliente tiene al menos un periodo encontrado.
 */
export async function analizarAportes(bytes: Uint8Array, porDoc: Map<string, DocAportes>, onProgress?: OnProgress)
  : Promise<ResultadoAportes> {
  const n = bytes.length;
  const salida: LineaAportes[] = [];
  const hallados = new Set<string>();
  const periodosHallados = new Map<string, Set<string>>();
  let start = 0, docActual: string | null = null, pendiente: LineaAportes | null = null;
  let lineasLeidas = 0, lineasCliente = 0, nextYield = 4e6, crlf: boolean | null = null;
  while (start < n) {
    let end = bytes.indexOf(10, start);
    end = end === -1 ? n : end + 1;
    lineasLeidas++;
    if (crlf === null && end < n) crlf = bytes[end - 2] === 13;
    let s = start;
    if (bytes[s] === 0xef && bytes[s + 1] === 0xbb && bytes[s + 2] === 0xbf) s += 3;
    while (s < end && (bytes[s] === 34 || bytes[s] === 32)) s++;
    const h = String.fromCharCode.apply(null, Array.from(bytes.subarray(s, Math.min(end, s + 120))));
    const m = RE_CLIENTE.exec(h);
    if (m) {
      lineasCliente++;
      docActual = documentoDeLinea(m[3], porDoc);
      pendiente = docActual ? { s: start, e: end, clave: docActual, tipo: 'cliente' } : null;
      if (docActual) hallados.add(docActual);
    } else if (docActual) {
      const d = RE_DETALLE.exec(h);
      if (d) {
        const p = d[1].slice(-6);
        if ((porDoc.get(docActual) as DocAportes).periodos.has(p)) {
          if (pendiente) { salida.push(pendiente); pendiente = null; }
          salida.push({ s: start, e: end, clave: docActual, tipo: p });
          if (!periodosHallados.has(docActual)) periodosHallados.set(docActual, new Set());
          (periodosHallados.get(docActual) as Set<string>).add(p);
        }
      }
    }
    start = end;
    if (onProgress && start > nextYield) { nextYield += 4e6; await onProgress(start / n); }
  }
  const lineasPorClave = new Map<string, number>();
  for (const l of salida) lineasPorClave.set(l.clave, (lineasPorClave.get(l.clave) || 0) + 1);
  const clientes: ClienteAportes[] = [], faltantes: Faltante[] = [];
  let pEncontrados = 0, pNoEncontrados = 0, pClienteAusente = 0;
  for (const c of porDoc.values()) {
    const hall = periodosHallados.get(c.clave) || new Set<string>();
    const esperados = [...c.periodos].sort();
    const noEnc = esperados.filter((p) => !hall.has(p));
    let estado: EstadoAportes;
    if (!hallados.has(c.clave)) estado = 'ausente';
    else if (!hall.size) estado = 'sin_periodos';
    else if (noEnc.length) estado = 'parcial';
    else estado = 'completo';
    for (const p of noEnc) {
      faltantes.push({
        doc: c.doc, clave: c.clave, periodo: p,
        motivo: estado === 'ausente' ? 'Cliente no encontrado en Aportes' : 'Periodo no encontrado para el cliente',
      });
    }
    if (estado === 'ausente') pClienteAusente += noEnc.length; else pNoEncontrados += noEnc.length;
    pEncontrados += hall.size;
    clientes.push({
      clave: c.clave, doc: c.doc, esperados, encontrados: [...hall].sort(), noEncontrados: noEnc, estado,
      lineas: lineasPorClave.get(c.clave) || 0,
    });
  }
  if (onProgress) await onProgress(1);
  return { salida, clientes, faltantes, lineasLeidas, lineasCliente, crlf: crlf !== false, pEncontrados, pNoEncontrados, pClienteAusente };
}

/** Partes del TXT de salida (las líneas originales, byte a byte, con el mismo fin de línea). */
export function partesTxt(bytes: Uint8Array, salida: LineaAportes[], crlf: boolean): Uint8Array[] {
  const nl = crlf ? new Uint8Array([13, 10]) : new Uint8Array([10]);
  const partes: Uint8Array[] = [];
  for (const l of salida) {
    partes.push(bytes.subarray(l.s, l.e));
    if (bytes[l.e - 1] !== 10) partes.push(nl);
  }
  return partes;
}
