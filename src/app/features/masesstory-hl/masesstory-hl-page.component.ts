// App «Masesstory_HL» (Afiliaciones y Traslados del Obligatorio): validación de
// Historias Laborales (HL), v2. Todo se procesa en el navegador: los archivos no se
// envían al servidor y no queda nada guardado al cerrar la pestaña.
//
//   1. Consolidar: une los Excel de cada afiliado (o carga un consolidado existente).
//   2. Validaciones: umbrales, mensajes de Calidad de Aportes / Completitud /
//      Consistencia y Entradas y Salidas, para Skandia y/o Skandia Alternativo.
//   3. Aportes: cruza los periodos de Calidad de Aportes con el archivo de aportes.
//
// Las reglas están en core/hl-core.ts y las descargas en core/hl-export.ts.

import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import type * as ExcelJSNs from 'exceljs';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { AccessDeniedComponent } from '../../shared/components/access-denied.component';
import {
  ES, SECCIONES, UMBRALES, aplicar, analizarAportes, consolidar, parsear,
  type Aplicado, type ClaveSeccion, type Cliente, type ClienteAportes, type Evaluacion, type Faltante, type Fila, type Fondo,
  type HallazgoCliente, type InformeArchivo, type LineaAportes, type MensajeCliente, type Parseado, type ResultadoAportes,
} from './core/hl-core';
import * as Exportar from './core/hl-export';
import { HlClienteComponent, RES_TONO, RES_TXT, origenTxt, pctTxt, tonoRegla } from './hl-cliente.component';
import { HlTablaComponent, type Col, type Tono } from './hl-tabla.component';

export const PERM_VIEW = 'app.masesstory-hl.view';

type Paso = 1 | 2 | 3;
type Vista2 = 'umbrales' | ClaveSeccion | 'es';
type Vista3 = 'clientes' | 'faltantes' | 'lineas';
type Descarga = 'consolidado' | 'umbrales' | 'seccion' | 'es' | 'faltantes' | 'txt';

interface Fuente { tipo: 'generado' | 'existente'; nombre: string; informe: InformeArchivo[]; libro: ExcelJSNs.Workbook | null; }
interface Aportes { r: ResultadoAportes; nombre: string; bytes: Uint8Array; }
interface FilaSeccion extends Partial<MensajeCliente> { clave: string; doc: string; afp: string; u: Evaluacion | null; sinMsg?: boolean; }

const esExcel = (f: File) => /\.xls[xm]$/i.test(f.name) && !f.name.startsWith('~$');
const siguienteCuadro = () => new Promise<void>((r) => setTimeout(r, 0));
const fmt = (n: number) => n.toLocaleString('es-CO');
const pl = (n: number, a: string, b: string) => `${fmt(n)} ${n === 1 ? a : b}`;
const tonoValor = (v: number | null | undefined, min: number): Tono | null => (v == null ? 'mute' : v < min ? 'bad' : 'ok');

const decUtf = new TextDecoder('utf-8', { fatal: true });
const decLat = new TextDecoder('windows-1252');

