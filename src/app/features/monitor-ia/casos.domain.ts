// Etiquetas y colores de los casos de Salesforce en Monitor-IA.

import {
  Caso,
  CondicionFiltro,
  Cobertura,
  EstadoCampanaCasos,
  EstadoCaso,
  EstadoQualtrics,
  Flujo,
  Operador,
  Segmento,
  TipoMatriz,
} from './casos.api';
import { EtiquetaEstado } from './monitor-ia.domain';

const MUTED = 'bg-muted text-muted-foreground';
const SKY = 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300';
const AMBER = 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300';
const GREEN = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
const RED = 'bg-destructive/10 text-destructive';

export const ETIQUETA_FLUJO: Record<Flujo, string> = {
  CORREO: 'Correo',
  CHAT: 'Chat',
};

export const AYUDA_FLUJO: Record<Flujo, string> = {
  CORREO: 'Casos cerrados de correo electrónico; no entran los de «Responder a: Proceso interno».',
  CHAT: 'Casos cerrados de Chat y WhatsApp.',
};

const ESTADO_CAMPANA: Record<EstadoCampanaCasos, EtiquetaEstado> = {
  PREVISUALIZANDO: { texto: 'Sorteando la muestra', clase: AMBER, enCurso: true },
  PREVISUALIZADO: { texto: 'Lista para revisar', clase: SKY, enCurso: false },
  EJECUTANDO: { texto: 'Calificando con IA', clase: AMBER, enCurso: true },
  TERMINADA: { texto: 'Calificada', clase: GREEN, enCurso: false },
  CANCELADA: { texto: 'Cancelada', clase: MUTED, enCurso: false },
  ERROR: { texto: 'Con error', clase: RED, enCurso: false },
};

export function estadoCampanaCasos(estado: string): EtiquetaEstado {
  return ESTADO_CAMPANA[estado as EstadoCampanaCasos] ?? { texto: estado, clase: MUTED, enCurso: false };
}

const ESTADO_CASO: Record<EstadoCaso, { texto: string; clase: string }> = {
  PENDIENTE: { texto: 'Pendiente', clase: MUTED },
  CALIFICADO: { texto: 'Calificado', clase: GREEN },
  SIN_TEXTO: { texto: 'Sin texto', clase: AMBER },
  ERROR: { texto: 'Error', clase: RED },
};

export function estadoCaso(estado: string): { texto: string; clase: string } {
  return ESTADO_CASO[estado as EstadoCaso] ?? { texto: estado, clase: MUTED };
}

/** «Si» en verde, «No» en rojo. */
export function claseRespuesta(valor: string | undefined): string {
  return valor === 'Si' ? GREEN : valor === 'No' ? RED : MUTED;
}

/** Productos de un caso: Lista_Productos__c puede traer varios separados por «;» (igual que el backend). */
export function productosDe(valor: string | null): string[] {
  return [...new Set((valor ?? '').split(';').map((v) => v.trim()).filter(Boolean))];
}

/** La cobertura con los casos seleccionados de AHORA (el Coordinador descarta casos sin recargar). */
export function coberturaVigente(cobertura: Cobertura, casos: ReadonlyArray<Caso>): Cobertura {
  const meta = Math.max(cobertura.minimo, 1);
  const cuenta = new Map<string, number>();
  let sinProducto = 0;
  for (const x of casos) {
    if (!x.seleccionada) continue;
    const productos = productosDe(x.producto);
    if (!productos.length) sinProducto++;
    for (const p of productos) cuenta.set(p, (cuenta.get(p) ?? 0) + 1);
  }
  const productos = cobertura.productos.map((p) => {
    const seleccionados = cuenta.get(p.producto) ?? 0;
    return { ...p, seleccionados, cubierto: seleccionados >= meta };
  });
  return {
    ...cobertura,
    productos,
    cubiertos: productos.filter((p) => p.cubierto).length,
    sin_producto: { ...cobertura.sin_producto, seleccionados: sinProducto },
  };
}

export const OPERADORES: ReadonlyArray<{ valor: Operador; texto: string; negativo: boolean }> = [
  { valor: 'igual', texto: 'es igual a', negativo: false },
  { valor: 'contiene', texto: 'contiene', negativo: false },
  { valor: 'empieza_con', texto: 'empieza con', negativo: false },
  { valor: 'termina_con', texto: 'termina con', negativo: false },
  { valor: 'no_igual', texto: 'es distinto de', negativo: true },
  { valor: 'no_contiene', texto: 'no contiene', negativo: true },
];

const INFO_OPERADOR = new Map(OPERADORES.map((o) => [o.valor, o]));

/** Condiciones sin vacíos ni repetidas, con las claves en el orden en que las devuelve el backend. */
export function limpiarCondiciones(lista: ReadonlyArray<CondicionFiltro>): CondicionFiltro[] {
  const vistas = new Set<string>();
  const salida: CondicionFiltro[] = [];
  for (const c of lista) {
    const valor = c.valor.trim();
    const clave = `${c.operador}|${valor}`;
    if (!valor || vistas.has(clave)) continue;
    vistas.add(clave);
    salida.push({ operador: c.operador, valor });
  }
  return salida;
}

