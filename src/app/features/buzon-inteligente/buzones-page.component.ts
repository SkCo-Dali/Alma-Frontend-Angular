// Buzones del Buzón Inteligente — réplica de `vBuzones` del prototipo validado
// (contexto-recaudos-pac/buzon-inteligente-v2.html): buscador y una tarjeta por buzón
// con su estado, En Validar / Ejecutados hoy / Procesos, tipo de cuenta, carpeta
// vigilada, clasificador y versión, miembros y «Configurar». «Nuevo buzón» abre el
// asistente de 6 pasos (nuevo-buzon.component). Roles (058):
//  · Administrador de la App: crea, conecta, desconecta, elimina y da accesos (miembros).
//  · Dueño del buzón (066, rol 'cuenta'): da de alta SU buzón y en él lo configura,
//    lo conecta o desconecta y da accesos como editor o revisor. No lo elimina.
//  · Editor del buzón: lo configura, sincroniza, conecta y desconecta.
//  · Revisor: no entra aquí (solo bandeja y métricas).

import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { AccessDeniedComponent } from '../../shared/components/access-denied.component';
import { AlmaCheckboxComponent } from '../../shared/components/alma-checkbox.component';
import { AlmaLoaderComponent } from '../../shared/components/alma-loader.component';
import { Buzon, BuzonApi, PERM_ADMIN_BUZON, PERM_PROPIO_BUZON, PERM_VER_BUZON, RecuperarVista, RolMiembro } from './buzon.api';
import { gradienteBuzon } from './buzon-config.component';
import { DemoBadgeComponent } from './demo-badge.component';
import { NuevoBuzonComponent } from './nuevo-buzon.component';
import { AvisoModeloIaComponent } from './aviso-modelo-ia.component';
import { VolverInicioComponent } from '../../shared/components/volver-inicio.component';

const ROLES: { id: RolMiembro; nombre: string; ayuda: string }[] = [
  { id: 'editor', nombre: 'Editor', ayuda: 'Configura el buzón (procesos, reglas, asignación y ajustes), lo conecta o desconecta y trabaja la bandeja.' },
  { id: 'revisor', nombre: 'Revisor', ayuda: 'Solo la bandeja y las métricas: aprueba, corrige, reclasifica o ignora correos.' },
  { id: 'cuenta', nombre: 'Dueño del buzón', ayuda: 'Todo lo del editor y además decide quién trabaja el buzón. Uno por buzón y solo quien tiene «Dueño de buzón» en la App. No lo elimina.' },
];

interface MiembroForm {
  email: string;
  name: string | null;
  rol: RolMiembro;
}

