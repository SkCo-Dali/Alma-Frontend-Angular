// Aviso de retiro del modelo de IA del Buzón y, para el administrador de la App,
// el cambio de modelo de la plataforma (GET/PUT /ia/modelo). Azure publica la fecha
// de retiro; el aviso sale desde BUZON_IA_AVISO_DIAS antes (90 por defecto) y en rojo
// con 15 días o menos. Sin fecha publicada (o sin permiso para leerla) no se muestra.

import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { BuzonApi, EstadoModeloIA, ModeloIA } from './buzon.api';

@Component({
  selector: 'alma-aviso-modelo-ia',
  imports: [FormsModule, LucideAngularModule],
  styleUrls: ['./buzon-proto.css'],
  template: `
    @if (estado(); as e) {
      @for (m of porVencer(); track m.nombre + (m.buzones?.join() ?? '')) {
        <p class="note" [class.b-amber]="m.nivel === 'aviso'" [class.b-rose]="m.nivel === 'urgente'" role="status">
          <lucide-icon name="alert-triangle" [size]="13" />
          <span>
            {{ texto(m) }}
            @if (e.puede_cambiar && selector()) {
              <button type="button" class="btn ghost xs" style="margin-left:6px" (click)="abierto.set(true)">Cambiar modelo</button>
            } @else if (!e.puede_cambiar) {
              Ponte en contacto con el administrador de Nova para actualizarlo.
            }
          </span>
        </p>
      }
      @if (e.puede_cambiar && selector()) {
        @if (abierto()) {
          <div class="glass r-2xl stack" style="padding:16px;gap:12px">
            <div class="row between">
              <h2 class="sm b">Modelo de IA de los buzones</h2>
              <button type="button" class="btn ghost" aria-label="Cerrar" (click)="abierto.set(false)"><lucide-icon name="x" [size]="16" /></button>
            </div>
            <p class="xs muted">Aplica a todos los buzones que no eligieron un modelo propio en Ajustes. Pruébalo antes en Dev con «Probar» y la prueba en seco.</p>
            <div class="row" style="gap:12px;flex-wrap:wrap">
              <label class="stack xs" style="gap:4px">Clasificación
                <select class="input sm" [(ngModel)]="modelo" aria-label="Modelo de clasificación">
                  @for (d of e.disponibles; track d.nombre) { <option [value]="d.nombre" [disabled]="vencido(d)">{{ etiqueta(d) }}</option> }
                </select>
              </label>
              <label class="stack xs" style="gap:4px">Paso 1 (ruteo)
                <select class="input sm" [(ngModel)]="ruteo" aria-label="Modelo del paso 1">
                  @for (d of e.disponibles; track d.nombre) { <option [value]="d.nombre" [disabled]="vencido(d)">{{ etiqueta(d) }}</option> }
                </select>
              </label>
            </div>
            @if (e.elegido_por) { <p class="xxs muted">Último cambio: {{ e.elegido_por }} · {{ e.elegido_en?.slice(0, 10) }}</p> }
            <div class="row">
              <button type="button" class="btn primary sm" [disabled]="guardando() || (modelo === e.modelo.nombre && ruteo === e.modelo_ruteo.nombre)" (click)="guardar()">
                {{ guardando() ? 'Guardando…' : 'Guardar' }}
              </button>
            </div>
          </div>
        } @else if (!porVencer().length) {
          <p class="xxs muted row" style="gap:6px;align-items:center">Modelo de IA: <b>{{ e.modelo.nombre }}</b><span aria-hidden="true">·</span><button type="button" class="btn ghost xs" (click)="abierto.set(true)">Cambiar</button></p>
        }
      }
    }
  `,
})
export class AvisoModeloIaComponent implements OnInit {
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);

  /** Solo en la página de Buzones: el administrador puede cambiar el modelo desde aquí. */
  readonly selector = input(false);

  protected readonly estado = signal<EstadoModeloIA | null>(null);
  protected readonly abierto = signal(false);
  protected readonly guardando = signal(false);
  protected modelo = '';
  protected ruteo = '';

  /** Modelos en uso con aviso, sin repetir el de la plataforma si el ruteo es el mismo. */
  protected readonly porVencer = computed(() => {
    const e = this.estado();
    if (!e) return [];
    const vistos = new Set<string>();
    return [e.modelo, e.modelo_ruteo, ...e.propios].filter((m) => {
      const clave = m.nombre + (m.buzones?.join() ?? '');
      if (m.nivel === 'ok' || vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });
  });

  ngOnInit(): void {
    void this.api.modeloIA().then((e) => this.fijar(e)).catch(() => undefined);
  }

  private fijar(e: EstadoModeloIA | null): void {
    this.estado.set(e);
    this.modelo = e?.modelo.nombre ?? '';
    this.ruteo = e?.modelo_ruteo.nombre ?? '';
  }

  protected texto(m: ModeloIA): string {
    const quien = m.buzones?.length ? `El modelo de IA de ${m.buzones.join(', ')}` : 'El modelo de IA de Nova';
    const fecha = new Date(m.retiro + 'T00:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
    if (m.dias !== null && m.dias < 0) return `${quien} (${m.nombre}) se retiró el ${fecha}: los correos no se están clasificando.`;
    return `${quien} (${m.nombre}) vence el ${fecha} (faltan ${m.dias} días).`;
  }

  protected vencido(d: ModeloIA): boolean {
    return d.dias !== null && d.dias < 0;
  }

  protected etiqueta(d: ModeloIA): string {
    return d.retiro ? `${d.nombre} · vence ${d.retiro}` : d.nombre;
  }

  protected async guardar(): Promise<void> {
    this.guardando.set(true);
    try {
      this.fijar(await this.api.elegirModeloIA(this.modelo, this.ruteo));
      this.abierto.set(false);
      this.toast.show('Modelo de IA actualizado', `Los buzones sin modelo propio usan ${this.modelo} desde el próximo correo.`);
    } catch (e) {
      this.toast.error('No se pudo cambiar el modelo', e instanceof Error ? e.message : String(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
