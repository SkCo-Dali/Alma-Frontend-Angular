// Cliente de Monitor-IA para casos de Salesforce — alma-backend /api/monitor-ia/casos/*.
// Calificación con IA de casos cerrados (flujos CORREO y CHAT): reemplaza a las Logic
// Apps de SAC que escribían en Calibracion_CasosEscritos.xlsx. Mismos permisos que las
// campañas de llamadas (PERM_VIEW / PERM_CAMPANAS / PERM_CONFIG de monitor-ia.api).

import { Injectable, inject } from '@angular/core';
import { ApiService, mensajeDeError } from '../../core/services/api.service';
import { ItemCatalogo } from './monitor-ia.api';

export type Flujo = 'CORREO' | 'CHAT';

export type EstadoCampanaCasos = 'PREVISUALIZANDO' | 'PREVISUALIZADO' | 'EJECUTANDO' | 'TERMINADA' | 'CANCELADA' | 'ERROR';

export type EstadoCaso = 'PENDIENTE' | 'CALIFICADO' | 'SIN_TEXTO' | 'ERROR';

/** Conexión con Salesforce y topes vigentes (sin credenciales). */
export interface ConexionSf {
  configurada: boolean;
  verificada_en: string | null;
  max_por_lote: number;
  max_por_dia: number;
  concurrencia: number;
}

/** Lo que ve el Administrador: ninguna llave viaja (ni Client ID ni secreto), solo si existen. */
export interface ConfiguracionSf extends ConexionSf {
  instancia: string | null;
  tiene_client_id: boolean;
  tiene_secreto: boolean;
  api_version: string;
  actualizado_por: string | null;
  actualizado_en: string | null;
}

export interface ConfiguracionSfIn {
  instancia: string;
  /** Vacío o null = conservar el Client ID guardado. */
  client_id: string | null;
  /** Vacío o null = conservar el secreto guardado. */
  client_secret: string | null;
  api_version: string;
  max_por_lote: number;
  max_por_dia: number;
  concurrencia: number;
}

export interface Criterio {
  clave: string;
  nombre: string;
}

/** Cómo se compara un campo de Salesforce con el valor (SOQL: =, !=, LIKE). */
export type Operador = 'igual' | 'no_igual' | 'contiene' | 'no_contiene' | 'empieza_con' | 'termina_con';

export interface CondicionFiltro {
  operador: Operador;
  valor: string;
}

export interface PlantillaIn {
  /** Filtro de «Origen del caso»: basta UNA de las positivas y deben cumplirse TODAS las negativas. */
  origenes: CondicionFiltro[];
  /** Filtro de «Responder a»; se combina igual. Vacío = entran todos. */
  responder_a: CondicionFiltro[];
  prompt_sistema: string;
  prompt_usuario: string;
  criterios: Criterio[];
  modelo: string;
}

export interface Plantilla extends PlantillaIn {
  id: number;
  flujo: Flujo;
  version: number;
  activa: boolean;
  creado_por: string;
  creado_en: string | null;
}

export interface VersionPlantilla {
  id: number;
  version: number;
  modelo: string;
  activa: boolean;
  creado_por: string;
  creado_en: string | null;
}

export interface PlantillaVigente {
  vigente: Plantilla;
  versiones: VersionPlantilla[];
  modelos: string[];
  /** Marcas que el mensaje del caso debe incluir: {descripcion} y {solucion}. */
  marcas: string[];
}

export interface ResultadoIa {
  resumen: string;
  calificacion_general: Record<string, 'Si' | 'No'>;
  analisis_general: string;
}

export interface PruebaPlantilla extends ResultadoIa {
  cumplidos: number;
  total: number;
  modelo: string;
}

export interface Propietario extends ItemCatalogo {
  casos: number;
}

export interface CampanaCasos {
  id: string;
  nombre: string;
  flujo: Flujo;
  desde: string;
  hasta: string;
  por_propietario: number;
  /** Casos de cada producto que el sorteo intentó garantizar (0 = al azar por propietario). */
  min_por_producto: number;
  propietarios: ItemCatalogo[];
  estado: EstadoCampanaCasos;
  error: string | null;
  creado_por: string;
  creado_en: string | null;
  iniciado_por: string | null;
  iniciado_en: string | null;
  terminado_en: string | null;
  actualizado_en: string | null;
}

