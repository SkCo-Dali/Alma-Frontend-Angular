// Cliente HTTP de la App "Buzón Inteligente" (/api/buzon-inteligente, alma-backend).
//
// Contrato: scratchpad SPEC-buzon-inteligente.md (snake_case, igual que el resto de Alma).
// Modo demostración: si el backend aún no tiene el módulo desplegado (404/503) o no
// responde, las LECTURAS caen a un conjunto de datos de ejemplo del área de Recaudos
// (buzon.demo.ts) y `modoDemo` queda en true para que la UI lo avise. Las escrituras
// en modo demo se simulan en memoria (no se pierden al navegar dentro de la App).

import { Injectable, inject, signal } from '@angular/core';
import { environment } from '@env/environment';
import { ApiService, ESPERA_LARGA_MS } from '../../core/services/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { DEMO, demoCorreoDetalle, demoLeerArchivo, demoMetricas } from './buzon.demo';

// ── Tipos del contrato ───────────────────────────────────────────────────────

export type ModoBuzon = 'sugerir' | 'automatico';
/** El Buzón solo lee buzones que su dueño conectó: no hay acceso de plataforma (app-only). */
export type EstadoConexion = 'conectada' | 'sin_conectar' | 'requiere_reconexion';
export type EstadoCorreo = 'pendiente' | 'revision' | 'ejecutado' | 'ignorado' | 'error';
export type OrigenDecision = 'ia' | 'regla' | 'humano';
export type TipoAccion =
  | 'categorizar'
  | 'mover'
  | 'reenviar'
  | 'notificar_teams'
  | 'marcar_leido';

/** Rol del usuario en un buzón (migración 058). 'admin' = administrador de la App. */
export type RolBuzon = 'admin' | 'editor' | 'revisor' | 'cuenta';
/** Rol que se asigna a un miembro: editor configura, revisor solo trabaja la bandeja y
 *  cuenta (065) solo conecta o reconecta el buzón con su cuenta de Microsoft. */
export type RolMiembro = 'editor' | 'revisor' | 'cuenta';
export type ModoClasificacion = 'prompt' | 'agente';
export type AlDesactivar = 'respaldo' | 'roundrobin';

/** Respuesta de `/correos-eml?formato=json`: los .eml en base64 y los que no se pudieron bajar. */
export interface CorreosEml {
  archivos: { nombre: string; contenido: string }[];
  faltan: string[];
}

export interface MiembroBuzon {
  user_id: string | null;
  email: string;
  name?: string | null;
  rol: RolMiembro;
}

/** Un correo de la carpeta que Nova no procesó (pausa o desconexión). */
export interface CorreoRecuperable {
  graph_message_id: string;
  correo_id: string | null;
  /** nuevo: nunca entró a Nova · omitido: quedó en Ignorados por la pausa o desconexión. */
  situacion: 'nuevo' | 'omitido';
  asunto: string;
  remitente: string;
  remitente_nombre: string | null;
  recibido_en: string;
  tiene_adjuntos: boolean;
  /** Categorías de Outlook: si tiene, alguien ya lo etiquetó. */
  categorias: string[];
  /** Sin categorías: se sugiere procesarlo. */
  sugerido: boolean;
}

export interface RecuperarVista {
  correos: CorreoRecuperable[];
  /** Los del rango que ya están en Nova (procesados, en cola o ignorados por alguien). */
  ya_en_nova: number;
  /** Se alcanzó el máximo (500): acorta el rango. */
  tope: boolean;
}

export interface RecuperarResultado {
  en_cola: number;
  nuevos: number;
  recuperados: number;
  /** Elegidos que entretanto se movieron o se procesaron. */
  no_disponibles: number;
}

export interface Buzon {
  id: string;
  nombre: string;
  area: string | null;
  direccion: string;
  correo_buzon_id: string;
  estado_conexion: EstadoConexion;
  carpeta_vigilada: string;
  modo: ModoBuzon;
  umbral_confianza: number;
  max_correos_por_tick: number;
  contexto: string | null;
  activo: boolean;
  ultima_sincronizacion: string | null;
  ultimo_error: string | null;
  categorias_count: number;
  /** 061: procesos activos (tarjeta de la página Buzones). */
  procesos_count: number;
  pendientes: number;
  en_revision: number;
  ejecutados_hoy: number;
  miembros: MiembroBuzon[];
  /** Rol del usuario en este buzón. */
  rol: RolBuzon | null;
  /** Admin, dueño o editor del buzón: puede configurarlo. */
  puede_administrar: boolean;
  /** Administrador de la App (compatibilidad: así se reconoce al admin en la lista). */
  puede_conectar: boolean;
  /** 066: conectar, reconectar o desconectar con Microsoft (admin, dueño o editor). */
  puede_reconectar?: boolean;
  /** 066: decidir quién trabaja el buzón (admin o dueño). */
  puede_miembros?: boolean;
  /** 066: quitarlo de la App (solo el administrador). */
  puede_eliminar?: boolean;
  /** La conexión la hizo un administrador con SU cuenta (acceso completo al buzón genérico). */
  conexion_compartida: boolean;
  conectada_por: string | null;
  modo_clasificacion: ModoClasificacion;
  agente_nombre: string | null;
  /** Prompt con el que el área ya trabaja (lo lee «Leer el prompt del área»). */
  prompt_area: string | null;
  /** 069: secciones generales del prompt (de todo el buzón), completas. */
  reglas_generales?: string | null;
  /** 070: lo que la IA marca como OTROS → descartar sin tocar o etiquetar y aplicar su grupo. */
  sin_proceso?: 'descartar' | 'acciones';
  /** 071: categoría de Outlook para lo que queda en Validar ('' = no se pone). */
  etiqueta_validar?: string;
  /** 075: clasificación en dos pasos (gpt-4.1-mini decide el proceso; gpt-4.1 aplica sus reglas). */
  dos_pasos?: boolean;
  /** 083: si el correo menciona un soporte que solo viene como imagen externa o enlace → Validar. */
  revisar_soporte_no_legible?: boolean;
  al_desactivar: AlDesactivar;
  /** 059: deja el archivo generado como borrador de respuesta en el hilo. */
  borrador_en_hilo: boolean;
  /** 061: genérica (buzón de área) o personal. El nombre es {TIPO}-{ALIAS}. */
  tipo_cuenta: TipoCuenta;
  descripcion: string | null;
  /** 061: el asistente «Nuevo buzón» no ha terminado: no se lee hasta activarlo. */
  en_configuracion: boolean;
  /** 061: módulos que el área activó (desactivar conserva la configuración). */
  mod_asignacion: boolean;
  mod_bases: boolean;
  mod_exportacion: boolean;
  modelo: string | null;
  exclusiones_globales: string | null;
  discriminacion: ParDiscriminacion[];
  ventana_hilos_dias: number;
  /** 061: «tabla según el JSON» (extensión y separador) y entrega del archivo. */
  tabla_formato: 'xlsx' | 'csv' | 'txt';
  tabla_separador: ';' | ',' | '|';
  /** Versión publicada de las reglas (vN); null = sin versión publicada. */
  version_reglas: number | null;
}

export type TipoCuenta = 'gen' | 'per';

/** Qué diferencia a dos procesos que se pueden confundir y qué señal manda. */
export interface ParDiscriminacion {
  a: string;
  b: string;
  manda: string;
}

export interface BuzonIn {
  direccion: string;
  nombre: string;
  area?: string;
  carpeta_vigilada?: string;
  modo?: ModoBuzon;
  umbral_confianza?: number;
  contexto?: string;
  descripcion?: string;
  /** 061: lo crea el asistente «Nuevo buzón» (queda En configuración). */
  tipo_cuenta?: TipoCuenta;
  en_configuracion?: boolean;
}

export type BuzonUpdate = Partial<
  Pick<
    Buzon,
    | 'nombre'
    | 'area'
    | 'carpeta_vigilada'
    | 'modo'
    | 'umbral_confianza'
    | 'max_correos_por_tick'
    | 'contexto'
    | 'activo'
    | 'modo_clasificacion'
    | 'agente_nombre'
    | 'prompt_area'
    | 'reglas_generales'
    | 'sin_proceso'
    | 'etiqueta_validar'
    | 'dos_pasos'
    | 'revisar_soporte_no_legible'
    | 'al_desactivar'
    | 'borrador_en_hilo'
    | 'descripcion'
    | 'mod_asignacion'
    | 'mod_bases'
    | 'mod_exportacion'
    | 'modelo'
    | 'exclusiones_globales'
    | 'discriminacion'
    | 'ventana_hilos_dias'
    | 'tabla_formato'
    | 'tabla_separador'
  >
>;

export interface Accion {
  id?: string;
  tipo: TipoAccion;
  parametros: Record<string, unknown>;
  orden: number;
  activa: boolean;
}

export interface CampoExtraer {
  clave: string;
  descripcion: string;
}

export interface Categoria {
  id: string;
  buzon_id: string;
  clave: string;
  nombre: string;
  descripcion: string;
  ejemplos: string[];
  palabras_clave: string | null;
  color: string | null;
  orden: number;
  activa: boolean;
  es_fallback: boolean;
  umbral_confianza: number | null;
  campos_extraer: CampoExtraer[];
  acciones: Accion[];
  correos_30d: number;
  /** Proceso al que pertenece la etiqueta (058). */
  proceso_id: string | null;
  /** 061: «por IA» (la IA decide con el texto) o «por datos» (condición sobre el JSON). */
  criterio?: CriterioEtiqueta;
  condicion?: CondicionEtiqueta | null;
  /** ✦ propuesta de Alma · ✎ ajustada por el área. */
  origen?: OrigenRegla;
}

export type CriterioEtiqueta = 'ia' | 'datos';
export type OrigenRegla = 'ia' | 'user';
export type OperadorCondicion = '=' | 'contiene' | 'distinto de' | 'en' | 'vacio' | 'no vacio' | 'empieza por';

/** Condición sobre un dato que copió la IA. Con «en», `valor` es una lista; con «vacio»
 *  y «no vacio» no lleva valor. */
export interface CondicionSimple {
  campo: string;
  op: OperadorCondicion;
  valor?: string | string[];
}

/** Etiqueta «por datos»: una condición o grupos «todas» (y) / «alguna» (o), anidables
 *  (alma-backend PR 449). La pantalla vieja solo edita la simple de un operador clásico. */
export type CondicionEtiqueta = CondicionSimple | { todas: CondicionEtiqueta[] } | { alguna: CondicionEtiqueta[] };

export type CategoriaIn = Omit<Categoria, 'id' | 'buzon_id' | 'correos_30d' | 'orden' | 'proceso_id'> & {
  orden?: number;
  /** Se reenvía siempre al editar: el PUT reemplaza la categoría completa. */
  proceso_id?: string | null;
};

