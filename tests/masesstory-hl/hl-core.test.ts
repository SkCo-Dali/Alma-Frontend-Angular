// Pruebas de la lógica de Masesstory_HL v2 (src/app/features/masesstory-hl/core/hl-core.ts).
// Corren con `npm run test:hl` (node --test, sin compilar: Node 24 borra los tipos).
// Los Excel son sintéticos: imitan la estructura de los HL (hojas Resumen, Detalle
// mensajes y Web Services AFP) con datos inventados.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  aplicar, analizarAportes, consolidar, evaluar, numero, parsear, partesTxt, pct, periodosDelMensaje, tipoAfp,
  type ArchivoEntrada, type Fila, type FilaEstado,
} from '../../src/app/features/masesstory-hl/core/hl-core.ts';

/* ---------------- fábrica de Excel de HL ---------------- */

interface FilaCalif { afp: string; estado: string; vals: [number, number, number, number, number?, number?, number?]; }
interface MsgDef { afp: string; periodo: string; tipo?: string; criterio?: string; codigo: string; mensaje: string; }
interface MovDef { afp?: string; tipo: 'Entrada' | 'Salida'; nitO: string; origen: string; nitD: string; destino: string; fecha: string; valor: number; }
interface HlDef {
  cedula: string; nombre?: string; calif?: FilaCalif[]; sinResumen?: boolean; sinDetalle?: boolean;
  aportes?: MsgDef[]; completitud?: MsgDef[]; consistencia?: MsgDef[]; ws?: MovDef[];
}

async function hl(d: HlDef): Promise<ArchivoEntrada> {
  const wb = new ExcelJS.Workbook();
  if (!d.sinResumen) {
    const r = wb.addWorksheet('Resumen');
    r.addRow(['Calificación de historia laboral']);
    r.addRow(['Cédula', `${d.cedula} ${d.nombre ?? 'AFILIADO DE PRUEBA'}`, null, 'Masculino']);
    r.addRow(['Fecha de nacimiento', '1980-05-01']);
    r.addRow(['Fecha hora de consolidación', '2026-11-20 10:00']);
    r.addRow(['Fecha primera efectividad RAIS', '1995-01-01']);
    r.addRow([]);
    r.addRow(['AFP', 'Estado', 'Fecha', 'Calificación datos básicos', 'Aportes', 'Completitud', 'Consistencia total', 'Saldos', 'Movimientos', 'Valorización']);
    for (const c of d.calif ?? [{ afp: 'SKANDIA', estado: 'Calificada', vals: [100, 100, 100, 100, 100, 100, 100] }]) {
      // como fracción (0–1), igual que los HL reales con formato de porcentaje
      r.addRow([c.afp, c.estado, '2026-11-20', ...c.vals.map((v) => (v == null ? null : v / 100))]);
    }
  }
  if (!d.sinDetalle) {
    const m = wb.addWorksheet('Detalle mensajes');
    const seccion = (titulo: string, cab: string[], filas: (string | null)[][]) => {
      m.addRow([`Detalle de mensajes enriquecidos generados en la calificación de ${titulo}`]);
      m.addRow(cab);
      for (const f of filas) m.addRow(f);
      m.addRow([]);
    };
    seccion('Calidad de Datos Básicos', ['AFP', 'Periodo', 'Código', 'Mensaje'], [['SKANDIA', '202001', 'DB1', 'Se ignora']]);
    if (d.aportes) seccion('Calidad de Aportes', ['AFP calificada', 'Período AAAAMM', 'Tipo de mensaje', 'Código de mensaje', 'Mensaje'],
      d.aportes.map((x) => [x.afp, x.periodo, x.tipo ?? 'Error', x.codigo, x.mensaje]));
    if (d.completitud) seccion('Completitud de la Historia Laboral', ['AFP calificada', 'Periodo', 'Criterio de evaluación', 'Código', 'Mensaje'],
      d.completitud.map((x) => [x.afp, x.periodo, x.criterio ?? 'Criterio', x.codigo, x.mensaje]));
    if (d.consistencia) seccion('Consistencia de la Historia Laboral', ['AFP calificada', 'Periodo', 'Código del mensaje', 'Mensaje'],
      d.consistencia.map((x) => [x.afp, x.periodo, x.codigo, x.mensaje]));
  }
  if (d.ws) {
    const w = wb.addWorksheet('Web Services AFP');
    w.addRow(['Web Service de Movimientos de Entradas y Salidas']);
    w.addRow(['AFP Reporta WS', 'Tipo de Movimiento', 'Nit Entidad Origen', 'Entidad origen del pago', 'Nit Entidad Destino',
      'Entidad destino del pago', 'Fecha del pago', 'Valor del pago afiliado']);
    for (const x of d.ws) w.addRow([x.afp ?? 'SKANDIA', x.tipo, x.nitO, x.origen, x.nitD, x.destino, x.fecha, x.valor]);
  }
  const buf = await wb.xlsx.writeBuffer();
  const ab = (buf as unknown as Uint8Array).buffer.slice(0) as ArrayBuffer;
  return { name: `${d.cedula}.xlsx`, arrayBuffer: async () => ab };
}

