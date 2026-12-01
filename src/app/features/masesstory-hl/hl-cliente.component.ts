// Ficha de un afiliado en Masesstory_HL: datos básicos, umbrales por AFP, mensajes de
// las tres tablas, hallazgos de Entradas y Salidas y, si ya se cruzó, sus líneas de Aportes.

import { Component, computed, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { NovaDialogComponent } from '../../shared/components/nova-dialog/nova-dialog.component';
import {
  REFERENCIA_SUB, SECCIONES, SUBCOMPONENTES, UMBRALES,
  type ClaveSeccion, type Cliente, type ClienteAportes, type Evaluacion, type Hallazgo, type MovimientoES,
} from './core/hl-core';
import { money } from './core/hl-export';
import { TONO_PILDORA, TONO_TEXTO, type Tono } from './hl-tabla.component';

export const RES_TONO: Record<string, Tono> = { OK: 'ok', 'NO CUMPLE': 'bad', 'NO DETERMINADO': 'warn' };
export const RES_TXT: Record<string, string> = { OK: 'OK', 'NO CUMPLE': 'No cumple', 'NO DETERMINADO': 'No determinado' };
export const pctTxt = (v: number | null | undefined): string => (v == null ? '—' : v.toFixed(2).replace('.', ',') + '%');
export const origenTxt = (m: MovimientoES | null): string => (m ? m.origen || m.aseg || '(vacía)' : '—');
export function tonoRegla(r: string): Tono {
  if (/^(Entrada|Salida) de aseguradora/.test(r)) return 'aseg';
  if (r.startsWith('Diferencia de valor') || r.startsWith('Mensaje sin hallazgo')) return 'warn';
  return 'bad';
}

@Component({
  selector: 'hl-cliente',
  imports: [LucideAngularModule, NovaDialogComponent],
  template: `
    <nova-dialog size="xl" [title]="titulo()" [description]="afpTxt()" (closed)="cerrar.emit()">
      <div class="space-y-5 text-sm">
        @if (c().umbrales.length) {
          <div class="flex flex-wrap gap-1.5">
            @for (u of c().umbrales; track $index) {
              <span class="alma-badge" [class]="pildora(u.resultado)">{{ u.afp }}: {{ resTxt[u.resultado] }}</span>
            }
          </div>
        }

        <section>
          <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-foreground/65">Datos básicos</h3>
          <dl class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
            @for (d of datos(); track d[0]) {
              <div>
                <dt class="text-[11px] text-muted-foreground">{{ d[0] }}</dt>
                <dd class="font-medium text-foreground">{{ d[1] || '—' }}</dd>
              </div>
            }
          </dl>
        </section>

        <section>
          <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-foreground/65">Umbrales de Estado de la calificación</h3>
          @for (u of c().umbrales; track $index) {
            <div class="mb-2 rounded-2xl border border-border/60 p-3">
              <header class="mb-2 flex flex-wrap items-center gap-2">
                <b class="text-foreground">{{ u.afp }}</b>
                <span class="alma-badge" [class]="pildora(u.resultado)">{{ resTxt[u.resultado] }}</span>
                @if (u.estado) {
                  <span class="alma-badge" [class]="tonoPildora.mute">{{ u.estado }}</span>
                }
              </header>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                @for (x of umbrales; track x.k) {
                  <div class="rounded-xl bg-[var(--surface-sunken)] px-3 py-2">
                    <p class="text-[11px] text-muted-foreground">{{ x.label }} (≥ {{ x.min }}%)</p>
                    <p class="tabular-nums" [class]="tonoValor(u.vals[x.k], x.min)">{{ pct(u.vals[x.k]) }}</p>
                  </div>
                }
              </div>
              <p class="mt-2 text-xs text-muted-foreground">
                Consistencia:
                @for (s of subcomponentes; track s.k; let ultimo = $last) {
                  {{ s.label }} <span class="tabular-nums" [class]="tonoValor(u.vals[s.k], refSub)">{{ pct(u.vals[s.k]) }}</span>{{ ultimo ? '' : ' · ' }}
                }
              </p>
              <p class="mt-1 text-xs text-muted-foreground">{{ u.motivo }}</p>
            </div>
          } @empty {
            <p class="text-muted-foreground">Sin evaluaciones para {{ afpTxt() }}.</p>
          }
        </section>

        @for (sec of secciones; track sec) {
          <section>
            <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-foreground/65">
              Mensajes de {{ titulos[sec].titulo }} ({{ c()[sec].length }})
            </h3>
            @if (c()[sec].length) {
              <div class="overflow-x-auto rounded-xl border border-border/60">
                <table class="w-full text-xs">
                  <thead class="bg-[var(--table-header)] text-left font-semibold text-foreground/65">
                    <tr>
                      <th class="px-2 py-1.5">AFP</th>
                      <th class="px-2 py-1.5">Periodo</th>
                      @if (sec !== 'aportes') { <th class="px-2 py-1.5">Periodo en el mensaje</th> }
                      @if (sec === 'completitud') { <th class="px-2 py-1.5">Criterio</th> }
                      <th class="px-2 py-1.5">Código</th>
                      <th class="px-2 py-1.5">Mensaje</th>
                      @if (sec === 'aportes' && aportes()) { <th class="px-2 py-1.5">En Aportes</th> }
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of c()[sec]; track $index) {
                      <tr class="border-t border-border/50 align-top">
                        <td class="px-2 py-1.5">{{ r.afp }}</td>
                        <td class="px-2 py-1.5 tabular-nums">{{ r.periodo }}</td>
                        @if (sec !== 'aportes') { <td class="px-2 py-1.5 tabular-nums">{{ r.periodoMsg || '—' }}</td> }
                        @if (sec === 'completitud') { <td class="px-2 py-1.5">{{ r.criterio }}</td> }
                        <td class="px-2 py-1.5">{{ r.codigo }}</td>
                        <td class="min-w-[16rem] px-2 py-1.5">{{ r.mensaje }}</td>
                        @if (sec === 'aportes' && aportes(); as k) {
                          <td class="px-2 py-1.5">
                            <span class="alma-badge whitespace-nowrap" [class]="tonoPildora[estadoPer(k, r.periodo)[1]]">{{ estadoPer(k, r.periodo)[0] }}</span>
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="text-muted-foreground">Sin mensajes para {{ afpTxt() }}.</p>
            }
          </section>
        }

        @if (c().es.length) {
          <section>
            <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-foreground/65">Entradas y Salidas ({{ c().es.length }})</h3>
            <div class="overflow-x-auto rounded-xl border border-border/60">
              <table class="w-full text-xs">
                <thead class="bg-[var(--table-header)] text-left font-semibold text-foreground/65">
                  <tr>
                    <th class="px-2 py-1.5">Hallazgo</th><th class="px-2 py-1.5">Salida</th><th class="px-2 py-1.5">Entrada</th>
                    <th class="px-2 py-1.5 text-right">Dif. valor</th><th class="px-2 py-1.5 text-right">Dif. días</th><th class="px-2 py-1.5">Mensaje</th>
                  </tr>
                </thead>
                <tbody>
                  @for (h of c().es; track $index) {
                    <tr class="border-t border-border/50 align-top">
                      <td class="px-2 py-1.5">
                        <span class="flex flex-wrap gap-1">
                          @for (r of h.reglas; track $index) {
                            <span class="alma-badge" [class]="tonoPildora[tonoRegla(r)]">{{ r }}</span>
                          }
                        </span>
                      </td>
                      <td class="whitespace-nowrap px-2 py-1.5 tabular-nums">{{ lado(h.salida) }}</td>
                      <td class="whitespace-nowrap px-2 py-1.5 tabular-nums">{{ lado(h.entrada) }}</td>
                      <td class="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{{ h.difValor == null ? '—' : money(h.difValor) }}</td>
                      <td class="px-2 py-1.5 text-right tabular-nums">{{ h.difDias ?? '—' }}</td>
                      <td class="min-w-[14rem] px-2 py-1.5">{{ h.mensaje || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        @if (aportes(); as k) {
          <section>
            <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-foreground/65">Líneas identificadas en Aportes</h3>
            @if (lineas().length) {
              <pre class="max-h-64 overflow-auto rounded-xl bg-[var(--surface-sunken)] p-3 font-mono text-xs leading-relaxed">{{ lineas().join('\n') }}</pre>
            } @else {
              <p class="text-muted-foreground">
                {{ k.estado === 'ausente' ? 'El documento no aparece en el archivo de aportes.' : 'El cliente está en Aportes, pero ninguno de sus periodos coincide.' }}
              </p>
            }
          </section>
        }
      </div>
    </nova-dialog>
  `,
})
export class HlClienteComponent {
  readonly c = input.required<Cliente>();
  readonly afpTxt = input.required<string>();
  /** Resultado del cruce con Aportes para este cliente (null si no se ha cruzado o no tiene aportes). */
  readonly aportes = input<ClienteAportes | null>(null);
  readonly lineas = input<string[]>([]);
  readonly cerrar = output<void>();

  protected readonly umbrales = UMBRALES;
  protected readonly subcomponentes = SUBCOMPONENTES;
  protected readonly refSub = REFERENCIA_SUB;
  protected readonly secciones: ClaveSeccion[] = ['aportes', 'completitud', 'consistencia'];
  protected readonly titulos = SECCIONES;
  protected readonly resTxt = RES_TXT;
  protected readonly tonoPildora = TONO_PILDORA;
  protected readonly money = money;
  protected readonly pct = pctTxt;
  protected readonly tonoRegla = tonoRegla;

  protected readonly titulo = computed(() => `Afiliado ${this.c().archivo}${this.c().datos.nombre ? ' · ' + this.c().datos.nombre : ''}`);
  protected readonly datos = computed(() => {
    const d = this.c().datos;
    return [['Identificación', d.identificacion], ['Género', d.genero], ['Nacimiento', d.nacimiento],
      ['Consolidación HL', d.consolidacion], ['Primera efectividad RAIS', d.rais]] as const;
  });

  protected pildora(r: Evaluacion['resultado']): string {
    return TONO_PILDORA[RES_TONO[r]];
  }

  protected tonoValor(v: number | null, min: number): string {
    return v == null ? TONO_TEXTO.mute : v < min ? TONO_TEXTO.bad : TONO_TEXTO.ok;
  }

  protected estadoPer(k: ClienteAportes, p: string): [string, Tono] {
    if (k.estado === 'ausente') return ['Cliente no está', 'bad'];
    return k.encontrados.includes(p) ? ['Encontrado', 'ok'] : ['No encontrado', 'warn'];
  }

  protected lado(m: Hallazgo['salida']): string {
    return m ? `${m.fecha || m.fechaTxt} · ${origenTxt(m)} · ${money(m.valor)}` : '—';
  }
}
