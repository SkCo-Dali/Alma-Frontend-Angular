// Envío de la ponderación a Qualtrics (Imported Data Project):
//   · Conexión: solo el administrador de Nova o de Monitor-IA la ve y la cambia. El token es
//     de solo escritura: nunca vuelve al navegador, la pantalla solo dice que está guardado.
//   · Mapeo: qué columna del resultado va a qué campo del proyecto. Lo edita quien
//     configura Monitor-IA; «Caso» es obligatorio porque es el campo único del proyecto.
//   · Probar muestra cada paso y los campos que faltan en el proyecto, que se pueden crear
//     desde aquí (la API de Qualtrics solo agrega campos: no los renombra ni los borra).

import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { AlmaLoaderComponent } from '../../shared/components/alma-loader.component';
import { ColumnaQualtrics, ConfiguracionQualtrics, MonitorIaCasosApi, PruebaQualtrics } from './casos.api';
import { CLASE_AVISO, CLASE_OK } from './casos.domain';
import { PERM_CONFIG, puedeConfigurarConexion } from './monitor-ia.api';
import { fecha } from './monitor-ia.domain';

const PROYECTO = /^[A-Za-z0-9_-]{4,64}$/;
const TOKEN = /^[A-Za-z0-9]{20,80}$/;
const CAMPO = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;

interface FilaMapeo {
  columna: string;
  que: string;
  campo_sugerido: string;
  tipo_sugerido: string;
  campo: string;
}

