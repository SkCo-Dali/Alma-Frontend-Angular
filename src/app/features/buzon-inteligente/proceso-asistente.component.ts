// Asistente de procesos «simples» (095): un proceso = un prompt. Es el MISMO para crear y
// para editar: una pregunta por pantalla; al editar llega lleno, con los pasos ✓ y salto
// libre. El prompt se guarda TAL CUAL. Lo que debe cumplir va escrito en el texto. Los datos
// a extraer (asignación y exportación) también salen del texto: el paso «Datos que saca»
// muestra qué entendió Nova frente a los actuales y la persona confirma; nunca se renombra
// ni se borra un dato sin decirlo (2026-11-29: reemplaza las casillas de «Qué revisar»).

import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { aGrupoIn } from './buzon-asignacion';
import { Buzon, BuzonApi, CampoProceso, Categoria, DatoPropuesto, DatosPropuestos, Grupo, Proceso, ProcesoCompletoIn } from './buzon.api';
import { primerParrafo } from './buzon-casillas';
import { PruebaCorreoComponent } from './prueba-correo.component';

const PASOS = ['Nombre', 'Cómo se reconoce', 'Datos que saca', 'A dónde va', 'Probar', 'Publicar'];

const ESTADO: Record<DatoPropuesto['estado'], { texto: string; clase: string }> = {
  agregar: { texto: 'Nuevo', clase: 'b-emerald' },
  cambia: { texto: 'Cambia lo que copia', clase: 'b-amber' },
  igual: { texto: 'Sin cambio', clase: 'b-slate' },
  quitar: { texto: 'Ya no está en el texto', clase: 'b-rose' },
};

/** Descripción de la etiqueta = primera parte del texto. El backend rechaza `<` y `>` en ese
 *  campo (pentest): textos como «a nombre de <PERSONA>» no se podían guardar. Van como ‹ ›. */
function descripcionEtiqueta(texto: string): string {
  return primerParrafo(texto).replace(/</g, '‹').replace(/>/g, '›').slice(0, 2000);
}

/** «4X1000 Bancolombia» → 4X1000_BANCOLOMBIA (clave del proceso y de su etiqueta). */
function claveProceso(nombre: string): string {
  return nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}

/** Cómo sale el correo con cada grupo de Asignación. */
export function destinoGrupo(g: Grupo): string {
  switch (g.destino) {
    case 'personas': return 'Se reparte entre las personas del grupo';
    case 'carpeta': return `Va a la carpeta «${g.carpeta ?? ''}»`;
    case 'reenviar': return `Se reenvía a ${(g.destinatarios ?? []).join(', ') || 'los destinatarios del grupo'}`;
    case 'responder': return 'Se responde con el mensaje del grupo';
    default: return 'Solo se etiqueta';
  }
}

