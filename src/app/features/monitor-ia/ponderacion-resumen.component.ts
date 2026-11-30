// Resumen de la ponderación de una campaña de casos: indicadores, nota por analista y el
// estado del envío a Qualtrics, con las acciones de quien gestiona la campaña: recalcular
// la nota con las matrices vigentes, enviar a Qualtrics (los que falten o reenviar todos)
// y verificar que los enviados ya estén en el proyecto.

import { Component, computed, inject, input, output, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { CampanaCasosDetalle, ConfiguracionQualtrics, MonitorIaCasosApi } from './casos.api';
import { CLASE_AVISO, CLASE_GRAVE, CLASE_OK, numero } from './casos.domain';

@Component({
  selector: 'alma-ponderacion-resumen',
  imports: [LucideAngularModule],
  template: `
    <section class="glass space-y-4 rounded-3xl p-5 shadow-[var(--shadow-sm)]">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-bold text-foreground">Nota de calidad</h3>
          <p class="text-xs text-muted-foreground">
            @if (resumen()) {
              Ponderada con la matriz de cada flujo y segmento. Abre un caso para ver el detalle de su nota.
            } @else {
              Esta campaña todavía no tiene nota de calidad.
            }
          </p>
        </div>
        @if (qualtrics()?.proyecto_url; as url) {
          <a [href]="url" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            Abrir en Qualtrics <lucide-icon name="external-link" [size]="12" />
          </a>
        }
      </div>

      @if (resumen(); as r) {
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <div class="rounded-2xl bg-[var(--surface-sunken)] px-3 py-2">
            <p class="text-[11px] text-muted-foreground">Nota promedio</p>
            <p class="text-lg font-bold tabular-nums text-foreground">{{ numero(r.nota_promedio) }}</p>
          </div>
          <div class="rounded-2xl bg-[var(--surface-sunken)] px-3 py-2">
            <p class="text-[11px] text-muted-foreground">Porcentaje promedio</p>
            <p class="text-lg font-bold tabular-nums text-foreground">{{ numero(r.porcentaje_promedio, ' %') }}</p>
          </div>
          <div class="rounded-2xl bg-[var(--surface-sunken)] px-3 py-2" [attr.title]="r.incompletos + ' sin nota porque les falta la respuesta de algún criterio'">
            <p class="text-[11px] text-muted-foreground">Con nota</p>
            <p class="text-lg font-bold tabular-nums text-foreground">
              {{ r.calificados }}<span class="text-xs font-medium text-muted-foreground"> de {{ r.casos }}</span>
            </p>
            @if (r.incompletos) { <p class="text-[11px] text-amber-700 dark:text-amber-400">{{ r.incompletos }} incompletos</p> }
          </div>
          <div class="rounded-2xl bg-[var(--surface-sunken)] px-3 py-2">
            <p class="text-[11px] text-muted-foreground">Errores graves</p>
            <p class="text-lg font-bold tabular-nums" [class]="r.errores_graves ? 'text-destructive' : 'text-foreground'">{{ r.errores_graves }}</p>
          </div>
          <div class="rounded-2xl bg-[var(--surface-sunken)] px-3 py-2">
            <p class="text-[11px] text-muted-foreground">Cumplen todo</p>
            <p class="text-lg font-bold tabular-nums text-foreground">{{ r.cumplen_todo }}</p>
          </div>
        </div>

        @if (r.por_analista.length) {
          <div class="overflow-x-auto rounded-2xl border border-border/60">
            <table class="w-full text-xs">
              <thead class="bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
                <tr>
                  <th class="px-3 py-2">Analista</th>
                  <th class="px-3 py-2 text-right">Con nota</th>
                  <th class="px-3 py-2 text-right">Incompletos</th>
                  <th class="px-3 py-2 text-right">Nota promedio</th>
                  <th class="px-3 py-2 text-right">%</th>
                  <th class="px-3 py-2 text-right">Mínima</th>
                  <th class="px-3 py-2 text-right">Máxima</th>
                  <th class="px-3 py-2 text-right">Graves</th>
                </tr>
              </thead>
              <tbody>
                @for (a of r.por_analista; track a.propietario) {
                  <tr class="border-t border-border/50">
                    <td class="px-3 py-1.5 text-foreground">{{ a.propietario }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ a.calificados }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums" [class.text-amber-700]="a.incompletos > 0">{{ a.incompletos }}</td>
                    <td class="px-3 py-1.5 text-right font-semibold tabular-nums text-foreground">{{ numero(a.nota_promedio) }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ numero(a.porcentaje_promedio, ' %') }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ numero(a.nota_minima) }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums">{{ numero(a.nota_maxima) }}</td>
                    <td class="px-3 py-1.5 text-right tabular-nums" [class.text-destructive]="a.errores_graves > 0">{{ a.errores_graves }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        <!-- Qualtrics -->
        <div class="flex flex-wrap items-center gap-1.5 text-xs">
          <span class="mr-1 font-medium text-foreground">Qualtrics:</span>
          @for (e of estadosQualtrics(); track e.texto) {
            <span class="alma-badge" [class]="e.clase">
              @if (e.girando) { <lucide-icon name="loader-2" [size]="12" class="mr-1 animate-spin" /> }
              {{ e.texto }} {{ e.valor }}
            </span>
          } @empty {
            <span class="text-muted-foreground">nada enviado todavía.</span>
          }
        </div>
      }

      @if (puedeGestionar()) {
        <div class="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" [disabled]="ocupado() || !terminada()" (click)="recalcular()"
                  [attr.title]="terminada() ? 'Vuelve a calcular la nota con las matrices vigentes; conserva los ajustes manuales.' : 'Disponible cuando termine la calificación con IA.'">
            <lucide-icon [name]="accion() === 'recalcular' ? 'loader-2' : 'calculator'" [size]="14" [class.animate-spin]="accion() === 'recalcular'" /> Recalcular nota
          </button>
          @if (resumen()) {
            <button type="button" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm"
                    [disabled]="ocupado() || !puedeEnviar() || !conteo().porEnviar" [attr.title]="motivoSinEnvio()" (click)="enviar(false)">
              <lucide-icon [name]="accion() === 'enviar' ? 'loader-2' : 'send'" [size]="14" [class.animate-spin]="accion() === 'enviar'" />
              Enviar a Qualtrics @if (conteo().porEnviar) { ({{ conteo().porEnviar }}) }
            </button>
            @if (conteo().calificados && conteo().porEnviar !== conteo().calificados) {
              <button type="button" class="alma-btn alma-btn-ghost h-9 w-auto rounded-xl px-3 text-sm" [disabled]="ocupado() || !puedeEnviar()" (click)="enviar(true)">
                <lucide-icon name="repeat" [size]="14" /> Reenviar todos ({{ conteo().calificados }})
              </button>
            }
            @if (conteo().enviados) {
              <button type="button" class="alma-btn alma-btn-outline h-9 rounded-xl text-sm" [disabled]="ocupado() || conteo().enviando > 0" (click)="verificar()"
                      title="Consulta en Qualtrics si los casos enviados ya están en el proyecto.">
                <lucide-icon [name]="accion() === 'verificar' ? 'loader-2' : 'check-circle-2'" [size]="14" [class.animate-spin]="accion() === 'verificar'" /> Verificar ({{ conteo().enviados }})
              </button>
            }
            @if (motivoSinEnvio(); as m) { <span class="text-[11px] text-muted-foreground">{{ m }}</span> }
          }
        </div>
      }
    </section>
  `,
})
export class PonderacionResumenComponent {
  private readonly api = inject(MonitorIaCasosApi);
  private readonly toast = inject(ToastService);

  readonly campana = input.required<CampanaCasosDetalle>();
  readonly qualtrics = input<ConfiguracionQualtrics | null>(null);
  readonly puedeGestionar = input(false);
  /** Se pidió algo que corre en segundo plano: el detalle recarga y sigue consultando un rato. */
  readonly cambio = output<{ seguir: boolean }>();

  protected readonly numero = numero;
  protected readonly accion = signal<'recalcular' | 'enviar' | 'verificar' | null>(null);
  protected readonly ocupado = computed(() => this.accion() !== null);

  protected readonly resumen = computed(() => this.campana().ponderacion_resumen ?? null);
  protected readonly terminada = computed(() => ['TERMINADA', 'ERROR'].includes(this.campana().estado));

  /** Conteos con los casos de ahora (para la confirmación y los botones). */
  protected readonly conteo = computed(() => {
    const calificados = this.campana().casos.filter((x) => x.ponderacion?.estado === 'CALIFICADO');
    const estado = (x: (typeof calificados)[number]) => x.qualtrics?.estado ?? null;
    return {
      calificados: calificados.length,
      porEnviar: calificados.filter((x) => !['ENVIADO', 'VERIFICADO', 'ENVIANDO'].includes(estado(x) ?? '')).length,
      enviados: calificados.filter((x) => estado(x) === 'ENVIADO').length,
      enviando: this.campana().casos.filter((x) => x.qualtrics?.estado === 'ENVIANDO').length,
    };
  });

  protected readonly puedeEnviar = computed(() => !!this.qualtrics()?.configurada && this.terminada() && !this.conteo().enviando);

  protected readonly motivoSinEnvio = computed(() => {
    if (!this.qualtrics()?.configurada) return 'Qualtrics no está configurado: pídeselo al administrador de Monitor-IA.';
    if (!this.terminada()) return 'Disponible cuando termine la calificación con IA.';
    if (this.conteo().enviando) return 'Hay un envío en curso.';
    if (this.conteo().calificados && !this.conteo().porEnviar) return 'Todos los casos con nota ya están en Qualtrics.';
    return null;
  });

  protected readonly estadosQualtrics = computed(() => {
    const q = this.resumen()?.qualtrics;
    if (!q) return [];
    const muted = 'bg-muted text-muted-foreground';
    return [
      { texto: 'Pendientes', valor: q.pendientes, clase: muted, girando: false },
      { texto: 'Enviando', valor: q.enviando, clase: CLASE_AVISO, girando: true },
      { texto: 'Enviados', valor: q.enviados, clase: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', girando: false },
      { texto: 'Verificados', valor: q.verificados, clase: CLASE_OK, girando: false },
      { texto: 'Con error', valor: q.errores, clase: CLASE_GRAVE, girando: false },
      { texto: 'Desactualizados', valor: q.desactualizados, clase: CLASE_AVISO, girando: false },
    ].filter((e) => e.valor > 0);
  });

  private async ejecutar(
    cual: 'recalcular' | 'enviar' | 'verificar',
    fn: () => Promise<string>,
    seguir: boolean,
  ): Promise<void> {
    this.accion.set(cual);
    try {
      const mensaje = await fn();
      this.toast.show(mensaje);
      this.cambio.emit({ seguir });
    } catch (e) {
      this.toast.error('No se pudo completar la acción', e instanceof Error ? e.message : String(e));
    } finally {
      this.accion.set(null);
    }
  }

  protected recalcular(): Promise<void> {
    if (!confirm('¿Recalcular la nota de los casos calificados con las matrices vigentes? Se conservan los ajustes manuales.')) {
      return Promise.resolve();
    }
    return this.ejecutar(
      'recalcular',
      async () => {
        const r = await this.api.ponderar(this.campana().id);
        return r.ponderados === 1 ? 'Se recalculó la nota de 1 caso' : `Se recalculó la nota de ${r.ponderados} casos`;
      },
      false,
    );
  }

  protected enviar(reenviar: boolean): Promise<void> {
    const c = this.conteo();
    const n = reenviar ? c.calificados : c.porEnviar;
    const casos = n === 1 ? '1 caso' : `${n} casos`;
    const pregunta = reenviar
      ? `¿Reenviar a Qualtrics los ${casos} con nota? Los que ya estaban se actualizan con la nota de ahora.`
      : `¿Enviar a Qualtrics ${casos} con nota que aún no están allá?`;
    if (!confirm(pregunta)) return Promise.resolve();
    return this.ejecutar(
      'enviar',
      async () => {
        const r = await this.api.enviarQualtrics(this.campana().id, reenviar ? { reenviar: true } : {});
        return r.en_cola === 1 ? 'Enviando 1 caso a Qualtrics' : `Enviando ${r.en_cola} casos a Qualtrics`;
      },
      true,
    );
  }

  protected verificar(): Promise<void> {
    return this.ejecutar(
      'verificar',
      async () => {
        const r = await this.api.verificarQualtrics(this.campana().id);
        return r.en_cola === 1 ? 'Verificando 1 caso en Qualtrics' : `Verificando ${r.en_cola} casos en Qualtrics`;
      },
      true,
    );
  }
}
