// Matrices de ponderación de calidad (Configuración de casos): una por flujo y segmento
// (Correo / Chat × Clientes / Comerciales). Cada criterio de la matriz apunta a un criterio
// de la plantilla de IA (clave) y tiene un peso para cada escenario: sin acompañamiento y
// con acompañamiento. Guardar crea una versión nueva (con version_base para no pisar a otro);
// se puede importar desde el Excel de la herramienta anterior, exportar y restaurar versiones.

import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { AlmaLoaderComponent } from '../../shared/components/alma-loader.component';
import {
  CriterioMatriz,
  ErrorMatriz,
  EscenarioMatriz,
  Flujo,
  ImportacionMatriz,
  Matriz,
  MatrizIn,
  MatrizResumen,
  MonitorIaCasosApi,
  TipoCriterioMatriz,
  TipoMatriz,
  VersionMatriz,
} from './casos.api';
import { CLASE_AVISO, CLASE_GRAVE, ETIQUETA_FLUJO, TIPOS_MATRIZ, descargar, infoMatriz, numero, sumar } from './casos.domain';
import { fecha } from './monitor-ia.domain';

const MAX_CRITERIOS = 30;
const MAX_ARCHIVO = 10 * 1024 * 1024;
const OTRA = '__otra__';

interface Fila extends CriterioMatriz {
  uid: number;
  /** La clave no está en la plantilla de IA (o se eligió «Otra clave»): se escribe a mano. */
  libre: boolean;
  abierta: boolean;
}

interface ParAutogestion {
  valor: string;
  escenario: EscenarioMatriz;
}

let siguienteUid = 1;