/** Frase que explica el filtro, p. ej. «Origen es igual a «Email» o contiene «Mail», y no contiene «Spam»». */
export function describirFiltro(campo: string, lista: ReadonlyArray<CondicionFiltro>): string {
  const frase = (c: CondicionFiltro) => `${INFO_OPERADOR.get(c.operador)?.texto ?? c.operador} «${c.valor}»`;
  const positivas = lista.filter((c) => !INFO_OPERADOR.get(c.operador)?.negativo).map(frase);
  const negativas = lista.filter((c) => INFO_OPERADOR.get(c.operador)?.negativo).map(frase);
  const partes: string[] = [];
  if (positivas.length) partes.push(`${campo} ${positivas.join(' o ')}`);
  if (negativas.length) partes.push(positivas.length ? negativas.join(' y ') : `${campo} ${negativas.join(' y ')}`);
  return partes.join(', y ');
}

export function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Ponderación de calidad ─────────────────────────────────────────────────

export const TIPOS_MATRIZ: ReadonlyArray<{ tipo: TipoMatriz; nombre: string; corto: string; flujo: Flujo; segmento: Segmento }> = [
  { tipo: 'correo_clientes', nombre: 'Correo electrónico clientes', corto: 'Clientes', flujo: 'CORREO', segmento: 'CLIENTES' },
  { tipo: 'correo_comerciales', nombre: 'Correo electrónico comerciales', corto: 'Comerciales', flujo: 'CORREO', segmento: 'COMERCIALES' },
  { tipo: 'chat_clientes', nombre: 'Chat clientes', corto: 'Clientes', flujo: 'CHAT', segmento: 'CLIENTES' },
  { tipo: 'chat_comerciales', nombre: 'Chat comerciales', corto: 'Comerciales', flujo: 'CHAT', segmento: 'COMERCIALES' },
];

export function infoMatriz(tipo: string): { nombre: string; flujo: Flujo } {
  const t = TIPOS_MATRIZ.find((x) => x.tipo === tipo);
  return t ?? { nombre: tipo, flujo: tipo.startsWith('chat') ? 'CHAT' : 'CORREO' };
}

export const ETIQUETA_SEGMENTO: Record<Segmento, string> = {
  CLIENTES: 'Clientes',
  COMERCIALES: 'Comerciales',
};

/** Escenario de la nota; acepta el código (SIN/CON) o el texto que ya venga armado. */
export function textoEscenario(valor: string | null | undefined): string {
  if (!valor) return '—';
  const v = valor.toUpperCase();
  if (v === 'SIN') return 'Sin acompañamiento';
  if (v === 'CON') return 'Con acompañamiento';
  return valor;
}

/** Suma redondeada a 2 decimales (evita 4.999999 en los totales). */
export function sumar(valores: ReadonlyArray<number>): number {
  return Math.round(valores.reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
}

const NUM = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

export function numero(valor: number | null | undefined, sufijo = ''): string {
  return valor === null || valor === undefined || isNaN(Number(valor)) ? '—' : `${NUM.format(Number(valor))}${sufijo}`;
}

const ESTADO_QUALTRICS: Record<EstadoQualtrics, EtiquetaEstado> = {
  ENVIANDO: { texto: 'Enviando', clase: AMBER, enCurso: true },
  ENVIADO: { texto: 'Enviado', clase: SKY, enCurso: false },
  VERIFICADO: { texto: 'Verificado', clase: GREEN, enCurso: false },
  ERROR: { texto: 'Error', clase: RED, enCurso: false },
  DESACTUALIZADO: { texto: 'Desactualizado', clase: AMBER, enCurso: false },
};

export function estadoQualtrics(estado: string | null | undefined): EtiquetaEstado {
  if (!estado) return { texto: 'Sin enviar', clase: MUTED, enCurso: false };
  return ESTADO_QUALTRICS[estado as EstadoQualtrics] ?? { texto: estado, clase: MUTED, enCurso: false };
}

export const CLASE_GRAVE = RED;
export const CLASE_AVISO = AMBER;
export const CLASE_OK = GREEN;

/** Cambios del historial de un caso en una línea, sea cual sea la forma en que lleguen. */
export function describirCambios(cambios: unknown): string {
  if (cambios === null || cambios === undefined) return '';
  if (typeof cambios === 'string') return cambios;
  if (Array.isArray(cambios)) return cambios.map(describirCambios).filter(Boolean).join(' · ');
  if (typeof cambios === 'object') {
    const o = cambios as Record<string, unknown>;
    if ('campo' in o || 'antes' in o || 'despues' in o) {
      const valor = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
      return `${o['campo'] ?? o['clave'] ?? ''}: ${valor(o['antes'])} → ${valor(o['despues'])}`.trim();
    }
    return Object.entries(o)
      .map(([k, v]) => {
        if (Array.isArray(v) && v.length === 2) return `${k}: ${v[0] ?? '—'} → ${v[1] ?? '—'}`;
        if (v && typeof v === 'object') {
          const x = v as Record<string, unknown>;
          return `${k}: ${x['antes'] ?? '—'} → ${x['despues'] ?? '—'}`;
        }
        return `${k}: ${v ?? '—'}`;
      })
      .join(' · ');
  }
  return String(cambios);
}

export function textoSegmento(segmento: string): string {
  return ETIQUETA_SEGMENTO[segmento as Segmento] ?? segmento;
}