@Component({
  selector: 'alma-masesstory-hl-page',
  imports: [DecimalPipe, RouterLink, LucideAngularModule, AccessDeniedComponent, HlTablaComponent, HlClienteComponent],
  template: `
    @if (!puedeVer()) {
      <alma-access-denied />
    } @else {
      <div class="mx-auto w-full max-w-[1800px] space-y-4 px-4 py-4 sm:px-6">
        <div class="flex flex-wrap items-center gap-3">
          <a routerLink="/" class="glass inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground shadow-[var(--shadow-sm)] hover:text-primary">
            <lucide-icon name="arrow-left" [size]="16" /> Inicio
          </a>
          <div class="min-w-0 flex-1">
            <h1 class="text-on-wallpaper text-2xl font-bold tracking-tight text-foreground">Masesstory_HL</h1>
            <p class="text-on-wallpaper text-sm text-foreground/80">Validación de Historias Laborales.</p>
          </div>
          <!-- Pasos -->
          <nav class="glass flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1 shadow-[var(--shadow-sm)]" aria-label="Pasos">
            @for (p of pasos; track p.n) {
              <button
                type="button"
                class="flex h-9 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors disabled:opacity-40"
                [class]="paso() === p.n ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent'"
                [attr.aria-current]="paso() === p.n ? 'step' : null"
                [disabled]="ocupado() || !pasoHabilitado(p.n)"
                (click)="irA(p.n)"
              >
                <span
                  class="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold"
                  [class]="paso() === p.n ? 'bg-primary-foreground/20' : pasoListo(p.n) ? 'bg-emerald-500 text-white' : 'bg-[var(--surface-sunken)]'"
                >
                  @if (pasoListo(p.n) && paso() !== p.n) { <lucide-icon name="check" [size]="12" /> } @else { {{ p.n }} }
                </span>
                {{ p.t }}
              </button>
            }
          </nav>
        </div>

        <!-- Encabezado del paso -->
        <section class="glass grid gap-4 rounded-3xl p-4 shadow-[var(--shadow-sm)] md:grid-cols-[1fr_auto] sm:p-5">
          <div class="min-w-0 space-y-3">
            <div>
              <h2 class="text-lg font-bold text-foreground">{{ heroTitulo() }}</h2>
              <p class="mt-1 max-w-3xl text-sm text-muted-foreground">{{ heroTexto() }}</p>
            </div>

            @if (paso() === 2) {
              <div class="flex flex-wrap items-center gap-2" role="group" aria-label="AFP a incluir">
                <span class="text-xs font-semibold text-muted-foreground">AFP a incluir</span>
                @for (f of fondos; track f.k) {
                  <button
                    type="button"
                    class="alma-btn h-8 w-auto rounded-full px-3 text-xs"
                    [class]="sel().has(f.k) ? 'alma-btn-primary' : 'alma-btn-outline'"
                    [attr.aria-pressed]="sel().has(f.k)"
                    [disabled]="ocupado()"
                    (click)="cambiarAfp(f.k)"
                  >
                    @if (sel().has(f.k)) { <lucide-icon name="check" [size]="13" /> }
                    {{ f.t }}
                  </button>
                }
              </div>
            }

            <div class="flex flex-wrap items-center gap-2">
              @if (paso() === 1) {
                <label class="alma-btn alma-btn-primary h-10 cursor-pointer rounded-xl text-sm" [class.pointer-events-none]="ocupado()" [class.opacity-50]="ocupado()">
                  <lucide-icon name="upload-cloud" [size]="16" /> {{ fuente() ? 'Consolidar otros archivos' : 'Elegir archivos para consolidar' }}
                  <input type="file" class="sr-only" multiple accept=".xlsx,.xlsm" [disabled]="ocupado()" (change)="elegirIndividuales($event)" />
                </label>
                <label class="alma-btn alma-btn-outline h-10 w-auto cursor-pointer rounded-xl px-4 text-sm" [class.pointer-events-none]="ocupado()" [class.opacity-50]="ocupado()">
                  <lucide-icon name="folder-input" [size]="16" /> Carpeta completa
                  <input type="file" class="sr-only" webkitdirectory [disabled]="ocupado()" (change)="elegirIndividuales($event)" />
                </label>
                <label class="alma-btn alma-btn-outline h-10 w-auto cursor-pointer rounded-xl px-4 text-sm" [class.pointer-events-none]="ocupado()" [class.opacity-50]="ocupado()">
                  <lucide-icon name="file-spreadsheet" [size]="16" /> {{ fuente() ? 'Cargar otro consolidado' : 'Ya tengo el consolidado' }}
                  <input type="file" class="sr-only" accept=".xlsx,.xlsm" [disabled]="ocupado()" (change)="elegirConsolidado($event)" />
                </label>
              } @else if (paso() === 2) {
                <button type="button" class="alma-btn alma-btn-primary h-10 rounded-xl text-sm" [disabled]="ocupado() || !v()?.aportes?.length" (click)="irA(3)">
                  Continuar con Aportes <lucide-icon name="arrow-right" [size]="16" />
                </button>
                <button type="button" class="alma-btn alma-btn-outline h-10 w-auto rounded-xl px-4 text-sm" [disabled]="ocupado()" (click)="irA(1)">Cambiar archivos</button>
              } @else {
                <label class="alma-btn alma-btn-primary h-10 cursor-pointer rounded-xl text-sm" [class.pointer-events-none]="ocupado()" [class.opacity-50]="ocupado()">
                  <lucide-icon name="file-text" [size]="16" /> {{ aportes() ? 'Cargar otro archivo de aportes' : 'Elegir archivo de aportes' }}
                  <input type="file" class="sr-only" accept=".txt,text/plain" [disabled]="ocupado()" (change)="elegirAportes($event)" />
                </label>
              }
            </div>

            <p class="flex items-start gap-1.5 text-xs text-muted-foreground">
              <lucide-icon name="info" [size]="13" class="mt-px shrink-0" />
              <span>{{ heroNota() }} Los archivos se leen en tu navegador y no se envían a ningún servidor.</span>
            </p>

            @if (progreso(); as p) {
              <div class="space-y-1.5" role="status" aria-live="polite">
                <div class="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span class="truncate">{{ p.texto }}</span>
                  <span class="tabular-nums">{{ p.frac * 100 | number: '1.0-0' }}%</span>
                </div>
                <div class="h-2 overflow-hidden rounded-full bg-[var(--surface-sunken)]">
                  <div class="h-full rounded-full bg-primary transition-[width]" [style.width.%]="p.frac * 100"></div>
                </div>
              </div>
            }
            @if (error(); as e) {
              <p class="flex items-start gap-1.5 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <lucide-icon name="alert-triangle" [size]="16" class="mt-0.5 shrink-0" /> {{ e }}
              </p>
            }
          </div>

          <!-- Resumen numérico del paso -->
          <div class="grid min-w-[15rem] content-start gap-2">
            <div class="rounded-2xl bg-[var(--surface-sunken)] px-4 py-3">
              <p class="text-3xl font-bold tabular-nums text-foreground">{{ resumen().num }}</p>
              <p class="text-xs text-muted-foreground">{{ resumen().etiqueta }}</p>
            </div>
            @for (s of resumen().partes; track s.t) {
              <p class="flex items-center gap-2 px-1 text-xs text-foreground">
                <span class="h-2.5 w-2.5 shrink-0 rounded-full" [class]="punto[s.tono]"></span> {{ s.t }}
              </p>
            }
          </div>
        </section>

        <!-- Resultados -->
        @if (vacio(); as msg) {
          <div class="glass rounded-3xl px-5 py-12 text-center shadow-[var(--shadow-sm)]">
            <p class="font-semibold text-foreground">{{ msg[0] }}</p>
            <p class="mt-1 text-sm text-muted-foreground">{{ msg[1] }}</p>
          </div>
        } @else {
          <section class="glass overflow-hidden rounded-3xl shadow-[var(--shadow-sm)]">
            <header class="flex flex-wrap items-start gap-3 border-b border-border/60 px-4 py-3">
              <div class="min-w-[16rem] flex-1">
                <h2 class="text-sm font-bold text-foreground">{{ cab().titulo }}</h2>
                <p class="mt-0.5 text-xs text-muted-foreground">{{ cab().sub }}</p>
              </div>
              <div class="flex flex-wrap gap-2">
                @for (d of cab().descargas; track d.id) {
                  <button
                    type="button"
                    class="alma-btn h-9 shrink-0 whitespace-nowrap rounded-lg text-sm"
                    [class]="$first ? 'alma-btn-primary' : 'alma-btn-outline w-auto px-3'"
                    [disabled]="!!descargando() || ocupado() || d.vacio"
                    (click)="descargar(d.id)"
                  >
                    <lucide-icon [name]="descargando() === d.id ? 'loader-2' : 'download'" [size]="15" [class.animate-spin]="descargando() === d.id" />
                    {{ descargando() === d.id ? 'Preparando…' : d.t }}
                  </button>
                }
                @if (paso() === 1) {
                  <button type="button" class="alma-btn alma-btn-primary h-9 rounded-lg text-sm" [disabled]="ocupado()" (click)="irA(2)">
                    Continuar con validaciones <lucide-icon name="arrow-right" [size]="15" />
                  </button>
                }
              </div>
            </header>

            <div class="flex flex-wrap items-center gap-2 px-4 pt-3">
              @if (pestanas().length) {
                <div class="flex flex-wrap gap-1 rounded-xl bg-[var(--surface-sunken)] p-1" role="tablist">
                  @for (t of pestanas(); track t.id) {
                    <button
                      type="button"
                      role="tab"
                      class="h-8 rounded-lg px-3 text-xs font-medium"
                      [class]="t.activa ? 'bg-card text-foreground shadow-[var(--shadow-sm)]' : 'text-muted-foreground hover:text-foreground'"
                      [attr.aria-selected]="t.activa"
                      (click)="elegirVista(t.id)"
                    >
                      {{ t.t }} <span class="tabular-nums">({{ t.n | number }})</span>
                    </button>
                  }
                </div>
              }
              <span class="flex-1"></span>
              <label class="relative">
                <lucide-icon name="search" [size]="14" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  class="h-9 w-80 max-w-full rounded-lg border border-border bg-transparent pl-8 pr-3 text-sm outline-none focus:border-primary"
                  [placeholder]="cab().buscar"
                  [value]="q()"
                  (input)="buscar($any($event.target).value)"
                />
              </label>
            </div>
            @if (chips().length) {
              <div class="flex flex-wrap gap-1.5 px-4 pt-2">
                @for (c of chips(); track c.id) {
                  <button
                    type="button"
                    class="h-7 rounded-full border px-3 text-xs font-medium"
                    [class]="chip() === c.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'"
                    [attr.aria-pressed]="chip() === c.id"
                    (click)="chip.set(c.id)"
                  >
                    {{ c.t }} <span class="tabular-nums">({{ c.n | number }})</span>
                  </button>
                }
              </div>
            }

            <div class="mt-3 border-t border-border/60">
              @switch (tabla()) {
                @case ('archivos') { <hl-tabla [id]="idTabla()" [cols]="colsArchivos" [filas]="filasArchivos()" [clave]="claveArchivo" (abrirCliente)="abrirCliente($event)" /> }
                @case ('umbrales') { <hl-tabla [id]="idTabla()" [cols]="colsUmbrales()" [filas]="filasUmbrales()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
                @case ('seccion') { <hl-tabla [id]="idTabla()" [cols]="colsSeccion()" [filas]="filasSeccion()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
                @case ('es') { <hl-tabla [id]="idTabla()" [cols]="colsES" [filas]="filasES()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
                @case ('clientes') { <hl-tabla [id]="idTabla()" [cols]="colsClientes" [filas]="filasClientes()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
                @case ('faltantes') { <hl-tabla [id]="idTabla()" [cols]="colsFaltantes" [filas]="filasFaltantes()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
                @case ('lineas') { <hl-tabla [id]="idTabla()" [cols]="colsLineas()" [filas]="filasLineas()" [clave]="claveFila" (abrirCliente)="abrirCliente($event)" /> }
              }
            </div>
          </section>
          <p class="px-1 text-xs text-muted-foreground">Haz clic en una fila para abrir el detalle del afiliado.</p>
        }

        <!-- Reglas -->
        <details class="glass rounded-3xl px-4 py-3 shadow-[var(--shadow-sm)] sm:px-5">
          <summary class="cursor-pointer text-sm font-semibold text-foreground">Reglas que aplica la herramienta</summary>
          <p class="mt-1 text-xs text-muted-foreground">Son fijas: no se toman de los archivos que cargas.</p>
          <div class="mt-3 grid gap-4 text-sm md:grid-cols-2">
            @for (g of reglas; track g.t) {
              <div>
                <h3 class="mb-1.5 text-xs font-bold uppercase tracking-wider text-foreground/65">{{ g.t }}</h3>
                <dl class="space-y-1.5">
                  @for (r of g.items; track r[0]) {
                    <div><dt class="font-medium text-foreground">{{ r[0] }}</dt><dd class="text-muted-foreground">{{ r[1] }}</dd></div>
                  }
                </dl>
              </div>
            }
          </div>
        </details>
      </div>

      @if (clienteAbierto(); as c) {
        <hl-cliente
          [c]="c"
          [afpTxt]="'AFP: ' + afpTxt()"
          [aportes]="aportesCliente()"
          [lineas]="lineasCliente()"
          (cerrar)="clienteAbierto.set(null)"
        />
      }
    }
  `,
})
export class MasesstoryHlPageComponent {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly puedeVer = computed(() => this.auth.hasPermission(PERM_VIEW));
  protected readonly pasos: { n: Paso; t: string }[] = [{ n: 1, t: 'Consolidar' }, { n: 2, t: 'Validaciones' }, { n: 3, t: 'Aportes' }];
  protected readonly fondos: { k: Fondo; t: string }[] = [{ k: 'skandia', t: 'Skandia' }, { k: 'alt', t: 'Skandia Alternativo' }];
  protected readonly punto: Record<Tono, string> = {
    ok: 'bg-emerald-500', bad: 'bg-red-500', warn: 'bg-amber-500', aseg: 'bg-sky-500', mute: 'bg-muted-foreground', neutro: 'bg-foreground',
  };

