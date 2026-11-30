// Regla de segmento de la ponderación: qué casos se califican con la matriz de Comerciales.
// Un caso es COMERCIALES si su «Responder a» cumple estas condiciones (las mismas de los
// filtros de plantilla, comparadas sin mayúsculas ni tildes); si no, es de Clientes.

import { Component, computed, inject, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { CondicionFiltro, MonitorIaCasosApi, ReglaSegmentos } from './casos.api';
import { limpiarCondiciones } from './casos.domain';
import { FiltroCondicionesComponent } from './filtro-condiciones.component';
import { fecha } from './monitor-ia.domain';

@Component({
  selector: 'alma-ponderacion-segmentos',
  imports: [LucideAngularModule, FiltroCondicionesComponent],
  template: `
    <div class="space-y-3">
      <div>
        <h3 class="text-sm font-bold text-foreground">Clientes o comerciales</h3>
        <p class="text-xs text-muted-foreground">
          Define qué casos se ponderan con la matriz de Comerciales. Los demás usan la de Clientes.
          En el detalle de una campaña puedes cambiar el segmento de un caso a mano.
        </p>
      </div>

      @if (regla(); as r) {
        <alma-filtro-condiciones id="comerciales" titulo="Responder a" campo="Responder a" ejemplo="Valor en Salesforce, p. ej. Asesor Comercial"
                                 prefijo="Son comerciales los casos cuyo"
                                 vacio="Sin condiciones: todos los casos se ponderan como Clientes."
                                 [(condiciones)]="condiciones" />
        <p class="text-[11px] text-muted-foreground">
          Basta cumplir <strong>una</strong> de las condiciones positivas y deben cumplirse <strong>todas</strong> las de exclusión.
          Se compara sin mayúsculas ni tildes. El cambio aplica a los casos que se ponderen o recalculen después de guardar.
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="alma-btn alma-btn-primary h-9 rounded-xl px-4 text-sm" [disabled]="guardando() || !cambiada()" (click)="guardar()">
            <lucide-icon [name]="guardando() ? 'loader-2' : 'save'" [size]="15" [class.animate-spin]="guardando()" /> Guardar
          </button>
          <button type="button" class="alma-btn alma-btn-ghost h-9 w-auto rounded-xl px-3 text-sm" [disabled]="!cambiada()" (click)="aplicar(r)">
            Descartar cambios
          </button>
          @if (r.actualizado_por) {
            <span class="text-[11px] text-muted-foreground">Última edición: {{ r.actualizado_por }} · {{ fecha(r.actualizado_en) }}</span>
          }
        </div>
      } @else if (error(); as e) {
        <p class="text-xs text-destructive">{{ e }}</p>
      } @else {
        <p class="text-xs text-muted-foreground">Cargando…</p>
      }
    </div>
  `,
})
export class PonderacionSegmentosComponent {
  private readonly api = inject(MonitorIaCasosApi);
  private readonly toast = inject(ToastService);

  protected readonly fecha = fecha;
  protected readonly regla = signal<ReglaSegmentos | null>(null);
  protected readonly condiciones = signal<CondicionFiltro[]>([]);
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly cambiada = computed(() => {
    const r = this.regla();
    return !!r && JSON.stringify(limpiarCondiciones(this.condiciones())) !== JSON.stringify(limpiarCondiciones(r.comerciales));
  });

  constructor() {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      this.aplicar(await this.api.segmentos());
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }

  protected aplicar(r: ReglaSegmentos): void {
    this.regla.set(r);
    this.condiciones.set((r.comerciales ?? []).map((c) => ({ ...c })));
  }

  protected async guardar(): Promise<void> {
    this.guardando.set(true);
    try {
      this.aplicar(await this.api.guardarSegmentos(limpiarCondiciones(this.condiciones())));
      this.toast.show('Regla guardada', 'Aplica a los casos que se ponderen o recalculen desde ahora.');
    } catch (e) {
      this.toast.error('No se pudo guardar la regla', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