/** Fila del listado: el backend manda conteos (en el detalle, `casos` es la lista). */
export interface CampanaCasosListada extends CampanaCasos {
  casos: number;
  calificados: number;
  con_error: number;
}

export interface Caso {
  id: number;
  case_id: string;
  case_number: string | null;
  owner_id: string;
  owner_nombre: string | null;
  origen: string | null;
  responder_a: string | null;
  tipo: string | null;
  tema: string | null;
  topic: string | null;
  producto: string | null;
  asesor_comercial: string | null;
  se_puede_autogestionar: string | null;
  resuelto_a_favor: string | null;
  actualizacion_datos: string | null;
  confirma_datos: string | null;
  efectividad_contacto: string | null;
  creado_en: string | null;
  cerrado_en: string | null;
  /** Cuántos casos había para sortear de este propietario («N de M»). */
  pool: number | null;
  seleccionada: boolean;
  estado: EstadoCaso;
  error: string | null;
  plantilla_id: number | null;
  modelo: string | null;
  cumplidos: number | null;
  total_criterios: number | null;
  resultado: ResultadoIa | null;
  calificado_en: string | null;
  enlace_salesforce: string | null;
  /** null en campañas anteriores a la ponderación o en casos que la IA no calificó. */
  ponderacion?: PonderacionCaso | null;
  qualtrics?: QualtricsCaso | null;
}

/** Un producto del sorteo: cuántos casos había y cuántos hay en la muestra. */
export interface ProductoCobertura {
  producto: string;
  disponibles: number;
  seleccionados: number;
  cubierto: boolean;
}

/** Cobertura por producto; null en las campañas anteriores a «mínimo por producto». */
export interface Cobertura {
  minimo: number;
  productos: ProductoCobertura[];
  cubiertos: number;
  total: number;
  sin_producto: { disponibles: number; seleccionados: number };
}

export interface CampanaCasosDetalle extends CampanaCasos {
  casos: Caso[];
  cobertura: Cobertura | null;
  /** null en campañas anteriores a la ponderación. */
  ponderacion_resumen?: ResumenPonderacion | null;
}

export interface NuevaCampanaCasos {
  nombre: string;
  flujo: Flujo;
  /** ISO en UTC, sobre la fecha de cierre. */
  desde: string;
  hasta: string;
  por_propietario: number;
  /** 0 = al azar por propietario; 1 a 3 = casos de cada producto que se intentan garantizar. */
  min_por_producto: number;
  propietarios: ItemCatalogo[];
}

// ── Ponderación de calidad y Qualtrics ─────────────────────────────────────

export type TipoMatriz = 'correo_clientes' | 'correo_comerciales' | 'chat_clientes' | 'chat_comerciales';
export type Segmento = 'CLIENTES' | 'COMERCIALES';
export type TipoCriterioMatriz = 'GRAVE' | 'CALIDAD';
/** Escenario de la nota: sin o con acompañamiento (según «¿Se puede autogestionar?»). */
export type EscenarioMatriz = 'SIN' | 'CON';
export type RespuestaPonderacion = 'Si' | 'No' | 'N/A';

export interface CriterioMatriz {
  /** Clave del criterio en la plantilla de IA, p. ej. Procedimiento_Conocimiento. */
  clave: string;
  nombre: string;
  descripcion: string;
  tipo: TipoCriterioMatriz;
  peso_sin: number;
  peso_con: number;
}

export interface TotalesMatriz {
  sin: number;
  con: number;
}

interface MatrizBase {
  tipo: TipoMatriz;
  nombre: string;
  flujo: string;
  segmento: Segmento;
  id: number;
  version: number;
  /** false = la creó el sistema desde la herramienta anterior y nadie la ha revisado. */
  revisada: boolean;
  totales: TotalesMatriz;
  graves: unknown;
  creado_por: string | null;
  creado_en: string | null;
}

