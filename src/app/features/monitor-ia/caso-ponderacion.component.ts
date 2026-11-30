// Nota de un caso en el detalle de la campaña: matriz y escenario usados, cada criterio con
// la respuesta de la IA, el ajuste manual y los puntos, observaciones e historial de cambios.
// Quien gestiona la campaña (terminada o con error) puede ajustar respuestas y el segmento;
// los cambios se guardan juntos con un motivo y quedan en el historial.

import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { Caso, MonitorIaCasosApi, PonderacionCasoIn, RespuestaPonderacion, Segmento } from './casos.api';
import {
  CLASE_GRAVE,
  textoSegmento,
  claseRespuesta,
  describirCambios,
  estadoQualtrics,
  numero,
  textoEscenario,
} from './casos.domain';
import { fecha } from './monitor-ia.domain';

type SegmentoElegido = Segmento | 'AUTO';

const OPCIONES: ReadonlyArray<{ valor: RespuestaPonderacion; texto: string }> = [
  { valor: 'Si', texto: 'Sí' },
  { valor: 'No', texto: 'No' },
  { valor: 'N/A', texto: 'N/A' },
];

@Component({
  selector: 'alma-caso-ponderacion',
  imports: [FormsModule, LucideAngularModule],
  template: `
    @if (caso().ponderacion; as p) {
      <div class="space-y-3 rounded-2xl border border-border/70 bg-background/60 p-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Ponderación de calidad</p>
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
              <span class="alma-badge bg-muted text-foreground" [attr.title]="p.segmento_manual ? 'Fijado a mano' : 'Según «Responder a»'">
                {{ textoSegmento(p.segmento) }}@if (p.segmento_manual) { · a mano }
              </span>
              <span class="alma-badge bg-muted text-foreground">{{ p.nombre_matriz }} · v{{ p.matriz_version }}</span>
              <span class="alma-badge bg-muted text-foreground">{{ textoEscenario(p.escenario) }}</span>
              @if (p.estado === 'INCOMPLETO') {
                <span class="alma-badge bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Incompleto</span>
              }
            </div>
          </div>
          <div class="text-right">
            @if (p.nota !== null) {
              <p class="text-2xl font-bold tabular-nums text-foreground">
                {{ numero(p.nota) }}<span class="text-sm font-medium text-muted-foreground"> / {{ numero(p.nota_maxima) }}</span>
              </p>
              <p class="text-xs tabular-nums text-muted-foreground">
                {{ numero(p.porcentaje, ' %') }}
                @if (p.errores_graves) {
                  · <span class="font-semibold text-destructive">{{ p.errores_graves }} {{ p.errores_graves === 1 ? 'error grave' : 'errores graves' }}</span>
                }
              </p>
            } @else {
              <p class="text-sm font-semibold text-muted-foreground">Sin nota</p>
            }
          </div>
        </div>

        <!-- Criterios -->
        <div class="overflow-x-auto rounded-xl border border-border/60">
          <table class="w-full text-xs">
            <thead class="bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
              <tr>
                <th class="px-2 py-1.5">Criterio</th>
                <th class="px-2 py-1.5 text-right">Peso</th>
                <th class="px-2 py-1.5">IA</th>
                <th class="px-2 py-1.5">{{ editable() ? 'Ajuste' : 'Ajuste manual' }}</th>
                <th class="px-2 py-1.5">Queda</th>
                <th class="px-2 py-1.5 text-right">Puntos</th>
              </tr>
            </thead>
            <tbody>
              @for (k of p.criterios; track k.clave) {
                <tr class="border-t border-border/50" [class]="tieneBorrador(k.clave) ? 'bg-amber-500/10' : ''">
                  <td class="px-2 py-1.5">
                    <span class="text-foreground">{{ k.nombre }}</span>
                    @if (k.tipo === 'GRAVE') { <span class="alma-badge ml-1" [class]="claseGrave">Grave</span> }
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{{ numero(k.peso) }}</td>
                  <td class="px-2 py-1.5">
                    @if (respuestaIa(k.clave); as r) {
                      <span class="alma-badge" [class]="claseRespuesta(r)">{{ r }}</span>
                    } @else { <span class="text-muted-foreground">—</span> }
                  </td>
                  <td class="px-2 py-1.5">
                    @if (editable()) {
                      <div class="flex items-center gap-1" role="group" [attr.aria-label]="'Ajuste de ' + k.nombre">
                        @for (o of opciones; track o.valor) {
                          <button type="button" class="h-6 rounded-md border px-2 text-[11px] font-medium"
                                  [class]="ajusteDe(k.clave) === o.valor ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground'"
                                  [attr.aria-pressed]="ajusteDe(k.clave) === o.valor" (click)="ajustar(k.clave, o.valor)">{{ o.texto }}</button>
                        }
                        @if (ajusteDe(k.clave)) {
                          <button type="button" class="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                  title="Quitar el ajuste (vuelve la respuesta de la IA)" [attr.aria-label]="'Quitar el ajuste de ' + k.nombre"
                                  (click)="ajustar(k.clave, null)">
                            <lucide-icon name="rotate-ccw" [size]="12" />
                          </button>
                        }
                      </div>
                    } @else if (p.ajustes[k.clave]; as a) {
                      <span class="alma-badge" [class]="claseRespuesta(a)">{{ a }}</span>
                    } @else { <span class="text-muted-foreground">—</span> }
                  </td>
                  <td class="px-2 py-1.5">
                    @if (p.respuestas[k.clave]; as r) {
                      <span class="alma-badge" [class]="claseRespuesta(r)">{{ r }}</span>
                    } @else { <span class="text-muted-foreground">Sin respuesta</span> }
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums" [class.text-destructive]="p.puntos[k.clave] === 0 && k.peso > 0">
                    {{ numero(p.puntos[k.clave]) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (editable()) {
          <div class="flex flex-wrap items-end gap-3 rounded-xl bg-[var(--surface-sunken)] px-3 py-2">
            <label class="space-y-1 text-xs font-medium text-foreground">
              Segmento
              <select class="alma-input h-8 w-44 text-xs" [ngModel]="segmentoElegido()" (ngModelChange)="segmento.set($event)">
                <option value="AUTO">Automático (según «Responder a»)</option>
                <option value="CLIENTES">Clientes</option>
                <option value="COMERCIALES">Comerciales</option>
              </select>
            </label>
            <label class="min-w-[14rem] flex-1 space-y-1 text-xs font-medium text-foreground">
              Motivo del cambio
              <input class="alma-input h-8 text-xs" maxlength="300" placeholder="Por qué ajustas la calificación" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" />
            </label>
            <div class="flex gap-2">
              <button type="button" class="alma-btn alma-btn-primary h-8 rounded-lg px-3 text-xs" [disabled]="guardando() || !hayCambios()" (click)="guardar()">
                <lucide-icon [name]="guardando() ? 'loader-2' : 'save'" [size]="13" [class.animate-spin]="guardando()" /> Guardar y recalcular
              </button>
              <button type="button" class="alma-btn alma-btn-ghost h-8 w-auto rounded-lg px-2.5 text-xs" [disabled]="!hayCambios()" (click)="descartar()">Descartar</button>
            </div>
          </div>
        }

        @if (p.observaciones.length) {
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Observaciones</p>
            <ul class="list-disc space-y-0.5 pl-5 text-xs text-foreground">
              @for (o of p.observaciones; track $index) { <li>{{ o }}</li> }
            </ul>
          </div>
        }

        @if (caso().qualtrics; as q) {
          <p class="flex flex-wrap items-center gap-2 text-xs">
            <span class="text-muted-foreground">Qualtrics:</span>
            <span class="alma-badge" [class]="estadoQualtrics(q.estado).clase">
              @if (estadoQualtrics(q.estado).enCurso) { <lucide-icon name="loader-2" [size]="12" class="mr-1 animate-spin" /> }
              {{ estadoQualtrics(q.estado).texto }}
            </span>
            @if (q.enviado_en) { <span class="text-muted-foreground">{{ fecha(q.enviado_en) }}</span> }
            @if (q.detalle) { <span [class]="q.estado === 'ERROR' ? 'text-destructive' : 'text-muted-foreground'">{{ q.detalle }}</span> }
          </p>
        }

        @if (p.historial.length) {
          <details class="text-xs">
            <summary class="cursor-pointer font-medium text-foreground">
              <lucide-icon name="history" [size]="12" class="mr-1 inline-block align-[-2px]" /> Historial de ajustes ({{ p.historial.length }})
            </summary>
            <ul class="mt-2 divide-y divide-border/60">
              @for (h of p.historial; track $index) {
                <li class="py-1.5">
                  <p class="text-muted-foreground">{{ h.usuario }} · {{ fecha(h.fecha) }}</p>
                  <p class="text-foreground">{{ describirCambios(h.cambios) }}</p>
                  @if (h.motivo) { <p class="italic text-muted-foreground">«{{ h.motivo }}»</p> }
                </li>
              }
            </ul>
          </details>
        }

        <p class="text-[11px] text-muted-foreground">Ponderado {{ fecha(p.ponderado_en) }}</p>
      </div>
    } @else if (caso().estado === 'CALIFICADO') {
      <p class="rounded-xl bg-[var(--surface-sunken)] px-3 py-2 text-xs text-muted-foreground">
        Este caso aún no tiene nota. Usa «Recalcular nota» para ponderarlo con las matrices vigentes.
      </p>
    }
  `,
})
export class CasoPonderacionComponent {
  private readonly api = inject(MonitorIaCasosApi);
  private readonly toast = inject(ToastService);

