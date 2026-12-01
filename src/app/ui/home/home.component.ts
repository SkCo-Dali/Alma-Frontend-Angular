// Inicio del hub de Nova: saludo sobre la escena solarpunk, una tarjeta para
// pedirle cosas al Agente (con la esfera y chips de acciones frecuentes), la fila
// «Tus aplicaciones» y una fila de widgets (continuar trabajando, pendientes,
// actividad, novedades y accesos rápidos).
//
// Los widgets están construidos pero OCULTOS por ahora (MOSTRAR_WIDGETS):
// se habilitan cuando exista el API de resúmenes que los alimente de verdad.

import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { ApplicationsService } from '../../core/services/applications.service';
import { InicioApi, PendientesPorApp } from '../../core/services/inicio.api';
import { LaunchpadService } from '../../core/services/launchpad.service';
import { PreferencesService } from '../../core/services/preferences.service';
import { AlmaHousingComponent } from '../../shared/components/alma-housing.component';
import { AppIconArtComponent } from '../../shared/components/app-icon-art.component';
import { firstName } from '../../core/utils/name';
import { Application } from '../../core/models/platform.models';

/** Llave con la que el chat del Agente recoge un mensaje escrito desde Inicio. */
export const AGENTE_BORRADOR_KEY = 'alma-agente-borrador';

interface Chip {
  icon: string;
  label: string;
  /** Ruta interna, o prompt para el Agente si empieza con '>'. */
  action: string;
}

const CHIPS: Chip[] = [
  { icon: 'message-square-text', label: 'Consultar un caso', action: '>Quiero consultar el estado de un caso de Salesforce' },
  { icon: 'percent', label: 'Tasas de créditos', action: '>¿Cuál es la tasa vigente para créditos Skandia?' },
  { icon: 'book-open', label: 'Consultar un proceso', action: '>Quiero consultar un proceso de Servicio al Cliente' },
];

interface Novedad {
  icon: string;
  tono: string;
  nuevo: boolean;
  titulo: string;
  texto: string;
  to?: string;
}

/** Novedades de la plataforma (contenido editorial, se actualiza a mano). */
const NOVEDADES: Novedad[] = [
  // Aviso de transición de marca: retirar 2–4 semanas después del lanzamiento.
  {
    icon: 'sparkles',
    tono: 'text-primary bg-primary/10',
    nuevo: true,
    titulo: 'Alma ahora es Nova',
    texto: 'Las mismas apps y accesos, con nuevo nombre. Nova. Sigamos adelante.',
  },
  {
    icon: 'bar-chart-3',
    tono: 'text-primary bg-primary/10',
    nuevo: false,
    titulo: 'Nueva plataforma Angular',
    texto: 'Nova corre sobre su nueva base: más rápida y lista para apps de otros equipos.',
  },
];

/** Pendientes: ilustrativos hasta que exista el API de resúmenes. */
const PENDIENTES = [
  { n: 3, label: 'Casos asignados', icon: 'briefcase', tono: 'text-amber-600 bg-amber-500/10 dark:text-amber-400' },
  { n: 2, label: 'Aprobaciones', icon: 'check-circle-2', tono: 'text-primary bg-primary/10' },
  { n: 1, label: 'Tarea urgente', icon: 'flag', tono: 'text-red-600 bg-red-500/10 dark:text-red-400' },
];

interface AccionRapida {
  icon: string;
  label: string;
  to?: string;
  prompt?: string;
}

const ACCIONES_RAPIDAS: AccionRapida[] = [
  { icon: 'file-text', label: 'Generar reporte', to: '/apps/motor-comisiones/info-gerencial' },
  { icon: 'file-down', label: 'Exportar información', to: '/apps/suscripcion/cotizaciones' },
  { icon: 'calendar-clock', label: 'Programar recordatorio', prompt: 'Quiero programar un recordatorio' },
  { icon: 'workflow', label: 'Crear flujo de trabajo', prompt: 'Quiero crear un flujo de trabajo' },
];