export interface ReglaFija {
  id: string;
  buzon_id: string;
  nombre: string;
  remitente_contiene: string | null;
  asunto_contiene: string | null;
  cuerpo_contiene: string | null;
  categoria_id: string;
  categoria_clave?: string | null;
  orden: number;
  activa: boolean;
}

export type ReglaIn = Omit<ReglaFija, 'id' | 'buzon_id' | 'categoria_clave'>;

export interface AdjuntoRef {
  nombre: string;
  tipo: string;
  tamano: number;
  texto_extraido: boolean;
}

export interface Correo {
  id: string;
  buzon_id: string;
  buzon_nombre: string;
  remitente: string;
  remitente_nombre: string | null;
  asunto: string;
  recibido_en: string;
  tiene_adjuntos: boolean;
  adjuntos: AdjuntoRef[];
  resumen: string | null;
  categoria_id: string | null;
  categoria_clave: string | null;
  categoria_nombre: string | null;
  categoria_color: string | null;
  confianza: number | null;
  justificacion: string | null;
  /** 071: qué le falta al correo para su proceso (por qué quedó en Validar). */
  motivo_validacion?: string | null;
  /** 071: tokens de entrada que el servicio de IA reutilizó. */
  tokens_cacheados?: number | null;
  datos_extraidos: Record<string, unknown> | null;
  estado: EstadoCorreo;
  origen: OrigenDecision | null;
  asignado_a: string | null;
  decidido_por: string | null;
  decidido_en: string | null;
  categoria_sugerida_id: string | null;
  error: string | null;
  modelo_ia: string | null;
  created_at: string;
  // Migración 058: proceso, grupo, persona asignada y por qué.
  proceso_clave: string | null;
  grupo_id: string | null;
  grupo_nombre: string | null;
  asignado_persona_id: string | null;
  asignacion_traza: PasoTraza[];
  /** Nombre de la persona del equipo asignada (null si es carpeta o nadie). */
  asignado_nombre: string | null;
  // Migración 060: posible duplicado (misma llave de negocio) y respuestas en el hilo.
  duplicado_de?: string | null;
  duplicado_asunto?: string | null;
  duplicado_estado?: 'posible' | 'confirmado' | 'descartado' | null;
  respuestas?: number;
  /** 061: versión de las reglas con la que se clasificó (null = borrador, antes de publicar). */
  reglas_version?: number | null;
}

/** Un correo de la conversación (pestaña Hilo). */
export interface MensajeHilo {
  id: string;
  remitente: string;
  remitente_nombre: string | null;
  asunto: string;
  recibido_en: string;
  adjuntos: string[];
  resumen: string | null;
  estado: EstadoCorreo;
  asignado_a: string | null;
  es_este: boolean;
}

export interface HiloCorreo {
  buzon: { nombre: string; direccion: string; carpeta_vigilada: string };
  items: MensajeHilo[];
  /** Versión del archivo que está como borrador de respuesta en el hilo. */
  borrador: ArchivoCorreo | null;
  ultima_version: number | null;
}

/** Celdas de un archivo generado (vista previa de la bandeja). */
export interface CeldasArchivo extends ArchivoCorreo {
  hoja: string;
  celdas: string[][];
  /** Índice (0-based) de la fila de encabezados; arriba va el título. */
  fila_encabezado: number;
  /** De dónde sale cada columna (vista «Fórmulas»). */
  origenes: string[];
  anotaciones: { estado: 'ok' | 'warn'; texto: string }[];
}

export interface CorreccionDatos {
  correo: Correo;
  archivo: ArchivoGenerado | null;
  cambios?: string[];
  /** Cambió un campo crítico (identificador del caso): se ofrece recalcular la asignación. */
  cambios_criticos?: string[];
}

export interface Ejecucion {
  id: number;
  tipo: TipoAccion | string;
  parametros: Record<string, unknown> | null;
  resultado: 'ok' | 'error' | 'simulado';
  detalle: string | null;
  ejecutado_por: string;
  ejecutado_en: string;
}

export interface CorreoDetalle extends Correo {
  ejecuciones: Ejecucion[];
  acciones_previstas: { tipo: TipoAccion; parametros: Record<string, unknown> }[];
}

export interface FiltroCorreos {
  buzon_id?: string;
  estado?: EstadoCorreo | '';
  categoria_id?: string;
  q?: string;
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
  grupo_id?: string;
  /** Cola del líder: correos de un grupo de personas que quedaron sin responsable. */
  sin_asignar?: boolean;
  /** «Posibles duplicados» pendientes de decidir (060). */
  duplicado?: boolean;
  /** Clave del proceso (sin lo que quedó en OTROS). */
  proceso?: string;
  /** Lo clasificado en OTROS o sin proceso. */
  sin_proceso?: boolean;
}

export interface ResumenSync {
  ingresados: number;
  procesados: number;
  ejecutados: number;
  en_revision: number;
  errores: number;
  duracion_ms: number;
}

/** Tabla mensual de Métricas: correos por destino y día (hora Bogotá). */
export interface TablaMensual {
  buzon: string;
  /** «2026-11» */
  mes: string;
  /** «Noviembre 2026» */
  titulo: string;
  dias: number[];
  filas: { nombre: string; tipo: 'persona' | 'carpeta' | 'etiqueta' | 'estado'; por_dia: Record<string, number>; total: number }[];
  totales: Record<string, number>;
  total: number;
}

export interface Metricas {
  total: number;
  por_estado: Record<string, number>;
  por_categoria: { clave: string; nombre: string; color: string | null; total: number }[];
  precision: { decisiones_humanas: number; coincidencias: number; porcentaje: number | null };
  automatizados: number;
  tiempo_medio_decision_min: number | null;
  serie: { fecha: string; total: number; ejecutados: number; revision: number }[];
  ultimas_ejecuciones: (Ejecucion & { asunto?: string; buzon_nombre?: string })[];
}

export interface CarpetaGraph {
  id: string;
  nombre: string;
  total: number;
  no_leidos: number;
  hijas: CarpetaGraph[];
}

export interface ConexionBuzon {
  configurado: boolean;
  correo_buzon_id?: string;
  direccion?: string;
  estado: EstadoConexion | string;
  conectada_por: string | null;
  conectada_en: string | null;
  /** Conectada por un administrador con su cuenta (acceso completo al buzón). */
  compartida: boolean;
  scopes: string;
  /** Con la cuenta del buzón (personales y genéricas): sin consentimiento de admin. */
  scopes_propios?: string;
  /** Con la cuenta de un administrador (solo genéricas): .Shared, requiere consentimiento de admin. */
  scopes_compartidos?: string | null;
  puede_conectar: boolean;
}

/** Cómo se conecta una genérica: con la cuenta del buzón o con la de un administrador. */
export type ModoConexion = 'propia' | 'compartida';

/** El modo con que ya está conectado el buzón; las genéricas nuevas, con la cuenta del buzón. */
export function modoConexion(b: Pick<Buzon, 'tipo_cuenta' | 'conexion_compartida'>): ModoConexion {
  return b.tipo_cuenta === 'gen' && b.conexion_compartida ? 'compartida' : 'propia';
}

// ── 2.0: procesos ────────────────────────────────────────────────────────────

export type TipoCampo = 'texto' | 'numero' | 'fecha' | 'booleano' | 'lista' | 'tabla';

export interface CampoProceso {
  clave: string;
  descripcion: string;
  /** Lo usan validaciones cruzadas o identifica el caso. */
  critico: boolean;
  /** Tipo de dato: valida la corrección del revisor (texto si no se declaró). */
  tipo?: TipoCampo;
  /** 061: crítico alterno (basta uno del grupo), identificador del caso y origen. */
  alterno?: boolean;
  identificador?: boolean;
  origen?: OrigenRegla;
  /** Campos de cada elemento cuando el tipo es «tabla» (lista de objetos). */
  campos?: string[];
}

/** Un dato frente a los actuales del proceso, según el texto (POST /procesos/datos-propuestos). */
export type EstadoDato = 'agregar' | 'cambia' | 'igual' | 'quitar';
export interface DatoPropuesto {
  clave: string;
  estado: EstadoDato;
  /** Cómo queda si se acepta (conserva lo que configuró el área). */
  dato: CampoProceso;
  /** Lo que copiaba antes, si cambia. */
  antes: string | null;
  /** Dónde lo usa Nova: si se quita, eso deja de funcionar. */
  usos: string[];
}
export interface DatosPropuestos {
  datos: DatoPropuesto[];
  /** El texto no pide datos: los actuales quedan igual. */
  sin_datos_en_texto: boolean;
}

export interface Proceso {
  id: string;
  buzon_id: string;
  clave: string;
  nombre: string;
  /** Señales con las que se reconoce el trámite. */
  descripcion: string | null;
  exclusiones: string | null;
  campos_extraer: CampoProceso[];
  color: string | null;
  orden: number;
  activo: boolean;
  /** Claves de las etiquetas (categorías) del proceso. */
  etiquetas: string[];
  /** 061: confianza mínima (null = la del buzón) y causas que llevan a Validar. */
  umbral?: number | null;
  causas_validar?: string[];
  /** 069: texto completo de las secciones del prompt que son de este proceso. */
  reglas?: string | null;
  /** 095: «simple» = un proceso, un prompt (pestaña «Procesos (nuevo)»). Sin la clave = clásico. */
  modo?: ModoProceso;
  /** Revisiones de Nova (las «casillas»): se evalúan con código sobre lo que copió la IA. */
  revisiones?: Revision[];
  /** Solo para ver juntos en «Procesos (nuevo)» los casos parecidos (p. ej. «4X1000»). No
   *  cambia cómo clasifica Nova (alma-backend PR 451, migración 096; null = sin familia). */
  familia?: string | null;
}

export type ModoProceso = 'clasico' | 'simple';

export type TipoRevision = 'fecha_vigente' | 'iguales' | 'distintos' | 'obligatorios' | 'digitos' | 'empieza_por' | 'no_permitido';

/** Dato que la IA copia para una casilla (095). La clave va en snake_case. */
export interface DatoRevision {
  clave: string;
  descripcion: string;
}

export interface ParIguales {
  a: string;
  b: string;
  como?: 'numero' | 'texto' | 'palabras';
  nombre?: string;
}

/** Una revisión de Nova (alma-backend PR 447 y 450). Si falla, el correo va a Validar con
 *  `motivo` (plantilla con {dato}, {hoy} y {detalle}); no cambia la etiqueta ni los datos. */
export interface Revision {
  nombre: string;
  activa?: boolean;
  /** Vacío = todas las etiquetas del proceso. */
  etiquetas?: string[];
  /** Solo se revisa si se cumplen TODAS. */
  si?: CondicionSimple[];
  tipo: TipoRevision;
  campo?: string;
  dias?: number;
  pares?: ParIguales[];
  a?: string;
  b?: string;
  campos?: string[];
  cantidad?: number;
  prefijo?: string;
  valores?: string[];
  motivo?: string;
  datos?: DatoRevision[];
}