  readonly caso = input.required<Caso>();
  readonly campanaId = input.required<string>();
  /** Quien gestiona la campaña, con la campaña terminada o con error y el caso calificado. */
  readonly editable = input(false);
  readonly actualizado = output<Caso>();

  protected readonly fecha = fecha;
  protected readonly numero = numero;
  protected readonly textoEscenario = textoEscenario;
  protected readonly claseRespuesta = claseRespuesta;
  protected readonly estadoQualtrics = estadoQualtrics;
  protected readonly describirCambios = describirCambios;
  protected readonly textoSegmento = textoSegmento;
  protected readonly claseGrave = CLASE_GRAVE;
  protected readonly opciones = OPCIONES;

  /** Ajustes que se van a guardar: clave → nuevo valor (null = quitar el ajuste). */
  private readonly borrador = signal<Record<string, RespuestaPonderacion | null>>({});
  protected readonly segmento = signal<SegmentoElegido | null>(null);
  protected readonly motivo = signal('');
  protected readonly guardando = signal(false);

  private readonly segmentoOriginal = computed<SegmentoElegido>(() => {
    const p = this.caso().ponderacion;
    return p?.segmento_manual ? p.segmento : 'AUTO';
  });

  protected readonly segmentoElegido = computed(() => this.segmento() ?? this.segmentoOriginal());