@Component({
  selector: 'alma-ponderacion-qualtrics',
  imports: [FormsModule, LucideAngularModule, AlmaLoaderComponent],
  template: `
    <div class="space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-bold text-foreground">Qualtrics</h3>
          <p class="text-xs text-muted-foreground">Nova envía la nota de cada caso a un proyecto de datos importados (Imported Data Project).</p>
        </div>
        @if (config(); as c) {
          <div class="flex flex-wrap items-center gap-2">
            @if (c.verificada_en) {
              <span class="alma-badge" [class]="claseOk"><lucide-icon name="check" [size]="12" class="mr-1" /> Verificada {{ fecha(c.verificada_en) }}</span>
            } @else if (c.configurada) {
              <span class="alma-badge" [class]="claseAviso">Sin verificar</span>
            } @else {
              <span class="alma-badge bg-muted text-muted-foreground">Sin configurar</span>
            }
            @if (c.proyecto_url) {
              <a [href]="c.proyecto_url" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Abrir en Qualtrics <lucide-icon name="external-link" [size]="12" />
              </a>
            }
          </div>
        }
      </div>

      @if (!config()) {
        @if (error(); as e) {
          <p class="text-xs text-destructive">{{ e }}</p>
        } @else {
          <div class="flex justify-center py-6"><alma-loader [size]="40" label="Cargando…" /></div>
        }
      } @else {
        <!-- Conexión -->
        @if (!esAdmin()) {
          <p class="rounded-xl border border-border/70 bg-[var(--surface-sunken)] px-4 py-3 text-xs text-muted-foreground">
            Solo un administrador de Nova o de Monitor-IA puede ver y cambiar la conexión con Qualtrics.
          </p>
        } @else {
          <form class="grid gap-3 sm:grid-cols-2" (ngSubmit)="guardarConexion()">
            <label class="space-y-1 text-xs font-medium text-foreground sm:col-span-2">
              URL base de la API
              <input class="alma-input" name="baseUrl" placeholder="https://tu-organizacion.qualtrics.com/API/v3" autocomplete="off"
                     [class.border-destructive]="!!errorBase()" [ngModel]="baseUrl()" (ngModelChange)="baseUrl.set($event)" />
              @if (errorBase(); as e) { <span class="block text-[11px] font-normal text-destructive">{{ e }}</span> }
            </label>
            <label class="space-y-1 text-xs font-medium text-foreground">
              ID del proyecto (idpSourceId)
              <input class="alma-input font-mono" name="proyecto" autocomplete="off" placeholder="p. ej. a1b2c3d4e5f60718"
                     [class.border-destructive]="!!errorProyecto()" [ngModel]="proyectoId()" (ngModelChange)="proyectoId.set($event)" />
              <span class="block text-[11px] font-normal" [class]="errorProyecto() ? 'text-destructive' : 'text-muted-foreground'">
                {{ errorProyecto() ?? 'No es el PROJ_… del enlace del proyecto: es el ID que usa la API.' }}
              </span>
            </label>
            <label class="space-y-1 text-xs font-medium text-foreground">
              Enlace del proyecto (opcional)
              <input class="alma-input" name="enlace" autocomplete="off" placeholder="https://…qualtrics.com/…/PROJ_…"
                     [ngModel]="proyectoUrl()" (ngModelChange)="proyectoUrl.set($event)" />
              <span class="block text-[11px] font-normal text-muted-foreground">Para el botón «Abrir en Qualtrics».</span>
            </label>
            <label class="space-y-1 text-xs font-medium text-foreground">
              Token de la API
              <input class="alma-input" type="password" name="token" autocomplete="new-password"
                     [placeholder]="cfg().tiene_token ? 'Guardado · escribe uno nuevo para cambiarlo' : 'Pega el token de la API'"
                     [class.border-destructive]="!!errorToken()" [ngModel]="token()" (ngModelChange)="token.set($event)" />
              @if (errorToken(); as e) { <span class="block text-[11px] font-normal text-destructive">{{ e }}</span> }
            </label>
            <label class="space-y-1 text-xs font-medium text-foreground">
              Casos por lote
              <input class="alma-input w-28" type="number" min="1" max="50" name="lote" [ngModel]="lote()" (ngModelChange)="lote.set(+$event)" />
              <span class="block text-[11px] font-normal text-muted-foreground">De 1 a 50 por llamada a Qualtrics.</span>
            </label>
            <div class="flex flex-wrap items-center gap-2 sm:col-span-2">
              <button type="submit" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm" [disabled]="guardando() || !puedeGuardar()">
                <lucide-icon [name]="guardando() ? 'loader-2' : 'save'" [size]="15" [class.animate-spin]="guardando()" /> Guardar
              </button>
              <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" [disabled]="probando() || !cfg().configurada" (click)="probar()">
                <lucide-icon [name]="probando() ? 'loader-2' : 'plug'" [size]="15" [class.animate-spin]="probando()" /> Probar
              </button>
              @if (cfg().actualizado_por) {
                <span class="text-[11px] text-muted-foreground">Última edición: {{ cfg().actualizado_por }} · {{ fecha(cfg().actualizado_en ?? null) }}</span>
              }
            </div>
          </form>

          @if (prueba(); as p) {
            <div animate.enter="nova-expande" class="space-y-3 rounded-2xl border border-border/70 bg-[var(--surface-sunken)] p-4 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h4 class="font-semibold text-foreground">{{ p.ok ? 'La conexión funciona' : 'La prueba encontró problemas' }}</h4>
                <button type="button" class="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Cerrar el resultado" (click)="prueba.set(null)">
                  <lucide-icon name="x" [size]="14" />
                </button>
              </div>
              <ol class="space-y-1.5">
                @for (paso of p.pasos; track $index) {
                  <li class="flex items-start gap-2">
                    <lucide-icon [name]="paso.estado === 'ok' ? 'check-circle-2' : paso.estado === 'aviso' ? 'alert-triangle' : 'x-circle'" [size]="14"
                                 class="mt-0.5 shrink-0"
                                 [class]="paso.estado === 'ok' ? 'text-emerald-600' : paso.estado === 'aviso' ? 'text-amber-600' : 'text-destructive'" />
                    <span><span class="font-medium text-foreground">{{ paso.paso }}</span>@if (paso.detalle) { <span class="text-muted-foreground"> · {{ paso.detalle }}</span> }</span>
                  </li>
                }
              </ol>
              @if (p.usuario || p.proyecto) {
                <p class="text-muted-foreground">
                  @if (p.usuario) { Usuario del token: <span class="text-foreground">{{ p.usuario }}</span>. }
                  @if (p.proyecto; as pr) {
                    Proyecto: <span class="text-foreground">{{ pr.nombre }}</span> ({{ pr.total_campos }} campos, campo único «{{ pr.campo_unico }}»).
                  }
                </p>
              }
              @if (p.faltantes.length) {
                <div class="space-y-2">
                  <p class="font-medium text-foreground">Faltan {{ p.faltantes.length }} campos en el proyecto: esas columnas no se envían hasta crearlos.</p>
                  <div class="max-h-60 overflow-auto rounded-xl border border-border/70">
                    <table class="w-full">
                      <thead class="sticky top-0 bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
                        <tr><th class="px-2 py-1.5">Columna</th><th class="px-2 py-1.5">Campo</th><th class="px-2 py-1.5">Tipo</th></tr>
                      </thead>
                      <tbody>
                        @for (f of p.faltantes; track f.campo) {
                          <tr class="border-t border-border/50">
                            <td class="px-2 py-1.5 text-foreground">{{ f.columna }}</td>
                            <td class="px-2 py-1.5 font-mono">{{ f.campo }}</td>
                            <td class="px-2 py-1.5 text-muted-foreground">{{ f.tipo }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" [disabled]="creando()" (click)="crearCampos(p)">
                    <lucide-icon [name]="creando() ? 'loader-2' : 'plus'" [size]="14" [class.animate-spin]="creando()" />
                    Crear {{ p.faltantes.length === 1 ? 'el campo' : 'los ' + p.faltantes.length + ' campos' }} en Qualtrics
                  </button>
                </div>
              }
            </div>
          }
        }

        <!-- Mapeo -->
        <div class="space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="text-xs font-semibold text-foreground">Columnas que se envían</h4>
              <p class="text-[11px] text-muted-foreground">Escribe el campo del proyecto de Qualtrics para cada columna. Vacío = no se envía. «Caso» es obligatorio.</p>
            </div>
            @if (puedeMapear()) {
              <button type="button" class="text-xs font-medium text-primary hover:underline" (click)="completarSugeridos()">Completar vacíos con los sugeridos</button>
            }
          </div>
          @if (!mapeo().length) {
            <p class="text-xs text-muted-foreground">Cargando columnas…</p>
          } @else {
            <div class="max-h-[28rem] overflow-auto rounded-2xl border border-border/70">
              <table class="w-full text-xs">
                <thead class="sticky top-0 z-10 bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
                  <tr>
                    <th class="px-2 py-2">Columna de Nova</th>
                    <th class="px-2 py-2">Qué lleva</th>
                    <th class="min-w-[14rem] px-2 py-2">Campo en Qualtrics</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of mapeo(); track f.columna; let i = $index) {
                    <tr class="border-t border-border/50">
                      <td class="whitespace-nowrap px-2 py-1.5 font-medium text-foreground">{{ f.columna }}</td>
                      <td class="px-2 py-1.5 text-muted-foreground">
                        {{ f.que || '—' }}
                        @if (f.tipo_sugerido) { <span class="ml-1 text-[11px]">({{ f.tipo_sugerido }})</span> }
                      </td>
                      <td class="px-2 py-1.5">
                        <input class="alma-input h-8 font-mono text-xs" maxlength="100" autocomplete="off"
                               [attr.aria-label]="'Campo de Qualtrics para ' + f.columna" [placeholder]="f.campo_sugerido"
                               [disabled]="!puedeMapear()" [class.border-destructive]="!!errorCampo(f)"
                               [attr.title]="errorCampo(f)"
                               [ngModel]="f.campo" (ngModelChange)="editarCampo(i, $event)" />
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (errorMapeo(); as e) { <p class="text-xs text-destructive">{{ e }}</p> }
            @if (puedeMapear()) {
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm" [disabled]="guardandoMapeo() || !!errorMapeo() || !mapeoCambiado()" (click)="guardarMapeo()">
                  <lucide-icon [name]="guardandoMapeo() ? 'loader-2' : 'save'" [size]="15" [class.animate-spin]="guardandoMapeo()" /> Guardar columnas
                </button>
                <button type="button" class="alma-btn alma-btn-ghost h-9 w-auto rounded-xl px-3 text-sm" [disabled]="!mapeoCambiado()" (click)="armarMapeo()">
                  Descartar cambios
                </button>
                <span class="text-[11px] text-muted-foreground">{{ enviadas() }} de {{ mapeo().length }} columnas se envían.</span>
              </div>
            }
          }
        </div>
      }
    </div>
  `,
})
export class PonderacionQualtricsComponent {
  private readonly api = inject(MonitorIaCasosApi);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly fecha = fecha;
  protected readonly claseOk = CLASE_OK;
  protected readonly claseAviso = CLASE_AVISO;
  protected readonly esAdmin = computed(() => puedeConfigurarConexion(this.auth));
  protected readonly puedeMapear = computed(() => this.auth.hasPermission(PERM_CONFIG) || this.esAdmin());