@Component({
  selector: 'alma-ponderacion-matrices',
  imports: [FormsModule, LucideAngularModule, AlmaLoaderComponent],
  template: `
    <div class="space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-bold text-foreground">Matrices</h3>
          <p class="text-xs text-muted-foreground">
            Peso de cada criterio en la nota. Cada cambio crea una versión nueva; los casos guardan la versión con que se ponderaron.
          </p>
        </div>
      </div>

      <!-- Selector de matriz -->
      <div class="grid gap-2 sm:grid-cols-2">
        @for (g of grupos; track g.flujo) {
          <div class="space-y-1">
            <p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{{ etiquetaFlujo[g.flujo] }}</p>
            <div class="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
              @for (t of g.tipos; track t.tipo) {
                <button type="button" class="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                        [class]="tipo() === t.tipo ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
                        [attr.aria-pressed]="tipo() === t.tipo" (click)="elegir(t.tipo)">
                  {{ t.corto }}
                  @if (resumenDe(t.tipo); as r) {
                    @if (!r.revisada) { <span class="h-1.5 w-1.5 rounded-full bg-amber-500" title="Pendiente de revisar"></span> }
                  }
                </button>
              }
            </div>
          </div>
        }
      </div>

      @if (cargando()) {
        <div class="flex justify-center py-8"><alma-loader [size]="48" label="Cargando matriz…" /></div>
      } @else if (matriz(); as m) {
        <p class="text-xs text-muted-foreground">
          {{ m.nombre }} · vigente: <span class="font-semibold text-foreground">versión {{ m.version }}</span>
          · {{ m.creado_por ?? 'sistema' }} · {{ fecha(m.creado_en) }}
          @if (cambiada()) { <span class="ml-1 font-semibold text-amber-700 dark:text-amber-400">· cambios sin guardar</span> }
        </p>

        @if (!m.revisada) {
          <p class="flex items-start gap-2 rounded-xl px-3 py-2 text-xs" [class]="claseAviso">
            <lucide-icon name="alert-triangle" [size]="14" class="mt-0.5 shrink-0" />
            <span>
              <span class="font-semibold">Pendiente de revisar.</span>
              Nova la creó a partir de la matriz de la herramienta anterior. Revisa criterios, claves y pesos, y guárdala para confirmarla.
            </span>
          </p>
        }

        <!-- Editor -->
        <div class="overflow-x-auto rounded-2xl border border-border/70">
          <table class="w-full text-xs">
            <thead class="bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
              <tr>
                <th class="w-16 px-2 py-2"><span class="sr-only">Orden</span></th>
                <th class="w-28 px-2 py-2">Tipo</th>
                <th class="min-w-[14rem] px-2 py-2">Criterio</th>
                <th class="min-w-[14rem] px-2 py-2">Clave en la plantilla de IA</th>
                <th class="w-24 px-2 py-2 text-right" title="Peso en el escenario sin acompañamiento">Peso sin</th>
                <th class="w-24 px-2 py-2 text-right" title="Peso en el escenario con acompañamiento">Peso con</th>
                <th class="w-10 px-2 py-2"><span class="sr-only">Quitar</span></th>
              </tr>
            </thead>
            <tbody>
              @for (f of filas(); track f.uid; let i = $index; let ultimo = $last; let primero = $first) {
                <tr class="border-t border-border/50 align-top">
                  <td class="px-2 py-1.5">
                    <div class="flex">
                      <button type="button" class="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                              [disabled]="primero" [attr.aria-label]="'Subir ' + (f.nombre || 'criterio')" (click)="mover(i, -1)">
                        <lucide-icon name="arrow-up" [size]="13" />
                      </button>
                      <button type="button" class="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                              [disabled]="ultimo" [attr.aria-label]="'Bajar ' + (f.nombre || 'criterio')" (click)="mover(i, 1)">
                        <lucide-icon name="arrow-down" [size]="13" />
                      </button>
                    </div>
                  </td>
                  <td class="px-2 py-1.5">
                    <select class="alma-input h-8 text-xs" [attr.aria-label]="'Tipo de ' + (f.nombre || 'criterio')"
                            [class.text-destructive]="f.tipo === 'GRAVE'"
                            [ngModel]="f.tipo" (ngModelChange)="editar(i, { tipo: $event })">
                      @for (t of tiposCriterio; track t.valor) { <option [value]="t.valor">{{ t.texto }}</option> }
                    </select>
                  </td>
                  <td class="px-2 py-1.5">
                    <div class="flex items-center gap-1">
                      <input class="alma-input h-8 min-w-0 flex-1 text-xs" maxlength="200" aria-label="Nombre del criterio"
                             [class.border-destructive]="!f.nombre.trim()"
                             [ngModel]="f.nombre" (ngModelChange)="editar(i, { nombre: $event })" />
                      <button type="button" class="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                              [class.text-primary]="!!f.descripcion.trim()"
                              [attr.aria-expanded]="f.abierta" [attr.aria-label]="'Descripción de ' + (f.nombre || 'criterio')"
                              [attr.title]="f.descripcion.trim() ? 'Ver o editar la descripción' : 'Agregar descripción'"
                              (click)="editar(i, { abierta: !f.abierta })">
                        <lucide-icon name="file-text" [size]="14" />
                      </button>
                    </div>
                    @if (f.abierta) {
                      <textarea animate.enter="nova-expande" animate.leave="nova-colapsa"
                                class="alma-input mt-1.5 min-h-20 w-full py-2 text-xs" maxlength="2000"
                                placeholder="Qué evalúa el criterio y cómo se califica"
                                [attr.aria-label]="'Descripción de ' + (f.nombre || 'criterio')"
                                [ngModel]="f.descripcion" (ngModelChange)="editar(i, { descripcion: $event })"></textarea>
                    }
                  </td>
                  <td class="px-2 py-1.5">
                    @if (f.libre) {
                      <div class="flex items-center gap-1">
                        <input class="alma-input h-8 min-w-0 flex-1 font-mono text-xs" maxlength="60" aria-label="Clave del criterio"
                               placeholder="Clave_del_criterio" [class.border-destructive]="!f.clave.trim()"
                               [ngModel]="f.clave" (ngModelChange)="editar(i, { clave: $event })" />
                        @if (claves().length) {
                          <button type="button" class="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                  title="Elegir de la plantilla" aria-label="Elegir la clave de la plantilla de IA"
                                  (click)="editar(i, { libre: false, clave: claves()[0] })">
                            <lucide-icon name="list" [size]="14" />
                          </button>
                        }
                      </div>
                      @if (claves().length && f.clave.trim() && !claves().includes(f.clave.trim())) {
                        <p class="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">No está en la plantilla de IA: este criterio quedará sin respuesta.</p>
                      }
                    } @else {
                      <select class="alma-input h-8 font-mono text-xs" aria-label="Clave del criterio"
                              [ngModel]="f.clave" (ngModelChange)="elegirClave(i, $event)">
                        @for (k of claves(); track k) { <option [value]="k">{{ k }}</option> }
                        <option [value]="otra">Otra clave…</option>
                      </select>
                    }
                  </td>
                  <td class="px-2 py-1.5">
                    <input class="alma-input h-8 text-right text-xs tabular-nums" type="number" min="0" max="100" step="0.05"
                           aria-label="Peso sin acompañamiento" [class.border-destructive]="!pesoValido(f.peso_sin)"
                           [ngModel]="f.peso_sin" (ngModelChange)="editar(i, { peso_sin: aNumero($event) })" />
                  </td>
                  <td class="px-2 py-1.5">
                    <input class="alma-input h-8 text-right text-xs tabular-nums" type="number" min="0" max="100" step="0.05"
                           aria-label="Peso con acompañamiento" [class.border-destructive]="!pesoValido(f.peso_con)"
                           [ngModel]="f.peso_con" (ngModelChange)="editar(i, { peso_con: aNumero($event) })" />
                  </td>
                  <td class="px-2 py-1.5">
                    <button type="button" class="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            [attr.aria-label]="'Quitar ' + (f.nombre || 'criterio')" (click)="quitar(i)">
                      <lucide-icon name="trash-2" [size]="14" />
                    </button>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="px-3 py-6 text-center text-muted-foreground">La matriz no tiene criterios.</td></tr>
              }
            </tbody>
            <tfoot class="border-t border-border/70 bg-[var(--surface-sunken)]">
              <tr>
                <td colspan="4" class="px-2 py-2">
                  <button type="button" class="text-xs font-medium text-primary hover:underline disabled:opacity-40"
                          [disabled]="filas().length >= maxCriterios" (click)="agregar()">
                    + Agregar criterio
                  </button>
                  <span class="ml-3 text-[11px] text-muted-foreground">{{ filas().length }} de {{ maxCriterios }} · {{ graves() }} graves</span>
                </td>
                <td class="px-2 py-2 text-right font-semibold tabular-nums" [class.text-amber-700]="totales().sin !== 5" [attr.title]="'Total sin acompañamiento'">
                  {{ numero(totales().sin) }}
                </td>
                <td class="px-2 py-2 text-right font-semibold tabular-nums" [class.text-amber-700]="totales().con !== 5" [attr.title]="'Total con acompañamiento'">
                  {{ numero(totales().con) }}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        @if (totales().sin !== 5 || totales().con !== 5) {
          <p class="flex items-start gap-2 rounded-xl px-3 py-2 text-xs" [class]="claseAviso">
            <lucide-icon name="alert-triangle" [size]="14" class="mt-0.5 shrink-0" />
            <span>
              La nota se calcula sobre 5: hoy los pesos suman {{ numero(totales().sin) }} sin acompañamiento y {{ numero(totales().con) }} con acompañamiento.
              Puedes guardarla así, pero la nota máxima no será 5.
            </span>
          </p>
        }
        <p class="text-[11px] text-muted-foreground">
          Un criterio «Grave» en «No» cuenta como error grave. Peso 0 = el criterio no suma en ese escenario.
          El escenario sale de «¿Se puede autogestionar?» del caso.
        </p>

        <!-- Autogestión → escenario -->
        <details class="rounded-xl border border-border/70 bg-[var(--surface-sunken)] px-4 py-2 text-xs">
          <summary class="cursor-pointer font-medium text-foreground">Escenario según «¿Se puede autogestionar?» ({{ autogestion().length }})</summary>
          <div class="mt-2 space-y-1.5">
            @for (p of autogestion(); track $index; let i = $index) {
              <div class="flex items-center gap-2">
                <input class="alma-input h-8 w-40 text-xs" maxlength="60" aria-label="Valor de «¿Se puede autogestionar?»"
                       [ngModel]="p.valor" (ngModelChange)="editarPar(i, { valor: $event })" />
                <span class="text-muted-foreground">→</span>
                <select class="alma-input h-8 w-52 text-xs" aria-label="Escenario" [ngModel]="p.escenario" (ngModelChange)="editarPar(i, { escenario: $event })">
                  <option value="SIN">Sin acompañamiento</option>
                  <option value="CON">Con acompañamiento</option>
                </select>
                <button type="button" class="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        aria-label="Quitar este valor" (click)="quitarPar(i)">
                  <lucide-icon name="trash-2" [size]="14" />
                </button>
              </div>
            }
            <button type="button" class="text-xs font-medium text-primary hover:underline" (click)="agregarPar()">+ Agregar valor</button>
            <p class="text-[11px] text-muted-foreground">Se compara sin mayúsculas ni tildes. Un valor que no esté aquí va al escenario sin acompañamiento, con una observación.</p>
          </div>
        </details>

        @if (errores().length || errorGuardar()) {
          <ul class="space-y-1 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
            @if (errorGuardar(); as e) { <li class="font-semibold">{{ e }}</li> }
            @for (e of errores(); track e) { <li>{{ e }}</li> }
          </ul>
        }
        @if (avisosServidor().length) {
          <ul class="space-y-1 rounded-xl px-3 py-2 text-xs" [class]="claseAviso">
            @for (a of avisosServidor(); track a) { <li>{{ a }}</li> }
          </ul>
        }

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm"
                  [disabled]="guardando() || !!errores().length || (!cambiada() && m.revisada)" (click)="guardar()">
            <lucide-icon [name]="guardando() ? 'loader-2' : 'save'" [size]="15" [class.animate-spin]="guardando()" />
            {{ cambiada() || m.revisada ? 'Guardar como versión ' + (m.version + 1) : 'Confirmar como revisada' }}
          </button>
          <button type="button" class="alma-btn alma-btn-ghost h-9 w-auto whitespace-nowrap rounded-xl px-3 text-sm" [disabled]="!cambiada()" (click)="descartar()">
            Descartar cambios
          </button>
          @if (conflicto()) {
            <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" (click)="recargar()">
              <lucide-icon name="refresh-cw" [size]="14" /> Cargar la versión vigente
            </button>
          }
          <span class="flex-1"></span>
          <label class="alma-btn alma-btn-outline h-9 cursor-pointer rounded-xl text-sm" [class.opacity-50]="importando()">
            <lucide-icon [name]="importando() ? 'loader-2' : 'upload'" [size]="14" [class.animate-spin]="importando()" /> Importar Excel
            <input type="file" accept=".xlsx,.xlsm" class="sr-only" [disabled]="importando()" (change)="elegirArchivo($event)" />
          </label>
          <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" [disabled]="exportando()" (click)="exportar()">
            <lucide-icon [name]="exportando() ? 'loader-2' : 'download'" [size]="14" [class.animate-spin]="exportando()" /> Exportar Excel
          </button>
        </div>

        <!-- Vista previa de la importación -->
        @if (importacion(); as imp) {
          <div animate.enter="nova-expande" animate.leave="nova-colapsa" class="space-y-3 rounded-2xl border border-primary/40 bg-[var(--surface-sunken)] p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-xs font-semibold text-foreground">
                Vista previa de «{{ archivo()?.name }}» · {{ imp.criterios.length }} criterios (aún no se guarda nada)
              </h4>
              @if (imp.hojas.length > 1) {
                <label class="flex items-center gap-2 text-xs text-foreground">
                  Hoja
                  <select class="alma-input h-8 w-48 text-xs" [ngModel]="imp.hoja" (ngModelChange)="cambiarHoja($event)" [disabled]="importando()">
                    @for (h of imp.hojas; track h) { <option [value]="h">{{ h }}</option> }
                  </select>
                </label>
              }
            </div>
            @if (imp.avisos.length) {
              <ul class="space-y-1 rounded-xl px-3 py-2 text-xs" [class]="claseAviso">
                @for (a of imp.avisos; track a) { <li>{{ a }}</li> }
              </ul>
            }
            <div class="max-h-80 overflow-auto rounded-xl border border-border/70">
              <table class="w-full text-xs">
                <thead class="sticky top-0 bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
                  <tr><th class="px-2 py-1.5">Tipo</th><th class="px-2 py-1.5">Criterio</th><th class="px-2 py-1.5">Clave</th><th class="px-2 py-1.5 text-right">Sin</th><th class="px-2 py-1.5 text-right">Con</th></tr>
                </thead>
                <tbody>
                  @for (c of imp.criterios; track $index) {
                    <tr class="border-t border-border/50">
                      <td class="px-2 py-1.5">{{ c.tipo === 'GRAVE' ? 'Grave' : 'Calidad' }}</td>
                      <td class="px-2 py-1.5 text-foreground">{{ c.nombre }}</td>
                      <td class="px-2 py-1.5 font-mono" [class.text-amber-700]="!claves().includes(c.clave)">{{ c.clave || '—' }}</td>
                      <td class="px-2 py-1.5 text-right tabular-nums">{{ numero(c.peso_sin) }}</td>
                      <td class="px-2 py-1.5 text-right tabular-nums">{{ numero(c.peso_con) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm" [disabled]="!imp.criterios.length" (click)="aplicarImportacion(imp)">
                <lucide-icon name="check" [size]="15" /> Pasar a la tabla
              </button>
              <button type="button" class="alma-btn alma-btn-ghost h-9 w-auto rounded-xl px-3 text-sm" (click)="importacion.set(null)">Descartar</button>
            </div>
            <p class="text-[11px] text-muted-foreground">Al pasarla a la tabla reemplaza los criterios en edición; revísalos y guarda para crear la versión.</p>
          </div>
        }

        <!-- Historial -->
        <details class="text-xs" (toggle)="alAbrirHistorial($event)">
          <summary class="cursor-pointer font-medium text-foreground">
            <lucide-icon name="history" [size]="13" class="mr-1 inline-block align-[-2px]" /> Historial de versiones
          </summary>
          @if (cargandoVersiones()) {
            <p class="mt-2 text-muted-foreground">Cargando…</p>
          } @else {
            <ul class="mt-2 divide-y divide-border/60">
              @for (x of versiones(); track x.id) {
                <li class="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span class="text-muted-foreground">
                    <span class="font-semibold text-foreground">v{{ x.version }}</span>
                    @if (x.id === m.id) { <span class="ml-1 alma-badge bg-primary/10 text-primary">Vigente</span> }
                    · {{ x.n_criterios }} criterios · {{ x.creado_por ?? 'sistema' }} · {{ fecha(x.creado_en) }}
                    @if (x.origen) { · {{ x.origen }} }
                    @if (!x.revisada) { · <span class="text-amber-700 dark:text-amber-400">sin revisar</span> }
                  </span>
                  <span class="flex gap-3">
                    <button type="button" class="inline-flex items-center gap-1 font-medium text-primary hover:underline" (click)="ver(x)">
                      <lucide-icon name="eye" [size]="12" /> Ver
                    </button>
                    @if (x.id !== m.id) {
                      <button type="button" class="inline-flex items-center gap-1 font-medium text-primary hover:underline" [disabled]="guardando()" (click)="restaurar(x)">
                        <lucide-icon name="rotate-ccw" [size]="12" /> Restaurar
                      </button>
                    }
                  </span>
                </li>
              } @empty {
                <li class="py-1.5 text-muted-foreground">Sin versiones.</li>
              }
            </ul>
          }
        </details>

        @if (vista(); as v) {
          <div animate.enter="nova-expande" animate.leave="nova-colapsa" class="space-y-2 rounded-2xl border border-border/70 bg-[var(--surface-sunken)] p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-xs font-semibold text-foreground">Versión {{ v.version }} · {{ v.creado_por ?? 'sistema' }} · {{ fecha(v.creado_en) }}</h4>
              <div class="flex gap-2">
                <button type="button" class="alma-btn alma-btn-outline h-8 rounded-lg text-xs" (click)="cargarEnEditor(v)">Cargar en el editor</button>
                <button type="button" class="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Cerrar la versión" (click)="vista.set(null)">
                  <lucide-icon name="x" [size]="14" />
                </button>
              </div>
            </div>
            <div class="max-h-80 overflow-auto rounded-xl border border-border/70">
              <table class="w-full text-xs">
                <thead class="sticky top-0 bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
                  <tr><th class="px-2 py-1.5">Tipo</th><th class="px-2 py-1.5">Criterio</th><th class="px-2 py-1.5">Clave</th><th class="px-2 py-1.5 text-right">Sin</th><th class="px-2 py-1.5 text-right">Con</th></tr>
                </thead>
                <tbody>
                  @for (c of v.criterios; track $index) {
                    <tr class="border-t border-border/50">
                      <td class="px-2 py-1.5">{{ c.tipo === 'GRAVE' ? 'Grave' : 'Calidad' }}</td>
                      <td class="px-2 py-1.5 text-foreground">{{ c.nombre }}</td>
                      <td class="px-2 py-1.5 font-mono">{{ c.clave }}</td>
                      <td class="px-2 py-1.5 text-right tabular-nums">{{ numero(c.peso_sin) }}</td>
                      <td class="px-2 py-1.5 text-right tabular-nums">{{ numero(c.peso_con) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        }
      }
    </div>
  `,
})
export class PonderacionMatricesComponent {
  private readonly api = inject(MonitorIaCasosApi);
  private readonly toast = inject(ToastService);

