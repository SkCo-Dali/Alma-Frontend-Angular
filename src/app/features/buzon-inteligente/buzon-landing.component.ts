// Inicio de la App "Buzón Inteligente" (propuesta 5, validada con el negocio):
// encabezado centrado, tres botones «vivos» (Bandeja, Buzones, Métricas) con datos
// reales de /resumen. (El flujo «Cómo funciona · hoy» se quitó el 2026-12-02.)
// El revisor no ve el botón Buzones (no configura nada).

import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { AccessDeniedComponent } from '../../shared/components/access-denied.component';
import { Buzon, BuzonApi, Correo, PERM_ADMIN_BUZON, PERM_PROPIO_BUZON, PERM_VER_BUZON, ResumenInicio } from './buzon.api';
import { DemoBadgeComponent } from './demo-badge.component';
import { VolverInicioComponent } from '../../shared/components/volver-inicio.component';

const G_BANDEJA = 'linear-gradient(150deg, #00C83C, #0089B8)';
const G_BUZONES = 'linear-gradient(150deg, #BF5AF2, #6D4AE0)';
const G_METRICAS = 'linear-gradient(150deg, #FF9F0A, #FF375F)';
const REFRESCO_MS = 60_000;

@Component({
  selector: 'alma-buzon-landing',
  imports: [DecimalPipe, LucideAngularModule, AccessDeniedComponent, DemoBadgeComponent, VolverInicioComponent],
  styles: [
    `
      .bz-pulse { animation: bz-pulse 2s infinite; }
      @keyframes bz-pulse {
        0% { box-shadow: 0 0 0 0 rgb(16 185 129 / 0.6); }
        70% { box-shadow: 0 0 0 8px transparent; }
        100% { box-shadow: 0 0 0 0 transparent; }
      }
      .bz-tile { transition: transform 0.25s, box-shadow 0.25s; }
      .bz-tile:hover, .bz-tile:focus-visible { transform: translateY(-4px); box-shadow: var(--shadow-lg); }
      .bz-tile .bz-cta { transition: gap 0.2s; }
      .bz-tile:hover .bz-cta { gap: 10px; }
      .bz-track {
        position: absolute; left: 6%; right: 6%; top: 24px; height: 2px; z-index: 0;
        background: repeating-linear-gradient(90deg, color-mix(in oklch, var(--foreground) 18%, transparent) 0 6px, transparent 6px 12px);
      }
      .bz-track i {
        position: absolute; top: -3px; width: 8px; height: 8px; border-radius: 9999px;
        background: var(--primary); animation: bz-travel 5s linear infinite;
      }
      .bz-track i:nth-child(2) { animation-delay: -1.7s; }
      .bz-track i:nth-child(3) { animation-delay: -3.4s; }
      @keyframes bz-travel { from { left: 0; } to { left: 100%; } }
      .bz-node { transition: background 0.25s, box-shadow 0.25s, transform 0.25s; }
      .bz-node.bz-lit, .bz-node[aria-expanded='true'] {
        background: color-mix(in oklch, var(--card) 85%, transparent);
        box-shadow: var(--shadow-md);
        transform: translateY(-3px);
      }
      @media (prefers-reduced-motion: reduce) {
        .bz-pulse, .bz-track i { animation: none; }
        .bz-track i { display: none; }
        .bz-tile, .bz-node, .bz-tile .bz-cta { transition: none; }
        .bz-tile:hover, .bz-tile:focus-visible, .bz-node.bz-lit, .bz-node[aria-expanded='true'] { transform: none; }
      }
    `,
  ],
  template: `
    @if (!puedeVer()) {
      <alma-access-denied />
    } @else {
      <div class="relative mx-auto w-full max-w-6xl space-y-3 px-4 py-2 sm:px-6 sm:py-3">
        <!-- En pantalla ancha «Inicio» va a la izquierda del título: así todo cabe sin scroll. -->
        <div class="lg:absolute lg:left-6 lg:top-3 lg:z-10"><alma-volver-inicio /></div>

        <!-- Encabezado centrado -->
        <header class="grid justify-items-center gap-1 text-center">
          <h1 class="text-on-wallpaper text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">Buzón Inteligente</h1>
          <p class="text-on-wallpaper max-w-3xl text-[13px] leading-snug text-foreground/80">
            Cada área describe qué correos recibe, qué datos necesita de cada uno y a quién le corresponden. Nova los lee,
            incluidos los adjuntos, los clasifica y los asigna a la persona indicada.
          </p>
          <div class="flex flex-wrap items-center justify-center gap-2.5">
            <span class="text-on-wallpaper inline-flex items-center gap-1.5 text-xs text-foreground/75" aria-live="polite">
              <span class="bz-pulse h-2 w-2 rounded-full bg-emerald-500"></span>
              @if (actualizadoEn()) { Actualizado {{ haceTxt() }} } @else { Cargando… }
            </span>
            <alma-demo-badge />
          </div>
        </header>

        @if (error(); as e) {
          <p class="glass mx-auto flex max-w-xl items-start gap-2 rounded-2xl px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            <lucide-icon name="alert-triangle" [size]="14" class="mt-0.5 shrink-0" /> No se pudo cargar el resumen: {{ e }}
          </p>
        }

        <!-- Botones vivos -->
        <div class="grid grid-cols-1 gap-3" [class]="puedeConfigurar() ? 'lg:grid-cols-3' : 'lg:grid-cols-2'">
          <!-- Bandeja -->
          <button
            type="button"
            class="bz-tile relative flex min-h-[280px] min-w-0 flex-col gap-2 overflow-hidden rounded-3xl px-4 py-3.5 text-left text-white shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            [style.background]="g.bandeja"
            (click)="irBandeja()"
          >
            <span class="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_-10%,rgba(255,255,255,.28),transparent_60%)]"></span>
            <span class="relative flex items-center justify-between gap-2">
              <span class="flex h-[34px] w-[34px] items-center justify-center rounded-[11px] bg-white/25"><lucide-icon name="inbox" [size]="18" /></span>
              @if (validar() > 0 && flujo()?.validar_desde) {
                <span class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#FFD60A] px-2 py-0.5 text-[11px] font-bold text-[#3a2a00]">
                  <lucide-icon name="clock-3" [size]="12" /> En espera desde {{ duracion(flujo()!.validar_desde!) }}
                </span>
              }
            </span>
            <span class="relative">
              <span class="block text-[17px] font-bold leading-snug">Bandeja de revisión</span>
              <span class="mt-0.5 block text-[13px] text-white/90">Correos clasificados: aprueba, corrige o reclasifica en un clic.</span>
            </span>
            <span class="relative flex items-baseline gap-2">
              <span class="text-[2rem] font-extrabold leading-none tabular-nums tracking-tight">{{ validar() }}</span>
              <span class="text-[13px] text-white/90">{{ validar() === 1 ? 'correo en Validar' : 'correos en Validar' }}</span>
            </span>
            <span class="relative grid min-w-0 gap-1">
              @for (c of pendientes(); track c.id) {
                <span class="flex min-w-0 items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-2.5 py-1 text-[12.5px]">
                  <span class="min-w-0 flex-1 truncate">{{ c.asunto }}</span>
                  @if (c.categoria_clave) { <span class="max-w-[40%] truncate rounded-full bg-white/25 px-2 py-px text-[11px] font-bold">{{ c.categoria_clave }}</span> }
                  @if (c.confianza !== null) { <span class="text-[11px] tabular-nums">{{ c.confianza * 100 | number: '1.0-0' }}%</span> }
                </span>
              } @empty {
                @if (actualizadoEn()) {
                  <span class="flex items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-2.5 py-1 text-[12.5px]">
                    <lucide-icon name="check-circle-2" [size]="14" /> Nada pendiente: todo al día.
                  </span>
                }
              }
            </span>
            <span class="bz-cta relative mt-auto inline-flex items-center gap-1.5 self-start rounded-full bg-white/95 px-3 py-1 text-[13px] font-bold text-[#1c1c1e]">
              Revisar ahora <lucide-icon name="arrow-right" [size]="14" />
            </span>
          </button>

          <!-- Buzones (solo quien configura) -->
          @if (puedeConfigurar()) {
            <button
              type="button"
              class="bz-tile relative flex min-h-[280px] min-w-0 flex-col gap-2 overflow-hidden rounded-3xl px-4 py-3.5 text-left text-white shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              [style.background]="g.buzones"
              (click)="irA('/apps/buzon-inteligente/buzones')"
            >
              <span class="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_-10%,rgba(255,255,255,.28),transparent_60%)]"></span>
              <span class="relative flex items-center justify-between gap-2">
                <span class="flex h-[34px] w-[34px] items-center justify-center rounded-[11px] bg-white/25"><lucide-icon name="sliders-horizontal" [size]="18" /></span>
                @if (alertas().length) {
                  <span class="whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-[#C4183C]">{{ alertas().length }} por atender</span>
                }
              </span>
              <span class="relative">
                <span class="block text-[17px] font-bold leading-snug">Buzones</span>
                <span class="mt-0.5 block text-[13px] text-white/90">Configura los procesos, las reglas y la asignación (grupos, equipo y bases) de cada buzón.</span>
              </span>
              <span class="relative grid min-w-0 gap-1">
                @for (b of buzonesTile(); track b.id) {
                  <span class="flex min-w-0 items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-2.5 py-1 text-[12.5px]">
                    <span class="h-2 w-2 shrink-0 rounded-full" [style.background]="b.estado_conexion === 'conectada' && b.activo ? '#30D158' : '#ffffff'" [attr.aria-label]="b.estado_conexion === 'conectada' ? 'Conectado' : 'Sin conexión'"></span>
                    <span class="min-w-0 flex-1 truncate font-semibold">{{ b.nombre }}</span>
                    <span class="shrink-0 text-[11px] text-white/90">{{ estadoLectura(b) }}</span>
                  </span>
                }
                @for (a of alertas().slice(0, 2); track $index) {
                  <span class="flex min-w-0 items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-2.5 py-1 text-[12.5px]">
                    <lucide-icon [name]="iconoAlerta(a.tipo)" [size]="14" class="shrink-0" />
                    <span class="min-w-0 flex-1 truncate">{{ a.texto }}</span>
                  </span>
                }
                @if (alertas().length > 2) { <span class="text-[11px] text-white/85">y {{ alertas().length - 2 }} más por atender</span> }
              </span>
              <span class="bz-cta relative mt-auto inline-flex items-center gap-1.5 self-start rounded-full bg-white/95 px-3 py-1 text-[13px] font-bold text-[#1c1c1e]">
                Configurar <lucide-icon name="arrow-right" [size]="14" />
              </span>
            </button>
          }

          <!-- Métricas -->
          <button
            type="button"
            class="bz-tile relative flex min-h-[280px] min-w-0 flex-col gap-2 overflow-hidden rounded-3xl px-4 py-3.5 text-left text-white shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            [style.background]="g.metricas"
            (click)="irA('/apps/buzon-inteligente/metricas')"
          >
            <span class="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_-10%,rgba(255,255,255,.28),transparent_60%)]"></span>
            <span class="relative flex items-center justify-between gap-2">
              <span class="flex h-[34px] w-[34px] items-center justify-center rounded-[11px] bg-white/25"><lucide-icon name="bar-chart-3" [size]="18" /></span>
              @if (variacion(); as v) {
                <span class="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-bold">
                  <lucide-icon [name]="v >= 0 ? 'trending-up' : 'trending-down'" [size]="12" /> {{ v > 0 ? '+' : '' }}{{ v }}% vs ayer
                </span>
              }
            </span>
            <span class="relative">
              <span class="block text-[17px] font-bold leading-snug">Métricas y auditoría</span>
              <span class="mt-0.5 block text-[13px] text-white/90">Volumen por tipo de correo, precisión de la IA y la traza de cada acción ejecutada.</span>
            </span>
            <span class="relative flex flex-wrap gap-[18px]">
              <span class="grid"><b class="text-lg tabular-nums">{{ precision() !== null ? (precision()! | number: '1.0-0') + '%' : '—' }}</b><span class="text-[11px] text-white/85">precisión IA</span></span>
              <span class="grid"><b class="text-lg tabular-nums">{{ flujo()?.ejecutados ?? 0 }}</b><span class="text-[11px] text-white/85">ejecutados hoy</span></span>
              <span class="grid"><b class="text-lg tabular-nums">{{ flujo()?.asignados ?? 0 }}</b><span class="text-[11px] text-white/85">asignados hoy</span></span>
            </span>
            <span class="relative block">
              <svg class="block h-9 w-full" viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true">
                <path [attr.d]="spark().area" fill="#fff" fill-opacity=".18" />
                <path [attr.d]="spark().linea" fill="none" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
              </svg>
              <span class="text-[11px] text-white/85">Ejecutados por día · última semana</span>
            </span>
            <span class="bz-cta relative mt-auto inline-flex items-center gap-1.5 self-start rounded-full bg-white/95 px-3 py-1 text-[13px] font-bold text-[#1c1c1e]">
              Ver métricas <lucide-icon name="arrow-right" [size]="14" />
            </span>
          </button>
        </div>

      </div>
    }
  `,
})
export class BuzonLandingComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly api = inject(BuzonApi);

  protected readonly g = { bandeja: G_BANDEJA, buzones: G_BUZONES, metricas: G_METRICAS };
  protected readonly puedeVer = computed(() => this.auth.hasPermission(PERM_VER_BUZON));

  protected readonly resumen = signal<ResumenInicio | null>(null);
  protected readonly buzones = signal<Buzon[]>([]);
  protected readonly pendientes = signal<Correo[]>([]);
  protected readonly precision = signal<number | null>(null);
  protected readonly actualizadoEn = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly ahora = signal(Date.now());

  protected readonly esAdmin = computed(() => this.auth.hasPermission(PERM_ADMIN_BUZON));
  /** Admin, editor de algún buzón o «Dueño de buzón» (065, conecta el suyo). El revisor no ve «Buzones». */
  protected readonly puedeConfigurar = computed(() =>
    this.esAdmin() || this.auth.hasPermission(PERM_PROPIO_BUZON) || this.buzones().some((b) => b.puede_administrar || b.rol === 'cuenta'));

  protected readonly flujo = computed(() => this.resumen()?.flujo ?? null);
  protected readonly validar = computed(() => this.flujo()?.validar ?? 0);
  protected readonly alertas = computed(() => this.resumen()?.alertas ?? []);

  protected readonly buzonesTile = computed(() => {
    const editables = new Set(this.buzones().filter((b) => b.puede_administrar).map((b) => b.id));
    return (this.resumen()?.buzones ?? []).filter((b) => editables.has(b.id)).slice(0, 4);
  });

  /** Serie de 7 días (hoy al final), con ceros en los días sin ejecutados. */
  private readonly semana = computed(() => {
    const porFecha = new Map((this.flujo()?.semana ?? []).map((d) => [d.fecha.slice(0, 10), d.ejecutados]));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10);
      return porFecha.get(d) ?? 0;
    });
  });

  protected readonly variacion = computed<number | null>(() => {
    const s = this.semana();
    const [ayer, hoy] = [s[5], s[6]];
    if (!ayer) return null;
    return Math.round(((hoy - ayer) / ayer) * 100);
  });

  protected readonly spark = computed(() => {
    const pts = this.semana();
    const w = 200;
    const h = 44;
    const max = Math.max(...pts, 1);
    const xy = pts.map((p, i) => [i * (w / (pts.length - 1)), h - 4 - (p / max) * (h - 10)]);
    const linea = xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
    return { linea, area: `${linea} L ${w} ${h} L 0 ${h} Z` };
  });

  protected readonly haceTxt = computed(() => {
    const s = Math.max(0, Math.round((this.ahora() - (this.actualizadoEn() ?? this.ahora())) / 1000));
    return s < 60 ? `hace ${s} s` : `hace ${Math.floor(s / 60)} min`;
  });

  constructor() {
    void this.cargar();
    const reloj = setInterval(() => this.ahora.set(Date.now()), 1000);
    // Sin refrescar con la pestaña oculta (cada pestaña abierta pedía 4 consultas por
    // minuto); al volver a ella se refresca si los datos ya están vencidos.
    const refresco = setInterval(() => { if (!document.hidden) void this.cargar(); }, REFRESCO_MS);
    const alVolver = () => {
      if (!document.hidden && Date.now() - (this.actualizadoEn() ?? 0) >= REFRESCO_MS) void this.cargar();
    };
    document.addEventListener('visibilitychange', alVolver);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(reloj);
      clearInterval(refresco);
      document.removeEventListener('visibilitychange', alVolver);
    });
  }

  private async cargar(): Promise<void> {
    const [resumen, buzones, pendientes, metricas] = await Promise.allSettled([
      this.api.resumen(),
      this.api.listarBuzones(),
      this.api.listarCorreos({ estado: 'revision', limit: 3 }),
      this.api.metricas(undefined, 30),
    ]);
    if (resumen.status === 'fulfilled') {
      this.resumen.set(resumen.value);
      this.error.set(null);
    } else {
      this.error.set(resumen.reason instanceof Error ? resumen.reason.message : String(resumen.reason));
    }
    if (buzones.status === 'fulfilled') this.buzones.set(buzones.value);
    if (pendientes.status === 'fulfilled') this.pendientes.set(pendientes.value.data.slice(0, 3));
    if (metricas.status === 'fulfilled') this.precision.set(metricas.value.precision.porcentaje);
    this.actualizadoEn.set(Date.now());
  }

  protected iconoAlerta(tipo: string): string {
    const iconos: Record<string, string> = { conexion: 'plug', error: 'alert-triangle', reglas: 'scroll-text', equipo: 'users', base: 'file-spreadsheet' };
    return iconos[tipo] ?? 'alert-triangle';
  }

  protected estadoLectura(b: { estado_conexion: string; activo: boolean; ultima_sincronizacion: string | null }): string {
    if (b.estado_conexion !== 'conectada') return 'Sin conexión';
    if (!b.activo) return 'Pausado';
    return b.ultima_sincronizacion ? `Leído ${this.hace(b.ultima_sincronizacion)}` : 'Aún sin leer';
  }

  private hace(iso: string): string {
    const min = Math.max(0, Math.round((this.ahora() - new Date(iso).getTime()) / 60_000));
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
  }

  /** «6 h», «25 min», «2 d» desde una fecha. */
  protected duracion(iso: string): string {
    const min = Math.max(0, Math.round((this.ahora() - new Date(iso).getTime()) / 60_000));
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    return h < 24 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} d`;
  }

  protected irBandeja(): void {
    void this.router.navigate(['/apps/buzon-inteligente/bandeja']);
  }

  protected irA(path: string): void {
    void this.router.navigateByUrl(path);
  }
}