  protected readonly config = signal<ConfiguracionQualtrics | null>(null);
  /** Para el template dentro del bloque que ya comprobó que hay configuración. */
  protected readonly cfg = computed(() => this.config() as ConfiguracionQualtrics);
  protected readonly error = signal<string | null>(null);

  protected readonly baseUrl = signal('');
  protected readonly proyectoId = signal('');
  protected readonly proyectoUrl = signal('');
  protected readonly token = signal('');
  protected readonly lote = signal(50);
  protected readonly guardando = signal(false);
  protected readonly probando = signal(false);
  protected readonly creando = signal(false);
  protected readonly prueba = signal<PruebaQualtrics | null>(null);

  private readonly columnas = signal<ColumnaQualtrics[]>([]);
  protected readonly mapeo = signal<FilaMapeo[]>([]);
  protected readonly guardandoMapeo = signal(false);

  protected readonly errorBase = computed(() => {
    const v = this.baseUrl().trim();
    if (!v) return null;
    try {
      const u = new URL(v);
      if (u.protocol !== 'https:') return 'Debe empezar por https://.';
      if (!u.hostname.toLowerCase().endsWith('.qualtrics.com')) return 'Debe ser un dominio de qualtrics.com.';
      return null;
    } catch {
      return 'No es una URL válida.';
    }
  });