/** Correo del buzón encontrado por asunto, para probar un proceso (095). */
export interface CorreoEncontrado {
  id: string;
  asunto: string;
  remitente: string;
  fecha: string | null;
  adjuntos: boolean;
}

/** Paso a paso de «probar un correo» con el BORRADOR: no toca Outlook ni guarda nada. */
export interface PruebaCorreo {
  asunto: string | null;
  remitente: string | null;
  fecha: string | null;
  proceso: string | null;
  etiqueta: string | null;
  confianza: number | null;
  resumen: string | null;
  justificacion: string | null;
  datos: Record<string, unknown>;
  revisiones: { nombre: string; ok: boolean; motivo: string }[];
  requiere_humano: boolean;
  motivo: string;
  resultado: 'sale' | 'validar' | 'otros';
  destino: string | null;
  umbral: number | null;
}

export interface ProcesoIn {
  clave: string;
  nombre: string;
  descripcion?: string | null;
  exclusiones?: string | null;
  campos_extraer: CampoProceso[];
  color?: string | null;
  orden?: number | null;
  activo: boolean;
  umbral?: number | null;
  causas_validar?: string[];
  reglas?: string | null;
  /** Solo se cambia si viene. El asistente nuevo SIEMPRE manda «simple» (sin él, el backend responde 409). */
  modo?: ModoProceso;
  /** Sin la clave se conserva lo guardado; [] las borra. */
  revisiones?: Revision[];
  /** Ver `Proceso.familia`. Solo se cambia si viene; null o "" = sin familia. */
  familia?: string | null;
}

/** Editor de procesos de Reglas (061): el proceso con sus etiquetas y su discriminación. */
export interface ProcesoCompletoIn {
  /** Clave anterior al renombrar; null = proceso nuevo. */
  original: string | null;
  proceso: ProcesoIn;
  /** `original` = clave anterior de la etiqueta al renombrarla (conserva id, acciones, historial y grupos). */
  etiquetas: { clave: string; original?: string | null; nombre?: string; descripcion: string; criterio: CriterioEtiqueta; condicion?: CondicionEtiqueta | null; origen: OrigenRegla }[];
  discriminacion?: { con: string; manda: string }[];
}

// ── 061: reglas con versiones ────────────────────────────────────────────────

/** [qué cambió, antes, después] del borrador frente a la versión vigente. */
export type CambioRegla = [string, string, string];

/** «Descartar borrador»: lo descartado, lo que quedó distinto y el detalle. */
export interface DescarteBorrador {
  version: number;
  descartados: CambioRegla[];
  pendientes: CambioRegla[];
  procesos_restaurados: string[];
  procesos_quitados: string[];
  etiquetas_desactivadas: string[];
  sin_restaurar: string[];
}

export interface VersionReglas {
  version: number;
  cambios: CambioRegla[];
  publicada_en: string;
  publicada_por: string;
}

export interface EstadoReglas {
  /** Vigente (null = sin versión publicada). */
  version: number | null;
  siguiente: number;
  /** Hay cambios sin publicar. */
  borrador: boolean;
  cambios: CambioRegla[];
  procesos: number;
  pares_discriminacion: number;
  versiones: VersionReglas[];
}

export interface PromptBuzon {
  version: number | null;
  modo: ModoClasificacion;
  prompt: string;
  esquema: Record<string, unknown>;
}

export interface PruebaSeco {
  total: number;
  validar: number;
  resumen: { proceso: string; resultado: string; correos: number }[];
  filas: { asunto: string; proceso: string; etiqueta: string | null; confianza: number; datos: boolean; validar: boolean; destino: string }[];
}

/** Dominios conectables por defecto; el backend manda los del ambiente en /opciones. */
export const DOMINIOS_CORREO = ['skandia.com.co'];

export interface OpcionesBuzon {
  modelos: string[];
  dominios_correo?: string[];
}

/** Un despliegue de IA y cuándo lo retira Azure (null = sin fecha publicada). */
export interface ModeloIA {
  nombre: string;
  modelo: string;
  version: string | null;
  retiro: string | null;
  dias: number | null;
  nivel: 'ok' | 'aviso' | 'urgente';
  buzones?: string[];
}

/** Modelo de IA de la plataforma (GET/PUT /ia/modelo) y aviso de su retiro. */
export interface EstadoModeloIA {
  modelo: ModeloIA;
  modelo_ruteo: ModeloIA;
  propios: ModeloIA[];
  nivel: 'ok' | 'aviso' | 'urgente';
  disponibles: ModeloIA[];
  elegido_por: string | null;
  elegido_en: string | null;
  puede_cambiar: boolean;
}

export interface NombreBuzon {
  nombre: string;
  disponible: boolean;
  /** La dirección es de un dominio corporativo conectable (BUZON_DOMINIOS_CORREO). */
  dominio_permitido?: boolean;
  existente: { id: string; nombre: string; misma_direccion: boolean } | null;
}

export interface EtiquetaPropuesta {
  clave: string;
  nombre: string;
  descripcion: string;
}

export interface ProcesoPropuesto {
  clave: string;
  nombre: string;
  descripcion: string;
  exclusiones: string;
  campos: CampoProceso[];
  etiquetas: EtiquetaPropuesta[];
  color?: string;
  /** 069: texto del prompt que es de este proceso (literal o condensado). */
  reglas?: string;
  /** 071: lo que el prompt llamaba «VALIDAR» (estado, no etiqueta). */
  causas_validar?: string[];
}

/** Lo que Alma lee del prompt del área. No se guarda hasta aplicarla. */
export interface PropuestaProcesos {
  procesos: ProcesoPropuesto[];
  instrucciones: string;
  /** 069: secciones del prompt que son de todo el buzón. */
  reglas_generales?: string;
  /** 069: en cuántas secciones se partió el prompt. */
  secciones?: number;
}

/** 069: resultado de condensar un texto (si falla o es corto, vuelve el original). */
export interface Condensado {
  texto: string;
  original: number;
  resultado: number;
  condensado: boolean;
  error?: string;
}

export interface ResultadoAplicar {
  procesos_creados: number;
  procesos_actualizados: number;
  etiquetas_creadas: number;
  etiquetas_actualizadas: number;
}

// ── 2.0: asignación ──────────────────────────────────────────────────────────

export type Comparacion = 'exacta' | 'digitos' | 'doc' | 'pc' | 'aprox';
/** 067: «reenviar» a direcciones fijas y «responder» al remitente, en el hilo. */
export type DestinoGrupo = 'personas' | 'carpeta' | 'categorizar' | 'reenviar' | 'responder';
export type SinActivosModo = 'cola' | 'carpeta' | 'persona';
/** 082: si las bases no encuentran al responsable → round-robin (como antes) o Validar. */
export type SinCoincidencia = 'roundrobin' | 'validar';

export interface Cruce {
  /** Dato del JSON del proceso. */
  campo: string;
  /** Columna de la base. */
  columna: string;
  comparacion: Comparacion;
  /** Unión con el cruce anterior: «y» = deben coincidir juntos; «o» = alternativa (por defecto). */
  union?: 'y' | 'o';
}

export interface ReglaAsignacion {
  id?: string;
  grupo_id?: string;
  base_id: string;
  base_nombre?: string | null;
  cruces: Cruce[];
  col_responsable: string;
  col_respaldo: string | null;
  orden?: number;
  activa: boolean;
}

export type ReglaAsignacionIn = Pick<ReglaAsignacion, 'base_id' | 'cruces' | 'col_responsable' | 'col_respaldo' | 'activa'>;

export interface Grupo {
  id: string;
  buzon_id: string;
  nombre: string;
  etiquetas: string[];
  destino: DestinoGrupo;
  carpeta: string | null;
  /** 067: a quién se reenvía (destino «reenviar»). */
  destinatarios?: string[];
  /** 067: texto que acompaña el reenvío o la respuesta. */
  mensaje?: string | null;
  sin_activos_modo: SinActivosModo;
  sin_activos_carpeta: string | null;
  sin_activos_persona_id: string | null;
  sin_coincidencia?: SinCoincidencia;
  orden: number;
  activo: boolean;
  reglas: ReglaAsignacion[];
}

/** Antes de publicar: etiquetas activas sin grupo de Asignación (y el grupo que
 *  podrían heredar de la etiqueta que reemplazan). */
export interface RevisionGrupos {
  aplica: boolean;
  sin_grupo: { clave: string; proceso: string | null; sugerido: { id: string; nombre: string; reemplaza: string[] } | null }[];
}

/** Grupos que perdieron etiquetas desactivadas o eliminadas al publicar. */
export interface GrupoLimpiado {
  nombre: string;
  quitadas: string[];
  vacio: boolean;
}

export interface GrupoIn {
  nombre: string;
  etiquetas: string[];
  destino: DestinoGrupo;
  carpeta?: string | null;
  destinatarios?: string[];
  mensaje?: string | null;
  sin_activos_modo: SinActivosModo;
  sin_activos_carpeta?: string | null;
  sin_activos_persona_id?: string | null;
  sin_coincidencia?: SinCoincidencia;
  orden?: number | null;
  activo: boolean;
  /** Reemplaza las búsquedas del grupo (en este orden). */
  reglas: ReglaAsignacionIn[];
}

export interface MembresiaGrupo {
  activa: boolean;
  respaldo_id: string | null;
}

export interface Persona {
  id: string;
  nombre: string;
  correo: string;
  carpeta: string | null;
  disponible: boolean;
  orden: number;
  carga_hoy: number;
  abiertos: number;
  /** {grupo_id: membresía} */
  grupos: Record<string, MembresiaGrupo>;
}

export interface PersonaIn {
  nombre: string;
  correo: string;
  carpeta?: string | null;
  disponible: boolean;
  /** {grupo_id: {activa, respaldo = correo de otra persona del equipo}} */
  grupos: Record<string, { activa: boolean; respaldo?: string | null }>;
}

export interface DisponibilidadIn {
  disponible?: boolean;
  grupo_id?: string;
  activa?: boolean;
}

export type EstadoBase = 'sin_cargar' | 'ok' | 'rechazado';
export type FilaBase = Record<string, string>;

export interface Base {
  id: string;
  nombre: string;
  origen: 'archivo' | 'sharepoint';
  archivo: string | null;
  hoja: string | null;
  fila_encabezado: number | null;
  columnas: string[];
  total_filas: number;
  estado: EstadoBase;
  motivo: string | null;
  sharepoint_url: string | null;
  /** {valor normalizado de la base: correo de la persona} */
  vinculos: Record<string, string>;
  cargada_en: string | null;
  cargada_por: string | null;
  /** Buzones que la usan. */
  buzones: string[];
  /** Búsquedas de asignación que la usan. */
  usos: number;
}

