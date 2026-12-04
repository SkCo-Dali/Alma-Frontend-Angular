// Landing de la App "Motor de Comisiones": lista de módulos en dos columnas con
// el estilo del Skandia Design System (tokens --sk-* de styles.css).

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { AccessDeniedComponent } from '../../shared/components/access-denied.component';
import { MOTOR_COMISIONES_PERMS } from './motor-comisiones.permissions';

interface MotorModule {
  title: string;
  description: string;
  icon: string;
  path: string;
  /** Si falta, la fila se oculta. */
  visible?: boolean;
  disabled?: boolean;
}

@Component({
  selector: 'alma-comisiones-landing',
  imports: [LucideAngularModule, RouterLink, AccessDeniedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!puedeVer()) {
      <alma-access-denied />
    } @else {
      <!-- data-full-bleed: el shell suelta el ancho máximo para esta pantalla. -->
      <section data-full-bleed class="motor-hub">
        <span class="hub-circulo" aria-hidden="true"></span>
        <span class="hub-aro" aria-hidden="true"></span>

        <div class="hub-contenido">
          <header class="hub-encabezado">
            <a routerLink="/" class="hub-inicio">
              <lucide-icon name="arrow-left" [size]="18" aria-hidden="true" />
              Inicio
            </a>
            <h1 class="hub-h1">Motor de Comisiones</h1>
            <span class="hub-acento" aria-hidden="true"></span>
            <p class="hub-subtitulo">Planes de comisiones, catálogos, reglas y parametrización.</p>
          </header>

          <nav aria-label="Módulos del motor de comisiones">
            <ul class="hub-lista">
              @for (m of modulos(); track m.path) {
                <li class="hub-item">
                  @if (m.disabled) {
                    <div class="hub-fila hub-fila--inactiva" aria-disabled="true">
                      <span class="hub-icono" aria-hidden="true">
                        <lucide-icon [name]="m.icon" [size]="24" />
                      </span>
                      <span class="hub-texto">
                        <span class="hub-titulo">{{ m.title }}</span>
                        <span class="hub-desc">{{ m.description }}</span>
                      </span>
                      <span class="hub-proximamente">Próximamente</span>
                    </div>
                  } @else {
                    <a class="hub-fila" [routerLink]="m.path">
                      <span class="hub-icono" aria-hidden="true">
                        <lucide-icon [name]="m.icon" [size]="24" />
                      </span>
                      <span class="hub-texto">
                        <span class="hub-titulo">{{ m.title }}</span>
                        <span class="hub-desc">{{ m.description }}</span>
                      </span>
                      <lucide-icon
                        name="chevron-right"
                        [size]="20"
                        class="hub-chevron"
                        aria-hidden="true"
                      />
                    </a>
                  }
                </li>
              }
            </ul>
          </nav>
        </div>
      </section>
    }
  `,
  styles: `
    /* Ocupa todo el <main> del shell (anula su padding) para que la decoración
       se recorte en sus bordes y no genere scroll horizontal. */
    .motor-hub {
      position: relative;
      display: block;
      overflow: clip;
      margin: -1.5rem -1rem;
      background: var(--sk-color-surface);
      color: var(--sk-color-text);
    }
    @media (min-width: 768px) {
      .motor-hub {
        margin: -2rem;
      }
    }

    /* Decoración: círculo con el degradado de marca y aro concéntrico. */
    .hub-circulo,
    .hub-aro {
      position: absolute;
      border-radius: 50%;
      pointer-events: none;
    }
    .hub-circulo {
      top: -280px;
      right: -200px;
      width: 600px;
      height: 600px;
      background: var(--sk-gradient-brand);
    }
    .hub-aro {
      top: -360px;
      right: -280px;
      width: 760px;
      height: 760px;
      border: 2px solid var(--sk-color-brand-ring);
    }
    /* En celular se reduce para no tapar el título. */
    @media (max-width: 639.98px) {
      .hub-circulo {
        top: -150px;
        right: -110px;
        width: 240px;
        height: 240px;
      }
      .hub-aro {
        top: -170px;
        right: -130px;
        width: 280px;
        height: 280px;
      }
    }

    .hub-contenido {
      position: relative;
      max-width: 1200px;
      margin: 0 auto;
      padding: 40px clamp(16px, 5vw, 90px) 72px;
    }
    .hub-encabezado {
      margin-bottom: 56px;
    }

    .hub-inicio {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 40px;
      padding: 0 16px;
      margin-bottom: 24px;
      border: 1px solid var(--sk-color-border);
      border-radius: 100px;
      background: var(--sk-color-surface);
      color: var(--sk-color-text);
      font-size: 14px;
      font-weight: 600;
      transition:
        background-color 150ms ease-out,
        border-color 150ms ease-out;
    }
    .hub-inicio:hover {
      background: var(--sk-color-brand-soft);
      border-color: var(--sk-color-brand);
    }

    .hub-h1 {
      margin: 0;
      font-size: 32px;
      line-height: 40px;
      font-weight: 700;
      color: var(--sk-color-text);
    }
    .hub-acento {
      display: block;
      width: 56px;
      height: 4px;
      margin: 12px 0 16px;
      border-radius: 9999px;
      background: var(--sk-gradient-brand);
    }
    .hub-subtitulo {
      margin: 0;
      max-width: 640px;
      font-size: 16px;
      line-height: 24px;
      color: var(--sk-color-text-secondary);
    }

    .hub-lista {
      display: flex;
      flex-wrap: wrap;
      column-gap: 48px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    /* La línea divisoria va en el <li> para que quede recta; el radio de la
       fila solo se ve en el fondo del hover. */
    .hub-item {
      flex: 1 1 460px;
      min-width: 0;
      border-bottom: 1px solid var(--sk-color-divider);
    }

    .hub-fila {
      display: flex;
      align-items: center;
      gap: 20px;
      height: 100%;
      padding: 24px 16px;
      border-radius: 12px;
      color: var(--sk-color-text);
      text-decoration: none;
      transition: background-color 150ms ease-out;
    }
    .hub-icono {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: var(--sk-color-brand-soft);
      color: var(--sk-color-brand-strong);
      transition:
        background 150ms ease-out,
        color 150ms ease-out;
    }
    .hub-texto {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .hub-titulo {
      font-size: 18px;
      line-height: 26px;
      font-weight: 600;
      color: var(--sk-color-text);
    }
    .hub-desc {
      font-size: 14px;
      line-height: 22px;
      color: var(--sk-color-text-secondary);
    }
    .hub-chevron {
      flex: none;
      color: var(--sk-color-icon);
      transition:
        color 150ms ease-out,
        transform 150ms ease-out;
    }

    a.hub-fila:hover {
      background: var(--sk-color-brand-soft);
    }
    a.hub-fila:hover .hub-icono {
      background: var(--sk-gradient-brand);
      color: var(--sk-color-on-brand);
    }
    a.hub-fila:hover .hub-chevron {
      color: var(--sk-color-brand);
      transform: translateX(4px);
    }

    .hub-inicio:focus-visible,
    .hub-fila:focus-visible {
      outline: 2px solid var(--sk-color-brand);
      outline-offset: 2px;
    }

    .hub-fila--inactiva {
      cursor: not-allowed;
      opacity: 0.55;
    }
    .hub-proximamente {
      flex: none;
      font-size: 12px;
      font-weight: 600;
      color: var(--sk-color-text-secondary);
    }

    @media (prefers-reduced-motion: reduce) {
      .hub-inicio,
      .hub-fila,
      .hub-icono,
      .hub-chevron {
        transition: none;
      }
      a.hub-fila:hover .hub-chevron {
        transform: none;
      }
    }
  `,
})
export class ComisionesLandingComponent {
  private readonly auth = inject(AuthService);

  /** Entra con acceso general o solo con el permiso de Desarrollo Comercial. */
  protected readonly puedeVer = computed(() =>
    this.auth.hasAnyPermission([
      MOTOR_COMISIONES_PERMS.view,
      MOTOR_COMISIONES_PERMS.desarrolloComercial,
    ]),
  );

  protected readonly modulos = computed<MotorModule[]>(() => {
    // Gateo por PERMISO (RBAC por App), no por nombre de rol.
    const puedeApp = this.auth.hasPermission(MOTOR_COMISIONES_PERMS.view);
    const puedeCatalogos = this.auth.hasPermission(MOTOR_COMISIONES_PERMS.catalogs);
    // Parametrización y ejecución ESCRIBEN en el motor: desde la migración 036
    // el backend les exige `config`. Sin este gate, el analista veía las
    // tarjetas y se estrellaba con un 403 al primer guardado.
    const puedeConfigurar = this.auth.hasPermission(MOTOR_COMISIONES_PERMS.config);
    // Desarrollo Comercial tiene rol propio (migración 037): lo ven ese rol,
    // el supervisor y el administrador. `view` ya NO alcanza — si no, el
    // analista, cuyo alcance son los planes, seguiría entrando.
    const puedeDesarrolloComercial = this.auth.hasPermission(
      MOTOR_COMISIONES_PERMS.desarrolloComercial,
    );

    const todos: MotorModule[] = [
      {
        title: 'Planes de Compensación',
        description:
          'Administra y configura planes de comisiones para diferentes canales y tipos de asesores',
        icon: 'calendar',
        path: '/apps/motor-comisiones/compensation-plans',
        visible: puedeApp,
      },
      {
        title: 'Catálogos',
        description: 'Administra catálogos de datos utilizados para cálculos de comisiones',
        icon: 'book',
        path: '/apps/motor-comisiones/catalogs',
        visible: puedeCatalogos,
      },
      {
        title: 'Métricas y Reportes',
        description: 'Dashboard con métricas y análisis de comisiones para supervisores',
        icon: 'chart-column',
        path: '/apps/motor-comisiones/info-gerencial',
        visible: puedeApp,
      },
      {
        title: 'Parametrización',
        description: 'Configura reglas, tipos de comisión y parámetros financieros',
        icon: 'sliders-horizontal',
        path: '/apps/motor-comisiones/accounting',
        visible: puedeConfigurar,
      },
      {
        title: 'Desarrollo Comercial',
        description: 'Clasificación de agentes y parámetros de desarrollo comercial',
        icon: 'users',
        path: '/apps/motor-comisiones/desarrollo-comercial',
        visible: puedeDesarrolloComercial,
      },
      {
        title: 'Ejecución del motor de Comisiones',
        description:
          'Lanza y monitorea los procesos del motor de comisiones y distribución de correos',
        icon: 'play',
        path: '/apps/motor-comisiones/ejecucion-motor',
        visible: puedeConfigurar,
      },
    ];
    return todos.filter((m) => m.visible);
  });
}