const archivoRoto: ArchivoEntrada = { name: 'roto.xlsx', arrayBuffer: async () => new TextEncoder().encode('no es excel').buffer as ArrayBuffer };

async function procesar(defs: HlDef[], sel = new Set<'skandia' | 'alt'>(['skandia']), extra: ArchivoEntrada[] = []) {
  const archivos = [...(await Promise.all(defs.map(hl))), ...extra];
  const c = await consolidar(ExcelJS, archivos);
  const parsed = parsear(c.hojas);
  return { ...c, parsed, v: aplicar(parsed, sel) };
}

const fila = (estado: string, vals: (number | null)[]): FilaEstado => ({
  afp: 'SKANDIA', estado, fecha: '',
  vals: {
    datos_basicos: vals[0], aportes_afp: vals[1], completitud: vals[2], consistencia_total: vals[3],
    saldos: vals[4] ?? null, movimientos: vals[5] ?? null, valorizacion: vals[6] ?? null,
  },
});

/* ---------------- utilidades ---------------- */

test('pct acepta fracciones, porcentajes y texto', () => {
  assert.equal(pct(0.935), 93.5);
  assert.equal(pct('93,5%'), 93.5);
  assert.equal(pct(100), 100);
  assert.equal(pct(''), null);
  assert.equal(pct('n/a'), null);
});

test('tipoAfp distingue Skandia y Skandia Alternativo', () => {
  assert.equal(tipoAfp('SKANDIA'), 'skandia');
  assert.equal(tipoAfp('Skandia Alternativo'), 'alt');
  assert.equal(tipoAfp('PORVENIR'), null);
});

test('numero entiende separadores colombianos y anglosajones', () => {
  assert.equal(numero('1.234.567,89'), 1234567.89);
  assert.equal(numero('1,234,567.89'), 1234567.89);
  assert.equal(numero('$ 1500'), 1500);
  assert.equal(numero(''), null);
});

test('periodosDelMensaje saca AAAAMM de las fechas del texto', () => {
  assert.equal(periodosDelMensaje('Pago con fecha 2008/01/21 y fecha 20100409'), '200801, 201004');
  assert.equal(periodosDelMensaje('Sin fechas'), '');
});

/* ---------------- umbrales ---------------- */

test('evaluar: OK solo si cumplen los cuatro componentes', () => {
  assert.equal(evaluar(fila('Calificada', [90, 100, 90, 85])).resultado, 'OK');
  const r = evaluar(fila('Calificada', [89, 100, 90, 85]));
  assert.equal(r.resultado, 'NO CUMPLE');
  assert.match(r.motivo, /Datos básicos: 1,00 pp por debajo del 90%/);
});

test('evaluar: consistencia baja lista los subcomponentes < 30 %', () => {
  const r = evaluar(fila('Calificada', [100, 100, 100, 50, 20, 80, 10]));
  assert.match(r.motivo, /subcomponentes por debajo de 30%: Saldos, Valorización/);
  const r2 = evaluar(fila('Calificada', [100, 100, 100, 50, 40, 40, 40]));
  assert.match(r2.motivo, /distribuida entre los tres/);
});

test('evaluar: NO DETERMINADO por estado o valores faltantes', () => {
  assert.equal(evaluar(fila('No calificada', [100, 100, 100, 100])).resultado, 'NO DETERMINADO');
  assert.equal(evaluar(fila('Calificado exitosamente', [100, 100, 100, 100])).resultado, 'OK');
  const r = evaluar(fila('Calificada', [100, null, 100, 100]));
  assert.equal(r.resultado, 'NO DETERMINADO');
  assert.match(r.motivo, /Faltan valores: Aportes AFP/);
});