export interface BaseIn {
  nombre: string;
  origen: 'archivo' | 'sharepoint';
  sharepoint_url?: string | null;
  buzones: string[];
}

export type BaseUpdate = Partial<BaseIn>;

/** Vista previa de un archivo (hojas, fila de encabezados, columnas, muestra). */
export interface LecturaArchivo {
  hojas: string[];
  hoja: string | null;
  fila_encabezado: number;
  columnas: string[];
  total_filas: number;
  muestra: FilaBase[];
  titulo: string | null;
  /** Solo en /bases/leer: todas las filas hasta MAX_FILAS_VALIDACION (validar la base, importar el equipo). */
  filas?: FilaBase[];
  /** El archivo tiene más filas que MAX_FILAS_VALIDACION: la validación es parcial. */
  filas_truncadas?: boolean;
}

/** Filas que el backend entrega para validar una base completa (igual que en alma-backend). */
export const MAX_FILAS_VALIDACION = 20000;

export interface ResultadoCarga extends LecturaArchivo {
  aceptada: boolean;
  motivo: string | null;
  base: Base;
}

export interface PasoTraza {
  estado: 'ok' | 'skip' | 'warn' | 'bad';
  titulo: string;
  detalle: string;
}

export interface ResultadoAsignacion {
  grupo: { id: string; nombre: string } | null;
  estado: 'asignado' | 'carpeta' | 'categorizar' | 'sin_asignar';
  persona: { id: string; nombre: string; correo: string } | null;
  carpeta: string | null;
  via: string;
  traza: PasoTraza[];
}

// ── 2.0: resumen del inicio ──────────────────────────────────────────────────

export interface FlujoHoy {
  llegaron: number;
  con_adjuntos: number;
  clasificados: number;
  /** En Validar (revisión), de cualquier día. */
  validar: number;
  asignados: number;
  ejecutados: number;
  /** Recepción del más antiguo en Validar. */
  validar_desde: string | null;
  /** Correos llegados en el mes en curso (día de Bogotá), como la tabla de Métricas. */
  mes?: number;
  /** Por día de llegada en Bogotá. `llegaron` falta en backends anteriores. */
  semana: { fecha: string; llegaron?: number; ejecutados: number }[];
}

export interface AlertaInicio {
  tipo: 'conexion' | 'error' | 'reglas' | 'equipo' | 'base' | string;
  buzon_id?: string;
  base_id?: string;
  texto: string;
}

export interface ResumenInicio {
  buzones: Pick<Buzon, 'id' | 'nombre' | 'estado_conexion' | 'ultima_sincronizacion' | 'activo' | 'en_revision' | 'categorias_count'>[];
  flujo: FlujoHoy;
  sin_asignar: number;
  alertas: AlertaInicio[];
}

export const COMPARACIONES: { id: Comparacion; nombre: string }[] = [
  { id: 'exacta', nombre: 'Exacta' },
  { id: 'digitos', nombre: 'Solo dígitos' },
  { id: 'doc', nombre: 'Documento sin DV' },
  { id: 'pc', nombre: 'Prefijo + número (PC0000)' },
  { id: 'aprox', nombre: 'Texto aproximado ≥ 90 %' },
];

/** Administrador de la App (ve todos los buzones, crea, conecta y da accesos). */
export const PERM_ADMIN_BUZON = 'app.buzon-inteligente.*';
/** Entrada a la App. */
export const PERM_VER_BUZON = 'app.buzon-inteligente.view';
/** 065: «Dueño de buzón», da de alta y conecta su propio buzón. */
export const PERM_PROPIO_BUZON = 'app.buzon-inteligente.conectar';

/** Prompt del área: máximo que acepta el backend por texto (BUZON_PROMPT_MAX_CHARS) y
 *  tamaño recomendado de las instrucciones (Procesos avisa desde 110.000). */
export const PROMPT_MAX_CHARS = 250_000;
export const PROMPT_LARGO_CHARS = 130_000;

// ── Exportación (059) ────────────────────────────────────────────────────────

export type TipoOrigen = 'campo' | 'fijo' | 'correo' | 'fila' | 'base' | 'formula' | 'calculo' | 'vacio';
export type DatoCorreo = 'asunto' | 'remitente' | 'fecha' | 'radicado' | 'etiqueta';
export type FormatoColumna = 'texto' | 'numero' | 'entero' | 'moneda' | 'fecha' | 'fecha_mdy';
export type ModoSalida = 'ninguno' | 'tabla' | 'plantilla';

/** De dónde sale el valor de una columna de la plantilla. */
export interface OrigenColumna {
  tipo: TipoOrigen;
  /** 'campo': dato del JSON («afiliados.cedula» para un campo del detalle). 'base': dato con el que se busca. */
  campo?: string | null;
  /** 'fijo': texto que se repite en cada fila. */
  valor?: string | null;
  /** 'correo': información del correo. */
  dato?: DatoCorreo | null;
  base_id?: string | null;
  columna_busqueda?: string | null;
  columna_resultado?: string | null;
  comparacion?: Comparacion;
  /** 'formula': empieza con «=»; {fila} = número de la fila en Excel. */
  formula?: string | null;
  /** 074 'calculo': CONTAR(lista) · SUMA(lista.campo) · REDONDEAR(x;n) · + - * / con datos. */
  expresion?: string | null;
  /** 074 'calculo': dato del correo con el que se compara (hoja «Observaciones»). */
  contra?: string | null;
  /** 074: si el valor viene vacío, de dónde se toma (p. ej. el código PC por NIT en una base). */
  si_vacio?: OrigenColumna | null;
}

export interface ColumnaPlantilla {
  encabezado: string;
  origen: OrigenColumna;
  formato: FormatoColumna;
}

export interface Plantilla {
  id: string;
  buzon_id: string;
  nombre: string;
  formato: 'xlsx' | 'csv';
  separador: string;
  hoja: string;
  /** Con {campo}: Cargue_{codigo_pac}_{fecha} */
  nombre_archivo: string;
  /** Filas de título sobre los encabezados (se conservan del modelo). */
  titulo: string[][];
  columnas: ColumnaPlantilla[];
  /** Campo lista del JSON: una fila por elemento. */
  detalle: string | null;
  modelo: string | null;
  /** 074: fila de lote antes del detalle (5754 · PC · NIT · fecha · CONTAR · SUMA). */
  lote: ColumnaPlantilla[];
  /** 074: false = sin fila con los nombres de las columnas (cargue a Pipeline). */
  encabezados: boolean;
  /** 074: segunda hoja «Observaciones» en el .xlsx. */
  observaciones: boolean;
  /** 082: un archivo por cada valor de esta columna del detalle (p. ej. «pago»); null = uno solo. */
  archivo_por?: string | null;
  /** 082: tabla con una fila por archivo (p. ej. «pagos»: PC, NIT, fecha y total de cada pago). */
  tabla_archivos?: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

export type PlantillaIn = Omit<Plantilla, 'id' | 'buzon_id' | 'updated_at' | 'updated_by'>;

export interface Salida {
  id?: string;
  proceso_id?: string;
  nombre: string;
  modo: ModoSalida;
  /** null = todas las etiquetas del proceso. */
  etiquetas: string[] | null;
  plantilla_id: string | null;
  orden?: number;
  activa: boolean;
}

export type SalidaIn = Pick<Salida, 'nombre' | 'modo' | 'etiquetas' | 'plantilla_id' | 'activa'>;

export interface ProcesoExportacion extends Proceso {
  salidas: Salida[];
}

export interface Exportacion {
  borrador_en_hilo: boolean;
  procesos: ProcesoExportacion[];
  plantillas: Plantilla[];
}

export interface ArchivoCorreo {
  id: string;
  correo_id: string;
  salida_id: string | null;
  salida_nombre: string | null;
  nombre: string;
  formato: 'xlsx' | 'csv';
  version: number;
  filas: number;
  tamano: number;
  borrador_en_hilo: boolean;
  borrador_en: string | null;
  created_at: string;
  created_by: string;
  /** 082: una versión puede tener N partes (un archivo por pago). Sin migrar: 1 de 1. */
  parte?: number;
  partes?: number;
  /** 082: valor de la columna por la que se separó (p. ej. el «pago»). */
  grupo?: string | null;
  /** 082: lo que la analista debe revisar en este archivo (p. ej. el total no cuadra con el pago). */
  avisos?: { estado: string; texto: string }[];
}

export interface ArchivoGenerado {
  id: string;
  nombre: string;
  version: number;
  filas: number;
  /** 082: cuántos archivos se generaron (uno por pago); sin el dato, 1. */
  partes?: number;
}

export const DATOS_CORREO: { id: DatoCorreo; nombre: string }[] = [
  { id: 'asunto', nombre: 'Asunto' },
  { id: 'remitente', nombre: 'Remitente' },
  { id: 'fecha', nombre: 'Fecha de recibido' },
  { id: 'radicado', nombre: 'Id del correo (radicado)' },
  { id: 'etiqueta', nombre: 'Etiqueta' },
];

export const FORMATOS_COLUMNA: { id: FormatoColumna; nombre: string }[] = [
  { id: 'texto', nombre: 'Texto' },
  { id: 'numero', nombre: 'Número' },
  { id: 'entero', nombre: 'Entero' },
  { id: 'moneda', nombre: 'Moneda' },
  { id: 'fecha', nombre: 'Fecha (DD/MM/AAAA)' },
  { id: 'fecha_mdy', nombre: 'Fecha M/D/AAAA (cargue)' },
];

// ── Catálogo de acciones (UI) ────────────────────────────────────────────────

export const TIPOS_ACCION: { tipo: TipoAccion; nombre: string; icono: string; ayuda: string }[] = [
  { tipo: 'categorizar', nombre: 'Etiquetar en Outlook', icono: 'tag', ayuda: 'Asigna una categoría de Outlook al correo.' },
  { tipo: 'mover', nombre: 'Mover a carpeta', icono: 'folder-input', ayuda: 'Mueve el correo a una carpeta del buzón (la crea si no existe).' },
  { tipo: 'reenviar', nombre: 'Reenviar a', icono: 'forward', ayuda: 'Reenvía el correo a una o varias personas con un comentario.' },
  { tipo: 'notificar_teams', nombre: 'Avisar en Teams', icono: 'bell', ayuda: 'Publica un aviso en un canal o chat de Teams.' },
  { tipo: 'marcar_leido', nombre: 'Marcar como leído', icono: 'mail-check', ayuda: 'Marca el correo como leído.' },
];

/** Filas de Ejecuciones que no son acciones configurables. */
const OTRAS_EJECUCIONES: Record<string, { nombre: string; icono: string }> = {
  asignar: { nombre: 'Asignación', icono: 'route' },
  decision: { nombre: 'Decisión', icono: 'user-check' },
  ignorar: { nombre: 'Ignorado', icono: 'mail-x' },
};

export function nombreAccion(tipo: string): string {
  return TIPOS_ACCION.find((t) => t.tipo === tipo)?.nombre ?? OTRAS_EJECUCIONES[tipo]?.nombre ?? tipo;
}

export function iconoAccion(tipo: string): string {
  return TIPOS_ACCION.find((t) => t.tipo === tipo)?.icono ?? OTRAS_EJECUCIONES[tipo]?.icono ?? 'zap';
}

/** Texto corto de una acción para chips ("Mover a 4X1000 Davivienda"). */
/** Umbral propio y acciones activas de una etiqueta, en una línea. */
export function resumenEtiqueta(c: Categoria): string {
  const acc = c.acciones.filter((a) => a.activa).map((a) => resumenAccion(a, c.clave)).join(' · ') || 'Sin acciones';
  return `${c.umbral_confianza != null ? `Umbral propio ${Math.round(c.umbral_confianza * 100)} % · ` : ''}${acc}`;
}

/** `etiqueta`: la del correo o la que se edita. «Categorizar» sin categoría propia pone
 *  esa (así lo ejecuta el backend), no una vacía. */
export function resumenAccion(a: { tipo: string; parametros: Record<string, unknown> }, etiqueta?: string | null): string {
  const p = a.parametros ?? {};
  switch (a.tipo) {
    case 'categorizar': {
      const nombre = String(p['categoria'] ?? '').trim() || etiqueta || '';
      return nombre ? `Etiqueta “${nombre}”` : 'Etiqueta del proceso';
    }
    case 'mover':
      return `Mover a “${p['carpeta'] ?? ''}”`;
    case 'reenviar': {
      const d = (p['destinatarios'] as string[] | undefined) ?? [];
      return `Reenviar a ${d.length ? d.join(', ') : '…'}`;
    }
    case 'notificar_teams':
      return 'Avisar en Teams';
    case 'marcar_leido':
      return 'Marcar como leído';
    case 'asignar':
      return `Asignación${p['grupo'] ? ` · grupo ${p['grupo']}` : ''}${p['via'] ? ` · ${p['via']}` : ''}`;
    default:
      return a.tipo;
  }
}

// ── Servicio ────────────────────────────────────────────────────────────────

const BASE = '/api/buzon-inteligente';

@Injectable({ providedIn: 'root' })
export class BuzonApi {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** true cuando alguna lectura cayó a los datos de demostración. */
  readonly modoDemo = signal(false);