export interface MatrizResumen extends MatrizBase {
  n_criterios: number;
}

export interface Matriz extends MatrizBase {
  origen: string | null;
  /** Valor normalizado de «¿Se puede autogestionar?» → escenario. */
  autogestion: Record<string, EscenarioMatriz>;
  criterios: CriterioMatriz[];
}

export interface MatrizIn {
  version_base: number;
  criterios: CriterioMatriz[];
  autogestion?: Record<string, EscenarioMatriz>;
  origen?: string;
}

export interface VersionMatriz {
  id: number;
  version: number;
  revisada: boolean;
  origen: string | null;
  creado_por: string | null;
  creado_en: string | null;
  n_criterios: number;
}

/** Excel leído y sin guardar: se revisa antes de pasarlo a la tabla. */
export interface ImportacionMatriz {
  hojas: string[];
  hoja: string;
  criterios: CriterioMatriz[];
  autogestion: Record<string, EscenarioMatriz> | null;
  avisos: string[];
}

/** Error al guardar una matriz: 409 = alguien guardó otra versión; 400 = no valida. */
export class ErrorMatriz extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errores: string[] = [],
    readonly avisos: string[] = [],
  ) {
    super(message);
  }
}

export interface ReglaSegmentos {
  /** Condiciones sobre «Responder a» que vuelven COMERCIALES un caso. */
  comerciales: CondicionFiltro[];
  actualizado_por: string | null;
  actualizado_en: string | null;
}

export interface ConfiguracionQualtrics {
  configurada: boolean;
  verificada_en: string | null;
  proyecto_url: string | null;
  lote: number;
  /** columna del resultado → campo del proyecto de Qualtrics. */
  mapeo: Record<string, string>;
  // Solo para el administrador (el token nunca viaja):
  base_url?: string | null;
  proyecto_id?: string | null;
  tiene_token?: boolean;
  actualizado_por?: string | null;
  actualizado_en?: string | null;
}

export interface ConfiguracionQualtricsIn {
  base_url: string;
  proyecto_id: string;
  proyecto_url?: string | null;
  /** Vacío o null = conservar el token guardado. */
  token?: string | null;
  lote: number;
}

export interface ColumnaQualtrics {
  columna: string;
  campo_sugerido: string;
  tipo_sugerido: string;
  que: string;
}

export interface PasoPrueba {
  paso: string;
  estado: 'ok' | 'aviso' | 'error';
  detalle: string;
}

export interface CampoFaltante {
  columna: string;
  campo: string;
  tipo: string;
}

export interface PruebaQualtrics {
  ok: boolean;
  pasos: PasoPrueba[];
  usuario: string | null;
  proyecto: { nombre: string; id: string; campo_unico: string; total_campos: number } | null;
  faltantes: CampoFaltante[];
}

export type EstadoQualtrics = 'ENVIANDO' | 'ENVIADO' | 'VERIFICADO' | 'ERROR' | 'DESACTUALIZADO';

export interface QualtricsCaso {
  estado: EstadoQualtrics;
  detalle: string | null;
  enviado_en: string | null;
}

export interface CriterioPonderado {
  clave: string;
  nombre: string;
  tipo: TipoCriterioMatriz;
  peso: number;
}

export interface CambioPonderacion {
  usuario: string;
  fecha: string | null;
  /** Antes → después; puede llegar como texto, lista u objeto. */
  cambios: unknown;
  motivo: string | null;
}

export interface PonderacionCaso {
  segmento: Segmento;
  segmento_manual: boolean;
  tipo_matriz: TipoMatriz;
  nombre_matriz: string;
  matriz_version: number;
  escenario: string;
  nota: number | null;
  nota_maxima: number | null;
  porcentaje: number | null;
  errores_graves: number;
  estado: 'CALIFICADO' | 'INCOMPLETO';
  respuestas: Record<string, RespuestaPonderacion | null>;
  puntos: Record<string, number | null>;
  criterios: CriterioPonderado[];
  observaciones: string[];
  ajustes: Record<string, RespuestaPonderacion>;
  historial: CambioPonderacion[];
  ponderado_en: string | null;
}