/* ---------------- consolidar + parsear + aplicar ---------------- */

test('flujo completo: datos básicos, umbrales y filtro de AFP', async () => {
  const { informe, v } = await procesar([
    { cedula: '1001', nombre: 'ANA PEREZ', calif: [
      { afp: 'SKANDIA', estado: 'Calificada', vals: [95, 100, 92, 90] },
      { afp: 'PORVENIR', estado: 'Calificada', vals: [10, 10, 10, 10] },
      { afp: 'SKANDIA ALTERNATIVO', estado: 'Calificada', vals: [50, 100, 100, 100] },
    ] },
    { cedula: '1002', calif: [{ afp: 'SKANDIA', estado: 'Calificada', vals: [95, 99, 92, 90] }] },
    { cedula: '1003', calif: [{ afp: 'SKANDIA', estado: 'En proceso', vals: [95, 100, 92, 90] }] },
  ]);
  assert.equal(informe.length, 3);
  assert.ok(informe.every((x) => x.estado === 'completo'));
  assert.equal(v.ok, 1);
  assert.equal(v.noCumple, 1);
  assert.equal(v.noDet, 1); // 1003: estado distinto de calificada; se cuenta, no se reporta
  assert.equal(v.umbrales.length, 2); // Porvenir y Alternativo quedan por fuera
  const ana = v.clientes.get('1001');
  assert.ok(ana);
  assert.equal(ana.datos.nombre, 'ANA PEREZ');
  assert.equal(ana.datos.genero, 'Masculino');
});

test('Skandia Alternativo entra al activarlo', async () => {
  const { v } = await procesar([{ cedula: '2001', calif: [
    { afp: 'SKANDIA', estado: 'Calificada', vals: [95, 100, 92, 90] },
    { afp: 'SKANDIA ALTERNATIVO', estado: 'Calificada', vals: [50, 100, 100, 100] },
  ] }], new Set(['skandia', 'alt']));
  assert.equal(v.umbrales.length, 2);
  assert.equal(v.noCumple, 1);
});

test('mensajes enriquecidos por tabla; Calidad de Datos Básicos se ignora', async () => {
  const { v } = await procesar([{
    cedula: '3001',
    aportes: [
      { afp: 'SKANDIA', periodo: '201501', codigo: 'A1', mensaje: 'Aporte sin pago' },
      { afp: 'SKANDIA', periodo: 'xx', codigo: 'A2', mensaje: 'Periodo inválido: se descarta' },
      { afp: 'PORVENIR', periodo: '201502', codigo: 'A3', mensaje: 'Otra AFP' },
    ],
    completitud: [{ afp: 'SKANDIA', periodo: '', codigo: 'C1', mensaje: 'Vacío con fecha 2010/04/09' }],
    consistencia: [{ afp: 'SKANDIA', periodo: '201203', codigo: 'K1', mensaje: 'Inconsistencia de saldo' }],
  }]);
  assert.equal(v.aportes.length, 1);
  assert.equal(v.aportes[0].periodo, '201501');
  assert.equal(v.completitud.length, 1);
  assert.equal(v.completitud[0].periodoMsg, '201004');
  assert.equal(v.consistencia.length, 1);
  assert.deepEqual([...(v.porDoc.get('3001')?.periodos ?? [])], ['201501']);
});

test('archivo sin Resumen queda incompleto; archivo ilegible queda con error', async () => {
  const { informe, v } = await procesar([{ cedula: '4001', sinResumen: true }], undefined, [archivoRoto]);
  const sinRes = informe.find((x) => x.archivo === '4001.xlsx');
  assert.equal(sinRes?.estado, 'incompleto');
  assert.match(sinRes?.nota ?? '', /Falta la hoja Resumen/);
  assert.equal(informe.find((x) => x.archivo === 'roto.xlsx')?.estado, 'error');
  assert.equal(v.noDet, 1);
});

