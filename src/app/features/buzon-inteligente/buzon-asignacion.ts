// Funciones puras de la asignación del Buzón Inteligente 2.0, portadas de
// alma-backend app/services/buzon_asignacion.py. El backend es la fuente de
// verdad; aquí se usan para (1) marcar en la vista previa de una base los
// responsables que no se reconocen en el equipo («Vincular a…») y (2) simular
// la cadena en el modo demostración. Mantener alineado con el backend.

import type { Base, Comparacion, Cruce, Grupo, GrupoIn, PasoTraza, Persona, PersonaIn, ResultadoAsignacion } from './buzon.api';

/** Cuerpo del PUT de un grupo (reemplaza también sus búsquedas en bases). */
/** 067: «Reenviar a a@x, b@y» / «Responder al remitente». */
export function destinoEnvioTxt(g: Pick<Grupo, 'destino' | 'destinatarios'>): string {
  return g.destino === 'reenviar'
    ? `Destino: reenviar a ${(g.destinatarios ?? []).join(', ') || '—'}`
    : 'Destino: responder al remitente';
}

export function aGrupoIn(g: Grupo, cambios: Partial<GrupoIn> = {}): GrupoIn {
  return {
    nombre: g.nombre,
    etiquetas: [...g.etiquetas],
    destino: g.destino,
    carpeta: g.carpeta,
    destinatarios: [...(g.destinatarios ?? [])],
    mensaje: g.mensaje ?? null,
    sin_activos_modo: g.sin_activos_modo,
    sin_activos_carpeta: g.sin_activos_carpeta,
    sin_activos_persona_id: g.sin_activos_persona_id,
    sin_coincidencia: g.sin_coincidencia ?? 'roundrobin',
    orden: g.orden,
    activo: g.activo,
    reglas: g.reglas.map((r) => ({
      base_id: r.base_id,
      cruces: r.cruces.map((c) => ({ ...c })),
      col_responsable: r.col_responsable,
      col_respaldo: r.col_respaldo || null,
      activa: r.activa,
    })),
    ...cambios,
  };
}

/** Persona → cuerpo del PUT del equipo (el respaldo viaja como correo). */
export function aPersonaIn(p: Persona, equipo: Persona[]): PersonaIn {
  return {
    nombre: p.nombre,
    correo: p.correo,
    carpeta: p.carpeta || null,
    disponible: p.disponible,
    grupos: Object.fromEntries(
      Object.entries(p.grupos).map(([gid, m]) => [
        gid,
        { activa: m.activa, respaldo: equipo.find((x) => x.id === m.respaldo_id)?.correo ?? null },
      ]),
    ),
  };
}

/** Comparación sugerida según el nombre del dato (igual que el prototipo validado). */
export function comparacionPara(campo: string): Comparacion {
  if (/nit/.test(campo)) return 'doc';
  if (/codigo_pac|_pc$/.test(campo)) return 'pc';
  if (/cedula|identificacion|contrato|encargo|planilla/.test(campo)) return 'digitos';
  if (/razon|nombre|empresa|proveedor/.test(campo)) return 'aprox';
  return 'exacta';
}

const sinTildes = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '');

function normPc(v: unknown): string {
  const m = /^PC(\d+)$/.exec(String(v ?? '').replace(/[\s.-]/g, '').toUpperCase());
  if (!m) return '';
  const n = m[1].replace(/^0+/, '');
  return n ? `PC${n.padStart(4, '0')}` : '';
}

function normNit(v: unknown): string {
  return String(v ?? '').split('-')[0].replace(/\D/g, '').replace(/^0+/, '');
}

function normTxt(v: unknown): string {
  let t = sinTildes(String(v ?? '').toUpperCase());
  t = t.replace(/\b(S\.?A\.?S\.?|S\.?A\.?|LTDA\.?)(?=\W|$)/g, '');
  return t.replace(/[^A-Z0-9]/g, '');
}