export interface PonderacionCasoIn {
  /** null = quitar el ajuste de ese criterio. */
  respuestas?: Record<string, RespuestaPonderacion | null>;
  /** AUTO = volver a la regla de «Responder a». */
  segmento?: Segmento | 'AUTO';
  motivo?: string;
}

export interface ResumenAnalista {
  propietario: string;
  calificados: number;
  incompletos: number;
  nota_promedio: number | null;
  porcentaje_promedio: number | null;
  nota_minima: number | null;
  nota_maxima: number | null;
  errores_graves: number;
}

export interface ResumenPonderacion {
  casos: number;
  calificados: number;
  incompletos: number;
  nota_promedio: number | null;
  porcentaje_promedio: number | null;
  errores_graves: number;
  cumplen_todo: number;
  por_analista: ResumenAnalista[];
  qualtrics: {
    pendientes: number;
    enviando: number;
    enviados: number;
    verificados: number;
    errores: number;
    desactualizados: number;
  };
}

const BASE = '/api/monitor-ia/casos';
const POND = `${BASE}/ponderacion`;

@Injectable({ providedIn: 'root' })
export class MonitorIaCasosApi {
  private readonly api = inject(ApiService);

  conexion(): Promise<ConexionSf> {
    return this.api.fetch<ConexionSf>(`${BASE}/conexion`);
  }

  // ── Administrador ────────────────────────────────────────────────────────

  configuracion(): Promise<ConfiguracionSf> {
    return this.api.fetch<ConfiguracionSf>(`${BASE}/configuracion`);
  }

  guardarConfiguracion(datos: ConfiguracionSfIn): Promise<ConfiguracionSf> {
    return this.api.fetch<ConfiguracionSf>(`${BASE}/configuracion`, { method: 'PUT', body: JSON.stringify(datos) });
  }

  probarConexion(): Promise<ConfiguracionSf> {
    return this.api.fetch<ConfiguracionSf>(`${BASE}/configuracion/probar`, { method: 'POST' });
  }

  plantilla(flujo: Flujo): Promise<PlantillaVigente> {
    return this.api.fetch<PlantillaVigente>(`${BASE}/plantillas/${flujo}`);
  }

  version(flujo: Flujo, id: number): Promise<Plantilla> {
    return this.api.fetch<Plantilla>(`${BASE}/plantillas/${flujo}/versiones/${id}`);
  }

  guardarPlantilla(flujo: Flujo, datos: PlantillaIn): Promise<Plantilla> {
    return this.api.fetch<Plantilla>(`${BASE}/plantillas/${flujo}`, { method: 'PUT', body: JSON.stringify(datos) });
  }

  restaurarVersion(flujo: Flujo, id: number): Promise<Plantilla> {
    return this.api.fetch<Plantilla>(`${BASE}/plantillas/${flujo}/versiones/${id}/restaurar`, { method: 'POST' });
  }

  /** La IA puede tardar: se espera más que una consulta normal. */
  probarPlantilla(flujo: Flujo, datos: PlantillaIn, caseNumber: string): Promise<PruebaPlantilla> {
    return this.api.fetch<PruebaPlantilla>(
      `${BASE}/plantillas/${flujo}/probar`,
      { method: 'POST', body: JSON.stringify({ ...datos, case_number: caseNumber }) },
      120_000,
    );
  }

  // ── Coordinador ──────────────────────────────────────────────────────────

  async propietarios(flujo: Flujo, desde: string, hasta: string): Promise<Propietario[]> {
    return (
      await this.api.fetch<{ items: Propietario[] }>(`${BASE}/propietarios`, {
        method: 'POST',
        body: JSON.stringify({ flujo, desde, hasta }),
      })
    ).items;
  }

  async crearCampana(datos: NuevaCampanaCasos): Promise<string> {
    return (await this.api.fetch<{ id: string }>(`${BASE}/campanas`, { method: 'POST', body: JSON.stringify(datos) })).id;
  }

