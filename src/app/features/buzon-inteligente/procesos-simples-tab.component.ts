// Pestaña «Procesos» (095): los procesos «simples» del buzón, uno por caso, cada uno con
// su propio prompt y sus casillas. Muestra una ficha por proceso y abre el asistente de
// 6 pasos para crear o editar. Desde 2026-11-29 es la única: la pestaña «Reglas» del
// modelo viejo se quitó, y de allá se trajeron la etiqueta de respaldo y las versiones
// publicadas («Volver a esta versión»). También va en el paso 2 de «Nuevo buzón»
// (enAsistente): ahí no se publica, se publica al final del asistente.
// «Ver prompt completo» (2026-12-02): el texto que recibe la IA (publicado o borrador),
// solo lectura, para entender cómo clasifica; se cambia editando cada proceso.

import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, effect, inject, input, output, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { AlmaCheckboxComponent } from '../../shared/components/alma-checkbox.component';
import { AlmaSwitchComponent } from '../../shared/components/alma-switch.component';
import { Buzon, BuzonApi, Categoria, EstadoReglas, Grupo, PROMPT_LARGO_CHARS, Proceso, VersionReglas } from './buzon.api';
// «Descartar borrador» (2026-12-02): el borrador vuelve a la versión vigente sin publicar.
import { primerParrafo } from './buzon-casillas';
import { ProcesoAsistenteComponent, destinoGrupo } from './proceso-asistente.component';