  // Estado
  protected readonly paso = signal<Paso>(1);
  protected readonly ocupado = signal(false);
  protected readonly progreso = signal<{ frac: number; texto: string } | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly fuente = signal<Fuente | null>(null);
  private readonly parseado = signal<Parseado | null>(null);
  protected readonly sel = signal<Set<Fondo>>(new Set(['skandia']));
  protected readonly aportes = signal<Aportes | null>(null);
  protected readonly descargando = signal<Descarga | null>(null);
  protected readonly clienteAbierto = signal<Cliente | null>(null);

  // Vista
  protected readonly vista2 = signal<Vista2>('umbrales');
  protected readonly vista3 = signal<Vista3>('clientes');
  protected readonly chip = signal('todos');
  protected readonly q = signal('');
  private qTimer: ReturnType<typeof setTimeout> | undefined;

  /** Resultado de las validaciones para las AFP elegidas (aplicar() es rápido: se recalcula). */
  protected readonly v = computed<Aplicado | null>(() => {
    const p = this.parseado();
    return p ? aplicar(p, this.sel()) : null;
  });
  protected readonly afpTxt = computed(() => Exportar.afpTxt(this.sel()));

  // ── Navegación ─────────────────────────────────────────────────────────────

  protected pasoHabilitado(n: Paso): boolean {
    return n === 1 || (n === 2 && !!this.v()) || (n === 3 && !!this.v()?.aportes.length);
  }

  protected pasoListo(n: Paso): boolean {
    return n === 1 ? !!this.fuente() : n === 2 ? !!this.v() : !!this.aportes();
  }