  seleccionarCaso(campanaId: string, casoId: number, seleccionada: boolean): Promise<unknown> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/casos/${casoId}`, {
      method: 'PUT',
      body: JSON.stringify({ seleccionada }),
    });
  }

  iniciar(campanaId: string): Promise<unknown> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/iniciar`, { method: 'POST' });
  }

  reintentar(campanaId: string): Promise<{ reintentados: number }> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/reintentar`, { method: 'POST' });
  }

  cancelar(campanaId: string): Promise<unknown> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/cancelar`, { method: 'POST' });
  }

  exportar(campanaId: string): Promise<{ blob: Blob; nombre: string }> {
    return this.descarga(`${BASE}/campanas/${campanaId}/exportar`, 'monitor-ia-casos.xlsx');
  }

  /** Recalcula la nota de los casos calificados con las matrices vigentes (conserva los ajustes). */
  ponderar(campanaId: string): Promise<{ ponderados: number }> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/ponderar`, { method: 'POST' });
  }

  editarPonderacion(campanaId: string, casoId: number, datos: PonderacionCasoIn): Promise<Caso> {
    return this.api.fetch<Caso>(`${BASE}/campanas/${campanaId}/casos/${casoId}/ponderacion`, {
      method: 'PUT',
      body: JSON.stringify(datos),
    });
  }

  /** Sin caso_ids: los calificados que falten (con reenviar, todos). Corre en segundo plano. */
  enviarQualtrics(campanaId: string, datos: { caso_ids?: number[]; reenviar?: boolean } = {}): Promise<{ en_cola: number }> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/qualtrics/enviar`, { method: 'POST', body: JSON.stringify(datos) });
  }

  verificarQualtrics(campanaId: string): Promise<{ en_cola: number }> {
    return this.api.fetch(`${BASE}/campanas/${campanaId}/qualtrics/verificar`, { method: 'POST' });
  }

  // ── Ponderación: matrices y regla de segmento ────────────────────────────

  matrices(): Promise<MatrizResumen[]> {
    return this.api.fetch<MatrizResumen[]>(`${POND}/matrices`);
  }

  matriz(tipo: TipoMatriz): Promise<Matriz> {
    return this.api.fetch<Matriz>(`${POND}/matrices/${tipo}`);
  }

  /**
   * ApiService.fetch solo deja el mensaje; aquí hace falta el status (409 = otra versión)
   * y las listas de errores y avisos del 400, así que se lee la respuesta cruda.
   */
  async guardarMatriz(tipo: TipoMatriz, datos: MatrizIn): Promise<{ matriz: Matriz; avisos: string[] }> {
    const path = `${POND}/matrices/${tipo}`;
    const res = await this.api.fetchRaw(path, { method: 'PUT', body: JSON.stringify(datos) });
    const texto = await res.text();
    let cuerpo: unknown = null;
    try {
      cuerpo = texto ? JSON.parse(texto) : null;
    } catch {
      cuerpo = texto;
    }
    if (res.ok) return cuerpo as { matriz: Matriz; avisos: string[] };
    const detail = (cuerpo as { detail?: unknown } | null)?.detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail) && ('errores' in detail || 'avisos' in detail)) {
      const d = detail as { errores?: unknown; avisos?: unknown };
      const lista = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
      const errores = lista(d.errores);
      throw new ErrorMatriz(errores[0] ?? 'La matriz no es válida.', res.status, errores, lista(d.avisos));
    }
    const mensaje =
      res.status === 409 && typeof detail !== 'string'
        ? 'Alguien guardó otra versión de esta matriz mientras la editabas.'
        : mensajeDeError(cuerpo, res.status, path);
    throw new ErrorMatriz(mensaje, res.status);
  }

  versionesMatriz(tipo: TipoMatriz): Promise<VersionMatriz[]> {
    return this.api.fetch<VersionMatriz[]>(`${POND}/matrices/${tipo}/versiones`);
  }

  versionMatriz(tipo: TipoMatriz, id: number): Promise<Matriz> {
    return this.api.fetch<Matriz>(`${POND}/matrices/${tipo}/versiones/${id}`);
  }

  restaurarMatriz(tipo: TipoMatriz, id: number): Promise<Matriz> {
    return this.api.fetch<Matriz>(`${POND}/matrices/${tipo}/versiones/${id}/restaurar`, { method: 'POST' });
  }

  /** Lee el Excel y devuelve lo que entendió; no guarda nada. */
  importarMatriz(tipo: TipoMatriz, archivo: File, hoja?: string): Promise<ImportacionMatriz> {
    const form = new FormData();
    form.append('archivo', archivo, archivo.name);
    if (hoja) form.append('hoja', hoja);
    return this.api.upload<ImportacionMatriz>(`${POND}/matrices/${tipo}/importar`, form);
  }

  exportarMatriz(tipo: TipoMatriz): Promise<{ blob: Blob; nombre: string }> {
    return this.descarga(`${POND}/matrices/${tipo}/exportar`, `matriz-${tipo}.xlsx`);
  }

  segmentos(): Promise<ReglaSegmentos> {
    return this.api.fetch<ReglaSegmentos>(`${POND}/segmentos`);
  }

  guardarSegmentos(comerciales: CondicionFiltro[]): Promise<ReglaSegmentos> {
    return this.api.fetch<ReglaSegmentos>(`${POND}/segmentos`, { method: 'PUT', body: JSON.stringify({ comerciales }) });
  }

  // ── Ponderación: Qualtrics ───────────────────────────────────────────────

  qualtrics(): Promise<ConfiguracionQualtrics> {
    return this.api.fetch<ConfiguracionQualtrics>(`${POND}/qualtrics`);
  }

  guardarQualtrics(datos: ConfiguracionQualtricsIn): Promise<ConfiguracionQualtrics> {
    return this.api.fetch<ConfiguracionQualtrics>(`${POND}/qualtrics`, { method: 'PUT', body: JSON.stringify(datos) });
  }

  guardarMapeo(campos: Record<string, string>): Promise<ConfiguracionQualtrics> {
    return this.api.fetch<ConfiguracionQualtrics>(`${POND}/qualtrics/mapeo`, { method: 'PUT', body: JSON.stringify({ campos }) });
  }

  columnasQualtrics(): Promise<ColumnaQualtrics[]> {
    return this.api.fetch<ColumnaQualtrics[]>(`${POND}/columnas`);
  }

  /** Habla con Qualtrics: se espera más que una consulta normal. */
  probarQualtrics(): Promise<PruebaQualtrics> {
    return this.api.fetch<PruebaQualtrics>(`${POND}/qualtrics/probar`, { method: 'POST' }, 120_000);
  }

  crearCamposQualtrics(campos: { name: string; type: string }[]): Promise<PruebaQualtrics> {
    return this.api.fetch<PruebaQualtrics>(
      `${POND}/qualtrics/campos`,
      { method: 'POST', body: JSON.stringify({ campos }) },
      120_000,
    );
  }

  private async descarga(path: string, porDefecto: string): Promise<{ blob: Blob; nombre: string }> {
    const res = await this.api.fetchRaw(path);
    if (!res.ok) {
      let detalle: unknown = null;
      try {
        detalle = (await res.json())?.detail;
      } catch {
        /* sin cuerpo JSON */
      }
      throw new Error(typeof detalle === 'string' ? detalle : `No se pudo exportar (HTTP ${res.status}).`);
    }
    const nombre = /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? porDefecto;
    return { blob: await res.blob(), nombre };
  }

  // ── Todos los roles ──────────────────────────────────────────────────────

  async campanas(): Promise<CampanaCasosListada[]> {
    return (await this.api.fetch<{ items: CampanaCasosListada[] }>(`${BASE}/campanas`)).items;
  }

  campana(id: string): Promise<CampanaCasosDetalle> {
    return this.api.fetch<CampanaCasosDetalle>(`${BASE}/campanas/${id}`);
  }
}