/** Sparkline ilustrativa del widget de actividad. */
const SPARK = [4, 6, 5, 8, 7, 10, 9, 12];

/** Widgets del command center: ocultos hasta tener datos reales que mostrar. */
const MOSTRAR_WIDGETS = false;

/** Ruta del Agente Nova y permiso que la habilita (el slug interno sigue siendo
 *  'agente-alma': es el de los roles en la BD). Sin el permiso, la barra y los
 *  chips que dependen del Agente se ven (misma UI) pero deshabilitados; un chip
 *  con ruta interna (sin '>') sigue vivo. */
export const RUTA_AGENTE = '/apps/agente-nova';
const PERMISO_AGENTE = 'app.agente-alma.view';

/** Aviso «Alma ahora es Nova» sobre el saludo: retirar 2–4 semanas después del lanzamiento. */
const AVISO_TRANSICION = true;

/** Cuántas apps muestra «Tus aplicaciones» (una fila en escritorio). */
const MAX_TUS_APPS = 5;

@Component({
  selector: 'alma-home',
  imports: [RouterLink, FormsModule, LucideAngularModule, AlmaHousingComponent, AppIconArtComponent],
  template: `
    <!-- pb-24: reserva el alto del Dock, que en el Inicio queda SIEMPRE visible
         (flotante, abajo). Sin esto las tarjetas de «Tus aplicaciones» quedaban
         debajo del Dock y ni con scroll se alcanzaban a ver completas. En
         pantallas bajas (variante «compacto») el saludo y la tarjeta de Nova se
         aprietan para que las Apps quepan encima del Dock sin scroll. -->
    <div
      class="mx-auto flex min-h-[72vh] w-full max-w-[1480px] flex-col items-center justify-center pb-24"
    >
      <!-- Saludo -->
      <div class="text-on-wallpaper flex w-full flex-col items-center pt-4 text-center compacto:pt-0">
        @if (avisoTransicion) {
          <span
            class="mb-3 inline-flex items-center gap-1.5 rounded-full bg-card/70 compacto:mb-2 px-3 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-md"
          >
            <lucide-icon name="sparkles" [size]="13" class="text-primary" />
            Alma ahora es Nova
          </span>
        }
        <h1 class="text-3xl font-bold tracking-tight text-foreground sm:text-5xl compacto:text-4xl">
          {{ greeting() }}
        </h1>
        <p class="mt-2 text-base font-medium text-foreground/80 sm:text-lg compacto:mt-1">Sigamos adelante.</p>
        <span aria-hidden="true" class="mt-3 h-1 w-12 rounded-full bg-primary compacto:mt-2"></span>
      </div>

      <!-- Tarjeta principal: pedirle algo a Nova (deshabilitada sin acceso al Agente) -->
      <section
        class="spk-card mt-8 flex w-full max-w-5xl flex-col items-center gap-2 p-5 sm:p-7 md:flex-row md:gap-6 compacto:mt-4 compacto:p-5"
      >
        <div class="order-2 w-full min-w-0 flex-1 md:order-1">
          <h2 class="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            ¿Qué movemos hoy?
          </h2>
          <form
            class="spk-prompt mt-5 flex w-full items-center gap-2 rounded-2xl py-1.5 pl-4 pr-1.5"
            [class.opacity-85]="!agenteListo()"
            (submit)="$event.preventDefault(); enviarPrompt()"
          >
            <lucide-icon name="sparkles" [size]="18" class="shrink-0 text-primary" />
            <input
              type="text"
              name="prompt"
              [(ngModel)]="prompt"
              [disabled]="!agenteListo()"
              placeholder="Cuéntame qué necesitas…"
              aria-label="Pregúntale o pídele algo a Nova"
              autocomplete="off"
              class="h-11 w-full border-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed sm:text-base"
            />
            <button
              type="submit"
              [disabled]="!agenteListo()"
              class="flex h-11 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors enabled:hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Enviar a Nova"
            >
              <lucide-icon name="send" [size]="18" />
            </button>
          </form>

          <!-- Acciones frecuentes: las que dependen del Agente piden acceso a él -->
          <div class="mt-4 flex flex-wrap items-center gap-2.5">
            @for (chip of chips; track chip.label) {
              <button
                type="button"
                class="spk-chip"
                [disabled]="esDelAgente(chip) && !agenteListo()"
                [class.opacity-65]="esDelAgente(chip) && !agenteListo()"
                [class.cursor-not-allowed]="esDelAgente(chip) && !agenteListo()"
                [title]="esDelAgente(chip) && !agenteListo() ? 'Tu rol no tiene acceso al Agente Nova' : ''"
                (click)="accionChip(chip)"
              >
                <span class="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10">
                  <lucide-icon [name]="chip.icon" [size]="14" class="text-primary" />
                </span>
                {{ chip.label }}
              </button>
            }
          </div>
        </div>

        <!-- Esfera de Nova con el estado del Agente -->
        <div class="order-1 flex shrink-0 flex-col items-center md:order-2">
          @if (!agenteListo()) {
            <span
              class="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-foreground"
              title="Tu rol no tiene acceso al Agente Nova. Pídelo a tu administrador en Accesos."
            >
              <span class="h-1.5 w-1.5 rounded-full bg-primary"></span>
              Agente · Sin acceso
            </span>
          }
          <!-- En móvil la esfera va más pequeña para no empujar la barra fuera de la vista. -->
          <alma-housing [size]="190" [interactive]="true" class="-my-2 hidden md:block compacto:hidden" />
          <alma-housing [size]="140" [interactive]="true" class="-my-2 hidden compacto:block" />
          <alma-housing [size]="120" [interactive]="true" class="-my-1 md:hidden" />
        </div>
      </section>

      <!-- Tus aplicaciones: las del usuario según sus permisos (recientes primero) -->
      @if (tusApps().length) {
        <section class="mt-8 w-full max-w-6xl compacto:mt-4">
          <header class="text-on-wallpaper mb-3 flex items-baseline justify-between px-1 compacto:mb-2">
            <h2 class="text-lg font-semibold text-foreground">Tus aplicaciones</h2>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full bg-card/75 px-3 py-1 text-sm font-medium text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-card"
              (click)="launchpad.open.set(true)"
            >
              Ver todas <lucide-icon name="arrow-right" [size]="14" class="text-primary" />
            </button>
          </header>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            @for (app of tusApps(); track app.id) {
              <a
                [routerLink]="app.internalRoute ?? null"
                [attr.href]="app.internalRoute ? null : app.url"
                [attr.target]="app.internalRoute ? null : '_blank'"
                [attr.rel]="app.internalRoute ? null : 'noreferrer'"
                class="spk-card group flex flex-col gap-3 p-4 transition-transform hover:-translate-y-0.5"
              >
                <span class="flex items-start justify-between">
                  <!-- Glifo de color sobre un cuadro suave del color de la App (como el Dock);
                       las Apps con ícono de imagen lo muestran a sangre completa. -->
                  <span
                    class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl"
                    [class.p-2]="!app.iconUrl"
                    [style.background]="app.iconUrl ? null : 'color-mix(in srgb, ' + app.color + ' 14%, transparent)'"
                  >
                    <alma-app-icon-art [app]="app" [flat]="true" />
                  </span>
                  <lucide-icon
                    name="chevron-right"
                    [size]="16"
                    class="text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                </span>
                <span class="min-w-0">
                  <span class="block truncate text-[15px] font-semibold text-foreground">
                    {{ app.nombre }}
                  </span>
                  @if (pendienteDe(app); as p) {
                    <span class="mt-1 flex items-baseline gap-1.5 text-[13px] leading-snug">
                      <span class="text-base font-bold tabular-nums text-primary">{{ p.n }}</span>
                      <span class="font-medium text-foreground">{{ p.texto }}</span>
                    </span>
                  } @else {
                    <span class="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">
                      {{ app.resumen ?? app.descripcion }}
                    </span>
                  }
                </span>
              </a>
            }
          </div>
        </section>
      }

      <!-- Widgets (listos, a la espera del API de resúmenes) -->
      @if (mostrarWidgets) {
      <div class="mt-8 grid w-full gap-4 md:grid-cols-2 xl:grid-cols-5">
        <!-- Continuar trabajando -->
        <section class="spk-card flex flex-col p-4">
          <header class="mb-2.5 flex items-baseline justify-between">
            <h2 class="text-sm font-semibold text-foreground">Continuar trabajando</h2>
            <button
              type="button"
              class="text-xs font-medium text-primary hover:underline"
              (click)="launchpad.open.set(true)"
            >
              Ver todo
            </button>
          </header>
          <div class="flex flex-col gap-1">
            @for (app of recientes(); track app.id) {
              <a
                [routerLink]="app.internalRoute ?? null"
                [attr.href]="app.internalRoute ? null : app.url"
                [attr.target]="app.internalRoute ? null : '_blank'"
                [attr.rel]="app.internalRoute ? null : 'noreferrer'"
                class="group flex items-center gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-accent/60"
              >
                <span class="h-9 w-9 shrink-0 overflow-hidden rounded-[26%] shadow-sm">
                  <alma-app-icon-art [app]="app" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13px] font-medium text-foreground">
                    {{ app.nombre }}
                  </span>
                  <span class="block truncate text-[11px] text-muted-foreground">
                    {{ app.lastUsedAt ?? app.categoria }}
                  </span>
                </span>
                <lucide-icon
                  name="chevron-right"
                  [size]="14"
                  class="text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                />
              </a>
            } @empty {
              <p class="px-1.5 py-3 text-xs text-muted-foreground">
                Tus apps recientes aparecerán aquí.
              </p>
            }
          </div>
        </section>

        <!-- Pendientes para ti -->
        <section class="spk-card flex flex-col p-4">
          <header class="mb-2.5 flex items-baseline justify-between">
            <h2 class="text-sm font-semibold text-foreground">Pendientes para ti</h2>
            <span class="text-[11px] text-muted-foreground">Hoy</span>
          </header>
          <div class="flex flex-1 flex-col justify-center gap-2.5">
            @for (p of pendientes; track p.label) {
              <div class="flex items-center gap-3 px-1">
                <span
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  [class]="p.tono"
                >
                  <lucide-icon [name]="p.icon" [size]="17" />
                </span>
                <span class="flex items-baseline gap-2">
                  <span class="text-xl font-bold tabular-nums text-foreground">{{ p.n }}</span>
                  <span class="text-[13px] text-muted-foreground">{{ p.label }}</span>
                </span>
              </div>
            }
          </div>
        </section>

        <!-- Actividad de procesos -->
        <section class="spk-card flex flex-col p-4">
          <header class="mb-2 flex items-baseline justify-between">
            <h2 class="text-sm font-semibold text-foreground">Actividad de procesos</h2>
            <span class="text-[11px] text-muted-foreground">Hoy</span>
          </header>
          <div class="flex flex-1 flex-col items-center justify-center gap-1.5">
            <div class="relative h-[104px] w-[104px]">
              <svg viewBox="0 0 42 42" class="h-full w-full -rotate-90">
                <circle cx="21" cy="21" r="17.5" fill="none" stroke="var(--muted)" stroke-width="4.5" />
                <circle
                  cx="21" cy="21" r="17.5" fill="none"
                  stroke="var(--primary)" stroke-width="4.5" stroke-linecap="round"
                  [attr.stroke-dasharray]="donutDash"
                />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center">
                <span class="text-2xl font-bold tabular-nums text-foreground">12</span>
                <span class="text-[9.5px] leading-tight text-muted-foreground">procesos<br />ejecutados</span>
              </div>
            </div>
            <span class="flex items-center gap-1 text-[11.5px] font-medium text-primary">
              <lucide-icon name="arrow-up" [size]="12" /> 25% vs. ayer
            </span>
            <svg viewBox="0 0 100 22" class="h-5 w-full max-w-[150px]" preserveAspectRatio="none">
              <path [attr.d]="sparkArea" fill="var(--primary)" opacity="0.12" />
              <path [attr.d]="sparkLine" fill="none" stroke="var(--primary)" stroke-width="1.6" stroke-linecap="round" />
            </svg>
          </div>
        </section>

        <!-- Novedades -->
        <section class="spk-card flex flex-col p-4">
          <header class="mb-2.5 flex items-baseline justify-between">
            <h2 class="text-sm font-semibold text-foreground">Novedades</h2>
          </header>
          <div class="flex flex-col gap-3">
            @for (n of novedades; track n.titulo) {
              <div class="flex items-start gap-2.5">
                <span
                  class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  [class]="n.tono"
                >
                  <lucide-icon [name]="n.icon" [size]="15" />
                </span>
                <div class="min-w-0">
                  @if (n.nuevo) {
                    <span
                      class="mb-0.5 inline-block rounded-full bg-primary px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-primary-foreground"
                    >
                      Nuevo
                    </span>
                  }
                  <p class="text-[13px] font-semibold leading-snug text-foreground">{{ n.titulo }}</p>
                  <p class="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{{ n.texto }}</p>
                  @if (n.to) {
                    <a
                      [routerLink]="n.to"
                      class="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
                    >
                      Conocer más <lucide-icon name="move-right" [size]="12" />
                    </a>
                  }
                </div>
              </div>
            }
          </div>
        </section>

        <!-- Acciones rápidas -->
        <section class="spk-card flex flex-col p-4">
          <header class="mb-1.5 flex items-baseline justify-between">
            <h2 class="text-sm font-semibold text-foreground">Acciones rápidas</h2>
          </header>
          <div class="flex flex-1 flex-col justify-center">
            @for (a of acciones; track a.label; let last = $last) {
              <button
                type="button"
                (click)="accionRapida(a)"
                class="group flex items-center gap-2.5 py-2 text-left"
                [class.border-b]="!last"
                [class.border-border/50]="!last"
              >
                <lucide-icon [name]="a.icon" [size]="16" class="shrink-0 text-primary" />
                <span class="flex-1 text-[13px] font-medium text-foreground">{{ a.label }}</span>
                <lucide-icon
                  name="chevron-right"
                  [size]="14"
                  class="text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                />
              </button>
            }
          </div>
        </section>
      </div>
      }
    </div>
  `,
})
export class HomeComponent {
  private readonly auth = inject(AuthService);
  private readonly apps = inject(ApplicationsService);
  private readonly prefs = inject(PreferencesService);
  private readonly router = inject(Router);
  private readonly inicioApi = inject(InicioApi);
  protected readonly launchpad = inject(LaunchpadService);