  protected readonly errorProyecto = computed(() => {
    const v = this.proyectoId().trim();
    if (!v) return null;
    if (v.toUpperCase().startsWith('PROJ_')) return 'El ID que empieza por PROJ_ es el del enlace; la API necesita el idpSourceId.';
    return PROYECTO.test(v) ? null : 'Solo letras, números, guion y guion bajo (4 a 64).';
  });

  protected readonly errorToken = computed(() => {
    const v = this.token().trim();
    return !v || TOKEN.test(v) ? null : 'El token tiene de 20 a 80 letras y números.';
  });

  protected readonly puedeGuardar = computed(
    () =>
      !!this.baseUrl().trim() &&
      !this.errorBase() &&
      !!this.proyectoId().trim() &&
      !this.errorProyecto() &&
      !this.errorToken() &&
      (!!this.token().trim() || !!this.config()?.tiene_token) &&
      this.lote() >= 1 &&
      this.lote() <= 50,
  );

  private readonly mapeoGuardado = computed(() => mapeoDe(this.config()));

  protected readonly datosMapeo = computed(() => {
    const salida: Record<string, string> = {};
    for (const f of this.mapeo()) {
      const campo = f.campo.trim();
      if (campo) salida[f.columna] = campo;
    }
    return salida;
  });

  protected readonly enviadas = computed(() => Object.keys(this.datosMapeo()).length);

  protected readonly mapeoCambiado = computed(() => {
    const a = this.datosMapeo();
    const b = this.mapeoGuardado();
    const ka = Object.keys(a);
    return ka.length !== Object.keys(b).length || ka.some((k) => a[k] !== b[k]);
  });

  protected readonly errorMapeo = computed(() => {
    const d = this.datosMapeo();
    if (!d['Caso']) return 'Asigna un campo a «Caso»: es el campo único del proyecto.';
    if (this.mapeo().some((f) => this.errorCampo(f))) return 'Hay nombres de campo no válidos.';
    const destinos = Object.values(d);
    const repetidos = [...new Set(destinos.filter((x, i) => destinos.indexOf(x) !== i))];
    if (repetidos.length) return `Hay columnas que van al mismo campo: ${repetidos.join(', ')}.`;
    return null;
  });

  constructor() {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      const [config, columnas] = await Promise.all([this.api.qualtrics(), this.api.columnasQualtrics()]);
      this.columnas.set(columnas);
      this.aplicar(config);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }

  private aplicar(c: ConfiguracionQualtrics): void {
    this.config.set(c);
    this.baseUrl.set(c.base_url ?? '');
    this.proyectoId.set(c.proyecto_id ?? '');
    this.proyectoUrl.set(c.proyecto_url ?? '');
    this.token.set(''); // el token nunca vuelve: vacío = conservar
    this.lote.set(c.lote || 50);
    this.armarMapeo();
  }

  /** Filas del mapeo: las columnas que conoce el backend y las que ya estén mapeadas aunque no estén en la lista. */
  protected armarMapeo(): void {
    const guardado = this.mapeoGuardado();
    const filas: FilaMapeo[] = this.columnas().map((c) => ({
      columna: c.columna,
      que: c.que ?? '',
      campo_sugerido: c.campo_sugerido ?? '',
      tipo_sugerido: c.tipo_sugerido ?? '',
      campo: guardado[c.columna] ?? '',
    }));
    const conocidas = new Set(filas.map((f) => f.columna));
    for (const [columna, campo] of Object.entries(guardado)) {
      if (!conocidas.has(columna)) {
        filas.push({ columna, que: 'Columna que ya no existe en las matrices', campo_sugerido: '', tipo_sugerido: '', campo });
      }
    }
    this.mapeo.set(filas);
  }