export function normaliza(v: unknown, comparacion: Comparacion): string {
  if (comparacion === 'digitos') return String(v ?? '').replace(/\D/g, '');
  if (comparacion === 'doc') return normNit(v);
  if (comparacion === 'pc') return normPc(v);
  if (comparacion === 'aprox') return normTxt(v);
  return String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

/** Similitud aproximada (Dice sobre bigramas): basta para la demo. */
function similitud(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bi = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const x = bi(a);
  const y = bi(b);
  let inter = 0;
  x.forEach((n, k) => (inter += Math.min(n, y.get(k) ?? 0)));
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

export function coincide(valorCorreo: string, valorBase: unknown, comparacion: Comparacion): boolean {
  const b = normaliza(valorBase, comparacion);
  if (!valorCorreo || !b) return false;
  if (valorCorreo === b) return true;
  return comparacion === 'aprox' && similitud(valorCorreo, b) >= 0.9;
}

/** Clave con la que el backend guarda los vínculos de una base. */
export function nrm(v: unknown): string {
  return sinTildes(String(v ?? '').toUpperCase()).replace(/[^A-Z0-9@.]/g, '');
}

/** Persona del equipo a la que se refiere un valor de la base: correo, nombre
 *  completo, primer nombre o usuario del correo; o el vínculo guardado. Si nada de
 *  eso coincide, su carpeta («Analista 5» → quien tiene la carpeta «Analista 5»,
 *  también la última parte de una ruta). Igual que `reconocer` del backend. */
export function reconocer<T extends Pick<Persona, 'nombre' | 'correo'> & { carpeta?: string | null }>(
  valor: unknown,
  equipo: T[],
  vinculos?: Record<string, string> | null,
): T | null {
  const n = nrm(valor);
  if (!n) return null;
  const vinculado = vinculos?.[n];
  const directa = equipo.find((p) => {
    const correo = (p.correo ?? '').toLowerCase();
    const nombre = p.nombre ?? '';
    return (
      (vinculado && correo === vinculado.toLowerCase()) ||
      nrm(correo) === n ||
      nrm(nombre) === n ||
      (nombre && nrm(nombre.split(/\s+/)[0]) === n) ||
      nrm(correo.split('@')[0]) === n
    );
  });
  if (directa) return directa;
  // Vinculado a alguien que ya no está en el equipo: no se adivina por carpeta.
  if (vinculado) return null;
  // Si dos personas comparten la carpeta no se sabe cuál es: no se reconoce.
  const porCarpeta = equipo.filter((p) => {
    const c = (p.carpeta ?? '').trim();
    return !!c && (nrm(c) === n || nrm(c.replace(/\\/g, '/').split('/').pop()) === n);
  });
  return porCarpeta.length === 1 ? porCarpeta[0] : null;
}

export function activo(p: Persona | null | undefined, grupoId: string): boolean {
  if (!p || !p.disponible) return false;
  return !!p.grupos?.[grupoId]?.activa;
}

const carpetaTxt = (p: Persona) =>
  p.carpeta ? `carpeta «${p.carpeta}»` : 'sin carpeta: queda en la carpeta vigilada';

const primerValor = (v: unknown): unknown => (Array.isArray(v) ? v.find((x) => x !== null && x !== '') : v);

/** Simulación de la cadena (solo demo). Misma lógica que `asignar` del backend. */
export function simularAsignacion(
  grupo: Grupo,
  equipo: Persona[],
  bases: Record<string, Base & { filas: Record<string, string>[] }>,
  datos: Record<string, unknown>,
  alDesactivar: 'respaldo' | 'roundrobin',
  cargaHoy: Record<string, number> = {},
): Omit<ResultadoAsignacion, 'grupo' | 'persona'> & { persona: Persona | null } {
  const traza: PasoTraza[] = [];
  const porId = new Map(equipo.map((p) => [p.id, p]));
  const paso = (estado: PasoTraza['estado'], titulo: string, detalle = '') => traza.push({ estado, titulo, detalle });
  const fin = (estado: ResultadoAsignacion['estado'], persona: Persona | null = null, carpeta: string | null = null, via = '') => ({
    estado,
    persona,
    carpeta: carpeta ?? persona?.carpeta ?? null,
    via,
    traza,
  });
  const gid = grupo.id;

  if (grupo.destino === 'carpeta') {
    paso('ok', `Destino: carpeta «${grupo.carpeta ?? '—'}»`, 'Se etiqueta y se mueve, sin asignar a personas');
    return fin('carpeta', null, grupo.carpeta, `Grupo ${grupo.nombre} → carpeta`);
  }
  if (grupo.destino === 'categorizar') {
    paso('ok', 'Destino: solo categorizar', 'Se etiqueta y se queda en la carpeta vigilada');
    return fin('categorizar', null, null, `Grupo ${grupo.nombre} → solo categorizar`);
  }
  if (grupo.destino === 'reenviar' || grupo.destino === 'responder') {
    paso('ok', destinoEnvioTxt(grupo), 'Se envía al ejecutarse (o al aprobarlo en Validar) y se queda en la carpeta vigilada');
    return fin('categorizar', null, null, `Grupo ${grupo.nombre} → ${grupo.destino === 'reenviar' ? 'reenviar' : 'responder al remitente'}`);
  }
  paso('skip', 'Continuidad del hilo', 'Correo inicial o sin responsable previo: no aplica');

  const responsable = (valor: unknown, respaldoBase: unknown, fuente: string, base: Base): Persona | null => {
    if (valor === null || valor === undefined || valor === '') {
      paso('skip', `${fuente}: responsable vacío`, 'Sigue con la siguiente búsqueda');
      return null;
    }
    const r0 = reconocer(valor, equipo, base.vinculos);
    const p = r0 ? (equipo.find((x) => x.correo === r0.correo) ?? null) : null;
    if (!p) {
      paso('warn', `${fuente}: «${valor}» no se reconoce en el equipo`, 'Vincúlalo en la base; mientras tanto sigue con la siguiente búsqueda');
      return null;
    }
    const quien = String(valor) + (nrm(valor) !== nrm(p.nombre) ? ` = ${p.nombre}` : '');
    if (activo(p, gid)) {
      paso('ok', `Asignado a ${p.nombre}`, `${fuente} → ${quien} · ${carpetaTxt(p)}`);
      return p;
    }
    const motivo = !p.disponible ? 'ausente' : !p.grupos[gid] ? 'no pertenece al grupo' : 'inactiva en el grupo';
    paso('warn', `${quien} · ${motivo}`, 'Al desactivar: ' + (alDesactivar === 'respaldo' ? 'respaldo fijo' : 'round-robin'));
    if (alDesactivar === 'respaldo') {
      let r = porId.get(p.grupos[gid]?.respaldo_id ?? '') ?? null;
      if (!r && respaldoBase) {
        const rb = reconocer(respaldoBase, equipo, base.vinculos);
        r = rb ? (equipo.find((x) => x.correo === rb.correo) ?? null) : null;
      }
      if (r && activo(r, gid)) {
        paso('ok', `Respaldo → ${r.nombre}`, carpetaTxt(r));
        return r;
      }
      paso('warn', 'Respaldo no disponible', 'Pasa a la siguiente búsqueda');
    }
    return null;
  };

  for (const regla of grupo.reglas) {
    const base = bases[regla.base_id];
    const nombreB = base?.nombre ?? regla.base_nombre ?? 'base';
    if (!regla.activa) {
      paso('skip', `Búsqueda en ${nombreB}`, 'Regla desactivada');
      continue;
    }
    if (!base || base.estado !== 'ok') {
      paso('warn', `${nombreB} no disponible`, 'Sigue con la siguiente búsqueda');
      continue;
    }
    for (const gcz of gruposDeCruces(regla.cruces)) {
      // Cruces unidos con «Y»: todos deben coincidir en la misma fila. Entre grupos («O»), en orden.
      const titulo = `${nombreB} · ${gcz.map((c) => `${c.campo} ↔ ${c.columna}`).join(' y ')}`;
      let filas = base.filas;
      const vals: string[] = [];
      let falta: [PasoTraza['estado'], string, string] | null = null;
      for (const cz of gcz) {
        const valor = primerValor(datos[cz.campo]);
        if (valor === null || valor === undefined || valor === '') {
          falta = ['skip', titulo, `El correo no trae ${cz.campo}`];
          break;
        }
        if (!base.columnas.includes(cz.columna)) {
          falta = ['warn', `${nombreB} · la columna ${cz.columna} no existe`, 'Revisa el cruce'];
          break;
        }
        const v = normaliza(valor, cz.comparacion);
        vals.push(v || String(valor));
        filas = filas.filter((f) => coincide(v, f[cz.columna], cz.comparacion));
      }
      if (falta) {
        paso(...falta);
        continue;
      }
      const nv = vals.join(' + ');
      if (!filas.length) {
        paso('skip', titulo, gcz.length === 1 ? `${nv} no está en la base` : `Ninguna fila cumple todos los datos (${nv})`);
        continue;
      }
      const distintos = [...new Set(filas.map((f) => f[regla.col_responsable]).filter((x) => x))];
      if (distintos.length > 1) {
        paso('warn', titulo, `${filas.length} filas con responsables distintos: conflicto, prueba el siguiente cruce`);
        continue;
      }
      paso('ok', titulo, `${nv} → fila encontrada`);
      const fila = filas[0];
      const p = responsable(
        fila[regla.col_responsable],
        regla.col_respaldo ? fila[regla.col_respaldo] : null,
        `${nombreB} · ${regla.col_responsable}`,
        base,
      );
      if (p) return fin('asignado', p, null, `${nombreB} · ${gcz.map((c) => c.campo).join(' + ')}`);
      break;
    }
  }

  const activos = equipo.filter((p) => activo(p, gid));
  if (activos.length) {
    const elegido = [...activos].sort((a, b) => (cargaHoy[a.id] ?? 0) - (cargaHoy[b.id] ?? 0) || a.orden - b.orden)[0];
    paso(
      'ok',
      `Round-robin ${grupo.nombre} → ${elegido.nombre}`,
      `${carpetaTxt(elegido)} · carga hoy: ` + activos.map((p) => `${p.nombre.split(' ')[0]} ${cargaHoy[p.id] ?? 0}`).join(' · '),
    );
    return fin('asignado', elegido, null, `Round-robin ${grupo.nombre}`);
  }
  if (grupo.sin_activos_modo === 'carpeta' && grupo.sin_activos_carpeta) {
    paso('warn', `Round-robin ${grupo.nombre}: nadie activo`, `Se envía a la carpeta «${grupo.sin_activos_carpeta}» sin asignar`);
    return fin('carpeta', null, grupo.sin_activos_carpeta, `${grupo.nombre}: nadie activo`);
  }
  const persona = grupo.sin_activos_modo === 'persona' ? porId.get(grupo.sin_activos_persona_id ?? '') : undefined;
  if (persona?.disponible) {
    paso('ok', `Round-robin ${grupo.nombre}: nadie activo → ${persona.nombre}`, 'Persona de respaldo del grupo · ' + carpetaTxt(persona));
    return fin('asignado', persona, null, `${grupo.nombre}: respaldo del grupo`);
  }
  paso('bad', `Round-robin ${grupo.nombre}`, 'Nadie activo en el grupo → cola «Sin asignar» y alerta al líder');
  return fin('sin_asignar', null, null, `${grupo.nombre}: nadie activo`);
}

/** Cruces unidos con «Y» forman un grupo (todos deben coincidir); cada «O» abre uno nuevo. */
export function gruposDeCruces<T extends { union?: 'y' | 'o' }>(cruces: T[]): T[][] {
  const out: T[][] = [];
  cruces.forEach((c, i) => {
    if (i && c.union === 'y' && out.length) out[out.length - 1].push(c);
    else out.push([c]);
  });
  return out;
}

/** «(nit_empresa y codigo_pac) o razon_social»: la regla de los cruces en una línea. */
export function resumenCruces(cruces: { campo: string; columna: string; union?: 'y' | 'o' }[]): string {
  return gruposDeCruces(cruces)
    .map((g) => {
      const t = g.map((c) => `${c.campo} ↔ ${c.columna}`).join(' y ');
      return g.length > 1 ? `(${t})` : t;
    })
    .join(' o ');
}

/** Un cruce probado con correos reales. */
export interface PruebaCruce {
  campo: string;
  columna: string;
  /** Correos que traen el dato. */
  viene: number;
  /** De esos, cuántos encuentran fila en la base. */
  encuentra: number;
  /** Veces que se repite el valor más frecuente (un mismo valor en casi todos = sospechoso). */
  repetido: number;
}

export interface PruebaCruces {
  total: number;
  cruces: PruebaCruce[];
  /** A quién iría cada correo (nombre de la persona o el valor sin reconocer). */
  destinos: { quien: string; n: number; reconocido: boolean }[];
  sinCoincidencia: number;
  /** La fila encontrada tiene responsables distintos. */
  conflicto: number;
  avisos: string[];
}

/** «Probar con correos reales»: aplica los cruces de la regla a los datos de correos
 *  recientes contra TODAS las filas de la base y avisa lo que se ve raro. Misma lógica
 *  de comparación que la asignación (Y dentro de un grupo, O entre grupos). */
export function probarCruces(
  cruces: Cruce[],
  resp: string,
  filas: Record<string, string>[],
  datos: Record<string, unknown>[],
  equipo: (Pick<Persona, 'nombre' | 'correo'> & { carpeta?: string | null })[],
  vinculos?: Record<string, string> | null,
): PruebaCruces {
  // Índice por cruce: valor normalizado → filas. «aprox» además compara por similitud.
  const indices = cruces.map((c) => {
    const m = new Map<string, number[]>();
    filas.forEach((f, i) => {
      const k = normaliza(f[c.columna], c.comparacion);
      if (!k) return;
      const ids = m.get(k);
      if (ids) ids.push(i);
      else m.set(k, [i]);
    });
    return m;
  });
  const filasDe = (ci: number, valor: unknown): number[] => {
    const c = cruces[ci];
    const v = normaliza(primerValor(valor), c.comparacion);
    if (!v) return [];
    const exactas = indices[ci].get(v);
    if (exactas || c.comparacion !== 'aprox') return exactas ?? [];
    const out: number[] = [];
    indices[ci].forEach((ids, k) => {
      if (Math.abs(k.length - v.length) <= 4 && coincide(v, k, 'aprox')) out.push(...ids);
    });
    return out;
  };

  const porCruce: PruebaCruce[] = cruces.map((c) => ({ campo: c.campo, columna: c.columna, viene: 0, encuentra: 0, repetido: 0 }));
  const frecuencias = cruces.map(() => new Map<string, number>());
  const destinos = new Map<string, { quien: string; n: number; reconocido: boolean }>();
  let sin = 0;
  let conflicto = 0;
  const grupos = gruposDeCruces(cruces.map((c, i) => ({ ...c, i })));

  for (const d of datos) {
    cruces.forEach((c, ci) => {
      const v = normaliza(primerValor(d[c.campo]), c.comparacion);
      if (!v) return;
      porCruce[ci].viene++;
      frecuencias[ci].set(v, (frecuencias[ci].get(v) ?? 0) + 1);
      if (filasDe(ci, d[c.campo]).length) porCruce[ci].encuentra++;
    });
    let encontradas: number[] | null = null;
    for (const g of grupos) {
      let comunes: number[] | null = null;
      for (const c of g) {
        const ids = filasDe(c.i, d[c.campo]);
        comunes = comunes === null ? ids : comunes.filter((x) => ids.includes(x));
        if (!comunes.length) break;
      }
      if (comunes && comunes.length) {
        encontradas = comunes;
        break;
      }
    }
    if (!encontradas) {
      sin++;
      continue;
    }
    const responsables = [...new Set(encontradas.map((i) => (filas[i][resp] ?? '').trim()).filter(Boolean))];
    if (responsables.length !== 1) {
      conflicto++;
      continue;
    }
    const p = reconocer(responsables[0], equipo, vinculos);
    const clave = p ? p.correo : `?${responsables[0]}`;
    const actual = destinos.get(clave) ?? { quien: p ? p.nombre : responsables[0], n: 0, reconocido: !!p };
    actual.n++;
    destinos.set(clave, actual);
  }
  porCruce.forEach((pc, ci) => (pc.repetido = Math.max(0, ...frecuencias[ci].values())));

  const avisos: string[] = [];
  const total = datos.length;
  porCruce.forEach((pc) => {
    if (total >= 10 && pc.viene < total * 0.2)
      avisos.push(`«${pc.campo}» casi nunca viene en los correos (${pc.viene} de ${total}): revisa que el proceso lo extraiga.`);
    else if (pc.viene >= 10 && pc.encuentra < pc.viene * 0.2)
      avisos.push(`«${pc.campo}» casi nunca está en la columna ${pc.columna} (${pc.encuentra} de ${pc.viene}): puede que no sea el dato que trae esa columna.`);
    if (pc.viene >= 10 && pc.repetido >= pc.viene * 0.5)
      avisos.push(`El mismo valor de «${pc.campo}» viene en ${pc.repetido} de ${pc.viene} correos: todos irían a la misma persona. ¿Es un dato fijo, como el NIT de Skandia?`);
  });
  const lista = [...destinos.values()].sort((a, b) => b.n - a.n);
  const top = lista[0];
  if (top && total >= 10 && top.n >= total * 0.6)
    avisos.push(`${top.n} de ${total} correos irían a ${top.quien}: revisa que el cruce no esté encontrando siempre la misma fila.`);
  return { total, cruces: porCruce, destinos: lista, sinCoincidencia: sin, conflicto, avisos };
}