test('el consolidado conserva las franjas y se puede releer', async () => {
  const { libro, hojas } = await procesar([{ cedula: '5001' }, { cedula: '5002' }]);
  const ws = libro.worksheets[0];
  assert.equal(ws.getCell(1, 1).value, 'ARCHIVO : 5001.xlsx');
  assert.equal((ws.getCell(1, 1).fill as { fgColor?: { argb?: string } }).fgColor?.argb, 'FFFFF200');
  // Releer el libro escrito da los mismos bloques (camino «cargar un consolidado existente»)
  const buf = await libro.xlsx.writeBuffer();
  const otra = new ExcelJS.Workbook();
  await otra.xlsx.load(buf);
  const filas: Fila[][] = otra.worksheets.map((w) => {
    const out: Fila[] = [];
    // Como SheetJS (el que usa la app para cargar un consolidado): las celdas
    // combinadas que no son la maestra quedan vacías.
    w.eachRow({ includeEmpty: true }, (row, r) => {
      const vals: Fila = [];
      row.eachCell((cell, c) => { if (!(cell.isMerged && cell.master !== cell)) vals[c - 1] = cell.value as Fila[number]; });
      out[r - 1] = vals;
    });
    return Array.from(out, (x) => x ?? []);
  });
  assert.deepEqual(parsear(filas).bloques.map((b) => b.archivo), parsear(hojas).bloques.map((b) => b.archivo));
});

/* ---------------- Entradas y Salidas ---------------- */

const SK = { nit: '800148514', nombre: 'SKANDIA' };
const SKALT = { nit: '800148515', nombre: 'SKANDIA ALTERNATIVO' };
const PROT = { nit: '800138188', nombre: 'PROTECCION' };
const msgES = (fecha: string): MsgDef => ({ afp: 'SKANDIA', periodo: '', codigo: 'ES1', mensaje: `Entradas y salidas: revisar traslado con fecha ${fecha}` });