  protected errorCampo(f: FilaMapeo): string | null {
    const v = f.campo.trim();
    return !v || CAMPO.test(v) ? null : 'Empieza por letra; solo letras, números, guion y guion bajo.';
  }

  protected editarCampo(i: number, valor: string): void {
    this.mapeo.update((l) => l.map((f, j) => (j === i ? { ...f, campo: valor } : f)));
  }

  protected completarSugeridos(): void {
    this.mapeo.update((l) => l.map((f) => (f.campo.trim() || !f.campo_sugerido ? f : { ...f, campo: f.campo_sugerido })));
  }

  protected async guardarConexion(): Promise<void> {
    if (!this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      this.aplicar(
        await this.api.guardarQualtrics({
          base_url: this.baseUrl().trim(),
          proyecto_id: this.proyectoId().trim(),
          proyecto_url: this.proyectoUrl().trim() || null,
          token: this.token().trim() || null,
          lote: this.lote(),
        }),
      );
      this.toast.show('Conexión con Qualtrics guardada', 'Pruébala para verificar el token y el proyecto.');
    } catch (e) {
      this.toast.error('No se pudo guardar', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async probar(): Promise<void> {
    this.probando.set(true);
    this.prueba.set(null);
    try {
      const p = await this.api.probarQualtrics();
      this.prueba.set(p);
      if (p.ok) void this.recargarConfig();
    } catch (e) {
      this.toast.error('No se pudo probar la conexión', e instanceof Error ? e.message : String(e));
    } finally {
      this.probando.set(false);
    }
  }

  private async recargarConfig(): Promise<void> {
    try {
      const c = await this.api.qualtrics();
      // Solo el estado: no se pisa lo que el usuario esté escribiendo.
      this.config.update((x) => (x ? { ...x, verificada_en: c.verificada_en, configurada: c.configurada } : c));
    } catch {
      /* el badge se actualiza la próxima vez */
    }
  }

  protected async crearCampos(p: PruebaQualtrics): Promise<void> {
    const n = p.faltantes.length;
    const texto = n === 1 ? `el campo «${p.faltantes[0].campo}»` : `${n} campos`;
    if (
      !confirm(
        `¿Crear ${texto} en el proyecto de Qualtrics?\n\nLa API de Qualtrics solo permite agregar campos: después no se pueden renombrar, cambiar de tipo ni borrar desde Nova.`,
      )
    ) {
      return;
    }
    this.creando.set(true);
    try {
      const r = await this.api.crearCamposQualtrics(p.faltantes.map((f) => ({ name: f.campo, type: f.tipo })));
      this.prueba.set(r);
      this.toast.show('Campos creados en Qualtrics', r.faltantes.length ? `Aún faltan ${r.faltantes.length}.` : 'Ya no falta ninguno.');
      if (r.ok) void this.recargarConfig();
    } catch (e) {
      this.toast.error('No se pudieron crear los campos', e instanceof Error ? e.message : String(e));
    } finally {
      this.creando.set(false);
    }
  }

  protected async guardarMapeo(): Promise<void> {
    if (this.errorMapeo()) return;
    this.guardandoMapeo.set(true);
    try {
      const c = await this.api.guardarMapeo(this.datosMapeo());
      // Solo se toma el mapeo: los campos de la conexión pueden tener cambios sin guardar.
      this.config.update((x) => (x ? { ...x, mapeo: c.mapeo } : c));
      this.armarMapeo();
      this.toast.show('Columnas guardadas', 'Se usan en los próximos envíos a Qualtrics.');
    } catch (e) {
      this.toast.error('No se pudieron guardar las columnas', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardandoMapeo.set(false);
    }
  }
}

/** El mapeo puede llegar plano ({columna: campo}) o envuelto ({campos: {...}}), como el JSON de la herramienta anterior. */
function mapeoDe(c: ConfiguracionQualtrics | null): Record<string, string> {
  const m = (c?.mapeo ?? {}) as Record<string, unknown>;
  const plano = m['campos'] && typeof m['campos'] === 'object' ? (m['campos'] as Record<string, unknown>) : m;
  const salida: Record<string, string> = {};
  for (const [k, v] of Object.entries(plano)) if (typeof v === 'string' && !k.startsWith('_')) salida[k] = v;
  return salida;
}