  protected readonly hayCambios = computed(
    () => Object.keys(this.borrador()).length > 0 || this.segmentoElegido() !== this.segmentoOriginal(),
  );

  protected respuestaIa(clave: string): string | undefined {
    return this.caso().resultado?.calificacion_general?.[clave];
  }

  protected tieneBorrador(clave: string): boolean {
    return clave in this.borrador();
  }

  /** El ajuste que se ve: el del borrador si lo hay, si no el guardado. */
  protected ajusteDe(clave: string): RespuestaPonderacion | null {
    const b = this.borrador();
    if (clave in b) return b[clave];
    return this.caso().ponderacion?.ajustes?.[clave] ?? null;
  }

  protected ajustar(clave: string, valor: RespuestaPonderacion | null): void {
    const original = this.caso().ponderacion?.ajustes?.[clave] ?? null;
    this.borrador.update((b) => {
      const nuevo = { ...b };
      if (valor === original) delete nuevo[clave];
      else nuevo[clave] = valor;
      return nuevo;
    });
  }

  protected descartar(): void {
    this.borrador.set({});
    this.segmento.set(null);
    this.motivo.set('');
  }

  protected async guardar(): Promise<void> {
    if (!this.hayCambios()) return;
    const datos: PonderacionCasoIn = {};
    if (Object.keys(this.borrador()).length) datos.respuestas = this.borrador();
    if (this.segmentoElegido() !== this.segmentoOriginal()) datos.segmento = this.segmentoElegido();
    const motivo = this.motivo().trim();
    if (motivo) datos.motivo = motivo;
    this.guardando.set(true);
    try {
      const caso = await this.api.editarPonderacion(this.campanaId(), this.caso().id, datos);
      this.descartar();
      this.actualizado.emit(caso);
      this.toast.show('Calificación ajustada', 'La nota se recalculó con los cambios.');
    } catch (e) {
      this.toast.error('No se pudo guardar el ajuste', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