test('Web Services AFP solo se incluye con mensajes de Entradas y Salidas de Skandia', async () => {
  const ws: MovDef[] = [{ tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2020-01-10', valor: 1000 }];
  const { informe } = await procesar([
    { cedula: '6001', consistencia: [msgES('2020/01/10')], ws },
    { cedula: '6002', consistencia: [{ afp: 'SKANDIA', periodo: '202001', codigo: 'K', mensaje: 'Otra cosa' }], ws },
    { cedula: '6003', consistencia: [msgES('2020/01/10')] },
  ]);
  const est = Object.fromEntries(informe.map((x) => [x.archivo, x.ws]));
  assert.deepEqual(est, { '6001.xlsx': 'incluida', '6002.xlsx': 'no_aplica', '6003.xlsx': 'falta' });
});

test('emparejamiento: correcto, tolerancia, días de más, sin pareja y mismo origen-destino', async () => {
  const { v } = await procesar([{
    cedula: '7001',
    consistencia: [msgES('2021/03/01')],
    ws: [
      // pareja correcta (no genera hallazgo)
      { tipo: 'Salida', nitO: SK.nit, origen: SK.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2019-01-01', valor: 500 },
      { tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2019-01-03', valor: 500 },
      // diferencia de $0,50: se informa, no es error
      { tipo: 'Salida', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2020-01-01', valor: 1000 },
      { tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2020-01-02', valor: 1000.5 },
      // mismo valor con 10 días: error de fechas
      { tipo: 'Salida', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2021-03-01', valor: 2000 },
      { tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2021-03-11', valor: 2000 },
      // entrada sola
      { tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2022-06-01', valor: 3000 },
    ],
  }]);
  const reglas = v.es.map((h) => h.reglas.join('; '));
  assert.ok(reglas.some((r) => r.includes('Diferencia de valor dentro de la tolerancia')));
  assert.ok(reglas.some((r) => r.includes('Más de 5 días entre fechas')));
  assert.ok(reglas.some((r) => r === 'Entrada sin salida'));
  // la pareja del 2019 tiene Salida SKANDIA→SKANDIA: es error de mismo nombre y mismo NIT
  assert.ok(reglas.some((r) => r.includes('Origen y destino con el mismo nombre (Salida)')));
  // el mensaje del 2021-03-01 queda enlazado al hallazgo de esa fecha
  const conMsg = v.es.find((h) => h.mensaje);
  assert.equal(conMsg?.salida?.fecha, '2021-03-01');
  // orden de la fecha más antigua a la más reciente
  const fechas = v.es.map((h) => h.fechaOrden);
  assert.deepEqual(fechas, [...fechas].sort());
});

test('Skandia y Skandia Alternativo no se emparejan entre sí; Horizonte = Porvenir', async () => {
  const { v } = await procesar([{
    cedula: '7002', consistencia: [msgES('2020/01/01')],
    ws: [
      { tipo: 'Salida', nitO: PROT.nit, origen: PROT.nombre, nitD: SK.nit, destino: SK.nombre, fecha: '2020-01-01', valor: 100 },
      { tipo: 'Entrada', nitO: PROT.nit, origen: PROT.nombre, nitD: SKALT.nit, destino: SKALT.nombre, fecha: '2020-01-02', valor: 100 },
      // Horizonte (NIT viejo) a Porvenir: mismo NIT canónico → error
      { tipo: 'Entrada', nitO: '800231967', origen: 'HORIZONTE', nitD: '800144331', destino: 'SKANDIA', fecha: '2023-01-01', valor: 7 },
    ],
  }], new Set(['skandia', 'alt']));
  const reglas = v.es.map((h) => h.reglas.join('; '));
  assert.ok(reglas.includes('Salida sin entrada'));
  assert.ok(reglas.includes('Entrada sin salida'));
  assert.equal(v.esMovs.length, 3);
});

test('aseguradoras se clasifican aparte y no son error', async () => {
  const { v } = await procesar([{
    cedula: '7003', consistencia: [msgES('2020/05/05')],
    ws: [{ tipo: 'Entrada', nitO: '860002503-2', origen: '', nitD: SK.nit, destino: SK.nombre, fecha: '2020-05-05', valor: 900 }],
  }]);
  const h = v.es.find((x) => x.aseg);
  assert.ok(h);
  assert.equal(h.error, false);
  assert.match(h.reglas.join(), /Entrada de aseguradora: Seguros Bolívar/);
});

/* ---------------- Aportes ---------------- */

test('cruce con Aportes: línea de cliente, periodos encontrados y faltantes', async () => {
  const { v } = await procesar([
    { cedula: '8001', aportes: [
      { afp: 'SKANDIA', periodo: '201501', codigo: 'A', mensaje: 'x' },
      { afp: 'SKANDIA', periodo: '201502', codigo: 'A', mensaje: 'x' },
    ] },
    { cedula: '8002', aportes: [{ afp: 'SKANDIA', periodo: '201601', codigo: 'A', mensaje: 'x' }] },
  ]);
  const txt = [
    '000123CC0000008001JUAN PEREZ',        // cliente 8001
    '0000000000000000201501AB resto',      // periodo 201501 (6 dígitos antes de las letras)
    '0000000000000000201999AB resto',      // periodo que no interesa
    '000124CC0000009999PEDRO OTRO',        // cliente que no está en la validación
    '0000000000000000201601AB resto',
  ].join('\r\n') + '\r\n';
  const bytes = new TextEncoder().encode(txt);
  const a = await analizarAportes(bytes, v.porDoc);
  assert.equal(a.lineasCliente, 2);
  assert.equal(a.crlf, true);
  const c1 = a.clientes.find((k) => k.clave === '8001');
  assert.equal(c1?.estado, 'parcial');
  assert.deepEqual(c1?.noEncontrados, ['201502']);
  assert.equal(c1?.lineas, 2); // línea del cliente + 201501
  assert.equal(a.clientes.find((k) => k.clave === '8002')?.estado, 'ausente');
  assert.deepEqual(a.faltantes.map((f) => [f.clave, f.periodo, f.motivo]), [
    ['8001', '201502', 'Periodo no encontrado para el cliente'],
    ['8002', '201601', 'Cliente no encontrado en Aportes'],
  ]);
  const salida = new TextDecoder().decode(Buffer.concat(partesTxt(bytes, a.salida, a.crlf)));
  assert.equal(salida, '000123CC0000008001JUAN PEREZ\r\n0000000000000000201501AB resto\r\n');
});

test('cruce con Aportes: documento con dígito de verificación al final', async () => {
  const { v } = await procesar([{ cedula: '8003', aportes: [{ afp: 'SKANDIA', periodo: '201801', codigo: 'A', mensaje: 'x' }] }]);
  const bytes = new TextEncoder().encode('000125CC00000080037ANA\n0000000000000000201801AB\n');
  const a = await analizarAportes(bytes, v.porDoc);
  assert.equal(a.clientes[0].estado, 'completo');
  assert.equal(a.crlf, false);
});