  protected readonly fecha = fecha;
  protected readonly numero = numero;
  protected readonly etiquetaFlujo = ETIQUETA_FLUJO;
  protected readonly claseAviso = CLASE_AVISO;
  protected readonly claseGrave = CLASE_GRAVE;
  protected readonly maxCriterios = MAX_CRITERIOS;
  protected readonly otra = OTRA;
  protected readonly tiposCriterio: ReadonlyArray<{ valor: TipoCriterioMatriz; texto: string }> = [
    { valor: 'CALIDAD', texto: 'Calidad' },
    { valor: 'GRAVE', texto: 'Grave' },
  ];
  protected readonly grupos = (['CORREO', 'CHAT'] as Flujo[]).map((flujo) => ({
    flujo,
    tipos: TIPOS_MATRIZ.filter((t) => t.flujo === flujo),
  }));

  protected readonly tipo = signal<TipoMatriz>('correo_clientes');
  protected readonly resumen = signal<MatrizResumen[]>([]);
  protected readonly matriz = signal<Matriz | null>(null);
  protected readonly filas = signal<Fila[]>([]);
  protected readonly autogestion = signal<ParAutogestion[]>([]);
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly errorGuardar = signal<string | null>(null);
  protected readonly erroresServidor = signal<string[]>([]);
  protected readonly avisosServidor = signal<string[]>([]);
  protected readonly conflicto = signal(false);
  /** Origen que se manda al guardar (p. ej. «excel» si los criterios vinieron de un archivo). */
  private origen: string | undefined;