@Component({
  selector: 'alma-buzones-page',
  imports: [VolverInicioComponent, FormsModule, RouterLink, LucideAngularModule, AccessDeniedComponent, AlmaCheckboxComponent, AlmaLoaderComponent, DemoBadgeComponent, NuevoBuzonComponent, AvisoModeloIaComponent],
  styleUrls: ['./buzon-proto.css'],
  template: `
    @if (!puedeVer()) {
      <alma-access-denied />
    } @else if (!cargando() && !puedeEntrar()) {
      <alma-access-denied />
    } @else {
      <div class="page">
        <div class="ph">
          <div class="l">
            <div class="flex shrink-0 items-center gap-2">
              <alma-volver-inicio />
              <a routerLink="/apps/buzon-inteligente" class="back glass"><lucide-icon name="arrow-left" [size]="16" /> Buzón Inteligente</a>
            </div>
            <div style="min-width:0">
              <h1 class="on-wall">Buzones</h1>
              <p class="on-wall sm" style="color:color-mix(in srgb,var(--foreground) 80%,transparent)">Un buzón por área o persona, con sus reglas y los módulos que cada uno active.</p>
            </div>
          </div>
          <div class="row">
            <alma-demo-badge />
            @if (puedeCrear()) {
              <button type="button" class="btn primary" (click)="asistente.set({ id: null })"><lucide-icon name="plus" [size]="16" /> {{ esAdmin() ? 'Nuevo buzón' : 'Conectar mi buzón' }}</button>
            }
          </div>
        </div>

        <alma-aviso-modelo-ia [selector]="true" />

        <label class="glass search" for="qb">
          <lucide-icon name="search" [size]="16" class="muted" />
          <input id="qb" type="search" placeholder="Buscar buzón por nombre, correo o descripción…" [ngModel]="q()" (ngModelChange)="q.set($event)" />
          <span class="xs muted">{{ visibles().length }} de {{ editables().length }}</span>
        </label>

        @if (cargando()) {
          <div style="display:flex;justify-content:center;padding:64px 0"><alma-loader [size]="72" label="Cargando buzones…" /></div>
        } @else if (visibles().length) {
          <div class="g2">
            @for (b of visibles(); track b.id) {
              <article class="glass r-3xl stack" style="padding:20px;gap:16px">
                <div class="row between" style="align-items:flex-start;flex-wrap:nowrap">
                  <div class="row" style="flex-wrap:nowrap;min-width:0">
                    <div class="appicon" [style.background]="gradiente(b)"><lucide-icon [name]="b.tipo_cuenta === 'per' ? 'user' : 'mail'" [size]="20" /></div>
                    <div style="min-width:0">
                      <h2 class="trunc bb mono" style="font-size:.92rem">{{ b.nombre }}</h2>
                      <p class="trunc xs" [title]="b.descripcion || b.area || ''">{{ b.descripcion || b.area || 'Sin descripción' }}</p>
                      <p class="trunc xxs muted mono">{{ b.direccion }}</p>
                    </div>
                  </div>
                  @if (b.en_configuracion) {
                    <span class="badge b-amber"><lucide-icon name="settings-2" [size]="13" /> En configuración</span>
                  } @else if (b.estado_conexion === 'requiere_reconexion') {
                    <span class="badge b-rose"><lucide-icon name="alert-triangle" [size]="13" /> Reconectar</span>
                  } @else if (b.estado_conexion !== 'conectada') {
                    <span class="badge b-amber"><lucide-icon name="plug" [size]="13" /> Sin conectar</span>
                  } @else if (!b.activo) {
                    <span class="badge b-slate"><lucide-icon name="pause" [size]="13" /> Pausado</span>
                  } @else {
                    <span class="badge b-emerald"><lucide-icon name="plug-zap" [size]="13" /> Activo · {{ modulos(b) }}</span>
                  }
                </div>
                <div class="g3" style="gap:8px">
                  <div class="stat"><p class="l">En Validar</p><p class="v" style="color:var(--amber)">{{ b.en_revision }}</p></div>
                  <div class="stat"><p class="l">Ejecutados hoy</p><p class="v" style="color:var(--emerald)">{{ b.ejecutados_hoy }}</p></div>
                  <div class="stat"><p class="l">Procesos</p><p class="v">{{ b.procesos_count }}</p></div>
                </div>
                <div class="row xs muted">
                  <span class="chipo"><lucide-icon [name]="b.tipo_cuenta === 'per' ? 'user' : 'users'" [size]="13" /> {{ b.tipo_cuenta === 'per' ? 'Cuenta personal' : 'Cuenta genérica' }}</span>
                  <span class="chipo"><lucide-icon name="folder-open" [size]="13" /> {{ carpeta(b.carpeta_vigilada) }}</span>
                  <span class="chipo"><lucide-icon [name]="b.modo_clasificacion === 'agente' ? 'bot' : 'scroll-text'" [size]="13" /> {{ clasificador(b) }} · {{ b.version_reglas ? 'v' + b.version_reglas : '—' }}</span>
                </div>
                <div class="row between" style="border-top:1px solid var(--border);padding-top:12px">
                  <button type="button" class="row" style="gap:0;padding-left:6px;border:0;background:none;cursor:pointer" [disabled]="!b.puede_miembros"
                    (click)="abrirMiembros(b)" [attr.aria-label]="'Miembros de ' + b.nombre" [title]="b.puede_miembros ? 'Quién trabaja en este buzón' : ''">
                    @for (m of b.miembros.slice(0, 5); track m.user_id) {
                      <span class="avatar s" style="margin-left:-6px;border:2px solid var(--card)" [title]="(m.name || m.email) + ' · ' + nombreRol(m.rol)">{{ iniciales(m.name || m.email) }}</span>
                    } @empty {
                      <span class="xs muted" style="margin-left:-6px">Sin miembros</span>
                    }
                    @if (b.puede_miembros) { <lucide-icon name="user-plus" [size]="13" class="muted" style="margin-left:6px" /> }
                  </button>
                  <div class="row">
                    @if (!b.en_configuracion) {
                      @if (b.estado_conexion !== 'conectada' && b.puede_reconectar) {
                        <button type="button" class="btn outline sm" [disabled]="trabajando() === b.id" (click)="conectar(b)"><lucide-icon name="log-in" [size]="13" /> {{ b.estado_conexion === 'requiere_reconexion' ? 'Reconectar' : 'Conectar' }}</button>
                      } @else if (b.estado_conexion === 'conectada' && !b.activo && b.puede_reconectar) {
                        <button type="button" class="btn outline sm" [disabled]="trabajando() === b.id" (click)="reanudarDe.set(b)"><lucide-icon name="play" [size]="13" /> Reanudar</button>
                      }
                    }
                    @if (b.puede_administrar && b.activo && b.estado_conexion === 'conectada' && !b.en_configuracion) {
                      <button type="button" class="btn ghost" [disabled]="sincronizando() === b.id" (click)="sincronizar(b)" [attr.aria-label]="'Sincronizar ' + b.nombre" title="Sincronizar ahora">
                        <lucide-icon name="refresh-cw" [size]="16" />
                      </button>
                    }
                    @if (b.puede_reconectar && b.activo && b.estado_conexion === 'conectada' && !b.en_configuracion) {
                      <!-- Pausar no borra la conexión: al reanudar se elige si se procesa lo que llegó. -->
                      <button type="button" class="btn ghost" [disabled]="trabajando() === b.id" (click)="pausar(b)" [attr.aria-label]="'Pausar ' + b.nombre" title="Pausar"><lucide-icon name="pause" [size]="16" /></button>
                    }
                    @if (b.puede_administrar && b.activo && b.estado_conexion === 'conectada' && !b.en_configuracion) {
                      <!-- Lo que no se procesó con el buzón pausado o desconectado y sigue en la carpeta. -->
                      <button type="button" class="btn ghost" (click)="abrirRecuperar(b)" [attr.aria-label]="'Recuperar correos de ' + b.nombre" title="Recuperar correos de la carpeta"><lucide-icon name="history" [size]="16" /></button>
                    }
                    <!-- También pausado: pausar conserva la conexión y desde ahí se puede cortar. -->
                    @if (b.puede_reconectar && b.estado_conexion === 'conectada') {
                      <button type="button" class="btn ghost" (click)="confirmacion.set({ accion: 'desconectar', buzon: b })" [attr.aria-label]="'Desconectar ' + b.nombre" title="Desconectar"><lucide-icon name="unplug" [size]="16" /></button>
                    }
                    @if (b.puede_eliminar) {
                      <button type="button" class="btn ghost danger" (click)="confirmacion.set({ accion: 'eliminar', buzon: b })" [attr.aria-label]="'Eliminar ' + b.nombre" title="Quitar de la App"><lucide-icon name="trash-2" [size]="16" /></button>
                    }
                    @if (b.puede_administrar) {
                      <button type="button" class="btn primary sm" (click)="configurar(b)">
                        <lucide-icon name="sliders-horizontal" [size]="13" /> {{ b.en_configuracion ? 'Continuar configuración' : 'Configurar' }}
                      </button>
                    }
                  </div>
                </div>
              </article>
            }
          </div>
        } @else {
          <div animate.enter="nova-entra" class="glass r-3xl empty">
            <div>
              @if (editables().length) {
                <p class="sm b">No hay buzones que coincidan</p>
                <p class="xs muted">Prueba con otra parte del nombre o del correo.</p>
              } @else if (esAdmin()) {
                <p class="sm b">Aún no hay buzones</p>
                <p class="xs muted">Crea el buzón del área con «Nuevo buzón»: lo conectas, describes sus reglas y activas lo que necesites.</p>
              } @else {
                <p class="sm b">Aún no conectas tu buzón</p>
                <p class="xs muted">Con «Conectar mi buzón» inicias sesión con tu cuenta de Microsoft; después defines sus reglas y lo activas.</p>
              }
            </div>
          </div>
        }
      </div>

      @if (asistente(); as a) {
        <alma-nuevo-buzon [reanudar]="a.id" [puedeDescartar]="esAdmin()" (cerrado)="cerrarAsistente()" />
      }

      @if (confirmacion(); as c) {
        <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : !trabajando() && confirmacion.set(null)">
          <div class="modal solid sm" role="dialog" aria-modal="true" [attr.aria-label]="c.accion === 'desconectar' ? 'Desconectar buzón' : 'Eliminar buzón'">
            <div class="row between">
              <h2 class="sm b">{{ c.accion === 'desconectar' ? '¿Desconectar ' + c.buzon.nombre + '?' : '¿Quitar ' + c.buzon.nombre + ' de la App?' }}</h2>
              <button type="button" class="btn ghost" (click)="confirmacion.set(null)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
            </div>
            <p class="xs muted">
              @if (c.accion === 'desconectar') {
                @if (c.buzon.activo) {
                  Nova deja de leer {{ c.buzon.direccion }}. Antes de cortar procesa en paralelo los correos que tiene en cola y luego borra la conexión.
                } @else {
                  Nova borra la conexión con {{ c.buzon.direccion }}. Como está pausado, no procesa nada antes de cortar.
                }
                Lo que llegue mientras esté desconectado no se procesa solo al reconectarlo: queda en Ignorados y lo puedes procesar después con «Recuperar correos». Reglas, equipo e historial se conservan.
              } @else {
                Deja de verse y de leerse. Reglas, miembros e historial se conservan como auditoría: registrar de nuevo la misma dirección lo restaura.
              }
            </p>
            <div class="row" style="justify-content:flex-end">
              <button type="button" class="btn outline" [disabled]="!!trabajando()" (click)="confirmacion.set(null)">Cancelar</button>
              <button type="button" class="btn primary" [class.danger]="c.accion === 'eliminar'" [disabled]="!!trabajando()" (click)="confirmar()">
                {{ trabajando() ? 'Procesando…' : c.accion === 'desconectar' ? 'Desconectar' : 'Quitar de la App' }}
              </button>
            </div>
          </div>
        </div>
      }

      @if (reanudarDe(); as b) {
        <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : !trabajando() && reanudarDe.set(null)">
          <div class="modal solid sm" role="dialog" aria-modal="true" aria-label="Reanudar buzón">
            <div class="row between">
              <h2 class="sm b">¿Reanudar {{ b.nombre }}?</h2>
              <button type="button" class="btn ghost" (click)="reanudarDe.set(null)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
            </div>
            <p class="xs muted">¿Qué hago con los correos que llegaron mientras estuvo pausado?</p>
            <ul class="xs muted" style="margin:0;padding-left:18px">
              <li><b>Procesarlos:</b> los clasifico, etiqueto y muevo como a cualquier correo nuevo, a mi ritmo normal.</li>
              <li><b>Solo los nuevos:</b> los dejo sin tocar en Outlook (en Nova quedan en Ignorados) y sigo con lo que llegue desde ahora.</li>
            </ul>
            <div class="row" style="justify-content:flex-end">
              <button type="button" class="btn outline" [disabled]="!!trabajando()" (click)="reanudar(b, false)">Solo los nuevos</button>
              <button type="button" class="btn primary" [disabled]="!!trabajando()" (click)="reanudar(b, true)">
                {{ trabajando() ? 'Reanudando…' : 'Procesarlos' }}
              </button>
            </div>
          </div>
        </div>
      }

      @if (recuperarDe(); as b) {
        <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : !buscando() && !trabajando() && recuperarDe.set(null)">
          <div class="modal solid" role="dialog" aria-modal="true" aria-label="Recuperar correos de la carpeta">
            <div class="row between" style="flex-wrap:nowrap;align-items:flex-start">
              <div style="min-width:0">
                <h2 class="sm b">Recuperar correos de {{ b.nombre }}</h2>
                <p class="xs muted">Busca en «{{ b.carpeta_vigilada }}» los correos que Nova no procesó mientras estuvo pausado o desconectado. Solo aparecen los que siguen en la carpeta: lo que el equipo ya movió no se toca. Elige cuáles procesar.</p>
              </div>
              <button type="button" class="btn ghost" (click)="recuperarDe.set(null)" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
            </div>
            <div class="row" style="flex-wrap:wrap;align-items:flex-end">
              <div class="stack xs" style="gap:4px">
                <label for="rec-desde">Desde</label>
                <input id="rec-desde" class="input" type="datetime-local" [value]="recDesde()"
                  (input)="recDesde.set($any($event.target).value)" (change)="recDesde.set($any($event.target).value)"
                  (click)="abrirCalendario($event)" />
              </div>
              <div class="stack xs" style="gap:4px">
                <label for="rec-hasta">Hasta</label>
                <input id="rec-hasta" class="input" type="datetime-local" [value]="recHasta()"
                  (input)="recHasta.set($any($event.target).value)" (change)="recHasta.set($any($event.target).value)"
                  (click)="abrirCalendario($event)" />
              </div>
              <button type="button" class="btn outline sm" [disabled]="buscando()" (click)="buscarRecuperables(b)">
                <lucide-icon name="search" [size]="13" /> {{ buscando() ? 'Buscando…' : 'Buscar' }}
              </button>
            </div>
            <div class="row xs" style="gap:6px;flex-wrap:wrap">
              <span class="muted">Rango rápido:</span>
              @for (r of rangosRapidos; track r.horas) {
                <button type="button" class="btn outline sm" [disabled]="buscando()" (click)="rangoRapido(b, r.horas)">{{ r.nombre }}</button>
              }
            </div>
            @if (errorRecuperar()) { <p class="err">{{ errorRecuperar() }}</p> }
            @if (vistaRecuperar(); as v) {
              <p class="xs muted">
                {{ v.correos.length }} {{ v.correos.length === 1 ? 'correo sigue' : 'correos siguen' }} en la carpeta sin procesar.
                @if (v.ya_en_nova) { {{ v.ya_en_nova }} del rango ya estaban en Nova y no se muestran. }
                Marca los que quieres que Nova procese.
              </p>
              @if (v.correos.length) {
                <div class="row between sunk r-xl" style="padding:8px 12px;flex-wrap:wrap;gap:8px">
                  <span class="row xs b" style="gap:8px">
                    <alma-checkbox ariaLabel="Seleccionar todos"
                      [checked]="elegidos().size === v.correos.length"
                      [indeterminate]="elegidos().size > 0 && elegidos().size < v.correos.length"
                      (checkedChange)="elegirTodos($event)" />
                    <span style="cursor:pointer" (click)="elegirTodos(elegidos().size !== v.correos.length)">Seleccionar todos</span>
                  </span>
                  <span class="xs muted">{{ elegidos().size }} de {{ v.correos.length }} seleccionados</span>
                  @if (noEtiquetados() && noEtiquetados() < v.correos.length) {
                    <button type="button" class="btn outline sm" (click)="elegirNoEtiquetados()" title="Los que nadie etiquetó en Outlook">
                      Marcar solo los no etiquetados ({{ noEtiquetados() }})
                    </button>
                  }
                </div>
              }
              @if (v.tope) { <p class="xs muted">Se muestran los 500 más recientes: acorta el rango para ver el resto.</p> }
              <div class="stack" style="gap:6px;max-height:50vh;overflow:auto">
                @for (c of v.correos; track c.graph_message_id) {
                  <!-- Toda la fila marca o desmarca el correo. -->
                  <div class="row sunk r-xl" role="button" tabindex="0" [attr.aria-pressed]="elegidos().has(c.graph_message_id)"
                    style="padding:8px 12px;flex-wrap:nowrap;align-items:flex-start;cursor:pointer"
                    [style.outline]="elegidos().has(c.graph_message_id) ? '1px solid var(--primary)' : null"
                    (click)="alternarElegido(c.graph_message_id)"
                    (keydown.enter)="alternarElegido(c.graph_message_id)" (keydown.space)="$event.preventDefault(); alternarElegido(c.graph_message_id)">
                    <alma-checkbox style="margin-top:2px" [ariaLabel]="'Procesar ' + c.asunto"
                      [checked]="elegidos().has(c.graph_message_id)" (checkedChange)="alternarElegido(c.graph_message_id)" />
                    <div style="min-width:0;flex:1">
                      <p class="sm b trunc">{{ c.asunto || '(sin asunto)' }}</p>
                      <p class="xxs muted trunc">{{ c.remitente_nombre || c.remitente }} · {{ fechaCorta(c.recibido_en) }}@if (c.tiene_adjuntos) { · con adjuntos }</p>
                      <div class="row" style="gap:4px;margin-top:4px;flex-wrap:wrap">
                        <span class="chipo">{{ c.situacion === 'nuevo' ? 'No entró a Nova' : 'Omitido por la pausa' }}</span>
                        @if (c.categorias.length) { <span class="chipo" title="Alguien ya lo etiquetó en Outlook">Etiquetado: {{ c.categorias.join(', ') }}</span> }
                      </div>
                    </div>
                  </div>
                } @empty {
                  <p class="xs muted">No hay correos sin procesar en ese rango.</p>
                }
              </div>
              <p class="xxs muted">Cada correo se clasifica como uno nuevo, a mi ritmo normal: puede tardar unos minutos en verse en la bandeja.</p>
            }
            <div class="row" style="justify-content:flex-end">
              <button type="button" class="btn outline" [disabled]="!!trabajando()" (click)="recuperarDe.set(null)">Cancelar</button>
              <button type="button" class="btn primary" [disabled]="!!trabajando() || !elegidos().size" (click)="recuperar(b)">
                {{ trabajando() ? 'Enviando…' : !elegidos().size ? 'Marca al menos un correo' : 'Procesar ' + elegidos().size + (elegidos().size === 1 ? ' correo' : ' correos') }}
              </button>
            </div>
          </div>
        </div>
      }

      @if (miembrosDe(); as b) {
        <div class="scrim" (click)="$event.target !== $event.currentTarget ? null : cerrarMiembros()">
          <div class="modal solid" role="dialog" aria-modal="true" aria-label="Miembros del buzón">
            <div class="row between">
              <div><h2 class="sm b">Quién trabaja en {{ b.nombre }}</h2><p class="xs muted">El dueño y el editor configuran el buzón, lo conectan o desconectan y trabajan la bandeja; el revisor solo trabaja la bandeja. Solo el dueño y el administrador deciden quién entra.</p></div>
              <button type="button" class="btn ghost" (click)="cerrarMiembros()" aria-label="Cerrar"><lucide-icon name="x" [size]="16" /></button>
            </div>
            <div class="row" style="flex-wrap:nowrap">
              <input class="input" [(ngModel)]="nuevoEmail" (keydown.enter)="agregarMiembro()" placeholder="correo@skandia.com.co" aria-label="Correo" />
              <select class="input" style="width:auto" [(ngModel)]="nuevoRol" aria-label="Rol">
                @for (r of rolesDe(b); track r.id) { <option [value]="r.id">{{ r.nombre }}</option> }
              </select>
              <button type="button" class="btn primary sm" (click)="agregarMiembro()"><lucide-icon name="user-plus" [size]="13" /> Agregar</button>
            </div>
            @if (errorMiembros()) { <p class="err">{{ errorMiembros() }}</p> }
            <div class="stack" style="gap:6px">
              @for (m of miembrosForm(); track m.email; let i = $index) {
                <div class="row between sunk r-xl" style="padding:8px 12px;flex-wrap:nowrap">
                  <div class="row" style="flex-wrap:nowrap;min-width:0">
                    <span class="avatar s">{{ iniciales(m.name || m.email) }}</span>
                    <div style="min-width:0"><p class="sm b trunc">{{ m.name || m.email }}</p><p class="xxs muted trunc">{{ m.email }}</p></div>
                  </div>
                  <div class="row" style="flex-wrap:nowrap">
                    @if (m.rol === 'cuenta' && !b.puede_eliminar) {
                      <span class="chipo" title="Solo el administrador cambia al dueño del buzón">Dueño del buzón</span>
                    } @else {
                      <select class="input sm" style="width:auto" [ngModel]="m.rol" (ngModelChange)="cambiarRol(i, $event)" [attr.aria-label]="'Rol de ' + m.email">
                        @for (r of rolesDe(b); track r.id) { <option [value]="r.id">{{ r.nombre }}</option> }
                      </select>
                      <button type="button" class="btn ghost danger" (click)="quitarMiembro(i)" [attr.aria-label]="'Quitar ' + m.email"><lucide-icon name="x" [size]="13" /></button>
                    }
                  </div>
                </div>
              } @empty {
                <p class="xs muted">Solo el administrador ve este buzón. Agrega a quienes lo van a trabajar.</p>
              }
            </div>
            <div class="row" style="justify-content:flex-end">
              <button type="button" class="btn outline" [disabled]="guardandoMiembros()" (click)="cerrarMiembros()">Cancelar</button>
              <button type="button" class="btn primary" [disabled]="guardandoMiembros()" (click)="guardarMiembros(b)"><lucide-icon name="save" [size]="16" /> Guardar</button>
            </div>
          </div>
        </div>
      }
    }
  `,
})
export class BuzonesPageComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly roles = ROLES;
  protected readonly puedeVer = computed(() => this.auth.hasPermission(PERM_VER_BUZON));

  protected readonly buzones = signal<Buzon[]>([]);
  protected readonly cargando = signal(true);
  protected readonly sincronizando = signal<string | null>(null);
  protected readonly q = signal('');

  /** Administrador de la App: crea, conecta, desconecta, elimina y da accesos. */
  protected readonly esAdmin = computed(() => this.auth.hasPermission(PERM_ADMIN_BUZON) || this.buzones().some((b) => b.puede_conectar));
  /** 065: da de alta y conecta su propio buzón (administrador o «Dueño de buzón»). */
  protected readonly puedeCrear = computed(() => this.esAdmin() || this.auth.hasPermission(PERM_PROPIO_BUZON));
  /** Los buzones que el usuario configura (admin: todos; editor: los suyos) y los que conecta como «cuenta». */
  protected readonly editables = computed(() => this.buzones().filter((b) => b.puede_administrar || b.rol === 'cuenta'));
  /** El revisor no entra a «Buzones». */
  protected readonly puedeEntrar = computed(() => this.puedeCrear() || this.editables().length > 0);
  protected readonly visibles = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.editables().filter((b) => !q || `${b.nombre} ${b.descripcion ?? ''} ${b.area ?? ''} ${b.direccion}`.toLowerCase().includes(q));
  });

  /** Asistente «Nuevo buzón» abierto: id = buzón que se retoma (al volver de Microsoft). */
  protected readonly asistente = signal<{ id: string | null } | null>(null);
  protected readonly trabajando = signal<string | null>(null);
  /** Buzón a reanudar: se pregunta qué hacer con lo que llegó durante la pausa. */
  protected readonly reanudarDe = signal<Buzon | null>(null);
  protected readonly confirmacion = signal<{ accion: 'desconectar' | 'eliminar'; buzon: Buzon } | null>(null);

  // Recuperar correos de la carpeta (lo que no se procesó con el buzón pausado o desconectado)
  protected readonly recuperarDe = signal<Buzon | null>(null);
  protected readonly vistaRecuperar = signal<RecuperarVista | null>(null);
  protected readonly elegidos = signal<Set<string>>(new Set());
  protected readonly buscando = signal(false);
  protected readonly errorRecuperar = signal<string | null>(null);
  protected readonly recDesde = signal('');
  protected readonly recHasta = signal('');
  protected readonly rangosRapidos = [
    { nombre: 'Últimas 24 horas', horas: 24 },
    { nombre: 'Últimos 3 días', horas: 72 },
    { nombre: 'Últimos 7 días', horas: 168 },
  ];

  // Miembros
  protected readonly miembrosDe = signal<Buzon | null>(null);
  protected readonly miembrosForm = signal<MiembroForm[]>([]);
  protected readonly guardandoMiembros = signal(false);
  protected readonly errorMiembros = signal<string | null>(null);
  protected nuevoEmail = '';
  protected nuevoRol: RolMiembro = 'revisor';

  constructor() {
    // Al volver del inicio de sesión de Microsoft el asistente sigue donde iba.
    const reanudar = this.route.snapshot.queryParamMap.get('asistente');
    if (reanudar) this.asistente.set({ id: reanudar });
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.buzones.set(await this.api.listarBuzones());
    } catch (e) {
      this.toast.error('No se pudieron cargar los buzones', e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected gradiente(b: Buzon): string {
    return gradienteBuzon(b);
  }

  protected modulos(b: Buzon): string {
    return ['Reglas', ...(b.mod_asignacion ? ['Asignación'] : []), ...(b.mod_exportacion ? ['Exportación'] : [])].join(' · ');
  }

  protected carpeta(n: string): string {
    return !n || n.toLowerCase() === 'inbox' ? 'Bandeja de entrada' : n;
  }

  protected clasificador(b: Buzon): string {
    if (!b.version_reglas && !b.procesos_count) return 'Sin clasificador';
    return b.modo_clasificacion === 'agente' ? 'Agente Foundry' : 'Prompt de Nova';
  }

  /** El administrador asigna cualquier rol (también el dueño); el dueño, editor o revisor. */
  protected rolesDe(b: Buzon): typeof ROLES {
    return b.puede_eliminar ? ROLES : ROLES.filter((r) => r.id !== 'cuenta');
  }

  protected nombreRol(r: string): string {
    return ROLES.find((x) => x.id === r)?.nombre ?? r;
  }

  protected iniciales(n: string): string {
    return n
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('');
  }

  /** Un buzón en configuración que aún no se conectó vuelve al asistente; los demás, a su configuración. */
  protected configurar(b: Buzon): void {
    if (b.en_configuracion && b.estado_conexion !== 'conectada') {
      this.asistente.set({ id: b.id });
      return;
    }
    void this.router.navigate(['/apps/buzon-inteligente/buzones', b.id]);
  }

  protected cerrarAsistente(): void {
    this.asistente.set(null);
    if (this.route.snapshot.queryParamMap.has('asistente')) {
      void this.router.navigate([], { queryParams: { asistente: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    void this.cargar();
  }

  protected async sincronizar(b: Buzon): Promise<void> {
    this.sincronizando.set(b.id);
    try {
      const r = await this.api.sincronizar(b.id);
      this.toast.show(
        `Sincronizado ${b.nombre}`,
        `${r.ingresados} nuevos · ${r.ejecutados} ejecutados · ${r.en_revision} por revisar${r.errores ? ` · ${r.errores} con error` : ''}`,
      );
      await this.cargar();
    } catch (e) {
      this.toast.error('No se pudo sincronizar', e instanceof Error ? e.message : String(e));
    } finally {
      this.sincronizando.set(null);
    }
  }

  protected async confirmar(): Promise<void> {
    const c = this.confirmacion();
    if (!c) return;
    this.trabajando.set(c.buzon.id);
    try {
      if (c.accion === 'desconectar') {
        const r = await this.api.desconectarBuzon(c.buzon.id);
        this.toast.show(
          'Buzón desconectado',
          r.en_cola
            ? `${c.buzon.nombre}: procesando en paralelo ${r.en_cola} correo${r.en_cola === 1 ? '' : 's'} en cola; al terminar se cierra la conexión.`
            : `${c.buzon.nombre} quedó pausado: Nova ya no lo lee.`,
        );
      } else {
        await this.api.eliminarBuzon(c.buzon.id);
        this.toast.show('Buzón quitado de la App', `${c.buzon.nombre} · ${c.buzon.direccion}`);
      }
      this.confirmacion.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.error(
        c.accion === 'desconectar' ? 'No se pudo desconectar' : 'No se pudo eliminar',
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      this.trabajando.set(null);
    }
  }

  /** Pausa sin desconectar: la conexión con Microsoft se conserva para reanudar con un clic. */
  protected async pausar(b: Buzon): Promise<void> {
    this.trabajando.set(b.id);
    try {
      await this.api.actualizarBuzon(b.id, { activo: false });
      this.toast.show('Buzón pausado', `Nova deja de etiquetar y mover correos de ${b.direccion} hasta que lo reanudes.`);
      await this.cargar();
    } catch (e) {
      this.toast.error('No se pudo pausar', e instanceof Error ? e.message : String(e));
    } finally {
      this.trabajando.set(null);
    }
  }

  /** Por defecto, los últimos 3 días hasta ahora (hora local en el campo). */
  protected abrirRecuperar(b: Buzon): void {
    const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const ahora = new Date();
    this.recHasta.set(local(ahora));
    this.recDesde.set(local(new Date(ahora.getTime() - 3 * 24 * 3600 * 1000)));
    this.vistaRecuperar.set(null);
    this.elegidos.set(new Set());
    this.errorRecuperar.set(null);
    this.recuperarDe.set(b);
  }

  /** El ícono del calendario de un campo de fecha no abría en algunos navegadores:
   *  al hacer clic en el campo se abre explícitamente (showPicker). Si el navegador no
   *  lo permite, el campo se sigue pudiendo escribir. */
  protected abrirCalendario(ev: MouseEvent): void {
    const campo = ev.target as HTMLInputElement & { showPicker?: () => void };
    try {
      campo.showPicker?.();
    } catch {
      /* sin soporte o sin gesto del usuario: queda la escritura */
    }
  }

  /** Pone el rango «últimas N horas hasta ahora» y busca. */
  protected rangoRapido(b: Buzon, horas: number): void {
    const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const ahora = new Date();
    this.recHasta.set(local(ahora));
    this.recDesde.set(local(new Date(ahora.getTime() - horas * 3600 * 1000)));
    void this.buscarRecuperables(b);
  }

  private rangoRecuperar(): { desde: string; hasta: string } | null {
    const desde = new Date(this.recDesde());
    const hasta = new Date(this.recHasta());
    if (isNaN(desde.getTime()) || isNaN(hasta.getTime())) {
      this.errorRecuperar.set('Elige las dos fechas.');
      return null;
    }
    if (hasta <= desde) {
      this.errorRecuperar.set('«Hasta» debe ser posterior a «Desde».');
      return null;
    }
    if (hasta.getTime() - desde.getTime() > 31 * 24 * 3600 * 1000) {
      this.errorRecuperar.set('El rango no puede pasar de 31 días.');
      return null;
    }
    return { desde: desde.toISOString(), hasta: hasta.toISOString() };
  }

  protected async buscarRecuperables(b: Buzon): Promise<void> {
    this.errorRecuperar.set(null);
    const rango = this.rangoRecuperar();
    if (!rango) return;
    this.buscando.set(true);
    try {
      const v = await this.api.recuperarVista(b.id, rango.desde, rango.hasta);
      this.vistaRecuperar.set(v);
      // Arranca sin nada marcado: el usuario elige (uno, varios o todos).
      this.elegidos.set(new Set());
    } catch (e) {
      this.errorRecuperar.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.buscando.set(false);
    }
  }

  protected alternarElegido(id: string): void {
    const s = new Set(this.elegidos());
    if (s.has(id)) s.delete(id);
    else s.add(id);
    this.elegidos.set(s);
  }

  /** Correos sin etiqueta en Outlook (nadie los gestionó): atajo para marcarlos. */
  protected readonly noEtiquetados = computed(() => (this.vistaRecuperar()?.correos ?? []).filter((c) => c.sugerido).length);

  protected elegirNoEtiquetados(): void {
    this.elegidos.set(new Set((this.vistaRecuperar()?.correos ?? []).filter((c) => c.sugerido).map((c) => c.graph_message_id)));
  }

  protected elegirTodos(todos: boolean): void {
    this.elegidos.set(new Set(todos ? (this.vistaRecuperar()?.correos ?? []).map((c) => c.graph_message_id) : []));
  }

  protected async recuperar(b: Buzon): Promise<void> {
    const rango = this.rangoRecuperar();
    if (!rango || !this.elegidos().size) return;
    this.trabajando.set(b.id);
    try {
      const r = await this.api.recuperarCorreos(b.id, rango.desde, rango.hasta, [...this.elegidos()]);
      this.recuperarDe.set(null);
      this.toast.show('Correos en cola', `${r.en_cola} ${r.en_cola === 1 ? 'correo vuelve' : 'correos vuelven'} a la cola de ${b.nombre}.`
        + (r.no_disponibles ? ` ${r.no_disponibles} ya no estaban en la carpeta o ya se habían procesado.` : ''));
      await this.cargar();
    } catch (e) {
      this.errorRecuperar.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.trabajando.set(null);
    }
  }

  protected fechaCorta(iso: string): string {
    return new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** `procesar`: true = también lo que llegó durante la pausa; false = se omite (como antes). */
  protected async reanudar(b: Buzon, procesar: boolean): Promise<void> {
    this.trabajando.set(b.id);
    try {
      await this.api.actualizarBuzon(b.id, { activo: true, procesar_pausa: procesar });
      this.reanudarDe.set(null);
      this.toast.show('Buzón reanudado', procesar
        ? `Nova vuelve a leer ${b.direccion} y procesa también lo que llegó durante la pausa.`
        : `Nova vuelve a leer ${b.direccion} desde ahora.`);
      await this.cargar();
    } catch (e) {
      this.toast.error('No se pudo reanudar', e instanceof Error ? e.message : String(e));
    } finally {
      this.trabajando.set(null);
    }
  }

  protected async conectar(b: Buzon): Promise<void> {
    this.trabajando.set(b.id);
    try {
      const c = await this.api.conexion(b.id);
      if (!c.configurado) {
        this.toast.error('Correo no configurado', 'El ambiente no tiene credenciales de Microsoft Graph.');
        return;
      }
      if (this.api.modoDemo()) {
        this.toast.show('Modo demostración', 'Aquí se abriría el inicio de sesión de Microsoft con tu cuenta.');
        return;
      }
      // Con el modo que ya tenía; las genéricas sin conectar, con la cuenta del buzón.
      window.location.assign(this.api.urlConectar(b, c, '/apps/buzon-inteligente/buzones'));
    } catch (e) {
      this.toast.error('No se pudo iniciar la conexión', e instanceof Error ? e.message : String(e));
    } finally {
      this.trabajando.set(null);
    }
  }

  // ── Miembros ──
  protected abrirMiembros(b: Buzon): void {
    if (!b.puede_miembros) return;
    this.miembrosForm.set(b.miembros.map((m) => ({ email: m.email, name: m.name ?? null, rol: m.rol === 'editor' || m.rol === 'cuenta' ? m.rol : 'revisor' })));
    this.nuevoEmail = '';
    this.nuevoRol = 'revisor';
    this.errorMiembros.set(null);
    this.miembrosDe.set(b);
  }

  protected cerrarMiembros(): void {
    if (this.guardandoMiembros()) return;
    this.miembrosDe.set(null);
  }

  protected agregarMiembro(): void {
    const email = this.nuevoEmail.trim().toLowerCase();
    this.errorMiembros.set(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      this.errorMiembros.set('Escribe un correo válido.');
      return;
    }
    if (this.miembrosForm().some((m) => m.email === email)) {
      this.errorMiembros.set(`${email} ya es miembro: cambia su rol en la lista.`);
      return;
    }
    this.miembrosForm.update((l) => [...l, { email, name: null, rol: this.nuevoRol }]);
    this.nuevoEmail = '';
  }

  protected cambiarRol(i: number, rol: RolMiembro): void {
    this.miembrosForm.update((l) => l.map((m, j) => (j === i ? { ...m, rol } : m)));
  }

  protected quitarMiembro(i: number): void {
    this.miembrosForm.update((l) => l.filter((_, j) => j !== i));
  }

  protected async guardarMiembros(b: Buzon): Promise<void> {
    this.guardandoMiembros.set(true);
    this.errorMiembros.set(null);
    try {
      const actualizado = await this.api.guardarMiembros(
        b.id,
        this.miembrosForm().map((m) => ({ email: m.email, rol: m.rol })),
      );
      this.buzones.update((l) => l.map((x) => (x.id === b.id ? actualizado : x)));
      this.toast.show('Miembros guardados', `${b.nombre}: ${actualizado.miembros.length} ${actualizado.miembros.length === 1 ? 'persona' : 'personas'}.`);
      this.miembrosDe.set(null);
    } catch (e) {
      this.errorMiembros.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.guardandoMiembros.set(false);
    }
  }
}
