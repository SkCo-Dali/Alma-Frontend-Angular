// Métricas y auditoría del Buzón Inteligente: la tabla del mes por destino y día
// (descargable en Excel). Las fichas y las gráficas se quitaron el 2026-12-02.

import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { AccessDeniedComponent } from '../../shared/components/access-denied.component';
import { AlmaLoaderComponent } from '../../shared/components/alma-loader.component';
import { Buzon, BuzonApi, TablaMensual } from './buzon.api';
import { DemoBadgeComponent } from './demo-badge.component';
import { VolverInicioComponent } from '../../shared/components/volver-inicio.component';

@Component({
  selector: 'alma-metricas-buzon',
  imports: [VolverInicioComponent, FormsModule, RouterLink, LucideAngularModule, AccessDeniedComponent, AlmaLoaderComponent, DemoBadgeComponent],
  template: `
    @if (!puedeVer()) {
      <alma-access-denied />
    } @else {
      <div class="mx-auto w-full max-w-6xl space-y-5 px-4 py-4 sm:px-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <div class="flex shrink-0 items-center gap-2">
              <alma-volver-inicio />
              <a routerLink="/apps/buzon-inteligente" class="glass inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground shadow-[var(--shadow-sm)] hover:text-primary">
                <lucide-icon name="arrow-left" [size]="16" /> Buzón Inteligente
              </a>
            </div>
            <div class="min-w-[14rem]">
              <h1 class="text-on-wallpaper text-2xl font-bold tracking-tight text-foreground">Métricas y auditoría</h1>
              <p class="text-on-wallpaper text-sm text-foreground/80">Correos por analista, carpeta o estado cada día, descargables en Excel.</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <alma-demo-badge />
            <select class="alma-input w-48" [(ngModel)]="buzonId" (ngModelChange)="cargar()" aria-label="Buzón">
              <option value="">Elige un buzón</option>
              @for (b of buzones(); track b.id) { <option [value]="b.id">{{ b.nombre }}</option> }
            </select>
          </div>
        </div>

          <!-- Correos por destino y día del mes (la planilla del área), descargable en Excel -->
          <section class="glass overflow-hidden rounded-2xl shadow-[var(--shadow-sm)]">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3">
              <div>
                <h2 class="text-sm font-semibold text-foreground">Correos por destino{{ tabla()?.titulo ? ' · ' + tabla()!.titulo : '' }}</h2>
                <p class="text-[11px] text-muted-foreground">Cuántos correos fueron a cada analista, carpeta o estado cada día (hora Bogotá).</p>
              </div>
              @if (buzonId) {
                <div class="flex items-center gap-2">
                  <label class="sr-only" for="tm-mes">Mes</label>
                  <select id="tm-mes" class="alma-input w-44" [value]="mes()" (change)="cambiarMes($any($event.target).value)">
                    @for (o of meses; track o.valor) { <option [value]="o.valor" [selected]="o.valor === mes()">{{ o.nombre }}</option> }
                  </select>
                  <button type="button" class="alma-btn alma-btn-outline h-9 px-3 text-sm" [disabled]="!tabla() || descargando()" (click)="descargar()">
                    <lucide-icon [name]="descargando() ? 'loader-2' : 'download'" [size]="14" [class.animate-spin]="descargando()" /> Descargar Excel
                  </button>
                </div>
              }
            </div>
            @if (!buzonId) {
              <p class="p-8 text-center text-sm text-muted-foreground">Elige un buzón arriba para ver la tabla del mes.</p>
            } @else if (cargandoTabla()) {
              <div class="flex justify-center py-10"><alma-loader [size]="48" label="Armando la tabla…" /></div>
            } @else if (tabla(); as t) {
              @if (!t.filas.length) {
                <p class="p-8 text-center text-sm text-muted-foreground">No llegaron correos en {{ t.titulo }}.</p>
              } @else {
                <div class="overflow-x-auto">
                  <table class="alma-table text-xs" style="width:auto;min-width:24rem">
                    <thead>
                      <tr>
                        <th class="sticky left-0 z-10 bg-[var(--card)]">Analista / destino</th>
                        @for (d of t.dias; track d) { <th class="text-right tabular-nums">{{ d }}</th> }
                        <th class="text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (f of t.filas; track f.nombre) {
                        <tr>
                          <td class="sticky left-0 z-10 whitespace-nowrap bg-[var(--card)]" [class.font-semibold]="f.tipo === 'persona'" [class.text-muted-foreground]="f.tipo === 'estado'">{{ f.nombre }}</td>
                          @for (d of t.dias; track d) {
                            <td class="text-right tabular-nums" [class.text-muted-foreground]="!f.por_dia[d]">{{ f.por_dia[d] }}</td>
                          }
                          <td class="text-right font-semibold tabular-nums">{{ f.total }}</td>
                        </tr>
                      }
                      <tr class="font-semibold">
                        <td class="sticky left-0 z-10 bg-[var(--card)]">TOTAL</td>
                        @for (d of t.dias; track d) { <td class="text-right tabular-nums">{{ t.totales[d] }}</td> }
                        <td class="text-right tabular-nums">{{ t.total }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              }
            }
          </section>
      </div>
    }
  `,
})
export class MetricasBuzonComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);

  protected readonly puedeVer = computed(() => this.auth.hasPermission('app.buzon-inteligente.view'));
  protected readonly buzones = signal<Buzon[]>([]);
  protected buzonId = '';

  // Tabla mensual por destino
  protected readonly mes = signal(((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)(new Date()));
  /** Los últimos 12 meses, del actual hacia atrás. */
  protected readonly meses = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const nombre = d.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }).replace(' de ', ' ');
    return { valor: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, nombre: nombre.charAt(0).toUpperCase() + nombre.slice(1) };
  });
  protected readonly tabla = signal<TablaMensual | null>(null);
  protected readonly cargandoTabla = signal(false);
  protected readonly descargando = signal(false);

  constructor() {
    void this.api.listarBuzones().then((b) => {
      this.buzones.set(b);
      // Con un solo buzón (o al entrar) se muestra el primero: la página es la tabla del mes.
      if (!this.buzonId && b.length) {
        this.buzonId = b[0].id;
        void this.cargar();
      }
    }).catch(() => undefined);
  }

  protected async cargar(): Promise<void> {
    await this.cargarTabla();
  }

  protected cambiarMes(valor: string): void {
    if (!/^\d{4}-\d{2}$/.test(valor ?? '')) return;
    this.mes.set(valor);
    void this.cargarTabla();
  }

  private async cargarTabla(): Promise<void> {
    if (!this.buzonId) {
      this.tabla.set(null);
      return;
    }
    this.cargandoTabla.set(true);
    try {
      this.tabla.set(await this.api.tablaMensual(this.buzonId, this.mes()));
    } catch (e) {
      this.tabla.set(null);
      this.toast.error('No se pudo armar la tabla del mes', e instanceof Error ? e.message : String(e));
    } finally {
      this.cargandoTabla.set(false);
    }
  }

  protected async descargar(): Promise<void> {
    const t = this.tabla();
    if (!t || !this.buzonId) return;
    this.descargando.set(true);
    try {
      await this.api.descargarTablaMensual(this.buzonId, this.mes(), `${t.buzon}_${t.mes}.xlsx`.replace(/[^A-Za-z0-9._-]+/g, '_'));
    } catch (e) {
      this.toast.error('No se pudo descargar el Excel', e instanceof Error ? e.message : String(e));
    } finally {
      this.descargando.set(false);
    }
  }

}