  protected readonly archivo = signal<File | null>(null);
  protected readonly importacion = signal<ImportacionMatriz | null>(null);
  protected readonly importando = signal(false);
  protected readonly exportando = signal(false);

  protected readonly versiones = signal<VersionMatriz[]>([]);
  protected readonly cargandoVersiones = signal(false);
  private historialAbierto = false;
  protected readonly vista = signal<Matriz | null>(null);

  /** Claves de criterio de la plantilla de IA de cada flujo (para el select de clave). */
  private readonly clavesPorFlujo = signal<Partial<Record<Flujo, string[]>>>({});
  protected readonly claves = computed(() => this.clavesPorFlujo()[infoMatriz(this.tipo()).flujo] ?? []);

  protected readonly criterios = computed<CriterioMatriz[]>(() =>
    this.filas().map((f) => ({
      clave: f.clave.trim(),
      nombre: f.nombre.trim(),
      descripcion: f.descripcion.trim(),
      tipo: f.tipo,
      peso_sin: f.peso_sin,
      peso_con: f.peso_con,
    })),
  );

  protected readonly autogestionDatos = computed(() => {
    const salida: Record<string, EscenarioMatriz> = {};
    for (const p of this.autogestion()) {
      const v = p.valor.trim();
      if (v) salida[v] = p.escenario;
    }
    return salida;
  });

