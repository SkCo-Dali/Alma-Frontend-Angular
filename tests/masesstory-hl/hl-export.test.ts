// Pruebas de las descargas de Masesstory_HL v2 (core/hl-export.ts): cada archivo se
// genera, se vuelve a abrir con ExcelJS y se revisan hojas, encabezados y filas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { aplicar, analizarAportes, consolidar, parsear } from '../../src/app/features/masesstory-hl/core/hl-core.ts';
import * as X from '../../src/app/features/masesstory-hl/core/hl-export.ts';

async function hl(cedula: string, opts: { calif: number[]; mensaje?: string; ws?: boolean }) {
  const wb = new ExcelJS.Workbook();
  const r = wb.addWorksheet('Resumen');
  r.addRow(['Cédula', `${cedula} NOMBRE PRUEBA`]);
  r.addRow(['AFP', 'Estado', 'Fecha', 'Calificación datos básicos', 'Aportes', 'Completitud', 'Consistencia total', 'Saldos', 'Movimientos', 'Valorización']);
  r.addRow(['SKANDIA', 'Calificada', '2026-11-20', ...opts.calif.map((v) => v / 100)]);
  const m = wb.addWorksheet('Detalle mensajes');
  m.addRow(['Detalle de mensajes enriquecidos generados en la calificación de Calidad de Aportes']);
  m.addRow(['AFP', 'Periodo', 'Tipo', 'Código', 'Mensaje']);
  m.addRow(['SKANDIA', '201501', 'Error', 'A1', opts.mensaje ?? 'Aporte sin pago']);
  m.addRow([]);
  m.addRow(['Detalle de mensajes enriquecidos generados en la calificación de Consistencia de la Historia Laboral']);
  m.addRow(['AFP', 'Periodo', 'Código', 'Mensaje']);
  m.addRow(['SKANDIA', '', 'ES', 'Entradas y salidas con fecha 2020/01/01']);
  if (opts.ws) {
    const w = wb.addWorksheet('Web Services AFP');
    w.addRow(['Web Service de Movimientos de Entradas y Salidas']);
    w.addRow(['AFP Reporta WS', 'Tipo de Movimiento', 'Nit Entidad Origen', 'Entidad origen del pago', 'Nit Entidad Destino', 'Entidad destino del pago', 'Fecha del pago', 'Valor del pago afiliado']);
    w.addRow(['SKANDIA', 'Entrada', '800138188', 'PROTECCION', '800148514', 'SKANDIA', '2020-01-01', 100]);
  }
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return { name: `${cedula}.xlsx`, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer };
}

async function abrir(a: X.Archivo) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(a.datos as Uint8Array);
  return wb;
}

const ctx: X.Contexto = { fuente: 'Consolidado de 2 archivos', sel: new Set(['skandia']), ahora: new Date('2026-12-01T15:00:00Z') };

async function datos() {
  const c = await consolidar(ExcelJS, [
    await hl('1001', { calif: [95, 100, 92, 90, 50, 50, 50] }),
    await hl('1002', { calif: [95, 99, 92, 80, 20, 50, 50], mensaje: '=HYPERLINK("http://x")', ws: true }),
  ]);
  return { c, v: aplicar(parsear(c.hojas), ctx.sel) };
}

test('umbrales: hojas OK, NO CUMPLE, MENSAJES y VALIDACION', async () => {
  const { v } = await datos();
  const a = await X.umbrales(ExcelJS, v, ctx);
  assert.equal(a.nombre, 'HL_CALIFICADA_EVALUADA.xlsx');
  const wb = await abrir(a);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['OK', 'NO CUMPLE', 'MENSAJES', 'VALIDACION']);
  const nc = wb.getWorksheet('NO CUMPLE');
  assert.ok(nc);
  assert.equal(nc.getCell('A5').value, '1002');
  assert.equal(nc.getCell('K5').value, 'NO CUMPLE');
  assert.equal(nc.getCell('L5').numFmt, '0.00%');
  assert.match(String(nc.getCell('S5').value), /subcomponentes por debajo de 30%: Saldos/);
});

test('un mensaje que empieza por «=» queda como texto, no como fórmula', async () => {
  const { v } = await datos();
  const wb = await abrir(await X.seccion(ExcelJS, v, 'aportes', ctx));
  const ws = wb.getWorksheet('Mensajes');
  assert.ok(ws);
  const celdas: unknown[] = [];
  ws.eachRow((row) => row.eachCell((c) => celdas.push(c.value)));
  assert.ok(celdas.includes('=HYPERLINK("http://x")'));
  assert.ok(celdas.every((x) => !(x && typeof x === 'object' && 'formula' in (x as object))));
});

test('secciones, Entradas y Salidas y consolidado', async () => {
  const { c, v } = await datos();
  for (const k of ['aportes', 'completitud', 'consistencia'] as const) {
    const wb = await abrir(await X.seccion(ExcelJS, v, k, ctx));
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Mensajes', 'Resumen por cliente']);
  }
  const es = await abrir(await X.entradasSalidas(ExcelJS, v, ctx));
  assert.deepEqual(es.worksheets.map((w) => w.name), ['Hallazgos', 'Movimientos', 'Criterios']);
  const cons = await abrir(await X.consolidado(c.libro));
  assert.equal(cons.worksheets[0].getCell(1, 1).value, 'ARCHIVO : 1001.xlsx');
});

test('Aportes: Excel de faltantes y TXT con las líneas originales', async () => {
  const { v } = await datos();
  const bytes = new TextEncoder().encode('000123CC0000001001ANA\n0000000000000000201501AB x\n');
  const a = await analizarAportes(bytes, v.porDoc);
  const wb = await abrir(await X.faltantes(ExcelJS, a, 'Aportes.txt', ctx));
  assert.equal(wb.getWorksheet('Resumen por cliente')?.getCell('B5').value, 'Completo');
  assert.equal(wb.getWorksheet('Resumen por cliente')?.getCell('B6').value, 'No está en Aportes');
  const txt = X.lineasTxt(bytes, a, 'Aportes.txt');
  assert.equal(txt.nombre, 'Aportes (periodos identificados).txt');
  assert.equal(Buffer.concat(txt.datos as Uint8Array[]).toString(), '000123CC0000001001ANA\n0000000000000000201501AB x\n');
});