  protected irA(n: Paso): void {
    if (!this.pasoHabilitado(n)) return;
    this.paso.set(n);
    this.error.set(null);
    this.q.set('');
    this.chip.set(this.chipInicial());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected elegirVista(id: string): void {
    if (this.paso() === 2) this.vista2.set(id as Vista2);
    else this.vista3.set(id as Vista3);
    this.chip.set(this.chipInicial());
  }

  private chipInicial(): string {
    return this.paso() === 2 && !['umbrales', 'es'].includes(this.vista2()) ? 'falla' : 'todos';
  }

  protected buscar(t: string): void {
    clearTimeout(this.qTimer);
    this.qTimer = setTimeout(() => this.q.set(t), 200);
  }

  private coincide(...vals: unknown[]): boolean {
    const q = this.q().trim().toLowerCase();
    return !q || vals.some((v) => String(v ?? '').toLowerCase().includes(q));
  }

  // ── Encabezado ─────────────────────────────────────────────────────────────

  protected readonly heroTitulo = computed(() => [
    'Consolida las historias laborales en un solo archivo.',
    'Valida la calificación de cada afiliado.',
    'Ubica en Aportes los periodos de cada afiliado.',
  ][this.paso() - 1]);

  protected readonly heroTexto = computed(() => {
    if (this.paso() === 1) {
      return 'Elige los Excel de cada afiliado, con sus hojas Resumen y Detalle mensajes. La herramienta arma el consolidado y lo deja listo para las validaciones. Si ya tienes el consolidado, cárgalo directamente.';
    }
    if (this.paso() === 2) {
      return 'Se evalúan los umbrales de Estado de la calificación y se extraen los mensajes de Calidad de Aportes, Completitud y Consistencia. También se revisan las Entradas y Salidas del Web Service para las AFP que elijas.';
    }
    const v = this.v();
    return `Sube el archivo de aportes. Se buscarán ${pl(v?.porDoc.size ?? 0, 'afiliado', 'afiliados')} y ${pl(v?.aportes.length ?? 0, 'mensaje', 'mensajes')} de Calidad de Aportes (${this.afpTxt()}).`;
  });

  protected readonly heroNota = computed(() => {
    const f = this.fuente();
    if (this.paso() === 1) {
      return f ? `En uso: ${f.nombre}. Si cargas otros archivos, las validaciones y el cruce con Aportes vuelven a empezar.`
        : 'Puedes elegir muchos archivos a la vez (Ctrl + A dentro de la carpeta).';
    }
    if (this.paso() === 2) return `En uso: ${f?.nombre}.`;
    const a = this.aportes();
    return a ? `Archivo: ${a.nombre}.` : 'Formato .txt, como Aportes.txt.';
  });

  protected readonly resumen = computed((): { num: string; etiqueta: string; partes: { t: string; tono: Tono }[] } => {
    if (this.paso() === 1) {
      const f = this.fuente();
      if (!f) return { num: '—', etiqueta: 'Elige los archivos para empezar', partes: [] };
      const n = (e: InformeArchivo['estado']) => f.informe.filter((x) => x.estado === e).length;
      return {
        num: fmt(f.informe.length - n('error')), etiqueta: 'archivos en el consolidado',
        partes: [
          { t: pl(n('completo'), 'completo', 'completos'), tono: 'ok' as Tono },
          { t: pl(n('incompleto'), 'sin una de sus hojas', 'sin una de sus hojas'), tono: 'warn' as Tono },
          { t: pl(n('error'), 'no se pudo abrir', 'no se pudieron abrir'), tono: 'bad' as Tono },
        ].filter((_, i) => i === 0 || [n('incompleto'), n('error')][i - 1] > 0),
      };
    }
    if (this.paso() === 2) {
      const v = this.v() as Aplicado;
      return {
        num: fmt(v.umbrales.length), etiqueta: v.umbrales.length === 1 ? 'AFP evaluada' : 'AFP evaluadas',
        partes: [
          { t: pl(v.ok, 'OK', 'OK'), tono: 'ok' },
          { t: pl(v.noCumple, 'no cumple', 'no cumplen'), tono: 'bad' },
          ...(v.noDet ? [{ t: `${pl(v.noDet, 'no determinado', 'no determinados')} (no se reportan)`, tono: 'mute' as Tono }] : []),
        ],
      };
    }
    const a = this.aportes()?.r;
    if (!a) return { num: '—', etiqueta: 'Sube el archivo de aportes para ver el cruce', partes: [] };
    const tot = a.pEncontrados + a.pNoEncontrados + a.pClienteAusente;
    return {
      num: fmt(a.pEncontrados), etiqueta: `${a.pEncontrados === 1 ? 'periodo encontrado' : 'periodos encontrados'} de ${fmt(tot)}`,
      partes: [
        { t: pl(a.pEncontrados, 'periodo encontrado', 'periodos encontrados'), tono: 'ok' },
        { t: pl(a.pNoEncontrados, 'periodo no encontrado', 'periodos no encontrados'), tono: 'warn' },
        { t: pl(a.pClienteAusente, 'periodo de afiliado ausente', 'periodos de afiliados ausentes'), tono: 'bad' },
      ],
    };
  });

  protected readonly vacio = computed((): [string, string] | null => {
    if (this.paso() === 1 && !this.fuente()) return ['Aún no hay archivos', 'Elige los Excel individuales o carga un consolidado.'];
    if (this.paso() === 3 && !this.aportes()) {
      return ['Falta el archivo de aportes', `Súbelo arriba. Se cruzará con ${pl(this.v()?.porDoc.size ?? 0, 'afiliado', 'afiliados')} de Calidad de Aportes.`];
    }
    return null;
  });

  // ── Cabecera, pestañas y chips de la tabla ─────────────────────────────────

  protected readonly cab = computed((): { titulo: string; sub: string; buscar: string; descargas: { id: Descarga; t: string; vacio?: boolean }[] } => {
    const paso = this.paso();
    if (paso === 1) {
      const f = this.fuente();
      if (!f) return { titulo: '', sub: '', buscar: '', descargas: [] };
      const n = (e: InformeArchivo['estado']) => f.informe.filter((x) => x.estado === e).length;
      const generado = f.tipo === 'generado';
      return {
        titulo: generado ? `Consolidado listo: ${pl(f.informe.length - n('error'), 'archivo', 'archivos')}` : `Consolidado cargado: ${pl(f.informe.length, 'archivo', 'archivos')}`,
        sub: generado
          ? `${n('incompleto') ? `${pl(n('incompleto'), 'archivo no tiene', 'archivos no tienen')} alguna de sus hojas. ` : 'Todos los archivos tienen sus dos hojas. '}${n('error') ? `${pl(n('error'), 'archivo no se pudo abrir y quedó', 'archivos no se pudieron abrir y quedaron')} por fuera.` : ''}`
          : `Se leyó ${f.nombre}. ${n('incompleto') ? `${pl(n('incompleto'), 'bloque no tiene', 'bloques no tienen')} Resumen o Detalle mensajes.` : 'Todos los bloques tienen Resumen y Detalle mensajes.'}`,
        buscar: 'Buscar archivo',
        descargas: generado ? [{ id: 'consolidado', t: 'Descargar consolidado (Excel)' }] : [],
      };
    }
    const v = this.v() as Aplicado;
    if (paso === 2) {
      const vista = this.vista2();
      if (vista === 'umbrales') {
        return {
          titulo: v.umbrales.length ? `Umbrales: ${pl(v.ok, 'OK', 'OK')} y ${pl(v.noCumple, 'no cumple', 'no cumplen')}` : 'Umbrales: no hay AFP para evaluar',
          sub: `${pl(v.umbrales.length, 'evaluación', 'evaluaciones')} de ${this.afpTxt()} en ${pl(new Set(v.umbrales.map((u) => u.clave)).size, 'afiliado', 'afiliados')}. Datos básicos ≥ 90%, Aportes AFP ≥ 100%, Completitud ≥ 90% y Consistencia total ≥ 85%. Abre la pestaña de cada tabla para ver los mensajes de quienes no cumplen.`,
          buscar: 'Buscar documento o nombre',
          descargas: [{ id: 'umbrales', t: 'Descargar Excel de umbrales', vacio: !v.umbrales.length }],
        };
      }
      if (vista === 'es') {
        const errores = v.es.filter((h) => h.error);
        return {
          titulo: v.es.length ? `Entradas y Salidas: ${pl(errores.length, 'hallazgo', 'hallazgos')} en ${pl(new Set(errores.map((h) => h.clave)).size, 'afiliado', 'afiliados')}` : 'Entradas y Salidas: sin hallazgos',
          sub: `Hoja Web Services AFP, movimientos con destino ${this.afpTxt()}, de la fecha más antigua a la más reciente. Valores con tolerancia de $${ES.TOLERANCIA} (se informa) y máximo ${ES.DIAS_MAX} días corridos entre salida y entrada.`,
          buscar: 'Buscar documento, hallazgo o mensaje',
          descargas: [{ id: 'es', t: 'Descargar Excel de Entradas y Salidas', vacio: !v.es.length && !v.esMovs.length }],
        };
      }
      const x = Exportar.compDe(vista);
      const fallan = new Set(v.umbrales.filter((u) => !Exportar.cumpleComp(u, vista)).map((u) => u.clave)).size;
      return {
        titulo: this.chip() === 'todos' ? `${Exportar.SEC_LABEL[vista]}: ${pl(v[vista].length, 'mensaje', 'mensajes')}`
          : `${Exportar.SEC_LABEL[vista]}: ${pl(fallan, 'afiliado no cumple', 'afiliados no cumplen')} ${x.label} ≥ ${x.min}%`,
        sub: this.chip() === 'todos' ? `Todos los mensajes de la tabla «${SECCIONES[vista].titulo}» de ${this.afpTxt()}.`
          : `Mensajes de la tabla «${SECCIONES[vista].titulo}» de quienes no cumplen el componente ${x.label}.`,
        buscar: 'Buscar documento, periodo o código',
        descargas: [{ id: 'seccion', t: `Descargar Excel de ${Exportar.SEC_LABEL[vista]}`, vacio: !v[vista].length }],
      };
    }
    const a = this.aportes();
    if (!a) return { titulo: '', sub: '', buscar: '', descargas: [] };
    const faltan = a.r.faltantes.length;
    return {
      titulo: faltan ? `Resultado: ${pl(faltan, 'periodo no encontrado', 'periodos no encontrados')}` : 'Resultado: se encontraron todos los periodos',
      sub: `${pl(a.r.lineasLeidas, 'línea leída', 'líneas leídas')} en ${a.nombre}, ${pl(a.r.lineasCliente, 'línea de afiliado detectada', 'líneas de afiliado detectadas')} y ${pl(a.r.salida.length, 'línea identificada', 'líneas identificadas')} para ${pl(a.r.clientes.filter((k) => k.lineas).length, 'afiliado', 'afiliados')}.`,
      buscar: 'Buscar documento o periodo',
      descargas: [{ id: 'txt', t: 'Descargar líneas (TXT)', vacio: !a.r.salida.length }, { id: 'faltantes', t: 'Descargar no encontrados (Excel)' }],
    };
  });

  protected readonly pestanas = computed((): { id: string; t: string; n: number; activa: boolean }[] => {
    const v = this.v();
    if (this.paso() === 2 && v) {
      const vista = this.vista2();
      return ([['umbrales', 'Umbrales', v.umbrales.length], ['aportes', 'Calidad de Aportes', v.aportes.length],
        ['completitud', 'Completitud', v.completitud.length], ['consistencia', 'Consistencia', v.consistencia.length],
        ['es', 'Entradas y Salidas', v.es.length]] as const).map(([id, t, n]) => ({ id, t, n, activa: vista === id }));
    }
    const a = this.aportes();
    if (this.paso() === 3 && a) {
      const vista = this.vista3();
      return ([['clientes', 'Por afiliado', a.r.clientes.length], ['faltantes', 'No encontrados', a.r.faltantes.length],
        ['lineas', 'Líneas identificadas', a.r.salida.length]] as const).map(([id, t, n]) => ({ id, t, n, activa: vista === id }));
    }
    return [];
  });

  protected readonly chips = computed((): { id: string; t: string; n: number }[] => {
    const paso = this.paso();
    if (paso === 1) {
      const f = this.fuente();
      if (!f) return [];
      const n = (e: string) => f.informe.filter((x) => x.estado === e).length;
      return [{ id: 'todos', t: 'Todos', n: f.informe.length }, { id: 'completo', t: 'Completos', n: n('completo') },
        { id: 'incompleto', t: 'Incompletos', n: n('incompleto') }, ...(n('error') ? [{ id: 'error', t: 'Con error', n: n('error') }] : [])];
    }
    const v = this.v();
    if (paso === 2 && v) {
      const vista = this.vista2();
      if (vista === 'umbrales') return [{ id: 'todos', t: 'Todos', n: v.umbrales.length }, { id: 'OK', t: 'OK', n: v.ok }, { id: 'NO CUMPLE', t: 'No cumple', n: v.noCumple }];
      if (vista === 'es') {
        return [{ id: 'todos', t: 'Todos', n: v.es.length }, { id: 'errores', t: 'Errores', n: v.es.filter((h) => h.error).length },
          { id: 'mensaje', t: 'Coinciden con un mensaje', n: v.es.filter((h) => h.mensaje).length },
          { id: 'aseg', t: 'Entradas de aseguradoras', n: v.es.filter((h) => h.aseg).length }];
      }
      return [{ id: 'falla', t: 'No cumplen el umbral', n: this.filasFalla().length }, { id: 'todos', t: 'Todos los mensajes', n: v[vista].length }];
    }
    const a = this.aportes();
    if (paso === 3 && a && this.vista3() === 'clientes') {
      const cnt = (e: string) => a.r.clientes.filter((k) => this.estadoEn(k, e)).length;
      return [{ id: 'todos', t: 'Todos', n: cnt('todos') }, { id: 'completo', t: 'Completos', n: cnt('completo') },
        { id: 'faltantes', t: 'Con faltantes', n: cnt('faltantes') }, { id: 'ausente', t: 'No están en Aportes', n: cnt('ausente') }];
    }
    return [];
  });

  private estadoEn(k: ClienteAportes, e: string): boolean {
    return e === 'todos' || k.estado === e || (e === 'faltantes' && (k.estado === 'parcial' || k.estado === 'sin_periodos'));
  }

  // ── Tablas ─────────────────────────────────────────────────────────────────

  protected readonly tabla = computed(() => {
    const paso = this.paso();
    if (paso === 1) return 'archivos';
    if (paso === 2) { const v = this.vista2(); return v === 'umbrales' || v === 'es' ? v : 'seccion'; }
    return this.vista3();
  });
  protected readonly idTabla = computed(() => `${this.paso()}:${this.paso() === 2 ? this.vista2() : this.vista3()}:${this.fuente()?.nombre}`);
  protected readonly claveFila = (r: { clave: string }) => (this.v()?.clientes.has(r.clave) ? r.clave : '');
  protected readonly claveArchivo = (r: InformeArchivo) => {
    if (r.estado === 'error') return '';
    const base = r.archivo.replace(/\.[^.]+$/, '');
    const k = base.replace(/\D/g, '').replace(/^0+/, '') || base;
    return this.v()?.clientes.has(k) ? k : '';
  };

  // Paso 1
  protected readonly colsArchivos: Col<InformeArchivo>[] = [
    { h: 'Archivo', texto: (x) => x.archivo },
    { h: 'Resumen', pills: (x) => (x.estado === 'error' ? [] : [x.resumen ? { t: 'Sí', tono: 'ok' } : { t: 'Falta', tono: 'warn' }]) },
    { h: 'Detalle mensajes', pills: (x) => (x.estado === 'error' ? [] : [x.detalle ? { t: 'Sí', tono: 'ok' } : { t: 'Falta', tono: 'warn' }]) },
    { h: 'Web Services AFP', pills: (x) => (x.estado === 'error' ? [] : [{ incluida: { t: 'Incluida', tono: 'ok' as Tono }, no_aplica: { t: 'No aplica', tono: 'mute' as Tono }, falta: { t: 'Falta la hoja', tono: 'warn' as Tono } }[x.ws]]) },
    { h: 'Estado', pills: (x) => [{ completo: { t: 'Incluido', tono: 'ok' as Tono }, incompleto: { t: 'Incompleto', tono: 'warn' as Tono }, error: { t: 'No se pudo abrir', tono: 'bad' as Tono } }[x.estado]] },
    { h: 'Nota', texto: (x) => x.nota, tipo: 'msg' },
  ];
  protected readonly filasArchivos = computed(() => {
    const f = this.fuente();
    const chip = this.chip();
    return (f?.informe ?? []).filter((x) => (chip === 'todos' || x.estado === chip) && this.coincide(x.archivo, x.nota));
  });

  // Paso 2 · Umbrales
  private nMsg(u: Evaluacion, sec: ClaveSeccion): number {
    const c = this.v()?.clientes.get(u.clave);
    return c ? c[sec].filter((r) => r.afp.toLowerCase().trim() === u.afp.toLowerCase().trim()).length : 0;
  }
  protected readonly colsUmbrales = computed((): Col<Evaluacion>[] => [
    { h: 'Documento', texto: (u) => u.archivo, tipo: 'num' },
    { h: 'Nombre', texto: (u) => u.datos.nombre },
    { h: 'AFP', texto: (u) => u.afp },
    { h: 'Resultado', pills: (u) => [{ t: RES_TXT[u.resultado], tono: RES_TONO[u.resultado] }] },
    ...UMBRALES.map((x): Col<Evaluacion> => ({
      h: x.label.replace(' total', ''), tipo: 'num', texto: (u) => pctTxt(u.vals[x.k]), sv: (u) => u.vals[x.k],
      tono: (u) => tonoValor(u.vals[x.k], x.min),
    })),
    {
      h: 'Mensajes',
      pills: (u) => (['aportes', 'completitud', 'consistencia'] as const)
        .map((sec) => ({ sec, n: this.nMsg(u, sec) }))
        .filter((x) => x.n)
        .map((x) => ({ t: `${Exportar.SEC_LABEL[x.sec]} ${x.n}`, tono: (Exportar.cumpleComp(u, x.sec) ? 'neutro' : 'bad') as Tono })),
      fv: (u) => {
        const l = (['aportes', 'completitud', 'consistencia'] as const).filter((sec) => this.nMsg(u, sec)).map((sec) => Exportar.SEC_LABEL[sec]);
        return l.length ? l : ['Sin mensajes'];
      },
    },
  ]);
  protected readonly filasUmbrales = computed(() => {
    const chip = this.chip();
    return (this.v()?.umbrales ?? []).filter((u) => (chip === 'todos' || u.resultado === chip) && this.coincide(u.archivo, u.datos.nombre, u.afp));
  });

  // Paso 2 · Mensajes por tabla
  private readonly filasFalla = computed((): FilaSeccion[] => {
    const v = this.v(), vista = this.vista2();
    if (!v || vista === 'umbrales' || vista === 'es') return [];
    const out: FilaSeccion[] = [];
    for (const u of v.umbrales.filter((x) => !Exportar.cumpleComp(x, vista))) {
      const msgs = (v.clientes.get(u.clave)?.[vista] ?? []).filter((r) => r.afp.toLowerCase().trim() === u.afp.toLowerCase().trim());
      if (msgs.length) msgs.forEach((r) => out.push({ ...r, u }));
      else out.push({ clave: u.clave, doc: u.archivo, afp: u.afp, u, sinMsg: true });
    }
    return out;
  });
  protected readonly colsSeccion = computed((): Col<FilaSeccion>[] => {
    const vista = this.vista2() as ClaveSeccion;
    const x = Exportar.compDe(vista);
    return [
      { h: 'Documento', texto: (r) => r.doc, tipo: 'num' },
      { h: 'Nombre', texto: (r) => r.u?.datos.nombre ?? '' },
      { h: 'AFP', texto: (r) => r.afp },
      { h: `${x.label.replace(' total', '')} (≥ ${x.min}%)`, tipo: 'num', texto: (r) => (r.u ? pctTxt(r.u.vals[x.k]) : ''), sv: (r) => r.u?.vals[x.k] ?? null, tono: (r) => (r.u ? tonoValor(r.u.vals[x.k], x.min) : null) },
      { h: 'Periodo', texto: (r) => (r.sinMsg ? '' : r.periodo ?? ''), tipo: 'num' },
      ...(vista !== 'aportes' ? [{ h: 'Periodo en el mensaje', texto: (r: FilaSeccion) => r.periodoMsg ?? '', fv: (r: FilaSeccion) => (r.periodoMsg ? r.periodoMsg.split(', ') : '') }] : []),
      ...(vista === 'completitud' ? [{ h: 'Criterio', texto: (r: FilaSeccion) => r.criterio ?? '' }] : []),
      { h: 'Código', texto: (r) => r.codigo ?? '' },
      { h: 'Mensaje', tipo: 'msg', texto: (r) => (r.sinMsg ? 'Sin mensajes en esta tabla' : r.mensaje ?? ''), tono: (r) => (r.sinMsg ? 'mute' : null) },
    ];
  });
  protected readonly filasSeccion = computed((): FilaSeccion[] => {
    const v = this.v(), vista = this.vista2();
    if (!v || vista === 'umbrales' || vista === 'es') return [];
    const base: FilaSeccion[] = this.chip() === 'todos'
      ? v[vista].map((r) => ({ ...r, u: Exportar.evalDe(v, r.clave, r.afp) }))
      : this.filasFalla();
    return base.filter((r) => this.coincide(r.doc, r.u?.datos.nombre, r.afp, r.periodo, r.periodoMsg, r.codigo, r.criterio, r.mensaje));
  });

  // Paso 2 · Entradas y Salidas
  protected readonly colsES: Col<HallazgoCliente>[] = [
    { h: 'Documento', texto: (h) => h.doc, tipo: 'num' },
    { h: 'Nombre', texto: (h) => h.datos.nombre },
    { h: 'Fondo destino', texto: (h) => h.fondo },
    { h: 'Hallazgo', pills: (h) => h.reglas.map((r) => ({ t: r, tono: tonoRegla(r) })) },
    { h: 'Fecha salida', tipo: 'num', texto: (h) => (h.salida ? h.salida.fecha || h.salida.fechaTxt : '') },
    { h: 'Origen salida', texto: (h) => (h.salida ? origenTxt(h.salida) : '') },
    { h: 'Valor salida', tipo: 'num', texto: (h) => (h.salida ? Exportar.money(h.salida.valor) : ''), sv: (h) => h.salida?.valor ?? null },
    { h: 'Fecha entrada', tipo: 'num', texto: (h) => (h.entrada ? h.entrada.fecha || h.entrada.fechaTxt : '') },
    { h: 'Origen entrada', texto: (h) => (h.entrada ? origenTxt(h.entrada) : '') },
    { h: 'Valor entrada', tipo: 'num', texto: (h) => (h.entrada ? Exportar.money(h.entrada.valor) : ''), sv: (h) => h.entrada?.valor ?? null },
    {
      h: 'Dif. valor', tipo: 'num', texto: (h) => (h.difValor == null ? '' : Exportar.money(h.difValor)), sv: (h) => h.difValor,
      tono: (h) => (h.difValor == null ? null : Math.abs(h.difValor) > ES.TOLERANCIA ? 'bad' : h.difValor ? null : 'ok'),
    },
    { h: 'Dif. días', tipo: 'num', texto: (h) => (h.difDias == null ? '' : String(h.difDias)), sv: (h) => h.difDias, tono: (h) => (h.difDias == null ? null : h.difDias > ES.DIAS_MAX ? 'bad' : 'ok') },
    { h: 'Mensaje', tipo: 'msg', texto: (h) => h.mensaje, fv: (h) => h.mensaje || 'Sin mensaje' },
  ];
  protected readonly filasES = computed(() => {
    const v = this.v();
    if (!v) return [];
    const chip = this.chip();
    const base = chip === 'errores' ? v.es.filter((h) => h.error) : chip === 'mensaje' ? v.es.filter((h) => h.mensaje)
      : chip === 'aseg' ? v.es.filter((h) => h.aseg) : v.es;
    return base.filter((h) => this.coincide(h.doc, h.datos.nombre, h.mensaje, ...h.reglas));
  });

  // Paso 3
  protected readonly colsClientes: Col<ClienteAportes>[] = [
    { h: 'Documento', texto: (k) => k.doc, tipo: 'num' },
    { h: 'Estado', pills: (k) => [{ t: Exportar.ESTADOS_APORTES[k.estado], tono: ({ completo: 'ok', parcial: 'warn', sin_periodos: 'warn', ausente: 'bad' } as const)[k.estado] }] },
    {
      h: 'Periodos', fv: (k) => k.esperados,
      pills: (k) => k.esperados.map((p) => ({ t: p, tono: (k.estado === 'ausente' ? 'mute' : k.encontrados.includes(p) ? 'ok' : 'bad') as Tono })),
    },
    { h: 'Encontrados', tipo: 'num', texto: (k) => `${k.encontrados.length} de ${k.esperados.length}`, sv: (k) => k.encontrados.length },
    { h: 'Líneas', tipo: 'num', texto: (k) => fmt(k.lineas), sv: (k) => k.lineas },
  ];
  protected readonly filasClientes = computed(() => {
    const chip = this.chip();
    return (this.aportes()?.r.clientes ?? []).filter((k) => this.estadoEn(k, chip) && this.coincide(k.doc, ...k.esperados));
  });
  protected readonly colsFaltantes: Col<Faltante>[] = [
    { h: 'Documento', texto: (f) => f.doc, tipo: 'num' },
    { h: 'Periodo', texto: (f) => f.periodo, tipo: 'num' },
    { h: 'Motivo', pills: (f) => [{ t: f.motivo, tono: f.motivo.startsWith('Cliente') ? 'bad' : 'warn' }] },
  ];
  protected readonly filasFaltantes = computed(() => (this.aportes()?.r.faltantes ?? []).filter((f) => this.coincide(f.doc, f.periodo, f.motivo)));
  private readonly docDe = computed(() => new Map((this.aportes()?.r.clientes ?? []).map((k) => [k.clave, k.doc])));
  protected readonly colsLineas = computed((): Col<LineaAportes>[] => [
    { h: 'Documento', texto: (l) => this.docDe().get(l.clave) ?? '', tipo: 'num' },
    { h: 'Periodo', pills: (l) => [l.tipo === 'cliente' ? { t: 'Línea del afiliado', tono: 'mute' } : { t: l.tipo, tono: 'ok' }] },
    { h: 'Línea', tipo: 'mono', texto: (l) => this.textoLinea(l), fv: () => '' },
  ]);
  protected readonly filasLineas = computed(() => (this.aportes()?.r.salida ?? []).filter((l) => this.coincide(this.docDe().get(l.clave), l.tipo)));

  private textoLinea(l: LineaAportes): string {
    const b = this.aportes()?.bytes.subarray(l.s, l.e);
    if (!b) return '';
    let t: string;
    try { t = decUtf.decode(b); } catch { t = decLat.decode(b); }
    return t.replace(/[\r\n]+$/, '');
  }

  // ── Ficha del afiliado ─────────────────────────────────────────────────────

  protected abrirCliente(clave: string): void {
    const c = this.v()?.clientes.get(clave);
    if (c) this.clienteAbierto.set(c);
  }
  protected readonly aportesCliente = computed(() => {
    const c = this.clienteAbierto();
    return c ? this.aportes()?.r.clientes.find((k) => k.clave === c.clave) ?? null : null;
  });
  protected readonly lineasCliente = computed(() => {
    const c = this.clienteAbierto();
    const a = this.aportes();
    return c && a ? a.r.salida.filter((l) => l.clave === c.clave).map((l) => this.textoLinea(l)) : [];
  });

  // ── Carga de archivos ──────────────────────────────────────────────────────

  private async excelJS(): Promise<typeof ExcelJSNs> {
    const m = (await import('exceljs')) as unknown as { default?: typeof ExcelJSNs } & typeof ExcelJSNs;
    return m.default ?? m;
  }

  private async conProgreso(fn: () => Promise<void>, fallo: string): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : fallo);
    } finally {
      this.ocupado.set(false);
      setTimeout(() => this.progreso.set(null), 400);
    }
  }

  private avanzar = async (frac: number, texto: string) => {
    this.progreso.set({ frac, texto });
    await siguienteCuadro();
  };

  private reiniciar(fuente: Fuente, parseado: Parseado): void {
    this.fuente.set(fuente);
    this.parseado.set(parseado);
    this.aportes.set(null);
    this.vista2.set('umbrales');
    this.vista3.set('clientes');
    this.chip.set('todos');
    this.q.set('');
  }

  protected elegirIndividuales(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const todos = Array.from(input.files ?? []);
    input.value = '';
    const archivos = todos.filter(esExcel);
    if (!archivos.length) {
      if (todos.length) this.error.set('Ninguno de los archivos elegidos es un Excel (.xlsx).');
      return;
    }
    void this.conProgreso(async () => {
      await this.avanzar(0, 'Cargando la librería de Excel…');
      const ExcelJS = await this.excelJS();
      const r = await consolidar(ExcelJS, archivos, (f, nombre) => this.avanzar(f * 0.9, nombre ? `Consolidando ${nombre}…` : 'Terminando…'));
      if (!r.informe.some((x) => x.estado !== 'error')) throw new Error('Ninguno de los archivos se pudo abrir. Revisa que sean Excel (.xlsx) válidos.');
      await this.avanzar(0.95, 'Leyendo las tablas del consolidado…');
      const omitidos = todos.length - archivos.length;
      this.reiniciar({ tipo: 'generado', nombre: `Consolidado de ${pl(archivos.length, 'archivo', 'archivos')}`, informe: r.informe, libro: r.libro }, parsear(r.hojas));
      this.chip.set('todos');
      await this.avanzar(1, 'Listo');
      if (omitidos) this.toast.show(`${pl(omitidos, 'archivo se omitió', 'archivos se omitieron')} por no ser Excel`);
    }, 'No se pudieron consolidar los archivos.');
  }

  protected elegirConsolidado(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    void this.conProgreso(async () => {
      await this.avanzar(0.15, `Leyendo ${file.name}…`);
      const buf = await file.arrayBuffer();
      await this.avanzar(0.45, 'Abriendo el libro de Excel…');
      // SheetJS y no ExcelJS: ExcelJS repite el valor de la celda maestra en las combinadas.
      const XLSX = await import('xlsx');
      let hojas: Fila[][];
      try {
        const wb = XLSX.read(buf, { type: 'array', dense: true, cellDates: true });
        await this.avanzar(0.75, 'Buscando las tablas…');
        hojas = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<Fila>(wb.Sheets[n], { header: 1, raw: true, defval: null, blankrows: true }));
      } catch {
        throw new Error(`No se pudo leer ${file.name}. Verifica que sea un Excel válido (.xlsx).`);
      }
      const p = parsear(hojas);
      if (!p.bloques.length) throw new Error(`No se encontró ningún bloque «ARCHIVO : …» en ${file.name}. Revisa que sea el consolidado.`);
      const informe: InformeArchivo[] = p.bloques.map((b) => ({
        archivo: b.nombreArchivo, resumen: b.tieneResumen, detalle: b.tieneDetalle,
        ws: b.tieneWS ? 'incluida' : b.tieneES ? 'falta' : 'no_aplica',
        estado: b.tieneResumen && b.tieneDetalle ? 'completo' : 'incompleto',
        nota: b.tieneResumen && b.tieneDetalle ? '' : `Sin ${!b.tieneResumen ? 'información de Resumen' : 'Detalle mensajes'}`,
      }));
      this.reiniciar({ tipo: 'existente', nombre: file.name, informe, libro: null }, p);
      await this.avanzar(1, 'Listo');
    }, `No se pudo leer ${file.name}.`);
  }

  protected elegirAportes(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.v()) return;
    void this.conProgreso(async () => {
      await this.avanzar(0, `Leyendo ${file.name}…`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      await this.cruzar(bytes, file.name);
      this.vista3.set('clientes');
      this.chip.set('todos');
      this.q.set('');
    }, 'No se pudo leer el archivo de aportes.');
  }

  private async cruzar(bytes: Uint8Array, nombre: string): Promise<void> {
    const v = this.v() as Aplicado;
    const r = await analizarAportes(bytes, v.porDoc, (f) => this.avanzar(f, `Revisando líneas… ${Math.round(f * 100)}%`));
    if (!r.lineasCliente) throw new Error(`No se detectó ninguna línea de afiliado en ${nombre}. Revisa que sea el archivo de Aportes.`);
    this.aportes.set({ r, nombre, bytes });
  }

  protected cambiarAfp(k: Fondo): void {
    if (this.ocupado()) return;
    const nueva = new Set(this.sel());
    if (nueva.has(k)) nueva.delete(k); else nueva.add(k);
    if (!nueva.size) { this.toast.show('Debe quedar al menos una AFP seleccionada'); return; }
    this.sel.set(nueva);
    // El cruce con Aportes depende de los afiliados de Calidad de Aportes: se rehace.
    const a = this.aportes();
    if (!a) return;
    if (!this.v()?.porDoc.size) { this.aportes.set(null); return; }
    void this.conProgreso(async () => {
      try {
        await this.cruzar(a.bytes, a.nombre);
        this.toast.show('Cruce con Aportes actualizado');
      } catch {
        this.aportes.set(null);
      }
    }, 'No se pudo actualizar el cruce con Aportes.');
  }

  // ── Descargas ──────────────────────────────────────────────────────────────

  protected async descargar(id: Descarga): Promise<void> {
    if (this.descargando()) return;
    this.descargando.set(id);
    try {
      const ctx: Exportar.Contexto = { fuente: this.fuente()?.nombre ?? '', sel: this.sel() };
      const v = this.v() as Aplicado;
      const a = this.aportes();
      let archivo: Exportar.Archivo;
      if (id === 'txt' && a) archivo = Exportar.lineasTxt(a.bytes, a.r, a.nombre);
      else {
        const ExcelJS = await this.excelJS();
        switch (id) {
          case 'consolidado': archivo = await Exportar.consolidado(this.fuente()?.libro as ExcelJSNs.Workbook); break;
          case 'umbrales': archivo = await Exportar.umbrales(ExcelJS, v, ctx); break;
          case 'seccion': archivo = await Exportar.seccion(ExcelJS, v, this.vista2() as ClaveSeccion, ctx); break;
          case 'es': archivo = await Exportar.entradasSalidas(ExcelJS, v, ctx); break;
          default: archivo = await Exportar.faltantes(ExcelJS, (a as Aportes).r, (a as Aportes).nombre, ctx);
        }
      }
      this.guardar(archivo);
    } catch {
      this.toast.error('No se pudo generar el archivo', 'Intenta de nuevo. Si sigue fallando, avísale al equipo de Nova.');
    } finally {
      this.descargando.set(null);
    }
  }

  private guardar(a: Exportar.Archivo): void {
    const partes = (Array.isArray(a.datos) ? a.datos : [a.datos]) as BlobPart[];
    const url = URL.createObjectURL(new Blob(partes, { type: a.tipo }));
    const link = document.createElement('a');
    link.href = url;
    link.download = a.nombre;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    this.toast.show('Descargado', a.nombre);
  }

  // ── Reglas (texto fijo) ────────────────────────────────────────────────────

  protected readonly reglas: { t: string; items: [string, string][] }[] = [
    { t: 'Consolidación', items: [
      ['Un bloque por archivo', 'Cada Excel se agrega con el título «ARCHIVO : nombre.xlsx», su hoja Resumen, el separador «DETALLE MENSAJES» y su hoja Detalle mensajes, igual que el proceso anterior.'],
      ['Documento del afiliado', 'El nombre del archivo sin extensión es el documento que se usa en todas las validaciones.'],
      ['AFP incluidas', 'Solo Skandia por defecto. Skandia Alternativo se incluye si lo activas en el paso 2. Las demás administradoras se descartan.'],
    ] },
    { t: 'Umbrales de Estado de la calificación', items: [
      ['Componentes y umbrales', 'Datos básicos ≥ 90%, Aportes AFP ≥ 100%, Completitud ≥ 90% y Consistencia total ≥ 85%. OK solo si cumplen los cuatro.'],
      ['Subcomponentes de Consistencia', 'Si Consistencia total no cumple, se señalan Saldos, Movimientos o Valorización por debajo de 30%.'],
      ['No determinados', 'Si el estado no es «Calificada», falta algún valor o no está la tabla, el caso no se reporta: solo se cuenta.'],
      ['Mensajes por componente', 'Aportes AFP se revisa con Calidad de Aportes, Completitud con Completitud y Consistencia total con Consistencia.'],
    ] },
    { t: 'Mensajes enriquecidos', items: [
      ['Tablas que se extraen', 'Calidad de Aportes, Completitud de la Historia Laboral y Consistencia de la Historia Laboral. Calidad de Datos Básicos se ignora.'],
    ] },
    { t: 'Entradas y Salidas', items: [
      ['Hoja Web Services AFP', 'Se agrega al consolidado (franja naranja) solo si hay mensajes de Consistencia de Skandia o Skandia Alternativo que empiezan por «Entradas y Salidas».'],
      ['Alcance y orden', 'Movimientos con destino SKANDIA o SKANDIA ALTERNATIVO, de la fecha más antigua a la más reciente. Son fondos distintos: cada entrada se empareja con una salida del mismo fondo destino.'],
      ['Reglas', `Origen y destino distintos en nombre y en NIT (SKANDIA a SKANDIA es error; SKANDIA a SKANDIA ALTERNATIVO es válido) y no vacíos, mismo valor (tolerancia de $${ES.TOLERANCIA}, que se informa), máximo ${ES.DIAS_MAX} días corridos entre fechas, y ninguna entrada o salida sin su pareja. HORIZONTE se trata como PORVENIR.`],
      ['Aseguradoras', 'Las entradas con NIT de Global Seguros de Vida (Royal & SunAlliance), Mapfre Seguros o Seguros Bolívar se clasifican como entrada de aseguradora y no se reportan como error.'],
    ] },
    { t: 'Aportes', items: [
      ['Afiliado y periodo', 'La línea del afiliado es la que trae tipo de documento y número. El periodo son los 6 dígitos antes de las primeras letras de cada línea de aporte.'],
      ['Línea del afiliado', 'Solo se incluye si el afiliado tiene al menos un periodo encontrado.'],
    ] },
  ];
}