  protected readonly totales = computed(() => ({
    sin: sumar(this.filas().map((f) => f.peso_sin)),
    con: sumar(this.filas().map((f) => f.peso_con)),
  }));

  protected readonly graves = computed(() => this.filas().filter((f) => f.tipo === 'GRAVE').length);

  /** Misma validación que el backend (matrices.validar), para no mandar algo que va a rechazar. */
  protected readonly errores = computed(() => {
    const crit = this.criterios();
    const errores: string[] = [];
    if (!crit.length) errores.push('Agrega al menos un criterio.');
    if (crit.length > MAX_CRITERIOS) errores.push(`La matriz admite máximo ${MAX_CRITERIOS} criterios.`);
    if (crit.some((c) => !c.nombre)) errores.push('Todos los criterios necesitan nombre.');
    if (crit.some((c) => !c.clave)) errores.push('Todos los criterios necesitan clave.');
    const repetidos = (lista: string[]) => [...new Set(lista.filter((x, i) => x && lista.indexOf(x) !== i))];
    const nombres = repetidos(crit.map((c) => c.nombre.toLowerCase()));
    if (nombres.length) errores.push(`Hay criterios con el mismo nombre: ${nombres.join(', ')}.`);
    const claves = repetidos(crit.map((c) => c.clave));
    if (claves.length) errores.push(`Hay criterios con la misma clave: ${claves.join(', ')}.`);
    if (crit.some((c) => !this.pesoValido(c.peso_sin) || !this.pesoValido(c.peso_con))) errores.push('Los pesos van de 0 a 100.');
    if (crit.length && this.totales().sin <= 0) errores.push('Los pesos sin acompañamiento deben sumar más de 0.');
    if (crit.length && this.totales().con <= 0) errores.push('Los pesos con acompañamiento deben sumar más de 0.');
    return [...errores, ...this.erroresServidor()];
  });

