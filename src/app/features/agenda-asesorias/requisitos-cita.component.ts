import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RequisitosCita } from './agenda.api';

/**
 * Filas del detalle de una cita (dentro de un <dl> en grilla): ley aplicable según semanas y,
 * si el tipo la exige, la edad de pensión. El backend las calcula al abrir la cita con Chankla y
 * el reporte de semanas (copias diarias), así que siguen a la historia laboral.
 */
@Component({
  selector: 'agenda-requisitos-cita',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (r(); as r) {
      <dt class="text-muted-foreground">Ley aplicable</dt>
      <dd class="text-foreground">
        @if (r.ley.ley) {
          <span class="font-medium">{{ r.ley.ley }}</span>
          <span class="text-muted-foreground"> · {{ semanas(r.ley.semanas) }} semanas@if (r.ley.fechaCorte) { (corte {{ fecha(r.ley.fechaCorte) }})}</span>
        } @else {
          <span class="text-muted-foreground">Sin dato ({{ r.ley.motivo }})</span>
        }
      </dd>
      @if (r.edad; as e) {
        <dt class="text-muted-foreground">Edad de pensión</dt>
        <dd>
          @switch (e.estado) {
            @case ('cumple') { <span class="text-foreground">Cumple · {{ e.edad }} años el día de la cita</span> }
            @case ('no_cumple') { <span class="font-medium text-destructive">No cumple · {{ e.edad }} años (mínimo {{ e.minima }})</span> }
            @default { <span class="text-muted-foreground">Sin validar ({{ e.motivo }})</span> }
          }
        </dd>
      }
    }
  `,
})
export class RequisitosCitaComponent {
  readonly r = input<RequisitosCita | null | undefined>(null);

  protected semanas(n: number | null): string {
    return n == null ? '—' : n.toLocaleString('es-CO', { maximumFractionDigits: 2 });
  }

  /** '2026-11-30' → '30/11/2026'. */
  protected fecha(f: string): string {
    const [a, m, d] = f.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }
}