  // Copia mutable de la demo para que las escrituras simuladas se vean en la sesión.
  private demo = DEMO.clonar();

  /** Un 404/503/5xx del módulo (aún no desplegado o sin configurar) ⇒ demo. */
  private esCaidaDeModulo(e: unknown): boolean {
    const msg = e instanceof Error ? e.message : String(e);
    return /HTTP (404|500|502|503|504)|no está configurado|Failed to fetch|NetworkError/i.test(msg);
  }

  private async conDemo<T>(real: () => Promise<T>, demo: () => T | Promise<T>): Promise<T> {
    if (this.modoDemo()) return demo();
    try {
      return await real();
    } catch (e) {
      // En stg y prd nunca se muestran datos inventados: el error se ve como error.
      if (!environment.buzonDemo || !this.esCaidaDeModulo(e)) throw e;
      console.warn('[buzon-inteligente] backend no disponible, usando datos de demostración:', e);
      this.modoDemo.set(true);
      return demo();
    }
  }

  // Buzones
  listarBuzones(): Promise<Buzon[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Buzon[] }>(`${BASE}/buzones`)).items,
      () => this.demo.buzones.map((b) => this.demo.conConteos(b)),
    );
  }

  obtenerBuzon(id: string): Promise<Buzon> {
    return this.conDemo(
      () => this.api.fetch<Buzon>(`${BASE}/buzones/${id}`),
      () => {
        const b = this.demo.buzones.find((x) => x.id === id);
        if (!b) throw new Error('Buzón no encontrado.');
        return this.demo.conConteos(b);
      },
    );
  }

  crearBuzon(body: BuzonIn): Promise<Buzon> {
    return this.conDemo(
      () => this.api.fetch<Buzon>(`${BASE}/buzones`, { method: 'POST', body: JSON.stringify(body) }),
      () => this.demo.crearBuzon(body),
    );
  }

  /** `procesar_pausa` (al reanudar): true = procesar lo que llegó mientras estuvo pausado; sin él se omite. No se guarda. */
  actualizarBuzon(id: string, body: BuzonUpdate & { procesar_pausa?: boolean }): Promise<Buzon> {
    return this.conDemo(
      () => this.api.fetch<Buzon>(`${BASE}/buzones/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.actualizarBuzon(id, body),
    );
  }

  /** Borra la conexión y PAUSA el buzón: Alma deja de leerlo hasta reanudarlo. */
  /** 076: pausa al instante y procesa la cola en segundo plano; `en_cola` = cuántos quedaban. */
  desconectarBuzon(id: string): Promise<Buzon & { en_cola?: number }> {
    return this.conDemo(
      () => this.api.fetch<Buzon & { en_cola?: number }>(`${BASE}/buzones/${id}/desconectar`, { method: 'POST' }),
      () => this.demo.desconectarBuzon(id),
    );
  }

  /** Correos que siguen en la carpeta de origen entre `desde` y `hasta` (ISO) y Nova no
   *  procesó (pausa o desconexión). No toca nada: el usuario elige cuáles recuperar. */
  recuperarVista(id: string, desde: string, hasta: string): Promise<RecuperarVista> {
    return this.conDemo(
      () => this.api.fetch<RecuperarVista>(`${BASE}/buzones/${id}/recuperar/vista`,
        { method: 'POST', body: JSON.stringify({ desde, hasta }) }, 60000),
      () => ({
        // Demo: correos ficticios para probar la selección.
        correos: [1, 2, 3, 4, 5].map((i) => ({
          graph_message_id: `demo-${i}`, correo_id: i % 2 ? `x-${i}` : null,
          situacion: (i % 2 ? 'omitido' : 'nuevo') as 'omitido' | 'nuevo',
          asunto: `Acreditación aporte de prueba ${i}`, remitente: `cliente${i}@ejemplo.co`, remitente_nombre: `Cliente Ficticio ${i}`,
          recibido_en: new Date(Date.now() - i * 3600000).toISOString(), tiene_adjuntos: i % 2 === 0,
          categorias: i === 5 ? ['INFORMATIVO'] : [], sugerido: i !== 5,
        })),
        ya_en_nova: 1,
        tope: false,
      }),
    );
  }

  /** Pone en la cola los elegidos (ids de Graph de la vista); el worker los procesa. */
  recuperarCorreos(id: string, desde: string, hasta: string, ids: string[]): Promise<RecuperarResultado> {
    return this.conDemo(
      () => this.api.fetch<RecuperarResultado>(`${BASE}/buzones/${id}/recuperar`,
        { method: 'POST', body: JSON.stringify({ desde, hasta, ids }) }, 60000),
      () => ({ en_cola: ids.length, nuevos: ids.length, recuperados: 0, no_disponibles: 0 }),
    );
  }

  /** Quita el buzón de la App (borrado lógico: el historial se conserva como
   *  auditoría; registrar de nuevo la dirección crea un buzón en blanco). */
  eliminarBuzon(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/buzones/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarBuzon(id),
    );
  }

  sincronizar(id: string, maxCorreos = 25): Promise<ResumenSync> {
    return this.conDemo(
      () =>
        this.api.fetch<ResumenSync>(`${BASE}/buzones/${id}/sincronizar`, {
          method: 'POST',
          body: JSON.stringify({ max_correos: maxCorreos }),
        }, ESPERA_LARGA_MS),
      () => this.demo.sincronizar(id),
    );
  }

  conexion(id: string): Promise<ConexionBuzon> {
    return this.conDemo(
      () => this.api.fetch<ConexionBuzon>(`${BASE}/buzones/${id}/conexion`),
      () => {
        const b = this.demo.buzones.find((x) => x.id === id);
        return {
          configurado: true,
          correo_buzon_id: b?.correo_buzon_id,
          direccion: b?.direccion,
          estado: b?.estado_conexion ?? 'sin_conectar',
          conectada_por: b?.conectada_por ?? null,
          conectada_en: null,
          compartida: !!b?.conexion_compartida,
          scopes:
            'openid offline_access User.Read Mail.Send Mail.ReadWrite MailboxSettings.ReadWrite Mail.ReadWrite.Shared Mail.Send.Shared',
          scopes_propios: 'openid offline_access User.Read Mail.Send Mail.ReadWrite MailboxSettings.ReadWrite',
          scopes_compartidos: b?.tipo_cuenta === 'gen'
            ? 'openid offline_access User.Read Mail.Send Mail.ReadWrite MailboxSettings.ReadWrite Mail.ReadWrite.Shared Mail.Send.Shared'
            : null,
          puede_conectar: !!b?.puede_conectar,
        };
      },
    );
  }

  carpetas(id: string): Promise<CarpetaGraph[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: CarpetaGraph[] }>(`${BASE}/buzones/${id}/carpetas`)).items,
      () => this.demo.carpetas,
    );
  }

  /**
   * URL de autorización (OAuth delegado) para conectar el buzón. Vuelve por la
   * ruta existente /graph-callback con state "b:<correo_buzon_id>:<p|c>|<ruta>",
   * que canjea el código en el backend con el modo elegido.
   * · propia: se inicia sesión con la cuenta del buzón (Microsoft la propone con
   *   login_hint) y bastan los scopes básicos.
   * · compartida (solo genéricas): la cuenta del administrador con acceso completo.
   */
  urlConectar(
    b: Pick<Buzon, 'tipo_cuenta' | 'direccion' | 'correo_buzon_id' | 'conexion_compartida'>,
    c: ConexionBuzon,
    volverA: string,
    modo: ModoConexion = modoConexion(b),
  ): string {
    const compartida = b.tipo_cuenta === 'gen' && modo === 'compartida';
    const scopes = compartida ? (c.scopes_compartidos ?? c.scopes) : (c.scopes_propios ?? c.scopes);
    const redirect = `${window.location.origin}/graph-callback`;
    const qs = new URLSearchParams({
      client_id: environment.azure.clientId,
      response_type: 'code',
      redirect_uri: redirect,
      response_mode: 'query',
      scope: scopes,
      state: `b:${c.correo_buzon_id ?? b.correo_buzon_id}:${compartida ? 'c' : 'p'}|${volverA}`,
      prompt: 'select_account',
    });
    if (!compartida) qs.set('login_hint', b.direccion);
    return `https://login.microsoftonline.com/${environment.azure.tenantId}/oauth2/v2.0/authorize?${qs}`;
  }

  // Categorías
  listarCategorias(buzonId: string): Promise<Categoria[]> {
    return this.conDemo(
      async () =>
        (await this.api.fetch<{ items: Categoria[] }>(`${BASE}/buzones/${buzonId}/categorias`)).items,
      () => this.demo.categorias.filter((c) => c.buzon_id === buzonId),
    );
  }

  actualizarCategoria(id: string, body: CategoriaIn): Promise<Categoria> {
    return this.conDemo(
      () => this.api.fetch<Categoria>(`${BASE}/categorias/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.actualizarCategoria(id, body),
    );
  }

  // Reglas fijas
  listarReglas(buzonId: string): Promise<ReglaFija[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: ReglaFija[] }>(`${BASE}/buzones/${buzonId}/reglas`)).items,
      () => this.demo.reglas.filter((r) => r.buzon_id === buzonId),
    );
  }

  crearRegla(buzonId: string, body: ReglaIn): Promise<ReglaFija> {
    return this.conDemo(
      () =>
        this.api.fetch<ReglaFija>(`${BASE}/buzones/${buzonId}/reglas`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => this.demo.crearRegla(buzonId, body),
    );
  }

  eliminarRegla(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/reglas/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarRegla(id),
    );
  }

  // Correos (bandeja)
  listarCorreos(f: FiltroCorreos): Promise<{ data: Correo[]; total: number }> {
    const qs = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== false) qs.set(k, String(v));
    });
    return this.conDemo(
      () => this.api.fetch<{ data: Correo[]; total: number }>(`${BASE}/correos?${qs}`),
      () => this.demo.listarCorreos(f),
    );
  }

  obtenerCorreo(id: string): Promise<CorreoDetalle> {
    return this.conDemo(
      () => this.api.fetch<CorreoDetalle>(`${BASE}/correos/${id}`),
      () => demoCorreoDetalle(this.demo, id),
    );
  }

  /** Bytes MIME del correo (para el visor EML). En demo devuelve un .eml de ejemplo. */
  async obtenerMime(id: string): Promise<ArrayBuffer> {
    if (this.modoDemo()) return this.demo.mime(id);
    const token = await this.auth.getAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const base = environment.apiUrl.replace(/\/+$/, '');
    const resp = await fetch(`${base}${BASE}/correos/${encodeURIComponent(id)}/mime`, { headers });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} al descargar el correo`);
    return resp.arrayBuffer();
  }

  /** `mensaje` (067): lo que el analista agrega al reenvío o la respuesta del grupo de la etiqueta. */
  decidir(id: string, categoriaId: string, ejecutar: boolean, comentario?: string, mensaje?: string): Promise<Correo> {
    return this.conDemo(
      () =>
        this.api.fetch<Correo>(`${BASE}/correos/${id}/decidir`, {
          method: 'POST',
          body: JSON.stringify({ categoria_id: categoriaId, ejecutar, comentario, mensaje: mensaje || undefined }),
        }),
      () => this.demo.decidir(id, categoriaId, ejecutar, this.auth.user().correo),
    );
  }

  ignorar(id: string): Promise<Correo> {
    return this.conDemo(
      () => this.api.fetch<Correo>(`${BASE}/correos/${id}/ignorar`, { method: 'POST' }),
      () => this.demo.ignorar(id, this.auth.user().correo),
    );
  }

  reclasificar(id: string): Promise<Correo> {
    return this.conDemo(
      () => this.api.fetch<Correo>(`${BASE}/correos/${id}/reclasificar`, { method: 'POST' }, ESPERA_LARGA_MS),
      () => this.demo.reclasificar(id),
    );
  }

  /** Correos por destino (analista, carpeta o estado) y día del mes. */
  tablaMensual(buzonId: string, mes: string): Promise<TablaMensual> {
    const qs = new URLSearchParams({ buzon_id: buzonId, mes });
    return this.conDemo(
      () => this.api.fetch<TablaMensual>(`${BASE}/metricas/tabla?${qs}`),
      () => {
        // Demo: datos ficticios.
        const dias = [3, 4, 5, 6, 7];
        const fila = (nombre: string, tipo: TablaMensual['filas'][number]['tipo'], base: number) => {
          const por_dia = Object.fromEntries(dias.map((d, i) => [String(d), base + ((i * 7) % 11)]));
          return { nombre, tipo, por_dia, total: Object.values(por_dia).reduce((a, b) => a + b, 0) };
        };
        const filas = [fila('Analista Ficticia Uno', 'persona', 40), fila('Analista Ficticio Dos', 'persona', 35),
          fila('Carpeta 2026/NOVIEMBRE', 'carpeta', 12), fila('Sin proceso (OTROS)', 'estado', 20), fila('En Validar', 'estado', 3)];
        const totales = Object.fromEntries(dias.map((d) => [String(d), filas.reduce((a, f) => a + f.por_dia[String(d)], 0)]));
        return { buzon: 'Demo', mes, titulo: 'Mes de prueba', dias, filas, totales, total: filas.reduce((a, f) => a + f.total, 0) };
      },
    );
  }

  /** La tabla mensual en Excel. */
  async descargarTablaMensual(buzonId: string, mes: string, nombre: string): Promise<void> {
    const token = await this.auth.getAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const base = environment.apiUrl.replace(/\/+$/, '');
    const qs = new URLSearchParams({ buzon_id: buzonId, mes });
    const resp = await fetch(`${base}${BASE}/metricas/tabla.xlsx?${qs}`, { headers });
    if (!resp.ok) {
      let detalle = `HTTP ${resp.status} al descargar la tabla`;
      try {
        detalle = ((await resp.json()) as { detail?: string }).detail ?? detalle;
      } catch {
        /* cuerpo no JSON */
      }
      throw new Error(detalle);
    }
    const url = URL.createObjectURL(await resp.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  metricas(buzonId?: string, dias = 30): Promise<Metricas> {
    const qs = new URLSearchParams({ dias: String(dias) });
    if (buzonId) qs.set('buzon_id', buzonId);
    return this.conDemo(
      () => this.api.fetch<Metricas>(`${BASE}/metricas?${qs}`),
      () => demoMetricas(this.demo, buzonId),
    );
  }

  /** Reemplaza los miembros del buzón (solo administrador de la App). */
  guardarMiembros(buzonId: string, miembros: { email: string; rol: RolMiembro }[]): Promise<Buzon> {
    return this.conDemo(
      () =>
        this.api.fetch<Buzon>(`${BASE}/buzones/${buzonId}/miembros`, {
          method: 'PUT',
          body: JSON.stringify({ miembros }),
        }),
      () => this.demo.guardarMiembros(buzonId, miembros),
    );
  }

  // ── 2.0: resumen del inicio ──
  resumen(): Promise<ResumenInicio> {
    return this.conDemo(
      () => this.api.fetch<ResumenInicio>(`${BASE}/resumen`),
      () => this.demo.resumen(),
    );
  }

  // ── 2.0: procesos ──
  /** Etiquetas y procesos de todos los buzones visibles en una petición (bandeja). */
  catalogo(): Promise<{ categorias: Categoria[]; procesos: Record<string, Proceso[]> }> {
    return this.conDemo(
      () => this.api.fetch<{ categorias: Categoria[]; procesos: Record<string, Proceso[]> }>(`${BASE}/catalogo`),
      () => ({
        categorias: [...this.demo.categorias],
        procesos: Object.fromEntries(this.demo.buzones.map((b) => [b.id, this.demo.listarProcesos(b.id)])),
      }),
    );
  }

  listarProcesos(buzonId: string): Promise<Proceso[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Proceso[] }>(`${BASE}/buzones/${buzonId}/procesos`)).items,
      () => this.demo.listarProcesos(buzonId),
    );
  }

  actualizarProceso(id: string, body: ProcesoIn): Promise<Proceso> {
    return this.conDemo(
      () => this.api.fetch<Proceso>(`${BASE}/procesos/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.guardarProceso(null, body, id),
    );
  }

  eliminarProceso(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/procesos/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarProceso(id),
    );
  }

  /** La IA lee el prompt del área y PROPONE procesos (10–30 s). No guarda nada.
   *  Con `procesoId` (editar un proceso) la propuesta es ese proceso, con su clave y
   *  sus etiquetas: se actualiza, no se crea otro. */
  /** Datos que salen del texto frente a los actuales del proceso. No guarda nada; sin demo. */
  datosPropuestos(buzonId: string, prompt: string, procesoId?: string | null): Promise<DatosPropuestos> {
    return this.api.fetch<DatosPropuestos>(`${BASE}/buzones/${buzonId}/procesos/datos-propuestos`, {
      method: 'POST',
      body: JSON.stringify(procesoId ? { prompt, proceso_id: procesoId } : { prompt }),
    }, 240_000);
  }

  analizarPrompt(buzonId: string, prompt: string, procesoId?: string | null): Promise<PropuestaProcesos> {
    return this.conDemo(
      () =>
        this.api.fetch<PropuestaProcesos>(`${BASE}/buzones/${buzonId}/analizar-prompt`, {
          method: 'POST',
          body: JSON.stringify(procesoId ? { prompt, proceso_id: procesoId } : { prompt }),
        }, ESPERA_LARGA_MS),
      () => this.demo.analizarPrompt(prompt),
    );
  }

  /** 069: condensa con fidelidad el texto de un proceso o las reglas generales (no guarda nada). */
  condensar(buzonId: string, texto: string, deQue: string): Promise<Condensado> {
    return this.conDemo(
      () =>
        this.api.fetch<Condensado>(`${BASE}/buzones/${buzonId}/condensar`, {
          method: 'POST',
          body: JSON.stringify({ texto, de_que: deQue }),
        }, ESPERA_LARGA_MS),
      () => ({ texto, original: texto.length, resultado: texto.length, condensado: false }),
    );
  }

  /** Crea o actualiza procesos y etiquetas por clave (no borra nada) y guarda el prompt del área. */
  aplicarPropuesta(buzonId: string, propuesta: PropuestaProcesos, promptArea?: string): Promise<ResultadoAplicar> {
    return this.conDemo(
      () =>
        this.api.fetch<ResultadoAplicar>(`${BASE}/buzones/${buzonId}/aplicar-propuesta`, {
          method: 'POST',
          body: JSON.stringify({ propuesta, prompt_area: promptArea ?? null }),
        }),
      () => this.demo.aplicarPropuesta(buzonId, propuesta, promptArea),
    );
  }

  // ── 2.0: grupos ──
  listarGrupos(buzonId: string): Promise<Grupo[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Grupo[] }>(`${BASE}/buzones/${buzonId}/grupos`)).items,
      () => this.demo.listarGrupos(buzonId),
    );
  }

  crearGrupo(buzonId: string, body: GrupoIn): Promise<Grupo> {
    return this.conDemo(
      () => this.api.fetch<Grupo>(`${BASE}/buzones/${buzonId}/grupos`, { method: 'POST', body: JSON.stringify(body) }),
      () => this.demo.guardarGrupo(buzonId, body),
    );
  }

  /** Actualiza el grupo y REEMPLAZA sus búsquedas en bases. */
  actualizarGrupo(id: string, body: GrupoIn): Promise<Grupo> {
    return this.conDemo(
      () => this.api.fetch<Grupo>(`${BASE}/grupos/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.guardarGrupo(null, body, id),
    );
  }

  eliminarGrupo(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/grupos/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarGrupo(id),
    );
  }

  // ── 2.0: equipo ──
  listarEquipo(buzonId: string): Promise<Persona[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Persona[] }>(`${BASE}/buzones/${buzonId}/equipo`)).items,
      () => this.demo.listarEquipo(buzonId),
    );
  }

  /** Reemplaza el equipo completo (agregar, quitar e importar). */
  guardarEquipo(buzonId: string, personas: PersonaIn[]): Promise<Persona[]> {
    return this.conDemo(
      async () =>
        (
          await this.api.fetch<{ items: Persona[] }>(`${BASE}/buzones/${buzonId}/equipo`, {
            method: 'PUT',
            body: JSON.stringify({ personas }),
          })
        ).items,
      () => this.demo.guardarEquipo(buzonId, personas),
    );
  }

  /** Cambio rápido: disponible (ausencias) o activa en un grupo. Devuelve el equipo. */
  cambiarDisponibilidad(personaId: string, body: DisponibilidadIn): Promise<Persona[]> {
    return this.conDemo(
      async () =>
        (
          await this.api.fetch<{ items: Persona[] }>(`${BASE}/equipo/${personaId}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        ).items,
      () => this.demo.cambiarDisponibilidad(personaId, body),
    );
  }

  // ── 2.0: bases ──
  listarBases(buzonId?: string): Promise<Base[]> {
    const qs = buzonId ? `?buzon_id=${encodeURIComponent(buzonId)}` : '';
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Base[] }>(`${BASE}/bases${qs}`)).items,
      () => this.demo.listarBases(buzonId),
    );
  }

  crearBase(body: BaseIn): Promise<Base> {
    return this.conDemo(
      () => this.api.fetch<Base>(`${BASE}/bases`, { method: 'POST', body: JSON.stringify(body) }),
      () => this.demo.crearBase(body),
    );
  }

  actualizarBase(id: string, body: BaseUpdate): Promise<Base> {
    return this.conDemo(
      () => this.api.fetch<Base>(`${BASE}/bases/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.actualizarBase(id, body),
    );
  }

  eliminarBase(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/bases/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarBase(id),
    );
  }

  private formArchivo(archivo: File, hoja?: string | null, filaEncabezado?: number | null): FormData {
    const f = new FormData();
    f.append('archivo', archivo, archivo.name);
    if (hoja) f.append('hoja', hoja);
    if (filaEncabezado) f.append('fila_encabezado', String(filaEncabezado));
    return f;
  }

  /** Vista previa de un Excel/CSV sin guardar (hojas, encabezados, columnas, filas). */
  leerArchivo(archivo: File, hoja?: string | null, filaEncabezado?: number | null): Promise<LecturaArchivo> {
    return this.conDemo(
      () => this.api.upload<LecturaArchivo>(`${BASE}/bases/leer`, this.formArchivo(archivo, hoja, filaEncabezado)),
      () => demoLeerArchivo(archivo, hoja, filaEncabezado),
    );
  }

  /** Carga el archivo en la base. Si no sirve, `aceptada` = false y la base conserva la carga anterior. */
  cargarBase(id: string, archivo: File, hoja?: string | null, filaEncabezado?: number | null): Promise<ResultadoCarga> {
    return this.conDemo(
      () => this.api.upload<ResultadoCarga>(`${BASE}/bases/${id}/cargar`, this.formArchivo(archivo, hoja, filaEncabezado)),
      async () => this.demo.cargarBase(id, await demoLeerArchivo(archivo, hoja, filaEncabezado), archivo.name),
    );
  }

  sincronizarBase(id: string): Promise<ResultadoCarga> {
    return this.conDemo(
      () => this.api.fetch<ResultadoCarga>(`${BASE}/bases/${id}/sincronizar`, { method: 'POST' }, ESPERA_LARGA_MS),
      () => this.demo.sincronizarBase(id),
    );
  }

  /** «Probar con correos reales»: valores de `campos` en los últimos correos con esas etiquetas. */
  datosRecientes(buzonId: string, etiquetas: string[], campos: string[], limit = 200): Promise<Record<string, unknown>[]> {
    const q = new URLSearchParams({ etiquetas: etiquetas.join(','), campos: campos.join(','), limit: String(limit) });
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Record<string, unknown>[] }>(`${BASE}/buzones/${buzonId}/datos-recientes?${q}`)).items,
      () => [],
    );
  }

  filasBase(id: string, q?: string, limit = 50): Promise<{ columnas: string[]; items: FilaBase[] }> {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (q) qs.set('q', q);
    return this.conDemo(
      () => this.api.fetch<{ columnas: string[]; items: FilaBase[] }>(`${BASE}/bases/${id}/filas?${qs}`),
      () => this.demo.filasBase(id, q, limit),
    );
  }

  /** «Vincular a…»: un valor de la base queda equivalente a un correo (null = quitar). */
  vincular(baseId: string, valor: string, correo: string | null): Promise<Base> {
    return this.conDemo(
      () =>
        this.api.fetch<Base>(`${BASE}/bases/${baseId}/vinculos`, {
          method: 'PUT',
          body: JSON.stringify({ valor, correo }),
        }),
      () => this.demo.vincular(baseId, valor, correo),
    );
  }

  /** Simula a quién iría un correo con esa etiqueta y esos datos. No toca Outlook. */
  probarAsignacion(buzonId: string, etiqueta: string, datos: Record<string, unknown>): Promise<ResultadoAsignacion> {
    return this.conDemo(
      () =>
        this.api.fetch<ResultadoAsignacion>(`${BASE}/buzones/${buzonId}/probar-asignacion`, {
          method: 'POST',
          body: JSON.stringify({ etiqueta, datos }),
        }, ESPERA_LARGA_MS),
      () => this.demo.probarAsignacion(buzonId, etiqueta, datos),
    );
  }

  // ── Exportación (059) ──
  /** Salidas por proceso, plantillas del buzón y entrega (solo quien configura). */
  exportacion(buzonId: string): Promise<Exportacion> {
    return this.conDemo(
      () => this.api.fetch<Exportacion>(`${BASE}/buzones/${buzonId}/exportacion`),
      () => this.demo.exportacion(buzonId),
    );
  }

  /** Reemplaza las salidas del proceso (en este orden: la primera que cubre la etiqueta manda). */
  guardarSalidas(procesoId: string, salidas: SalidaIn[]): Promise<Salida[]> {
    return this.conDemo(
      async () =>
        (
          await this.api.fetch<{ items: Salida[] }>(`${BASE}/procesos/${procesoId}/salidas`, {
            method: 'PUT',
            body: JSON.stringify({ salidas }),
          })
        ).items,
      () => this.demo.guardarSalidas(procesoId, salidas),
    );
  }

  listarPlantillas(buzonId: string): Promise<Plantilla[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: Plantilla[] }>(`${BASE}/buzones/${buzonId}/plantillas`)).items,
      () => this.demo.listarPlantillas(buzonId),
    );
  }

  crearPlantilla(buzonId: string, body: PlantillaIn): Promise<Plantilla> {
    return this.conDemo(
      () => this.api.fetch<Plantilla>(`${BASE}/buzones/${buzonId}/plantillas`, { method: 'POST', body: JSON.stringify(body) }),
      () => this.demo.guardarPlantilla(buzonId, body),
    );
  }

  actualizarPlantilla(id: string, body: PlantillaIn): Promise<Plantilla> {
    return this.conDemo(
      () => this.api.fetch<Plantilla>(`${BASE}/plantillas/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.guardarPlantilla(null, body, id),
    );
  }

  eliminarPlantilla(id: string): Promise<void> {
    return this.conDemo(
      () => this.api.fetch<void>(`${BASE}/plantillas/${id}`, { method: 'DELETE' }),
      () => this.demo.eliminarPlantilla(id),
    );
  }

  archivosCorreo(correoId: string): Promise<ArchivoCorreo[]> {
    return this.conDemo(
      async () => (await this.api.fetch<{ items: ArchivoCorreo[] }>(`${BASE}/correos/${correoId}/archivos`)).items,
      () => this.demo.archivosCorreo(correoId),
    );
  }

  /** Genera la versión siguiente del archivo con los datos actuales del correo. */
  regenerarArchivo(correoId: string): Promise<ArchivoGenerado> {
    return this.conDemo(
      () => this.api.fetch<ArchivoGenerado>(`${BASE}/correos/${correoId}/archivos`, { method: 'POST' }),
      () => this.demo.regenerarArchivo(correoId, this.auth.user().correo),
    );
  }

  /** El revisor corrige los datos extraídos. Si el correo ya se ejecutó, devuelve la
   *  versión nueva del archivo como VISTA PREVIA (el borrador del hilo no cambia). */
  corregirDatos(correoId: string, datos: Record<string, unknown>): Promise<CorreccionDatos> {
    return this.conDemo(
      () =>
        this.api.fetch<CorreccionDatos>(`${BASE}/correos/${correoId}/datos`, {
          method: 'PUT',
          body: JSON.stringify({ datos_extraidos: datos }),
        }),
      () => this.demo.corregirDatos(correoId, datos, this.auth.user().correo),
    );
  }

  /** Conversación del correo (pestaña Hilo) y el borrador vigente de Alma. */
  hilo(correoId: string): Promise<HiloCorreo> {
    return this.conDemo(
      () => this.api.fetch<HiloCorreo>(`${BASE}/correos/${correoId}/hilo`),
      () => this.demo.hilo(correoId),
    );
  }

  /** «Es duplicado» (se ignora y queda vinculado) o «No es duplicado» (flujo normal). */
  decidirDuplicado(correoId: string, esDuplicado: boolean): Promise<Correo> {
    return this.conDemo(
      () =>
        this.api.fetch<Correo>(`${BASE}/correos/${correoId}/duplicado`, {
          method: 'POST',
          body: JSON.stringify({ es_duplicado: esDuplicado }),
        }),
      () => this.demo.decidirDuplicado(correoId, esDuplicado, this.auth.user().correo),
    );
  }

  /** Celdas, origen de cada columna y revisión de una versión del archivo. */
  celdasArchivo(archivoId: string): Promise<CeldasArchivo> {
    return this.conDemo(
      () => this.api.fetch<CeldasArchivo>(`${BASE}/archivos/${archivoId}/celdas`),
      () => this.demo.celdasArchivo(archivoId),
    );
  }

  /** «Actualizar borrador»: deja esta versión como borrador de respuesta en el hilo. */
  actualizarBorrador(archivoId: string): Promise<ArchivoCorreo[]> {
    return this.conDemo(
      async () =>
        (await this.api.fetch<{ items: ArchivoCorreo[] }>(`${BASE}/archivos/${archivoId}/borrador`, { method: 'POST' })).items,
      () => this.demo.actualizarBorrador(archivoId, this.auth.user().correo),
    );
  }

  /** Reasignación manual (editor o administrador del buzón). */
  reasignar(correoId: string, personaId: string): Promise<Correo> {
    return this.conDemo(
      () =>
        this.api.fetch<Correo>(`${BASE}/correos/${correoId}/asignacion`, {
          method: 'PUT',
          body: JSON.stringify({ persona_id: personaId }),
        }),
      () => this.demo.reasignar(correoId, personaId, this.auth.user().correo),
    );
  }

  // ── 061: asistente «Nuevo buzón» y reglas con versiones ──

  /** Nombre {GEN|PER}-{ALIAS} y si está libre. */
  nombreBuzon(direccion: string, tipo: TipoCuenta): Promise<NombreBuzon> {
    const q = `direccion=${encodeURIComponent(direccion)}&tipo=${tipo}`;
    return this.conDemo(
      () => this.api.fetch<NombreBuzon>(`${BASE}/buzones/nombre?${q}`),
      () => this.demo.nombreBuzon(direccion, tipo),
    );
  }

  /** Solo demostración: en vez del inicio de sesión de Microsoft, el buzón queda conectado. */
  simularConexionDemo(buzonId: string, modo: ModoConexion = 'propia'): Buzon {
    return this.demo.conectarDemo(buzonId, this.auth.user().correo, modo === 'compartida');
  }

  /** Modelo de IA de la plataforma y fecha de retiro (aviso del portal). */
  modeloIA(): Promise<EstadoModeloIA | null> {
    return this.conDemo(() => this.api.fetch<EstadoModeloIA>(`${BASE}/ia/modelo`), () => null);
  }

  /** Solo el administrador de la App: modelo de todos los buzones sin modelo propio. */
  elegirModeloIA(modelo: string, modelo_ruteo: string): Promise<EstadoModeloIA> {
    return this.api.fetch<EstadoModeloIA>(`${BASE}/ia/modelo`, { method: 'PUT', body: JSON.stringify({ modelo, modelo_ruteo }) });
  }

  /** Modelos de IA y dominios de correo que la plataforma ofrece. */
  opciones(): Promise<OpcionesBuzon> {
    return this.conDemo(
      () => this.api.fetch<OpcionesBuzon>(`${BASE}/opciones`),
      () => ({ modelos: ['gpt-5-mini', 'gpt-4.1'], dominios_correo: DOMINIOS_CORREO }),
    );
  }

  /** Cuenta personal: crea la subcarpeta dedicada (p. ej. «Alma») y devuelve el árbol. */
  crearCarpeta(buzonId: string, nombre: string): Promise<CarpetaGraph[]> {
    return this.conDemo(
      async () =>
        (await this.api.fetch<{ items: CarpetaGraph[] }>(`${BASE}/buzones/${buzonId}/carpetas`, {
          method: 'POST',
          body: JSON.stringify({ nombre, dentro_de_bandeja: true }),
        })).items,
      () => this.demo.crearCarpeta(buzonId, nombre),
    );
  }

  guardarProcesoCompleto(buzonId: string, body: ProcesoCompletoIn): Promise<Proceso> {
    return this.conDemo(
      () => this.api.fetch<Proceso>(`${BASE}/buzones/${buzonId}/procesos-completo`, { method: 'PUT', body: JSON.stringify(body) }),
      () => this.demo.guardarProcesoCompleto(buzonId, body),
    );
  }

  estadoReglas(buzonId: string): Promise<EstadoReglas> {
    return this.conDemo(
      () => this.api.fetch<EstadoReglas>(`${BASE}/buzones/${buzonId}/versiones`),
      () => this.demo.estadoReglas(buzonId),
    );
  }

  /** Etiquetas activas sin grupo de Asignación (revisión antes de publicar). */
  revisionGrupos(buzonId: string): Promise<RevisionGrupos> {
    // Sin respaldo a demo: a quien no configura el buzón le responde 403/404 y eso no
    // debe pasar toda la pantalla a datos de demostración.
    if (this.modoDemo()) return Promise.resolve({ aplica: false, sin_grupo: [] });
    return this.api.fetch<RevisionGrupos>(`${BASE}/buzones/${buzonId}/grupos/revision`);
  }

  /** Agrega una etiqueta a un grupo (hereda su destino). Devuelve la revisión al día. */
  agregarEtiquetaAGrupo(buzonId: string, grupoId: string, clave: string): Promise<RevisionGrupos> {
    return this.conDemo(
      () => this.api.fetch<RevisionGrupos>(`${BASE}/buzones/${buzonId}/grupos/${grupoId}/etiquetas`, { method: 'POST', body: JSON.stringify({ clave }) }),
      () => ({ aplica: false, sin_grupo: [] }),
    );
  }

  /** Publica el borrador como vN+1 (y activa el buzón si estaba en configuración). */
  /** 095: correos del buzón cuyo asunto contiene el texto (≥3 letras; hasta 15). */
  buscarCorreos(buzonId: string, asunto: string): Promise<CorreoEncontrado[]> {
    return this.conDemo(
      () => this.api.fetch<CorreoEncontrado[]>(`${BASE}/buzones/${buzonId}/buscar-correos?asunto=${encodeURIComponent(asunto)}`),
      () => this.demo.buscarCorreos(buzonId, asunto),
    );
  }

  /** 095: clasifica UN correo con el borrador y devuelve el paso a paso (10 a 60 s). */
  probarCorreo(buzonId: string, messageId: string): Promise<PruebaCorreo> {
    return this.conDemo(
      () => this.api.fetch<PruebaCorreo>(`${BASE}/buzones/${buzonId}/probar-correo`, { method: 'POST', body: JSON.stringify({ message_id: messageId }) }),
      () => this.demo.probarCorreo(buzonId, messageId),
    );
  }

  publicarReglas(buzonId: string): Promise<{ version: number; cambios: CambioRegla[]; grupos?: GrupoLimpiado[] }> {
    return this.conDemo(
      () => this.api.fetch<{ version: number; cambios: CambioRegla[]; grupos?: GrupoLimpiado[] }>(`${BASE}/buzones/${buzonId}/versiones`, { method: 'POST' }),
      () => this.demo.publicarReglas(buzonId, this.auth.user().correo),
    );
  }

  /** «Volver a esta versión»: publica como vN+1 la foto de una versión anterior (el borrador no cambia). */
  restaurarVersion(buzonId: string, version: number): Promise<{ version: number; restaurada: number; cambios: CambioRegla[] }> {
    return this.conDemo(
      () => this.api.fetch<{ version: number; restaurada: number; cambios: CambioRegla[] }>(`${BASE}/buzones/${buzonId}/versiones/${version}/restaurar`, { method: 'POST' }),
      () => this.demo.restaurarVersion(buzonId, version, this.auth.user().correo),
    );
  }

  /** Deja el borrador igual a la versión vigente (no publica nada). */
  descartarBorrador(buzonId: string): Promise<DescarteBorrador> {
    return this.conDemo(
      () => this.api.fetch<DescarteBorrador>(`${BASE}/buzones/${buzonId}/versiones/descartar-borrador`, { method: 'POST' }),
      () => { throw new Error('En la demostración no se descarta el borrador.'); },
    );
  }

  verPrompt(buzonId: string, cual: 'borrador' | 'vigente' = 'borrador'): Promise<PromptBuzon> {
    return this.conDemo(
      () => this.api.fetch<PromptBuzon>(`${BASE}/buzones/${buzonId}/prompt?cual=${cual}`, undefined, ESPERA_LARGA_MS),
      () => this.demo.verPrompt(buzonId),
    );
  }

  /** La IA propone procesos nuevos a partir de los correos recientes (no guarda nada). */
  proponerProcesos(buzonId: string): Promise<PropuestaProcesos & { correos_leidos: number }> {
    return this.conDemo(
      () => this.api.fetch<PropuestaProcesos & { correos_leidos: number }>(`${BASE}/buzones/${buzonId}/proponer-procesos`, { method: 'POST' }, ESPERA_LARGA_MS),
      () => this.demo.proponerProcesos(buzonId),
    );
  }

  /** Paso 6 del asistente: clasifica los últimos correos sin tocar Outlook. */
  pruebaSeco(buzonId: string, correos = 20): Promise<PruebaSeco> {
    return this.conDemo(
      () => this.api.fetch<PruebaSeco>(`${BASE}/buzones/${buzonId}/prueba-seco`, { method: 'POST', body: JSON.stringify({ correos }) }, ESPERA_LARGA_MS),
      () => this.demo.pruebaSeco(buzonId),
    );
  }

  /** Vuelve a correr la asignación con los datos actuales del correo. */
  recalcularAsignacion(correoId: string): Promise<Correo> {
    return this.conDemo(
      () => this.api.fetch<Correo>(`${BASE}/correos/${correoId}/recalcular-asignacion`, { method: 'POST' }),
      () => this.demo.recalcularAsignacion(correoId),
    );
  }

  /** Copia exacta (.eml, en base64) de hasta 100 correos del buzón, para la batería de
   *  pruebas del laboratorio. En JSON y no en .zip: Zscaler bloquea la descarga del .zip.
   *  Sin demo: exige el backend y el buzón conectado. */
  correosEml(buzonId: string, correos: { nombre: string; internet_message_id: string }[]): Promise<CorreosEml> {
    return this.api.fetch<CorreosEml>(`${BASE}/buzones/${buzonId}/correos-eml?formato=json`,
      { method: 'POST', body: JSON.stringify({ correos }) }, 240_000);
  }

  /** Descarga el archivo (binario) y lo entrega al navegador con su nombre. */
  async descargarArchivo(archivo: Pick<ArchivoCorreo, 'id' | 'nombre'>): Promise<void> {
    let blob: Blob;
    if (this.modoDemo()) {
      blob = await this.demo.descargarArchivo(archivo.id);
    } else {
      const token = await this.auth.getAccessToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const base = environment.apiUrl.replace(/\/+$/, '');
      const resp = await fetch(`${base}${BASE}/archivos/${encodeURIComponent(archivo.id)}/descargar`, { headers });
      if (!resp.ok) {
        let detalle = `HTTP ${resp.status} al descargar el archivo`;
        try {
          detalle = ((await resp.json()) as { detail?: string }).detail ?? detalle;
        } catch {
          /* cuerpo no JSON */
        }
        throw new Error(detalle);
      }
      blob = await resp.blob();
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = archivo.nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