  /** Trabajo pendiente por App (slug → {n, texto}); vacío mientras carga o si falla. */
  private readonly pendientesPorApp = signal<PendientesPorApp>({});

  constructor() {
    this.inicioApi
      .obtenerPendientes()
      .then((p) => this.pendientesPorApp.set(p ?? {}))
      .catch(() => {
        /* sin pendientes las tarjetas muestran su descripción, como antes */
      });
  }

  protected prompt = '';
  protected readonly mostrarWidgets = MOSTRAR_WIDGETS;
  /** El chat con Nova se habilita en Inicio para quien tiene acceso al Agente. */
  protected readonly agenteListo = computed(() => this.auth.hasPermission(PERMISO_AGENTE));
  protected readonly avisoTransicion = AVISO_TRANSICION;

  /** Un chip "es del Agente" cuando su acción es un prompt (empieza con '>'). */
  protected esDelAgente(chip: Chip): boolean {
    return chip.action.startsWith('>');
  }
  protected readonly chips = CHIPS;
  protected readonly novedades = NOVEDADES;
  protected readonly pendientes = PENDIENTES;
  protected readonly acciones = ACCIONES_RAPIDAS;

  protected readonly greeting = computed(() => {
    const h = new Date().getHours();
    const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    return `${saludo}, ${firstName(this.auth.user().nombre)}`;
  });