  protected readonly cambiada = computed(() => {
    const m = this.matriz();
    if (!m) return false;
    const actual = JSON.stringify({ c: this.criterios(), a: this.autogestionDatos() });
    const original = JSON.stringify({ c: m.criterios.map(normalizar), a: m.autogestion ?? {} });
    return actual !== original;
  });

  constructor() {
    void this.cargarResumen();
    void this.cargarMatriz();
  }

  protected resumenDe(tipo: TipoMatriz): MatrizResumen | undefined {
    return this.resumen().find((r) => r.tipo === tipo);
  }

  private async cargarResumen(): Promise<void> {
    try {
      this.resumen.set(await this.api.matrices());
    } catch {
      /* el selector funciona sin el resumen */
    }
  }

  private async cargarClaves(flujo: Flujo): Promise<void> {
    if (this.clavesPorFlujo()[flujo]) return;
    try {
      const p = await this.api.plantilla(flujo);
      this.clavesPorFlujo.update((m) => ({ ...m, [flujo]: p.vigente.criterios.map((c) => c.clave) }));
    } catch {
      this.clavesPorFlujo.update((m) => ({ ...m, [flujo]: [] }));
    }
    // Una clave que no esté en la plantilla se edita como texto libre.
    const claves = this.claves();
    this.filas.update((filas) => filas.map((f) => ({ ...f, libre: !claves.includes(f.clave) })));
  }