@Component({
  selector: 'alma-proceso-asistente',
  imports: [FormsModule, LucideAngularModule, PruebaCorreoComponent],
  styleUrls: ['./buzon-proto.css'],
  styles: [
    `.pasos { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
     .pasos button { border: 1px solid transparent; border-radius: 10px; padding: 6px 8px; background: var(--sunken); color: var(--muted-foreground);
                     font: inherit; font-size: 0.72rem; font-weight: 650; cursor: pointer; text-align: center; }
     .pasos button.on { background: color-mix(in srgb, var(--primary) 14%, transparent); color: var(--primary-ink); border-color: var(--primary); }
     .pasos button.ok { color: var(--emerald); }
     .pasos button:disabled { opacity: 0.5; cursor: not-allowed; }
     @media (max-width: 700px) { .pasos { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
     .q { font-size: 1.05rem; font-weight: 650; }
     .casilla { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 10px; background: var(--sunken); }
     .casilla.off { opacity: 0.6; }
     textarea.prompt { min-height: 260px; font-size: 0.85rem; line-height: 1.55; resize: vertical; height: auto; padding: 10px 12px; }`,
  ],
  template: `
    <div class="glass r-2xl stack" style="padding:18px;gap:14px">
      <div class="row between">
        <p class="xs muted">{{ esNuevo() ? 'Nuevo proceso' : 'Editando «' + (proceso()?.nombre ?? '') + '»' }}</p>
        <button type="button" class="btn outline sm" (click)="cerrar()"><lucide-icon name="arrow-left" [size]="13" /> Volver a la lista</button>
      </div>

      <div class="pasos" role="tablist" aria-label="Pasos del proceso">
        @for (p of pasos; track p; let i = $index) {
          <button type="button" role="tab" [class.on]="i === paso()" [class.ok]="hechos().has(i) && i !== paso()" [attr.aria-selected]="i === paso()"
            [disabled]="!puedeIr(i)" (click)="ir(i)">{{ hechos().has(i) && i !== paso() ? '✓' : i + 1 + '.' }} {{ p }}</button>
        }
      </div>

      <div class="stack" style="gap:10px;min-height:220px">
        @switch (paso()) {
          @case (0) {
            <p class="q">¿Cómo se llama este caso?</p>
            <p class="xs muted">Un nombre corto que el equipo reconozca.</p>
            <input class="input" style="max-width:480px" [(ngModel)]="nombre" (ngModelChange)="cambio()" placeholder="4X1000 Bancolombia" aria-label="Nombre del caso" />
            <label class="fld" style="max-width:480px">
              <span class="label">Familia (opcional): para ver juntos en la lista los casos parecidos</span>
              <input class="input" list="pa-familias" [(ngModel)]="familia" (ngModelChange)="cambio()" placeholder="4X1000" aria-label="Familia del caso" />
            </label>
            <datalist id="pa-familias">@for (f of familias(); track f) { <option [value]="f"></option> }</datalist>
            @if (etiquetaFinal()) {
              <span class="row xs muted" style="gap:6px"><lucide-icon name="tag" [size]="12" /> Etiqueta en Outlook: <span class="key">{{ etiquetaFinal() }}</span>
                @if (!esNuevo() && !cambiandoEt) { <button type="button" class="linkbtn xs" (click)="abrirCambioEt()">Cambiar la etiqueta</button> }</span>
              @if (!esNuevo() && !cambiandoEt) {
                <p class="xxs muted">Se creó con el primer nombre del caso y no cambia al renombrarlo, para no perder los correos ya etiquetados ni su grupo.</p>
              }
              @if (cambiandoEt) {
                <div class="sunk r-xl stack" style="padding:10px 12px;gap:6px">
                  <label class="fld"><span class="label">Nueva etiqueta (en MAYÚSCULAS, sin espacios ni tildes)</span>
                    <input class="input mono" style="max-width:360px" [(ngModel)]="nuevaEtiqueta" (ngModelChange)="cambio()" aria-label="Nueva etiqueta" /></label>
                  <p class="xxs muted">Los correos que ya tienen <span class="key">{{ etiqueta() }}</span> en Outlook la conservan. El grupo de Asignación y el historial en Nova pasan a la nueva.</p>
                  <button type="button" class="linkbtn xs" style="justify-self:start" (click)="cancelarCambioEt()">No cambiarla</button>
                </div>
              }
            }
          }
          @case (1) {
            <p class="q">¿Cómo reconozco este caso?</p>
            <p class="xs muted">Explícalo como a una persona nueva. Empieza con una frase que diga qué es y con qué NO se debe confundir.</p>
            <textarea class="input prompt" [(ngModel)]="texto" (ngModelChange)="cambio()" aria-label="Cómo se reconoce el caso"
              placeholder="Carta del cliente para que Bancolombia traslade plata sin cobrar el 4x1000… Si el banco ya contestó, NO es este caso."></textarea>
            <div class="row between">
              <span class="xxs muted">{{ texto.length.toLocaleString('es-CO') }} letras · se guarda tal cual, sin cambiarle nada</span>
            </div>
            <p class="note b-sky"><lucide-icon name="info" [size]="13" />
              <span>Escribe también <b>qué tiene que cumplir para salir solo</b> (por ejemplo: la cuenta tiene 11 dígitos, la carta es de hoy; si no se cumple, va a Validar) y <b>qué datos debe sacar</b> (por ejemplo: el código PC, el NIT y la lista de afiliados con su valor). En el siguiente paso ves qué datos entendió Nova.</span></p>
            @if (primero()) {
              <div class="sunk r-xl" style="padding:8px 12px">
                <p class="xxs muted b">Con esta primera parte Nova elige el proceso:</p>
                <p class="xs">{{ primero() }}</p>
              </div>
            }
          }
          @case (2) {
            <p class="q">Datos que saca de cada correo</p>
            <p class="xs muted">Salen de lo que escribiste en «Cómo se reconoce». Nova los usa para asignar y exportar. Para cambiarlos, cambia el texto y vuelve a este paso.</p>
            @if (analizando()) {
              <p class="xs muted row" style="gap:6px"><lucide-icon name="loader-2" [size]="13" class="animate-spin" /> Nova está leyendo el texto…</p>
            } @else {
              @if (propuesta(); as pr) {
                @if (pr.sin_datos_en_texto) {
                  <p class="note b-sky"><lucide-icon name="info" [size]="13" />
                    <span>{{ datos.length ? 'Tu texto no pide cambios en los datos: se quedan como están.' : 'Este proceso solo etiqueta: no saca datos.' }}</span></p>
                } @else {
                  <p class="note b-amber"><lucide-icon name="alert-triangle" [size]="13" />
                    <span>Tu texto pide cambios en los datos. <b>Marca los que quieres aplicar</b>; lo que no marques queda como está.</span></p>
                }
                @for (d of pr.datos; track d.clave) {
                  <div class="casilla" style="align-items:flex-start">
                    <div style="flex:1;min-width:0" class="stack" [style.gap.px]="2">
                      <p class="sm"><span class="key">{{ d.clave }}</span> <span class="badge {{ estado[d.estado].clase }}">{{ estado[d.estado].texto }}</span></p>
                      <p class="xs muted">{{ d.dato.descripcion }}</p>
                      @if (d.antes) { <p class="xxs muted">Antes copiaba: {{ d.antes }}</p> }
                      @if (d.dato.campos?.length) { <p class="xxs muted">Columnas: {{ d.dato.campos!.join(', ') }}</p> }
                      @for (u of d.usos; track u) {
                        <p class="xxs row" style="gap:4px;flex-wrap:nowrap" [style.color]="d.estado === 'quitar' ? 'var(--rose)' : null"><lucide-icon name="link" [size]="11" /> {{ u }}</p>
                      }
                    </div>
                    @if (d.estado !== 'igual') {
                      <label class="row xs" style="gap:6px;flex:none">
                        <input type="checkbox" [checked]="decision().has(d.clave)" (change)="alternar(d.clave)" />
                        {{ d.estado === 'quitar' ? 'Quitarlo' : 'Aceptar' }}</label>
                    }
                  </div>
                }
                @if (quitaUsado()) {
                  <p class="note b-amber"><lucide-icon name="alert-triangle" [size]="13" />
                    <span>Vas a quitar un dato que Nova usa (en rojo). Si lo quitas, eso deja de funcionar.</span></p>
                }
              } @else {
                @for (c of datos; track c.clave) {
                  <div class="casilla"><span class="key">{{ c.clave }}</span><span class="xs muted" style="flex:1;min-width:0">{{ c.descripcion }}</span></div>
                } @empty {
                  <p class="xs muted">Este proceso solo etiqueta: no saca datos.</p>
                }
              }
              <button type="button" class="linkbtn xs row" style="justify-self:start;gap:4px" (click)="leerDatos()"><lucide-icon name="refresh-cw" [size]="12" /> Volver a leer el texto</button>
            }
          }
          @case (3) {
            <p class="q">¿A dónde va cuando sale solo?</p>
            <p class="xs muted">La etiqueta <span class="key">{{ etiqueta() }}</span> se pone sola en Outlook. Elige qué más pasa con el correo.</p>
            @if (!buzon().mod_asignacion) {
              <p class="note b-sky"><lucide-icon name="info" [size]="13" />
                <span>La Asignación está apagada: cuando sale solo, el correo queda con su etiqueta en Outlook. Para mandarlo a una carpeta o a personas, activa el módulo «Asignación» con el botón «Activar módulo».</span></p>
            } @else {
              <div class="g2">
                <button type="button" class="optcard" [attr.aria-pressed]="grupoId === ''" (click)="elegirGrupo('')">
                  <span class="sm b"><lucide-icon name="tag" [size]="13" /> Solo ponerle la etiqueta</span>
                  <span class="xs muted">No se mueve ni se asigna a nadie.</span>
                </button>
                @for (g of grupos(); track g.id) {
                  <button type="button" class="optcard" [attr.aria-pressed]="grupoId === g.id" (click)="elegirGrupo(g.id)">
                    <span class="sm b"><lucide-icon name="users" [size]="13" /> {{ g.nombre }}</span>
                    <span class="xs muted">{{ destinoGrupo(g) }}</span>
                    @if (otrasDe(g); as otras) { <span class="xxs muted trunc">Con: {{ otras }}</span> }
                  </button>
                }
              </div>
              <p class="xxs muted">¿Necesitas un grupo nuevo? Créalo en la pestaña Asignación y vuelve aquí.</p>
            }
          }
          @case (4) {
            <p class="q">Probemos con un correo de verdad</p>
            <p class="xs muted">Busca por asunto en el buzón. Al probar se guarda lo que llevas en el borrador (todavía no se publica).</p>
            <alma-prueba-correo [buzon]="buzon()" [proceso]="claveGuardada() ?? clave()" [nombre]="nombre" [nombresDatos]="nombresDatos()"
              [antesDeProbar]="antesDeProbar" (probado)="alProbar()" />
          }
          @case (5) {
            <p class="q">Revisa y publica</p>
            @if (publicado()) {
              <p class="note b-emerald"><lucide-icon name="check-circle-2" [size]="13" />
                <span><b>Publicado.</b> Nova ya usa este caso. Para cambiarlo, ábrelo y edita solo el paso que necesites.</span></p>
            } @else {
              <div class="sunk r-xl stack" style="padding:12px 14px;gap:8px">
                <p class="sm"><b>{{ nombre || '(sin nombre)' }}</b> <span class="key">{{ etiquetaFinal() }}</span>
                  @if (familia.trim()) { <span class="badge b-slate"><lucide-icon name="layers" [size]="12" /> {{ familia.trim() }}</span> }</p>
                <p class="xs"><span class="muted">Se reconoce:</span> {{ resumenTexto() }}</p>
                <!-- flex-wrap: Angular junta las etiquetas sin espacios y una línea larga se salía del recuadro. -->
                <div class="xs row" style="gap:4px;flex-wrap:wrap;min-width:0"><span class="muted">Datos:</span>
                  @for (c of camposFinales(); track c.clave) { <span class="key" [title]="c.descripcion">{{ c.clave }}</span> } @empty { <span>ninguno (solo etiqueta)</span> }</div>
                <p class="xs"><span class="muted">Va a:</span> {{ destinoElegido() }}</p>
                @if (probado()) {
                  <p class="xs" style="color:var(--emerald)"><lucide-icon name="check" [size]="12" /> Probado con un correo</p>
                } @else {
                  <p class="xs" style="color:var(--amber)"><lucide-icon name="alert-triangle" [size]="12" /> Aún no lo has probado ·
                    <button type="button" class="linkbtn xs" (click)="ir(4)">Probar ahora</button></p>
                }
              </div>
              <p class="xxs muted">{{ sucio() ? 'Tienes cambios sin guardar.' : 'Guardado en el borrador.' }}
                {{ sinPublicar() ? 'Se publica al final de «Nuevo buzón», con los demás procesos.' : 'Publicar sube todo el borrador del buzón: también los cambios pendientes de otros procesos.' }}</p>
            }
          }
        }
        @if (error()) { <p class="note b-rose"><lucide-icon name="alert-triangle" [size]="13" /> <span>{{ error() }}</span></p> }
      </div>

      @if (!publicado()) {
        <div class="row between" style="border-top:1px solid var(--border);padding-top:12px">
          <button type="button" class="btn outline" [style.visibility]="paso() ? 'visible' : 'hidden'" (click)="atras()"><lucide-icon name="arrow-left" [size]="14" /> Atrás</button>
          <div class="row">
            @if (paso() === 5) {
              <button type="button" class="btn" [class.outline]="!sinPublicar()" [class.primary]="sinPublicar()" [disabled]="ocupado()" (click)="guardarSolo()"><lucide-icon name="save" [size]="14" /> Guardar en el borrador</button>
              @if (!sinPublicar()) {
              <button type="button" class="btn primary" [disabled]="ocupado()" (click)="publicar()">
                <lucide-icon [name]="publicando() ? 'loader-2' : 'upload-cloud'" [size]="14" [class.animate-spin]="publicando()" /> {{ publicando() ? 'Publicando…' : 'Publicar' }}</button>
              }
            } @else {
              @if (!esNuevo() && sucio()) {
                <button type="button" class="btn outline" [disabled]="ocupado()" (click)="guardarSolo()"><lucide-icon name="save" [size]="14" /> Guardar</button>
              }
              <button type="button" class="btn primary" [disabled]="ocupado()" (click)="siguiente()">Siguiente <lucide-icon name="arrow-right" [size]="14" /></button>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class ProcesoAsistenteComponent implements OnInit {
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);

  readonly buzon = input.required<Buzon>();
  /** null = proceso nuevo. */
  readonly proceso = input<Proceso | null>(null);
  readonly procesos = input<Proceso[]>([]);
  readonly categorias = input<Categoria[]>([]);
  readonly grupos = input<Grupo[]>([]);
  readonly pasoInicial = input(0);
  /** Proceso nuevo desde «+ Nuevo en <familia>»: llega con la familia puesta. */
  readonly familiaInicial = input('');
  /** En «Nuevo buzón»: solo se guarda en el borrador; se publica al final de ese asistente. */
  readonly sinPublicar = input(false);
  /** Se guardó en el borrador (la lista debe recargarse). */
  readonly guardado = output<Proceso>();
  readonly publicadoEv = output<void>({ alias: 'publicado' });
  readonly cerrado = output<void>();
  /** Proceso nuevo guardado en el borrador (p. ej. al probarlo) que la persona decidió descartar al salir. */
  readonly descartado = output<Proceso>();
  /** Se probó con un correo (clave del proceso): la ficha lo muestra en esta sesión. */
  readonly probo = output<string>();

  protected readonly pasos = PASOS;
  protected readonly estado = ESTADO;
  protected readonly destinoGrupo = destinoGrupo;

  // Lo que se edita va en propiedades simples con ngModel; cada cambio marca «sucio».
  protected nombre = '';
  protected familia = '';
  protected texto = '';
  /** Datos a extraer de ahora (los guardados); la propuesta del texto se aplica sobre ellos. */
  protected datos: CampoProceso[] = [];
  /** Texto con el que se leyó la propuesta: si cambia, se vuelve a leer al entrar al paso 3. */
  private leido = '';
  protected grupoId = '';
  private grupoInicial = '';
  /** «Cambiar la etiqueta» (solo al editar): renombra el proceso y su etiqueta juntos. */
  protected cambiandoEt = false;
  protected nuevaEtiqueta = '';

  protected readonly paso = signal(0);
  protected readonly hechos = signal<Set<number>>(new Set());
  protected readonly sucio = signal(false);
  protected readonly probado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly publicando = signal(false);
  protected readonly publicado = signal(false);
  protected readonly error = signal('');
  protected readonly analizando = signal(false);
  protected readonly propuesta = signal<DatosPropuestos | null>(null);
  /** Claves aceptadas. Todo viene SIN marcar: cada cambio (nuevo, distinto o quitar) lo confirma la persona;
   *  lo que no marque queda como está. */
  protected readonly decision = signal<Set<string>>(new Set());
  /** Clave con la que quedó guardado (null = aún no existe en el borrador). */
  protected readonly claveGuardada = signal<string | null>(null);
  private readonly guardadoProc = signal<Proceso | null>(null);
  /** Sube en cada cambio para que los computed que leen propiedades simples se recalculen. */
  private readonly version = signal(0);

  protected readonly esNuevo = computed(() => !this.proceso());
  protected readonly ocupado = computed(() => this.guardando() || this.publicando());
  private readonly base = computed(() => this.guardadoProc() ?? this.proceso());
  protected readonly clave = computed(() => (this.version(), this.base()?.clave ?? claveProceso(this.nombre)));
  /** Etiquetas activas del proceso guardado; un proceso nuevo lleva una con su misma clave. */
  private readonly etiquetasProceso = computed(() => {
    const b = this.base();
    return b ? this.categorias().filter((c) => c.proceso_id === b.id && c.activa && !c.es_fallback) : [];
  });
  protected readonly etiqueta = computed(() => this.etiquetasProceso()[0]?.clave ?? this.clave());
  /** La que quedará: la nueva si se está cambiando, si no la de ahora. */
  protected readonly etiquetaFinal = computed(() => (this.version(), this.cambiandoEt ? claveProceso(this.nuevaEtiqueta) : this.etiqueta()));
  /** Se está cambiando a una clave distinta de la actual. */
  private readonly renombra = computed(() => (this.version(), this.cambiandoEt && !!this.etiquetaFinal() && this.etiquetaFinal() !== this.etiqueta()));
  protected readonly primero = computed(() => (this.version(), primerParrafo(this.texto)));
  /** Los datos como quedan con lo aceptado de la propuesta (si no hubo propuesta, los de ahora). */
  protected readonly camposFinales = computed<CampoProceso[]>(() => {
    this.version();
    const pr = this.propuesta();
    if (!pr) return this.datos;
    const dec = this.decision();
    const por = new Map(pr.datos.map((d) => [d.clave, d]));
    const res: CampoProceso[] = [];
    for (const c of this.datos) {
      const d = por.get(c.clave);
      if (d?.estado === 'quitar' && dec.has(c.clave)) continue;
      res.push(d?.estado === 'cambia' && dec.has(c.clave) ? d.dato : c);
    }
    for (const d of pr.datos) if (d.estado === 'agregar' && dec.has(d.clave)) res.push(d.dato);
    return res;
  });
  protected readonly quitaUsado = computed(() => !!this.propuesta()?.datos.some((d) => d.estado === 'quitar' && d.usos.length && this.decision().has(d.clave)));
  /** Clave del dato → qué copia, para mostrar lo que sacó la IA al probar. */
  protected readonly nombresDatos = computed(() => Object.fromEntries(this.camposFinales().map((c) => [c.clave, (c.descripcion || c.clave).toLowerCase()])));
  /** Familias que ya existen, para escribir la misma (sin duplicarla con otra ortografía). */
  protected readonly familias = computed(() => [...new Set(this.procesos().map((p) => (p.familia ?? '').trim()).filter(Boolean))].sort());

  /** El paso 5 guarda el borrador antes de probar (el backend prueba con él). */
  protected readonly antesDeProbar = async (): Promise<boolean> => (this.sucio() || !this.claveGuardada() ? this.guardar() : true);

  ngOnInit(): void {
    const p = this.proceso();
    if (p) {
      this.nombre = p.nombre;
      this.familia = p.familia ?? '';
      this.texto = p.reglas ?? '';
      this.datos = [...(p.campos_extraer ?? [])];
      this.leido = this.texto;
      const et = this.etiquetasProceso().map((c) => c.clave);
      this.grupoId = this.grupoInicial = this.grupos().find((g) => g.etiquetas.some((e) => et.includes(e)))?.id ?? '';
      this.claveGuardada.set(p.clave);
      this.hechos.set(new Set(PASOS.map((_, i) => i)));
      this.paso.set(Math.min(Math.max(this.pasoInicial(), 0), PASOS.length - 1));
    } else {
      this.familia = this.familiaInicial();
      this.sucio.set(true);
    }
    this.version.update((v) => v + 1);
  }

  protected abrirCambioEt(): void {
    this.cambiandoEt = true;
    this.nuevaEtiqueta = claveProceso(this.nombre) || this.etiqueta();
    this.cambio();
  }

  protected cancelarCambioEt(): void {
    this.cambiandoEt = false;
    this.nuevaEtiqueta = '';
    this.cambio();
  }

  protected alProbar(): void {
    this.probado.set(true);
    this.probo.emit(this.claveGuardada() ?? this.clave());
  }

  protected cambio(): void {
    this.sucio.set(true);
    this.version.update((v) => v + 1);
  }

  // ── Navegación ──
  protected puedeIr(i: number): boolean {
    return !this.esNuevo() || i <= Math.max(-1, ...this.hechos()) + 1;
  }

  protected ir(i: number): void {
    if (!this.puedeIr(i) || this.ocupado()) return;
    this.error.set('');
    this.paso.set(i);
    this.alEntrarADatos();
  }

  protected atras(): void {
    if (this.paso() > 0) this.ir(this.paso() - 1);
  }

  protected siguiente(): void {
    const e = this.errorPaso(this.paso());
    if (e) {
      this.error.set(e);
      return;
    }
    this.error.set('');
    this.hechos.update((s) => new Set(s).add(this.paso()));
    this.paso.update((p) => Math.min(p + 1, PASOS.length - 1));
    this.alEntrarADatos();
  }

  /** Al llegar al paso 3 con un texto distinto del que se leyó, Nova lo vuelve a leer. */
  private alEntrarADatos(): void {
    if (this.paso() === 2 && this.texto.trim() !== this.leido.trim()) void this.leerDatos();
  }

  protected async leerDatos(): Promise<void> {
    if (this.texto.trim().length < 20 || this.analizando()) return;
    this.analizando.set(true);
    this.error.set('');
    try {
      const r = await this.api.datosPropuestos(this.buzon().id, this.texto, this.base()?.id ?? null);
      this.propuesta.set(r);
      this.decision.set(new Set());
      if (r.datos.some((d) => d.estado !== 'igual')) this.cambio();
    } catch (e) {
      this.propuesta.set(null);
      this.error.set(`Nova no pudo leer los datos del texto (${e instanceof Error ? e.message : String(e)}). Puedes seguir: se conservan los datos de ahora.`);
    } finally {
      this.leido = this.texto;
      this.analizando.set(false);
    }
  }

  protected alternar(clave: string): void {
    this.decision.update((s) => {
      const n = new Set(s);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    });
    this.cambio();
  }

  private errorPaso(i: number): string {
    if (i === 0) {
      if (!this.nombre.trim()) return 'Escribe un nombre para el caso.';
      if (!this.clave()) return 'El nombre debe tener letras o números.';
      const id = this.base()?.id;
      if (this.procesos().some((p) => p.clave === this.clave() && p.id !== id)) return `Ya existe un proceso «${this.clave()}». Usa otro nombre.`;
      if (!this.base() && this.categorias().some((c) => c.clave === this.clave() && c.activa && c.proceso_id)) return `Ya hay una etiqueta «${this.clave()}» en otro proceso. Usa otro nombre.`;
      if (this.cambiandoEt) {
        const k = this.etiquetaFinal();
        if (!k) return 'Escribe la etiqueta nueva o pulsa «No cambiarla».';
        if (this.renombra()) {
          if (this.procesos().some((p) => p.clave === k && p.id !== id)) return `Ya existe un proceso «${k}». Usa otra etiqueta.`;
          if (this.categorias().some((c) => c.clave === k && c.activa && c.proceso_id !== id)) return `Ya hay una etiqueta «${k}» en otro proceso. Usa otra.`;
        }
      }
    }
    if (i === 1 && this.texto.trim().length < 20) return 'Escribe cómo se reconoce el caso (al menos una frase).';
    if (i === 2 && this.analizando()) return 'Espera a que Nova termine de leer el texto.';
    return '';
  }

  // ── A dónde va (paso 4) ──
  protected elegirGrupo(id: string): void {
    this.grupoId = id;
    this.cambio();
  }

  protected otrasDe(g: Grupo): string {
    const propia = this.etiqueta();
    const otras = g.etiquetas.filter((e) => e !== propia);
    return otras.slice(0, 4).join(', ') + (otras.length > 4 ? '…' : '');
  }

  protected destinoElegido(): string {
    if (!this.buzon().mod_asignacion) return 'Solo se etiqueta (la Asignación está apagada)';
    const g = this.grupos().find((x) => x.id === this.grupoId);
    return g ? `${g.nombre}: ${destinoGrupo(g).toLowerCase()}` : 'Solo se etiqueta';
  }

  protected resumenTexto(): string {
    const p = primerParrafo(this.texto);
    return (p.length > 220 ? p.slice(0, 220) + '…' : p || '(sin texto)') + ` (${this.texto.length.toLocaleString('es-CO')} letras)`;
  }

  // ── Guardar y publicar ──
  /** Guarda el proceso en el borrador (y su grupo, si cambió). false = no se pudo. */
  private async guardar(): Promise<boolean> {
    for (const i of [0, 1]) {
      const e = this.errorPaso(i);
      if (e) {
        this.paso.set(i);
        this.error.set(e);
        return false;
      }
    }
    // El texto cambió desde la última vez que Nova lo leyó (también al guardar, probar o
    // publicar sin pasar por el paso 3): se lee antes de guardar. Si cambia algún dato
    // (nuevo, distinto o que ya no está, p. ej. un proceso que era «solo etiqueta»), se
    // revisa en el paso 3 antes de guardar; si no cambia nada, se guarda sin molestar.
    if (this.texto.trim() !== this.leido.trim()) {
      await this.leerDatos();
      if (this.propuesta()?.datos.some((d) => d.estado !== 'igual')) {
        this.paso.set(2);
        this.error.set('Cambiaste el texto y eso cambia los datos que saca. Revísalos aquí y vuelve a guardar.');
        return false;
      }
    }
    this.guardando.set(true);
    this.error.set('');
    try {
      const b = this.base();
      const renombra = this.renombra();
      const anterior = this.etiqueta();
      // Al cambiar la etiqueta, el proceso toma la misma clave nueva (un proceso = una etiqueta).
      const clave = renombra ? this.etiquetaFinal() : this.clave();
      const existentes = this.etiquetasProceso();
      // Las etiquetas que ya tiene se reenvían tal cual (con sus condiciones, aunque sean compuestas);
      // la que se renombra lleva `original`: el backend conserva su id, acciones e historial.
      // Su descripción sale del texto actual (sin < >): la guardada podía traerlos (cargada por SQL)
      // y el backend la rechazaba, así que el proceso no se podía guardar.
      const desc = descripcionEtiqueta(this.texto);
      const etiquetas: ProcesoCompletoIn['etiquetas'] = existentes.length
        ? existentes.map((c) => ({
            clave: renombra && c.clave === anterior ? clave : c.clave, ...(renombra && c.clave === anterior ? { original: anterior } : {}),
            nombre: c.nombre, descripcion: desc || c.descripcion.replace(/</g, '‹').replace(/>/g, '›') || c.nombre,
            criterio: c.criterio ?? 'ia', condicion: c.condicion ?? null, origen: c.origen ?? 'user',
          }))
        : [{ clave, nombre: this.nombre.trim(), descripcion: desc || this.nombre.trim(), criterio: 'ia', origen: 'user' }];
      const g = await this.api.guardarProcesoCompleto(this.buzon().id, {
        original: this.claveGuardada(),
        proceso: {
          clave, nombre: this.nombre.trim(), descripcion: b?.descripcion ?? null, exclusiones: b?.exclusiones ?? null,
          // Los datos confirmados en el paso 3 (o los de ahora): antes se mandaba [] y se borraban.
          campos_extraer: this.camposFinales(), color: b?.color ?? null, activo: b?.activo ?? true, umbral: b?.umbral ?? null,
          // Sin causas de Validar guardadas aparte (venían del modelo viejo y ninguna pantalla las
          // muestra): lo que manda a Validar va en el texto (QUE REVISAR). Algunas traían < > y el
          // backend rechazaba el guardado (alma-backend#464).
          causas_validar: [],
          // TAL CUAL: sin recortar ni condensar.
          reglas: this.texto, modo: 'simple', revisiones: b?.revisiones ?? [],
          // Misma ortografía que la familia que ya existe (sin importar mayúsculas).
          familia: this.familias().find((f) => f.toLowerCase() === this.familia.trim().toLowerCase()) ?? (this.familia.trim() || null),
        },
        etiquetas,
      });
      // Tras un renombre los grupos ya tienen la clave nueva (lo hace el backend): se leen de nuevo.
      const grupos = renombra && this.buzon().mod_asignacion ? await this.api.listarGrupos(this.buzon().id) : this.grupos();
      await this.guardarGrupo(etiquetas[0].clave, grupos);
      this.guardadoProc.set(g);
      this.datos = [...(g.campos_extraer ?? this.camposFinales())];
      this.propuesta.set(null);
      this.claveGuardada.set(g.clave);
      if (renombra) {
        this.cambiandoEt = false;
        this.nuevaEtiqueta = '';
        this.version.update((v) => v + 1);
        this.toast.show(`Etiqueta cambiada: ${anterior} → ${clave}`, 'Publica para que Nova use la nueva.');
      }
      this.sucio.set(false);
      this.guardado.emit(g);
      return true;
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      this.guardando.set(false);
    }
  }

  /** Pone la etiqueta en el grupo elegido y la saca de los demás (solo si cambió). */
  private async guardarGrupo(et: string, grupos: Grupo[]): Promise<void> {
    if (!this.buzon().mod_asignacion || this.grupoId === this.grupoInicial) return;
    for (const g of grupos) {
      const tiene = g.etiquetas.includes(et);
      if (g.id === this.grupoId && !tiene) await this.api.actualizarGrupo(g.id, aGrupoIn(g, { etiquetas: [...g.etiquetas, et] }));
      else if (g.id !== this.grupoId && tiene) await this.api.actualizarGrupo(g.id, aGrupoIn(g, { etiquetas: g.etiquetas.filter((x) => x !== et) }));
    }
    this.grupoInicial = this.grupoId;
  }

  protected async guardarSolo(): Promise<void> {
    if (await this.guardar()) this.toast.show(`«${this.nombre.trim()}» guardado en el borrador`, 'Publica para que Nova lo use.');
  }

  protected async publicar(): Promise<void> {
    if ((this.sucio() || !this.claveGuardada()) && !(await this.guardar())) return;
    this.publicando.set(true);
    try {
      const est = await this.api.estadoReglas(this.buzon().id);
      const n = est.cambios.length;
      if (!confirm(`¿Publicar v${est.siguiente}?${n ? ` Se publican ${n} cambio(s) del borrador, incluidos los de otros procesos.` : ''} Desde ya Nova clasifica los correos nuevos con estas reglas.`)) return;
      const r = await this.api.publicarReglas(this.buzon().id);
      this.publicado.set(true);
      this.toast.show(`Reglas v${r.version} publicadas`, `«${this.nombre.trim()}» ya está en uso.`);
      this.publicadoEv.emit();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.publicando.set(false);
    }
  }

  protected cerrar(): void {
    // Un proceso nuevo que ya quedó en el borrador (Probar guarda antes de probar) y no se publicó:
    // se ofrece descartarlo para que no quede colgado en la lista.
    const g = this.guardadoProc();
    if (this.esNuevo() && g && !this.publicado()) {
      if (confirm(`«${g.nombre}» quedó guardado en el borrador (al guardarlo o probarlo).\n\n¿Lo descarto?\nAceptar: se elimina del borrador.\nCancelar: queda en la lista.`)) {
        this.descartado.emit(g);
        return;
      }
      this.cerrado.emit();
      return;
    }
    if (this.sucio() && !this.esNuevo() && !confirm('Tienes cambios sin guardar. ¿Salir sin guardarlos?')) return;
    if (this.sucio() && this.esNuevo() && (this.nombre.trim() || this.texto.trim()) && !confirm('El proceso nuevo no se ha guardado. ¿Salir sin guardarlo?')) return;
    this.cerrado.emit();
  }
}