  /** Recientes (orden de uso), con favoritos como respaldo el primer día. */
  protected readonly recientes = computed<Application[]>(() => {
    const porId = new Map(this.apps.applications().map((a) => [a.id, a]));
    const recientes = this.prefs
      .recentApps()
      .map((id) => porId.get(id))
      .filter((a): a is Application => !!a);
    const respaldo = this.apps.favorites().filter((a) => !recientes.includes(a));
    return [...recientes, ...respaldo].slice(0, 3);
  });

  /** Apps del usuario para la fila del Inicio: primero las que tienen trabajo
   *  pendiente, luego recientes, favoritas y el resto del catálogo. El Agente
   *  queda fuera: ya tiene la tarjeta principal. */
  protected readonly tusApps = computed<Application[]>(() => {
    const todas = this.apps.applications().filter((a) => a.id !== 'app-agente-alma');
    const porId = new Map(todas.map((a) => [a.id, a]));
    const recientes = this.prefs
      .recentApps()
      .map((id) => porId.get(id))
      .filter((a): a is Application => !!a);
    this.pendientesPorApp(); // dependencia: reordena cuando llegan los pendientes
    const conPendientes = todas.filter((a) => this.pendienteDe(a));
    const orden = [...conPendientes, ...recientes, ...todas.filter((a) => a.favorito), ...todas];
    return [...new Set(orden)].slice(0, MAX_TUS_APPS);
  });