@Component({
  selector: 'alma-procesos-simples-tab',
  imports: [NgTemplateOutlet, LucideAngularModule, AlmaCheckboxComponent, AlmaSwitchComponent, ProcesoAsistenteComponent],
  styleUrls: ['./buzon-proto.css'],
  styles: [
    // Barra de familias: queda fija arriba al hacer scroll, discreta, para saltar o plegar.
    // top: 0 (no negativo): con un desplazamiento se escondía en parte bajo el encabezado.
    `.barra-fam { position: sticky; top: 0; z-index: 5; box-shadow: 0 6px 12px -10px rgb(0 0 0 / 0.35);
                   display: flex; align-items: center; justify-content: space-between; gap: 12px;
                   padding: 6px 10px 6px 14px; border-radius: 12px; border: 1px solid var(--border);
                   background: color-mix(in srgb, var(--card) 97%, transparent); backdrop-filter: blur(12px); }
     .barra-fam .todo { flex: none; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; border: 0; background: none;
                        color: inherit; font: inherit; font-size: 0.78rem; font-weight: 600; padding: 4px 8px; border-radius: 8px; cursor: pointer; }
     .barra-fam .todo:hover { background: var(--sunken); }`,
  ],
  template: `
    @if (cargando()) {
      <p class="xs muted">Cargando procesos…</p>
    } @else if (abierto(); as a) {
      <alma-proceso-asistente [buzon]="buzon()" [proceso]="a.proceso" [pasoInicial]="a.paso" [familiaInicial]="a.familia" [procesos]="procesos()" [categorias]="categorias()"
        [grupos]="grupos()" [sinPublicar]="enAsistente()" (guardado)="recargar()" (publicado)="alPublicar()" (cerrado)="cerrar()" (descartado)="eliminarYa($event, 'descartado')"
        (probo)="marcarProbado($event)" />
    } @else {
      <div class="glass r-2xl stack" style="padding:16px">
        <div class="row between" style="align-items:flex-start">
          <div style="min-width:0">
            <p class="sm b">Procesos
              @if (est()?.borrador && buzon().version_reglas) { <span class="badge b-violet">Borrador v{{ siguiente() }}</span> sobre }
              @if (buzon().version_reglas) { <span class="badge b-emerald">Vigente v{{ buzon().version_reglas }}</span> }
              @else { <span class="badge b-slate">Sin versión publicada</span> }
            </p>
            <p class="xs muted" style="margin-top:4px">Cada caso es un proceso con su propio texto. Nova lo reconoce, saca sus datos y lo deja salir solo o lo manda a Validar si algo de lo que pide el texto no se cumple.</p>
            @if (!enAsistente() && tamanoTextos() >= avisoDesde) {
              <p class="xs" style="margin-top:6px;display:flex;gap:6px;align-items:flex-start" [style.color]="tamanoTextos() >= recomendado ? 'var(--amber)' : null" [class.muted]="tamanoTextos() < recomendado">
                <lucide-icon name="info" [size]="13" style="flex:none;margin-top:1px" />
                <span>Los textos de los procesos suman {{ tamanoTextos().toLocaleString('es-CO') }} caracteres{{ tamanoTextos() >= recomendado ? ', más de lo recomendado' : '' }}. Recomendamos menos de {{ recomendado.toLocaleString('es-CO') }} (con el correo y sus adjuntos, cada consulta a la IA queda cerca de 200.000): un prompt más largo hace a Nova más lenta y costosa, y es más fácil que dos reglas se contradigan. Antes de agregar, revisa si hay reglas repetidas que se puedan unir o quitar.</span>
              </p>
            }
          </div>
          <div class="row">
            @if (!enAsistente() && (buzon().version_reglas || simples().length)) {
              <button type="button" class="btn outline sm" (click)="abrirPrompt()" title="El texto completo que recibe la IA, solo lectura">
                <lucide-icon name="scroll-text" [size]="13" /> Ver prompt completo</button>
            }
            @if (est()?.borrador && !enAsistente() && buzon().version_reglas) {
              <button type="button" class="btn outline sm" [disabled]="publicando() || descartando()" (click)="confirmarDescarte.set(true)"
                title="Deja el borrador igual a la versión publicada">
                <lucide-icon name="undo-2" [size]="13" /> Descartar borrador</button>
            }
            @if (est()?.borrador && !enAsistente()) {
              <button type="button" class="btn outline sm" [disabled]="publicando() || descartando()" (click)="publicar()" [title]="(est()?.cambios?.length ?? 0) + ' cambio(s) sin publicar'">
                <lucide-icon [name]="publicando() ? 'loader-2' : 'upload-cloud'" [size]="13" [class.animate-spin]="publicando()" /> {{ publicando() ? 'Publicando…' : 'Publicar v' + siguiente() }}</button>
            }
            <button type="button" class="btn primary sm" (click)="abrir(null, 0)"><lucide-icon name="plus" [size]="13" /> Nuevo proceso</button>
          </div>
        </div>
      </div>

      @if (!simples().length) {
        <div class="glass r-2xl empty">
          <div>
            <div class="ei"><lucide-icon name="workflow" [size]="28" /></div>
            <p class="sm b">Aún no hay procesos nuevos</p>
            <p class="xs muted" style="max-width:420px;margin:4px auto 12px">Crea uno con el asistente: un nombre, cómo se reconoce, qué datos saca, a dónde va y una prueba con un correo de verdad.</p>
            <button type="button" class="btn primary" (click)="abrir(null, 0)"><lucide-icon name="plus" [size]="14" /> Nuevo proceso</button>
          </div>
        </div>
      } @else {
        @if (secciones().familias.length + secciones().sueltos.length + (respaldo() ? 1 : 0) > 1) {
          <nav class="barra-fam" aria-label="Familias y procesos">
            <div class="row xs" style="gap:4px 12px;flex-wrap:wrap;min-width:0">
              @if (secciones().familias.length) {
                <span class="muted row" style="gap:4px;flex-wrap:nowrap"><lucide-icon name="layers" [size]="12" /> Familias:</span>
                @for (f of secciones().familias; track f.nombre) {
                  <button type="button" class="linkbtn xs" (click)="irAFamilia(f.nombre)">{{ f.nombre }}</button>
                }
              }
              @if (secciones().sueltos.length || respaldo()) {
                <span class="muted">{{ secciones().familias.length ? '· Sin familia:' : 'Procesos:' }}</span>
                @for (p of secciones().sueltos; track p.id) {
                  <button type="button" class="linkbtn xs" (click)="irA('proc-' + p.clave)">{{ p.nombre }}</button>
                }
                <!-- La de respaldo (OTROS): lo que no encaja en ningún proceso. -->
                @if (respaldo(); as r) {
                  <button type="button" class="linkbtn xs" (click)="irA('respaldo')" title="Lo que no encaja en ningún proceso">{{ r.clave }}</button>
                }
              }
            </div>
            @if (secciones().familias.length) {
              <!-- Botón propio: «btn ghost» tiene ancho fijo de ícono (32 px) y el texto se salía. -->
              <button type="button" class="todo" (click)="alternarTodas()">
                <lucide-icon name="chevrons-up-down" [size]="13" /> {{ todasPlegadas() ? 'Expandir todo' : 'Contraer todo' }}</button>
            }
          </nav>
        }
        @for (f of secciones().familias; track f.nombre) {
          <section class="stack" style="gap:8px;scroll-margin-top:56px" [id]="'fam-' + f.nombre">
            <div class="row between">
              <button type="button" class="row on-wall" style="gap:8px;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit"
                (click)="alternarFamilia(f.nombre)" [attr.aria-expanded]="!plegadas().has(f.nombre)">
                <lucide-icon [name]="plegadas().has(f.nombre) ? 'chevron-right' : 'chevron-down'" [size]="16" />
                <lucide-icon name="layers" [size]="15" />
                <span class="sm bb">{{ f.nombre }}</span>
                <span class="badge b-slate">{{ f.procesos.length }} proceso{{ f.procesos.length === 1 ? '' : 's' }}</span>
              </button>
              <button type="button" class="btn outline sm glass" (click)="abrir(null, 0, f.nombre)"><lucide-icon name="plus" [size]="13" /> Nuevo en {{ f.nombre }}</button>
            </div>
            @if (!plegadas().has(f.nombre)) {
              <div class="stack" style="gap:8px;padding-left:14px;border-left:2px solid color-mix(in srgb, var(--primary) 35%, transparent)">
                @for (p of f.procesos; track p.id) { <ng-container *ngTemplateOutlet="ficha; context: { $implicit: p }" /> }
              </div>
            }
          </section>
        }
        @if (secciones().sueltos.length) {
          @if (secciones().familias.length) { <p class="sm b on-wall">Sin familia</p> }
          @for (p of secciones().sueltos; track p.id) { <ng-container *ngTemplateOutlet="ficha; context: { $implicit: p }" /> }
        }
      }

      @if (respaldo(); as r) {
        <!-- Lo que no encaja en ningún proceso: no tiene prompt, solo se activa o desactiva. -->
        <article class="glass r-2xl stack" style="padding:14px;gap:6px;scroll-margin-top:56px" id="respaldo">
          <div class="row" style="flex-wrap:nowrap;gap:10px;align-items:flex-start">
            <span style="width:5px;height:30px;border-radius:999px;flex:none" [style.background]="r.color || '#9E9E9E'"></span>
            <div style="flex:1;min-width:0">
              <p class="sm bb">Lo que no encaja en ningún proceso <span class="key">{{ r.clave }}</span>
                @if (!r.activa) { <span class="badge b-slate">Desactivada</span> }</p>
              <p class="xs muted">{{ r.activa
                ? 'Va a ' + r.clave + ' sin pasar por Validar' + (accionesDe(r) ? ' y se le aplican sus acciones.' : ': sin acciones, queda sin tocar en Outlook y en Nova pasa a Ignorados.')
                : 'Desactivada: la IA solo elige entre los procesos y lo que no encaje va a Validar.' }}</p>
            </div>
            <alma-switch [checked]="r.activa" (checkedChange)="alternarRespaldo(r, $event)" [ariaLabel]="(r.activa ? 'Desactivar ' : 'Activar ') + r.clave" />
          </div>
          @if (r.activa) {
            <!-- Sin el editor de etiquetas (se quitó con el modelo clásico), esta es la única forma de
                 marcar en Outlook lo que Nova ya revisó y no era de ningún proceso. -->
            <label class="row xs" style="gap:8px;flex-wrap:nowrap;cursor:pointer;padding-left:15px">
              <alma-checkbox [checked]="etiquetaRespaldo(r)" (checkedChange)="alternarEtiquetaRespaldo(r, $event)"
                [ariaLabel]="'Ponerle la etiqueta ' + r.clave + ' en Outlook'" />
              <span>Ponerle la etiqueta {{ r.clave }} en Outlook (no se mueve de carpeta)</span>
            </label>
          }
        </article>
      }

      @if (!enAsistente() && est()?.versiones?.length) {
        <!-- Si una publicación sale mal, se vuelve a la que funcionaba con un clic (el borrador se conserva). -->
        <div class="glass r-2xl stack" style="padding:14px;gap:4px">
          <p class="sm b"><lucide-icon name="history" [size]="14" /> Versiones publicadas</p>
          @for (v of est()!.versiones.slice(0, 5); track v.version) {
            <div class="row xs" style="gap:6px;flex-wrap:wrap">
              <span class="b">v{{ v.version }}</span>
              <span class="muted">· {{ fecha(v.publicada_en) }} · {{ v.publicada_por }}</span>
              @if (vuelveA(v); as origen) { <span class="muted">· {{ origen }}</span> }
              @if (v.version === est()!.version) {
                <span class="badge b-emerald">Vigente</span>
              } @else {
                <button type="button" class="linkbtn xs" [disabled]="restaurando() !== null || publicando()" (click)="volverAVersion(v.version)">
                  {{ restaurando() === v.version ? 'Volviendo…' : 'Volver a esta versión' }}
                </button>
              }
            </div>
          }
        </div>
      }
    }

    @if (promptAbierto()) {
      <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : promptAbierto.set(false)">
        <div class="modal solid" role="dialog" aria-modal="true" aria-label="Prompt completo"
          style="width:min(980px,96vw);max-height:90vh;display:flex;flex-direction:column;gap:10px">
          <div class="row between">
            <h2 class="sm b"><lucide-icon name="scroll-text" [size]="15" /> Prompt completo que recibe la IA</h2>
            <button type="button" class="btn ghost" (click)="promptAbierto.set(false)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
          </div>
          <p class="xs muted">Solo lectura. Nova lo arma con el texto de cada proceso, las reglas generales del buzón y el formato en que debe responder la IA. Para cambiar algo, edita el proceso que corresponda.</p>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            @if (buzon().version_reglas) {
              <button type="button" class="btn sm" [class.primary]="promptCual() === 'vigente'" [class.outline]="promptCual() !== 'vigente'"
                [attr.aria-pressed]="promptCual() === 'vigente'" (click)="cargarPrompt('vigente')">Publicado v{{ buzon().version_reglas }}</button>
            }
            <button type="button" class="btn sm" [class.primary]="promptCual() === 'borrador'" [class.outline]="promptCual() !== 'borrador'"
              [attr.aria-pressed]="promptCual() === 'borrador'" (click)="cargarPrompt('borrador')">
              Borrador@if (est()?.borrador) { · con cambios sin publicar }</button>
            <span class="xs muted" style="flex:1">@if (promptTexto(); as t) { {{ caracteres() }} caracteres
              @if (t.length >= recomendado) { <span style="color:var(--amber)">· más de lo recomendado ({{ recomendado.toLocaleString('es-CO') }})</span> }
              @else if (t.length >= avisoDesde) { · cerca de lo recomendado ({{ recomendado.toLocaleString('es-CO') }}) } }</span>
            <button type="button" class="btn outline sm" [disabled]="!promptTexto()" (click)="copiarPrompt()"><lucide-icon name="copy" [size]="13" /> Copiar</button>
            <button type="button" class="btn outline sm" [disabled]="!promptTexto()" (click)="descargarPrompt()"><lucide-icon name="download" [size]="13" /> Descargar .txt</button>
          </div>
          @if (cargandoPrompt()) {
            <p class="xs muted" style="padding:24px;text-align:center">Armando el prompt…</p>
          } @else if (promptTexto(); as t) {
            <pre class="mono" tabindex="0" aria-label="Texto del prompt"
              style="flex:1;min-height:0;overflow:auto;margin:0;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--sunken);white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.5">{{ t }}</pre>
          }
        </div>
      </div>
    }

    @if (confirmarDescarte()) {
      <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : !descartando() && confirmarDescarte.set(false)">
        <div class="modal solid sm" role="dialog" aria-modal="true" aria-label="Descartar borrador" style="max-height:85vh;display:flex;flex-direction:column;gap:10px">
          <div class="row between">
            <h2 class="sm b">¿Descartar el borrador?</h2>
            <button type="button" class="btn ghost" [disabled]="descartando()" (click)="confirmarDescarte.set(false)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
          </div>
          <p class="xs muted">Los procesos vuelven a como están en la <b>v{{ buzon().version_reglas }}</b> publicada: los textos editados vuelven, los procesos eliminados regresan y los nuevos se quitan. Se pierden también los cambios de otras personas en este buzón. Nova sigue clasificando igual: no se publica nada, ni se tocan los correos ni la asignación.</p>
          <p class="xs b">Se descartan {{ est()?.cambios?.length ?? 0 }} cambio(s):</p>
          <ul class="xs" style="margin:0;padding-left:18px;overflow:auto;min-height:0">
            @for (c of (est()?.cambios ?? []).slice(0, 15); track $index) { <li>{{ c[0] }}</li> }
            @if ((est()?.cambios?.length ?? 0) > 15) { <li class="muted">y {{ est()!.cambios.length - 15 }} más</li> }
          </ul>
          <div class="row" style="justify-content:flex-end">
            <button type="button" class="btn outline" [disabled]="descartando()" (click)="confirmarDescarte.set(false)">Cancelar</button>
            <button type="button" class="btn outline danger" [disabled]="descartando()" (click)="descartar()">
              <lucide-icon [name]="descartando() ? 'loader-2' : 'undo-2'" [size]="14" [class.animate-spin]="descartando()" />
              {{ descartando() ? 'Descartando…' : 'Descartar borrador' }}</button>
          </div>
        </div>
      </div>
    }

    @if (eliminarDe(); as p) {
      <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : !eliminando() && eliminarDe.set(null)">
        <div class="modal solid sm" role="dialog" aria-modal="true" aria-label="Eliminar proceso">
          <div class="row between">
            <h2 class="sm b">¿Eliminar «{{ p.nombre }}»?</h2>
            <button type="button" class="btn ghost" (click)="eliminarDe.set(null)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
          </div>
          <p class="xs muted">Se quita del borrador. Su etiqueta ({{ etiquetasDe(p).join(', ') || p.clave }}) queda inactiva, no se borra, para no perder el historial de los correos que ya la tienen. Nova lo deja de usar cuando publiques; si te arrepientes, en «Versiones publicadas» puedes volver a la anterior.</p>
          <div class="row" style="justify-content:flex-end">
            <button type="button" class="btn outline" [disabled]="!!eliminando()" (click)="eliminarDe.set(null)">Cancelar</button>
            <button type="button" class="btn outline danger" [disabled]="!!eliminando()" (click)="eliminarYa(p, 'eliminado')">
              <lucide-icon name="trash-2" [size]="14" /> {{ eliminando() ? 'Eliminando…' : 'Eliminar' }}</button>
          </div>
        </div>
      </div>
    }

    <ng-template #ficha let-p>
        <article class="glass r-2xl stack" style="padding:14px;gap:8px;scroll-margin-top:56px" [style.opacity]="p.activo ? 1 : 0.6" [id]="'proc-' + p.clave">
          <div class="row" style="flex-wrap:nowrap;gap:10px;align-items:flex-start">
            <span style="width:5px;height:30px;border-radius:999px;flex:none" [style.background]="p.color || 'var(--primary)'"></span>
            <div style="flex:1;min-width:0">
              <p class="sm bb">{{ p.nombre }}
                @for (e of etiquetasDe(p); track e) { <span class="key">{{ e }}</span> }
                @if (!p.activo) { <span class="badge b-slate">Desactivado</span> }
                @if (probados().has(p.clave)) { <span class="badge b-emerald"><lucide-icon name="check" [size]="12" /> Probado</span> }
              </p>
              <p class="xs muted trunc">{{ reconoce(p) }}</p>
            </div>
            <div class="row" style="gap:4px;flex-wrap:nowrap">
              <button type="button" class="btn outline sm" (click)="abrir(p, 4)"><lucide-icon name="play" [size]="13" /> Probar</button>
              <button type="button" class="btn outline sm" (click)="abrir(p, 0)"><lucide-icon name="pencil" [size]="13" /> Editar</button>
              <button type="button" class="btn ghost danger" [disabled]="eliminando() === p.id" (click)="eliminarDe.set(p)" [attr.aria-label]="'Eliminar ' + p.nombre" title="Eliminar"><lucide-icon name="trash-2" [size]="15" /></button>
            </div>
          </div>
          <div class="row xs" style="gap:4px;flex-wrap:wrap">
            @for (c of p.campos_extraer; track c.clave) {
              <span class="key" [title]="c.descripcion">{{ c.clave }}</span>
            } @empty {
              <span class="muted">Solo etiqueta: no saca datos.</span>
            }
          </div>
          <p class="xxs muted"><lucide-icon name="send" [size]="12" /> {{ destinoDe(p) }}</p>
        </article>
    </ng-template>
  `,
})
export class ProcesosSimplesTabComponent implements OnInit {
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);

  readonly buzon = input.required<Buzon>();
  /** En el paso 2 de «Nuevo buzón»: sin publicar ni versiones (se publica al final del asistente). */
  readonly enAsistente = input(false);
  /** La versión publicada cambió. */
  readonly buzonActualizado = output<Buzon>();
  /** Para «Nuevo buzón»: si ya se puede pasar al paso siguiente (hay al menos un proceso activo). */
  readonly listo = output<{ puedeSeguir: boolean; porque: string }>();

  protected readonly cargando = signal(true);
  protected readonly procesos = signal<Proceso[]>([]);
  protected readonly categorias = signal<Categoria[]>([]);
  protected readonly grupos = signal<Grupo[]>([]);
  protected readonly est = signal<EstadoReglas | null>(null);
  protected readonly publicando = signal(false);
  protected readonly restaurando = signal<number | null>(null);
  /** Proceso a confirmar para eliminar, y el que se está eliminando. */
  protected readonly eliminarDe = signal<Proceso | null>(null);
  protected readonly confirmarDescarte = signal(false);
  /** Tamaño recomendado de las instrucciones (no es un límite: el modelo acepta mucho más).
   *  Con el formato de respuesta (~10.000) y el correo (hasta 60.000) cada consulta queda
   *  en ~200.000 caracteres. Se avisa desde 110.000, sin alarma, para recortar a tiempo. */
  protected readonly recomendado = PROMPT_LARGO_CHARS;
  protected readonly avisoDesde = 110_000;
  /** Texto de los procesos activos + reglas generales del buzón: casi todo el prompt. */
  protected readonly tamanoTextos = computed(() =>
    this.simples().filter((p) => p.activo).reduce((t, p) => t + (p.reglas?.length ?? 0), 0)
    + (this.buzon().reglas_generales?.length ?? 0));
  protected readonly descartando = signal(false);
  /** «Ver prompt completo»: cuál se muestra y su texto (prompt + formato de respuesta). */
  protected readonly promptAbierto = signal(false);
  protected readonly promptCual = signal<'vigente' | 'borrador'>('vigente');
  protected readonly promptTexto = signal<string | null>(null);
  protected readonly cargandoPrompt = signal(false);
  protected readonly caracteres = computed(() => (this.promptTexto()?.length ?? 0).toLocaleString('es-CO'));
  protected readonly eliminando = signal<string | null>(null);
  protected readonly abierto = signal<{ proceso: Proceso | null; paso: number; familia: string } | null>(null);
  /** Familias plegadas en la lista. */
  protected readonly plegadas = signal<Set<string>>(new Set());
  /** Procesos probados en esta sesión (el backend no lo guarda). */
  protected readonly probados = signal<Set<string>>(new Set());

  protected readonly simples = computed(() => this.procesos().filter((p) => p.modo === 'simple'));
  /** Familias (sin importar mayúsculas, con la primera ortografía que aparezca) y los procesos sin familia. */
  protected readonly secciones = computed(() => {
    const familias = new Map<string, { nombre: string; procesos: Proceso[] }>();
    const sueltos: Proceso[] = [];
    for (const p of this.simples()) {
      const f = (p.familia ?? '').trim();
      if (!f) {
        sueltos.push(p);
        continue;
      }
      const k = f.toLowerCase();
      if (!familias.has(k)) familias.set(k, { nombre: f, procesos: [] });
      familias.get(k)!.procesos.push(p);
    }
    return { familias: [...familias.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), sueltos };
  });
  /** La etiqueta de respaldo (OTROS): no es de ningún proceso. */
  protected readonly respaldo = computed(() => this.categorias().find((c) => c.es_fallback) ?? null);
  protected readonly siguiente = computed(() => this.est()?.siguiente ?? (this.buzon().version_reglas ?? 0) + 1);

  constructor() {
    effect(() => {
      const n = this.simples().filter((p) => p.activo).length;
      this.listo.emit({ puedeSeguir: n > 0, porque: n ? '' : 'Crea al menos un proceso.' });
    });
  }

  ngOnInit(): void {
    void this.recargar().finally(() => this.cargando.set(false));
  }

  protected async recargar(): Promise<void> {
    const id = this.buzon().id;
    try {
      const [procesos, categorias, grupos, est] = await Promise.all([
        this.api.listarProcesos(id),
        this.api.listarCategorias(id),
        this.buzon().mod_asignacion ? this.api.listarGrupos(id) : Promise.resolve([]),
        this.api.estadoReglas(id),
      ]);
      this.procesos.set(procesos);
      this.categorias.set(categorias);
      this.grupos.set(grupos);
      this.est.set(est);
      // El asistente abierto sigue con el proceso al día (p. ej. después de crearlo).
      const a = this.abierto();
      if (a?.proceso) this.abierto.set({ ...a, proceso: procesos.find((p) => p.id === a.proceso!.id) ?? a.proceso });
    } catch (e) {
      this.toast.error('No se pudieron cargar los procesos', e instanceof Error ? e.message : String(e));
    }
  }

  protected abrir(p: Proceso | null, paso: number, familia = ''): void {
    this.abierto.set({ proceso: p, paso, familia });
  }

  protected alternarFamilia(nombre: string): void {
    this.plegadas.update((s) => {
      const n = new Set(s);
      if (n.has(nombre)) n.delete(nombre);
      else n.add(nombre);
      return n;
    });
  }

  /** Todas las familias están contraídas: el botón ofrece expandirlas. */
  protected readonly todasPlegadas = computed(() => {
    const f = this.secciones().familias;
    return f.length > 0 && f.every((x) => this.plegadas().has(x.nombre));
  });

  protected alternarTodas(): void {
    this.plegadas.set(this.todasPlegadas() ? new Set() : new Set(this.secciones().familias.map((f) => f.nombre)));
  }

  protected marcarProbado(clave: string): void {
    this.probados.update((s) => new Set(s).add(clave));
  }

  protected cerrar(): void {
    this.abierto.set(null);
    void this.recargar();
  }

  protected async alPublicar(): Promise<void> {
    await this.recargar();
    this.buzonActualizado.emit(await this.api.obtenerBuzon(this.buzon().id));
  }

  /** Borra el proceso del borrador; sus etiquetas quedan inactivas y sin proceso (como hacía «Reglas»). */
  protected async eliminarYa(p: Proceso, hecho: 'eliminado' | 'descartado'): Promise<void> {
    if (this.eliminando()) return;
    this.eliminando.set(p.id);
    const etiquetas = this.categorias().filter((c) => c.proceso_id === p.id);
    try {
      // Si un intento anterior ya lo borró, se sigue con sus etiquetas.
      await this.api.eliminarProceso(p.id).catch((e: unknown) => {
        if (!/no encontrado|ya no existe/i.test(e instanceof Error ? e.message : String(e))) throw e;
      });
      // Inactivas, no borradas: pueden tener historial. proceso_id null: el proceso ya no existe.
      await Promise.all(etiquetas.map((c) => this.api.actualizarCategoria(c.id, { ...c, proceso_id: null, activa: false })));
      this.eliminarDe.set(null);
      this.abierto.set(null);
      this.toast.show(`«${p.nombre}» ${hecho}`, 'Publica para que Nova deje de usarlo.');
      await this.recargar();
    } catch (e) {
      this.toast.error(hecho === 'eliminado' ? 'No se pudo eliminar' : 'No se pudo descartar', e instanceof Error ? e.message : String(e));
    } finally {
      this.eliminando.set(null);
    }
  }

  protected etiquetasDe(p: Proceso): string[] {
    return this.categorias().filter((c) => c.proceso_id === p.id && c.activa).map((c) => c.clave);
  }

  protected reconoce(p: Proceso): string {
    return primerParrafo(p.reglas ?? '') || 'Sin texto: ábrelo y escribe cómo se reconoce.';
  }

  /** Salta desde la barra fija a un proceso sin familia (proc-<clave>) o a la tarjeta de OTROS (respaldo). */
  protected irA(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Salta a una familia desde la barra fija (y la abre si estaba plegada). */
  protected irAFamilia(nombre: string): void {
    this.plegadas.update((s) => {
      const n = new Set(s);
      n.delete(nombre);
      return n;
    });
    queueMicrotask(() => document.getElementById('fam-' + nombre)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  protected destinoDe(p: Proceso): string {
    if (!this.buzon().mod_asignacion) return 'Cuando sale solo: queda con su etiqueta en Outlook.';
    const et = this.etiquetasDe(p);
    const g = this.grupos().find((x) => x.etiquetas.some((e) => et.includes(e)));
    return g ? `Cuando sale solo: ${g.nombre} · ${destinoGrupo(g).toLowerCase()}.` : 'Cuando sale solo: queda con su etiqueta (sin grupo de Asignación).';
  }

  protected accionesDe(c: Categoria): number {
    return (c.acciones ?? []).filter((a) => a.activa !== false).length;
  }

  protected async alternarRespaldo(c: Categoria, activa: boolean): Promise<void> {
    try {
      await this.api.actualizarCategoria(c.id, { ...c, activa });
      await this.recargar();
      this.toast.show(activa ? `${c.clave} activada` : `${c.clave} desactivada`, activa
        ? 'Lo que no es de ningún proceso deja de ir a Validar.'
        : 'Lo que no encaje en un proceso irá a Validar.');
    } catch (e) {
      this.toast.error(`No se pudo cambiar ${c.clave}`, e instanceof Error ? e.message : String(e));
    }
  }

  /** ¿OTROS tiene activa la acción de etiquetar en Outlook (la misma que llevan las etiquetas de los procesos)? */
  protected etiquetaRespaldo(c: Categoria): boolean {
    return (c.acciones ?? []).some((a) => a.tipo === 'categorizar' && a.activa !== false);
  }

  /** Pone o quita la acción «categorizar» de OTROS; las demás acciones que tenga quedan igual. */
  protected async alternarEtiquetaRespaldo(c: Categoria, poner: boolean): Promise<void> {
    const otras = (c.acciones ?? []).filter((a) => a.tipo !== 'categorizar');
    const acciones = poner ? [{ tipo: 'categorizar' as const, parametros: {}, orden: 0, activa: true }, ...otras] : otras;
    try {
      await this.api.actualizarCategoria(c.id, { ...c, acciones: acciones.map((a, i) => ({ ...a, orden: i + 1 })) });
      await this.recargar();
      this.toast.show(poner ? `${c.clave} se etiqueta en Outlook` : `${c.clave} sin etiqueta`, poner
        ? `Lo que no es de ningún proceso queda con la etiqueta ${c.clave} en Outlook.`
        : 'Lo que no es de ningún proceso queda sin tocar en Outlook y en Nova pasa a Ignorados.');
    } catch (e) {
      this.toast.error(`No se pudo cambiar ${c.clave}`, e instanceof Error ? e.message : String(e));
    }
  }

  protected fecha(iso: string): string {
    return new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
  }

  protected vuelveA(v: VersionReglas): string {
    const primero = v.cambios?.[0]?.[0] ?? '';
    return primero.startsWith('Vuelve a v') ? primero : '';
  }

  protected abrirPrompt(): void {
    this.promptAbierto.set(true);
    void this.cargarPrompt(this.buzon().version_reglas ? 'vigente' : 'borrador');
  }

  protected async cargarPrompt(cual: 'vigente' | 'borrador'): Promise<void> {
    this.promptCual.set(cual);
    this.promptTexto.set(null);
    this.cargandoPrompt.set(true);
    try {
      const r = await this.api.verPrompt(this.buzon().id, cual);
      if (this.promptCual() !== cual) return; // cambió de pestaña mientras cargaba
      this.promptTexto.set(`${r.prompt}\n\n===== FORMATO DE RESPUESTA QUE PIDE NOVA =====\n${JSON.stringify(r.esquema, null, 2)}`);
    } catch (e) {
      this.toast.error('No se pudo armar el prompt', e instanceof Error ? e.message : String(e));
    } finally {
      if (this.promptCual() === cual) this.cargandoPrompt.set(false);
    }
  }

  protected async copiarPrompt(): Promise<void> {
    const t = this.promptTexto();
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      this.toast.show('Prompt copiado');
    } catch {
      this.toast.error('No se pudo copiar', 'Usa «Descargar .txt».');
    }
  }

  protected descargarPrompt(): void {
    const t = this.promptTexto();
    if (!t) return;
    const cual = this.promptCual() === 'vigente' ? `v${this.buzon().version_reglas}` : 'borrador';
    const url = URL.createObjectURL(new Blob([t], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `Prompt_${this.buzon().nombre}_${cual}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected async volverAVersion(version: number): Promise<void> {
    if (!confirm(`¿Volver a la v${version}?\n\nDesde ya Nova clasifica los correos nuevos como lo hacía en la v${version}. `
      + `Queda guardada como v${this.siguiente()} y lo que tengas en el borrador no se pierde.`)) return;
    this.restaurando.set(version);
    try {
      const r = await this.api.restaurarVersion(this.buzon().id, version);
      await this.alPublicar();
      this.toast.show(`Nova volvió a la v${r.restaurada}`, `Quedó publicada como v${r.version}. Lo del borrador sigue sin publicar.`);
    } catch (e) {
      this.toast.error('No se pudo volver a esa versión', e instanceof Error ? e.message : String(e));
    } finally {
      this.restaurando.set(null);
    }
  }

  protected async descartar(): Promise<void> {
    if (this.descartando()) return;
    this.descartando.set(true);
    try {
      const r = await this.api.descartarBorrador(this.buzon().id);
      this.confirmarDescarte.set(false);
      await this.recargar();
      if (r.sin_restaurar.length || r.pendientes.length) {
        this.toast.show(`Borrador descartado, con diferencias`,
          `No se pudo volver del todo a la v${r.version}: ${[...r.sin_restaurar, ...r.pendientes.map((c) => c[0])].slice(0, 4).join(', ')}.`);
      } else {
        this.toast.show(`Borrador descartado`, `Los procesos quedaron como en la v${r.version} publicada.`);
      }
    } catch (e) {
      this.toast.error('No se pudo descartar el borrador', e instanceof Error ? e.message : String(e));
    } finally {
      this.descartando.set(false);
    }
  }

  protected async publicar(): Promise<void> {
    const n = this.est()?.cambios.length ?? 0;
    if (!confirm(`¿Publicar v${this.siguiente()}? ${n} cambio(s) del borrador, de procesos nuevos y de antes: desde ya Nova clasifica los correos nuevos con estas reglas.`)) return;
    this.publicando.set(true);
    try {
      const r = await this.api.publicarReglas(this.buzon().id);
      await this.alPublicar();
      this.toast.show(`Reglas v${r.version} publicadas`);
    } catch (e) {
      this.toast.error('No se pudieron publicar las reglas', e instanceof Error ? e.message : String(e));
    } finally {
      this.publicando.set(false);
    }
  }
}
