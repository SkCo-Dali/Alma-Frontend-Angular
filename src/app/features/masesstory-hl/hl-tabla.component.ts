// Tabla de Masesstory_HL: columnas declarativas, orden y filtro por columna al estilo
// de Excel (lista de valores con buscador), paginación y clic en la fila para abrir la
// ficha del cliente. Sin innerHTML: cada celda es texto o una lista de píldoras.

import { Component, ElementRef, HostListener, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';

export type Tono = 'ok' | 'bad' | 'warn' | 'mute' | 'aseg' | 'neutro';
export interface Pildora { t: string; tono: Tono; }

export interface Col<T> {
  h: string;
  /** Texto de la celda. */
  texto?: (r: T) => string;
  /** Color del texto (valores que cumplen o no). */
  tono?: (r: T) => Tono | null;
  /** Celda como lista de píldoras. */
  pills?: (r: T) => Pildora[];
  /** Valores para el filtro (por defecto, el texto o las píldoras). */
  fv?: (r: T) => string | string[];
  /** Valor para ordenar (por defecto, los valores del filtro). */
  sv?: (r: T) => number | string | null;
  /** 'num': alineado a la derecha y tabular. 'msg': texto largo. 'mono': línea de archivo. */
  tipo?: 'num' | 'msg' | 'mono';
}

const POR_PAGINA = 50;
const MAX_LISTA = 500;
const norm = (t: string) => t.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const TONO_PILDORA: Record<Tono, string> = {
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  bad: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  warn: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  aseg: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  mute: 'bg-[var(--surface-sunken)] text-muted-foreground',
  neutro: 'bg-[var(--surface-sunken)] text-foreground',
};
export const TONO_TEXTO: Record<Tono, string> = {
  ok: 'font-semibold text-emerald-700 dark:text-emerald-400',
  bad: 'font-semibold text-destructive',
  warn: 'font-semibold text-amber-700 dark:text-amber-400',
  aseg: 'text-sky-700 dark:text-sky-400',
  mute: 'text-muted-foreground',
  neutro: '',
};

interface Popover { ci: number; valores: string[]; cnt: Map<string, number>; sel: Set<string>; q: string; x: number; y: number; }

@Component({
  selector: 'hl-tabla',
  imports: [DecimalPipe, LucideAngularModule],
  template: `
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="bg-[var(--table-header)] text-left text-[11px] font-semibold uppercase tracking-wider text-foreground/65">
          <tr>
            @for (c of cols(); track $index; let i = $index) {
              <th class="whitespace-nowrap px-3 py-2" [class.text-right]="c.tipo === 'num'">
                <span class="inline-flex items-center gap-1">
                  {{ c.h }}
                  @if (orden()?.ci === i) {
                    <lucide-icon [name]="orden()!.dir === 'asc' ? 'arrow-up' : 'arrow-down'" [size]="11" />
                  }
                  <button
                    type="button"
                    class="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-accent"
                    [class]="filtros().has(i) ? 'bg-primary/15 text-primary' : 'text-foreground/50'"
                    [attr.aria-label]="'Filtrar y ordenar ' + c.h"
                    (click)="abrirFiltro(i, $event)"
                  >
                    <lucide-icon name="filter" [size]="11" />
                  </button>
                </span>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (r of pagina(); track $index) {
            <tr
              class="border-t border-border/50 align-top"
              [class]="clave()(r) ? 'cursor-pointer hover:bg-accent/60' : ''"
              [attr.tabindex]="clave()(r) ? 0 : null"
              (click)="abrir(r)"
              (keydown.enter)="abrir(r)"
            >
              @for (c of cols(); track $index) {
                <td
                  class="px-3 py-2"
                  [class]="(c.tipo === 'num' ? 'whitespace-nowrap text-right tabular-nums ' : c.tipo === 'msg' ? 'min-w-[18rem] max-w-[40rem] break-words text-xs ' : c.tipo === 'mono' ? 'whitespace-pre font-mono text-xs ' : 'break-words ') + (c.tono ? tonoTexto(c.tono(r)) : '')"
                >
                  @if (c.pills) {
                    <span class="flex flex-wrap gap-1">
                      @for (p of c.pills(r); track $index) {
                        <span class="alma-badge whitespace-nowrap" [class]="tonoPildora[p.tono]">{{ p.t }}</span>
                      } @empty {
                        <span class="text-muted-foreground">—</span>
                      }
                    </span>
                  } @else {
                    {{ c.texto ? c.texto(r) || '—' : '—' }}
                  }
                </td>
              }
            </tr>
          } @empty {
            <tr>
              <td [attr.colspan]="cols().length" class="px-5 py-10 text-center text-sm text-muted-foreground">
                Sin resultados. Prueba con otra búsqueda o quita algún filtro.
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
      <span class="tabular-nums">
        @if (ordenadas().length) {
          {{ inicio() + 1 | number }}–{{ fin() | number }} de {{ ordenadas().length | number }}
        } @else {
          0 filas
        }
        @if (filtros().size) {
          (filtradas de {{ filas().length | number }})
        }
        @if (filtros().size || orden()) {
          ·
          <button type="button" class="font-medium text-primary hover:underline" (click)="limpiar()">
            Quitar {{ filtros().size ? 'filtros' : 'orden' }}
          </button>
        }
      </span>
      @if (paginas() > 1) {
        <span class="flex items-center gap-1.5">
          <button type="button" class="alma-btn alma-btn-ghost h-8 w-auto rounded-lg px-3 text-xs" [disabled]="pag() === 0" (click)="irA(pag() - 1)">Anterior</button>
          <span class="tabular-nums">Página {{ pag() + 1 }} de {{ paginas() }}</span>
          <button type="button" class="alma-btn alma-btn-ghost h-8 w-auto rounded-lg px-3 text-xs" [disabled]="pag() + 1 >= paginas()" (click)="irA(pag() + 1)">Siguiente</button>
        </span>
      }
    </footer>

    @if (pop(); as p) {
      <div
        #popover
        role="dialog"
        aria-label="Filtrar columna"
        class="nova-pop fixed z-50 w-72 space-y-1 rounded-2xl border border-border bg-popover p-2 text-sm shadow-[var(--shadow-lg)]"
        [style.left.px]="p.x"
        [style.top.px]="p.y"
      >
        <button type="button" class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent" (click)="ordenar('asc')">
          <lucide-icon name="arrow-up" [size]="14" /> Ordenar de A a Z
        </button>
        <button type="button" class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent" (click)="ordenar('desc')">
          <lucide-icon name="arrow-down" [size]="14" /> Ordenar de Z a A
        </button>
        <button type="button" class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent disabled:opacity-40" [disabled]="!filtros().has(p.ci)" (click)="quitarFiltro()">
          <lucide-icon name="x" [size]="14" /> Borrar filtro de «{{ cols()[p.ci].h }}»
        </button>
        <hr class="my-1 border-border/60" />
        <input
          type="search"
          class="alma-input h-8 text-xs"
          [placeholder]="'Buscar en ' + cols()[p.ci].h"
          [value]="p.q"
          (input)="buscarValor($any($event.target).value)"
          (keydown.enter)="aceptar()"
        />
        <div class="max-h-60 space-y-0.5 overflow-y-auto py-1">
          @if (valoresVisibles().length) {
            <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-accent">
              <input type="checkbox" [checked]="todosMarcados()" [indeterminate]="algunoMarcado() && !todosMarcados()" (change)="marcarTodos($any($event.target).checked)" />
              <span class="text-xs">(Seleccionar todo{{ p.q ? ' lo encontrado' : '' }})</span>
            </label>
          } @else {
            <p class="px-2 py-1 text-xs text-muted-foreground">Ningún valor coincide.</p>
          }
          @for (v of valoresVisibles().slice(0, maxLista); track v) {
            <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-accent">
              <input type="checkbox" [checked]="p.sel.has(v)" (change)="marcar(v, $any($event.target).checked)" />
              <span class="min-w-0 flex-1 truncate text-xs" [class.italic]="v === ''">{{ v === '' ? '(Vacías)' : v }}</span>
              <span class="text-[11px] tabular-nums text-muted-foreground">{{ p.cnt.get(v) | number }}</span>
            </label>
          }
        </div>
        @if (valoresVisibles().length > maxLista) {
          <p class="px-2 text-[11px] text-muted-foreground">Se muestran {{ maxLista | number }} de {{ valoresVisibles().length | number }} valores. Usa el buscador para encontrar otros.</p>
        }
        <div class="flex justify-end gap-1.5 pt-1">
          <button type="button" class="alma-btn alma-btn-ghost h-8 w-auto rounded-lg px-3 text-xs" (click)="pop.set(null)">Cancelar</button>
          <button type="button" class="alma-btn alma-btn-primary h-8 rounded-lg text-xs" [disabled]="!puedeAceptar()" (click)="aceptar()">Aceptar</button>
        </div>
      </div>
    }
  `,
})
export class HlTablaComponent<T> {
  /** Cambia cuando cambia la vista: reinicia filtros, orden y página. */
  readonly id = input.required<string>();
  readonly cols = input.required<Col<T>[]>();
  readonly filas = input.required<T[]>();
  /** Clave del cliente de la fila (vacía si la fila no abre ficha). */
  readonly clave = input<(r: T) => string>(() => '');
  readonly abrirCliente = output<string>();

  protected readonly tonoPildora = TONO_PILDORA;
  protected readonly maxLista = MAX_LISTA;
  protected readonly filtros = signal(new Map<number, Set<string>>());
  protected readonly orden = signal<{ ci: number; dir: 'asc' | 'desc' } | null>(null);
  protected readonly pag = signal(0);
  protected readonly pop = signal<Popover | null>(null);
  private readonly popover = viewChild<ElementRef<HTMLElement>>('popover');

  constructor() {
    // Vista nueva → estado limpio.
    effect(() => {
      this.id();
      this.filtros.set(new Map());
      this.orden.set(null);
      this.pag.set(0);
      this.pop.set(null);
    });
    // Búsqueda o chip nuevo → primera página.
    effect(() => {
      this.filas();
      this.pag.set(0);
    });
  }

  private valores(c: Col<T>, r: T): string[] {
    let v: string | string[] = c.fv ? c.fv(r) : c.pills ? c.pills(r).map((p) => p.t) : c.texto ? c.texto(r) : '';
    if (!Array.isArray(v)) v = [v];
    const out = v.map((x) => (x == null ? '' : String(x).trim()));
    return out.length ? out : [''];
  }

  private filtrar(filas: T[], excepto: number): T[] {
    const activos = [...this.filtros()].filter(([i]) => i !== excepto && this.cols()[i]);
    if (!activos.length) return filas;
    return filas.filter((r) => activos.every(([i, set]) => this.valores(this.cols()[i], r).some((v) => set.has(v))));
  }

  protected readonly ordenadas = computed(() => {
    const filas = this.filtrar(this.filas(), -1);
    const o = this.orden();
    const c = o && this.cols()[o.ci];
    if (!o || !c) return filas;
    const dir = o.dir === 'desc' ? -1 : 1;
    const clave = (r: T) => (c.sv ? c.sv(r) : this.valores(c, r).join(', '));
    return filas.map((r) => [clave(r), r] as const).sort(([x], [y]) => {
      if (x == null || x === '') return 1;
      if (y == null || y === '') return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
      return String(x).localeCompare(String(y), 'es', { numeric: true, sensitivity: 'base' }) * dir;
    }).map((p) => p[1]);
  });
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.ordenadas().length / POR_PAGINA)));
  protected readonly inicio = computed(() => Math.min(this.pag(), this.paginas() - 1) * POR_PAGINA);
  protected readonly fin = computed(() => Math.min(this.inicio() + POR_PAGINA, this.ordenadas().length));
  protected readonly pagina = computed(() => this.ordenadas().slice(this.inicio(), this.fin()));

  protected readonly valoresVisibles = computed(() => {
    const p = this.pop();
    if (!p) return [];
    const q = norm(p.q.trim());
    return q ? p.valores.filter((v) => norm(v).includes(q)) : p.valores;
  });
  protected readonly todosMarcados = computed(() => {
    const p = this.pop();
    return !!p && this.valoresVisibles().every((v) => p.sel.has(v));
  });
  protected readonly algunoMarcado = computed(() => {
    const p = this.pop();
    return !!p && this.valoresVisibles().some((v) => p.sel.has(v));
  });
  protected readonly puedeAceptar = computed(() => {
    const p = this.pop();
    return !!p && (p.q ? this.algunoMarcado() : p.sel.size > 0);
  });

  protected tonoTexto(t: Tono | null): string {
    return t ? TONO_TEXTO[t] : '';
  }

  protected abrir(r: T): void {
    const k = this.clave()(r);
    if (k) this.abrirCliente.emit(k);
  }

  protected irA(n: number): void {
    this.pag.set(n);
  }

  protected limpiar(): void {
    this.filtros.set(new Map());
    this.orden.set(null);
    this.pag.set(0);
  }

  protected abrirFiltro(ci: number, ev: MouseEvent): void {
    ev.stopPropagation();
    if (this.pop()?.ci === ci) { this.pop.set(null); return; }
    const c = this.cols()[ci];
    const base = this.filtrar(this.filas(), ci);
    const cnt = new Map<string, number>();
    for (const r of base) for (const v of new Set(this.valores(c, r))) cnt.set(v, (cnt.get(v) || 0) + 1);
    const valores = [...cnt.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })));
    const actual = this.filtros().get(ci);
    const rc = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const ancho = 288, alto = 440;
    const x = Math.max(8, Math.min(rc.left, innerWidth - ancho - 8));
    const y = rc.bottom + 6 + alto > innerHeight && rc.top - 6 - alto > 0 ? rc.top - 6 - alto : rc.bottom + 6;
    this.pop.set({ ci, valores, cnt, sel: new Set(actual ? valores.filter((v) => actual.has(v)) : valores), q: '', x, y });
  }

  protected buscarValor(q: string): void {
    const p = this.pop();
    if (p) this.pop.set({ ...p, q });
  }

  protected marcar(v: string, si: boolean): void {
    const p = this.pop();
    if (!p) return;
    const sel = new Set(p.sel);
    if (si) sel.add(v); else sel.delete(v);
    this.pop.set({ ...p, sel });
  }

  protected marcarTodos(si: boolean): void {
    const p = this.pop();
    if (!p) return;
    const sel = new Set(p.sel);
    for (const v of this.valoresVisibles()) if (si) sel.add(v); else sel.delete(v);
    this.pop.set({ ...p, sel });
  }

  protected ordenar(dir: 'asc' | 'desc'): void {
    const p = this.pop();
    if (!p) return;
    this.orden.set({ ci: p.ci, dir });
    this.pag.set(0);
    this.pop.set(null);
  }

  protected quitarFiltro(): void {
    const p = this.pop();
    if (!p) return;
    const f = new Map(this.filtros());
    f.delete(p.ci);
    this.filtros.set(f);
    this.pag.set(0);
    this.pop.set(null);
  }

  protected aceptar(): void {
    const p = this.pop();
    if (!p || !this.puedeAceptar()) return;
    const elegidos = p.q ? this.valoresVisibles().filter((v) => p.sel.has(v)) : p.valores.filter((v) => p.sel.has(v));
    const f = new Map(this.filtros());
    if (!p.q && elegidos.length === p.valores.length) f.delete(p.ci); else f.set(p.ci, new Set(elegidos));
    this.filtros.set(f);
    this.pag.set(0);
    this.pop.set(null);
  }

  @HostListener('document:mousedown', ['$event'])
  protected fuera(ev: MouseEvent): void {
    const el = this.popover()?.nativeElement;
    if (this.pop() && el && !el.contains(ev.target as Node) && !(ev.target as HTMLElement).closest('th button')) this.pop.set(null);
  }

  @HostListener('document:keydown.escape')
  @HostListener('window:resize')
  @HostListener('window:scroll')
  protected cerrarPop(): void {
    if (this.pop()) this.pop.set(null);
  }
}