  /** Pendiente de una App (el backend responde por slug; el id es `app-<slug>`). */
  protected pendienteDe(app: Application) {
    return this.pendientesPorApp()[app.id.replace(/^app-/, '')] ?? null;
  }

  // Donut: 12 de 16 procesos del día (ilustrativo) sobre circunferencia 2π·17.5
  protected readonly donutDash = `${(12 / 16) * 110} 110`;
  protected readonly sparkLine = sparkPath(false);
  protected readonly sparkArea = sparkPath(true);

  protected enviarPrompt(): void {
    if (!this.agenteListo()) return;
    const texto = this.prompt.trim();
    this.irAlAgente(texto || undefined);
  }

  protected accionChip(chip: Chip): void {
    if (this.esDelAgente(chip)) {
      if (this.agenteListo()) this.irAlAgente(chip.action.slice(1));
      return; // deshabilitado: el botón ya lo comunica
    }
    void this.router.navigateByUrl(chip.action);
  }

  protected accionRapida(a: AccionRapida): void {
    if (a.prompt) this.irAlAgente(a.prompt);
    else if (a.to) void this.router.navigateByUrl(a.to);
  }

  /** Abre el Agente Nova; si hay texto, el chat lo envía apenas cargue. */
  private irAlAgente(texto?: string): void {
    if (texto) {
      try {
        sessionStorage.setItem(AGENTE_BORRADOR_KEY, texto);
      } catch {
        /* sin sessionStorage el usuario simplemente vuelve a escribirlo */
      }
    }
    this.prompt = '';
    void this.router.navigateByUrl(RUTA_AGENTE);
  }
}

/** Traza la sparkline (y su área) del widget de actividad. */
function sparkPath(area: boolean): string {
  const max = Math.max(...SPARK);
  const pts = SPARK.map((v, i) => {
    const x = (i / (SPARK.length - 1)) * 100;
    const y = 20 - (v / max) * 17;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  const linea = `M${pts.join(' L')}`;
  return area ? `${linea} L100 22 L0 22 Z` : linea;
}