  private async cargarMatriz(): Promise<void> {
    const tipo = this.tipo();
    this.cargando.set(true);
    this.limpiarMensajes();
    this.importacion.set(null);
    this.vista.set(null);
    try {
      const [m] = await Promise.all([this.api.matriz(tipo), this.cargarClaves(infoMatriz(tipo).flujo)]);
      if (tipo !== this.tipo()) return;
      this.aplicar(m);
      if (this.historialAbierto) void this.cargarVersiones();
      else this.versiones.set([]);
    } catch (e) {
      this.toast.error('No se pudo cargar la matriz', e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private aplicar(m: Matriz): void {
    this.matriz.set(m);
    this.conflicto.set(false);
    this.origen = undefined;
    this.cargarEnFilas(m.criterios, m.autogestion ?? {});
  }

  private cargarEnFilas(criterios: CriterioMatriz[], autogestion: Record<string, EscenarioMatriz> | null): void {
    const claves = this.claves();
    this.filas.set(
      criterios.map((c) => {
        const n = normalizar(c);
        return { ...n, uid: siguienteUid++, libre: !claves.includes(n.clave), abierta: false };
      }),
    );
    if (autogestion) {
      this.autogestion.set(Object.entries(autogestion).map(([valor, escenario]) => ({ valor, escenario })));
    }
  }

  private limpiarMensajes(): void {
    this.errorGuardar.set(null);
    this.erroresServidor.set([]);
    this.avisosServidor.set([]);
  }

  protected elegir(tipo: TipoMatriz): void {
    if (tipo === this.tipo()) return;
    if (this.cambiada() && !confirm('Hay cambios sin guardar en esta matriz. ¿Descartarlos?')) return;
    this.tipo.set(tipo);
    void this.cargarMatriz();
  }

  // ── edición ──────────────────────────────────────────────────────────────

  protected editar(i: number, cambio: Partial<Fila>): void {
    this.erroresServidor.set([]);
    this.filas.update((filas) => filas.map((f, j) => (j === i ? { ...f, ...cambio } : f)));
  }

  protected elegirClave(i: number, valor: string): void {
    if (valor === OTRA) this.editar(i, { libre: true, clave: '' });
    else this.editar(i, { clave: valor });
  }

  protected aNumero(valor: unknown): number {
    return valor === '' || valor === null || valor === undefined ? 0 : Number(valor);
  }

  protected pesoValido(peso: number): boolean {
    return typeof peso === 'number' && !isNaN(peso) && peso >= 0 && peso <= 100;
  }

  protected agregar(): void {
    const claves = this.claves();
    const usadas = new Set(this.filas().map((f) => f.clave));
    const libre = claves.find((k) => !usadas.has(k));
    this.filas.update((filas) => [
      ...filas,
      {
        uid: siguienteUid++,
        clave: libre ?? '',
        nombre: '',
        descripcion: '',
        tipo: 'CALIDAD',
        peso_sin: 0,
        peso_con: 0,
        libre: !libre,
        abierta: false,
      },
    ]);
  }

  protected quitar(i: number): void {
    const f = this.filas()[i];
    if (f?.nombre.trim() && !confirm(`¿Quitar el criterio «${f.nombre.trim()}» de la matriz?`)) return;
    this.filas.update((filas) => filas.filter((_, j) => j !== i));
  }

  protected mover(i: number, delta: number): void {
    const filas = [...this.filas()];
    const j = i + delta;
    if (j < 0 || j >= filas.length) return;
    [filas[i], filas[j]] = [filas[j], filas[i]];
    this.filas.set(filas);
  }

  protected editarPar(i: number, cambio: Partial<ParAutogestion>): void {
    this.autogestion.update((l) => l.map((p, j) => (j === i ? { ...p, ...cambio } : p)));
  }

  protected agregarPar(): void {
    this.autogestion.update((l) => [...l, { valor: '', escenario: 'SIN' }]);
  }

  protected quitarPar(i: number): void {
    this.autogestion.update((l) => l.filter((_, j) => j !== i));
  }

  protected descartar(): void {
    const m = this.matriz();
    if (!m) return;
    this.limpiarMensajes();
    this.aplicar(m);
  }

  protected recargar(): void {
    void this.cargarMatriz();
    void this.cargarResumen();
  }

  // ── guardar ──────────────────────────────────────────────────────────────

  protected async guardar(): Promise<void> {
    const m = this.matriz();
    if (!m || this.errores().length) return;
    this.guardando.set(true);
    this.limpiarMensajes();
    const datos: MatrizIn = {
      version_base: m.version,
      criterios: this.criterios(),
      autogestion: this.autogestionDatos(),
      ...(this.origen ? { origen: this.origen } : {}),
    };
    try {
      const r = await this.api.guardarMatriz(this.tipo(), datos);
      this.aplicar(r.matriz);
      this.avisosServidor.set(r.avisos ?? []);
      this.toast.show(`Versión ${r.matriz.version} guardada`, 'Se usará al ponderar los próximos casos y al recalcular.');
      void this.cargarResumen();
      if (this.historialAbierto) void this.cargarVersiones();
    } catch (e) {
      if (e instanceof ErrorMatriz) {
        this.conflicto.set(e.status === 409);
        this.errorGuardar.set(
          e.status === 409 ? `${e.message} Carga la versión vigente para ver sus cambios; perderás lo que editaste.` : e.message,
        );
        this.erroresServidor.set(e.errores.length > 1 ? e.errores.slice(1) : []);
        this.avisosServidor.set(e.avisos);
      } else {
        this.errorGuardar.set(e instanceof Error ? e.message : String(e));
      }
    } finally {
      this.guardando.set(false);
    }
  }

  // ── importar / exportar ──────────────────────────────────────────────────

  protected elegirArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    if (!/\.(xlsx|xlsm)$/i.test(archivo.name)) {
      this.toast.error('Archivo no válido', 'Elige un Excel .xlsx o .xlsm.');
      return;
    }
    if (archivo.size > MAX_ARCHIVO) {
      this.toast.error('Archivo muy grande', 'El máximo es 10 MB.');
      return;
    }
    this.archivo.set(archivo);
    void this.leerArchivo();
  }

  protected cambiarHoja(hoja: string): void {
    void this.leerArchivo(hoja);
  }

  private async leerArchivo(hoja?: string): Promise<void> {
    const archivo = this.archivo();
    if (!archivo) return;
    this.importando.set(true);
    try {
      this.importacion.set(await this.api.importarMatriz(this.tipo(), archivo, hoja));
    } catch (e) {
      this.toast.error('No se pudo leer el Excel', e instanceof Error ? e.message : String(e));
    } finally {
      this.importando.set(false);
    }
  }

  protected aplicarImportacion(imp: ImportacionMatriz): void {
    if (this.cambiada() && !confirm('La tabla tiene cambios sin guardar. ¿Reemplazarlos con el Excel?')) return;
    this.limpiarMensajes();
    this.cargarEnFilas(imp.criterios, imp.autogestion);
    this.origen = 'excel';
    this.importacion.set(null);
    this.toast.show('Criterios del Excel en la tabla', 'Revísalos y guarda para crear la versión.');
  }

  protected async exportar(): Promise<void> {
    this.exportando.set(true);
    try {
      const { blob, nombre } = await this.api.exportarMatriz(this.tipo());
      descargar(blob, nombre);
    } catch (e) {
      this.toast.error('No se pudo exportar', e instanceof Error ? e.message : String(e));
    } finally {
      this.exportando.set(false);
    }
  }

  // ── versiones ────────────────────────────────────────────────────────────

  protected alAbrirHistorial(evento: Event): void {
    this.historialAbierto = (evento.target as HTMLDetailsElement).open;
    if (this.historialAbierto && !this.versiones().length) void this.cargarVersiones();
  }

  private async cargarVersiones(): Promise<void> {
    this.cargandoVersiones.set(true);
    try {
      const lista = await this.api.versionesMatriz(this.tipo());
      this.versiones.set([...lista].sort((a, b) => b.version - a.version));
    } catch (e) {
      this.toast.error('No se pudo cargar el historial', e instanceof Error ? e.message : String(e));
    } finally {
      this.cargandoVersiones.set(false);
    }
  }

  protected async ver(x: VersionMatriz): Promise<void> {
    try {
      this.vista.set(await this.api.versionMatriz(this.tipo(), x.id));
    } catch (e) {
      this.toast.error('No se pudo cargar la versión', e instanceof Error ? e.message : String(e));
    }
  }

  protected cargarEnEditor(v: Matriz): void {
    if (this.cambiada() && !confirm('La tabla tiene cambios sin guardar. ¿Reemplazarlos con esta versión?')) return;
    this.limpiarMensajes();
    this.cargarEnFilas(v.criterios, v.autogestion);
    this.origen = undefined;
    this.vista.set(null);
    this.toast.show(`Versión ${v.version} en el editor`, 'Guárdala para dejarla vigente.');
  }

  protected async restaurar(x: VersionMatriz): Promise<void> {
    if (this.cambiada() && !confirm('Hay cambios sin guardar que se perderán. ¿Continuar?')) return;
    if (!confirm(`¿Dejar vigente el contenido de la versión ${x.version}? Se creará una versión nueva.`)) return;
    this.guardando.set(true);
    try {
      const m = await this.api.restaurarMatriz(this.tipo(), x.id);
      this.limpiarMensajes();
      this.aplicar(m);
      this.vista.set(null);
      this.toast.show(`Versión ${x.version} restaurada`, `Quedó vigente como versión ${m.version}.`);
      void this.cargarResumen();
      void this.cargarVersiones();
    } catch (e) {
      this.toast.error('No se pudo restaurar', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardando.set(false);
    }
  }
}

function normalizar(c: CriterioMatriz): CriterioMatriz {
  return {
    clave: (c.clave ?? '').trim(),
    nombre: (c.nombre ?? '').trim(),
    descripcion: (c.descripcion ?? '').trim(),
    tipo: c.tipo === 'GRAVE' ? 'GRAVE' : 'CALIDAD',
    peso_sin: Number(c.peso_sin) || 0,
    peso_con: Number(c.peso_con) || 0,
  };
}
