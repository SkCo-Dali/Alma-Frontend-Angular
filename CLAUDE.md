# Alma-Frontend-Angular

Frontend de Alma. En la interfaz la marca es **Nova**; en el código siguen
apareciendo "Alma" y "alma". Habla con `alma-backend`.

## Stack y estilo de código

- Angular 21 con componentes standalone, signals y **zoneless**
  (`provideZonelessChangeDetection`). No hay NgModules.
- Templates **inline** (`template: \``), control flow nuevo (`@if`, `@for`),
  `input()` y `computed()`. No uses `*ngIf`, `templateUrl` ni `@Input()`.
- Alias de importación: `@app/*` y `@env/*`.
- Carpetas de `src/app`: `core/` (auth, constantes, modelos, servicios),
  `features/<app>/` (una por app), `shared/` (componentes, motion, íconos) y
  `ui/` (páginas del shell: home, admin, settings…).

## Agregar una app o pantalla

1. Ruta lazy con `loadComponent` en `src/app/app.routes.ts`, con forma
   `apps/<slug>` y `title: '… — Nova'`. **Las rutas fijas van antes** de las que
   tienen parámetro y antes del comodín `apps/:appId`.
2. Manifest en `src/app/core/constants/app-catalog.ts`, con `requiredPermission`
   o `requiredAnyPermission`. Con eso el Dock y el Launchpad la muestran o la ocultan.
3. Las rutas de apps no llevan guard: cada página calcula
   `puedeVer = computed(() => auth.hasPermission(PERM_...))` y muestra
   `<alma-access-denied>` si no tiene permiso. El backend vuelve a validar el
   permiso; el front solo oculta.

## Llamadas al backend

- Siempre con `ApiService.fetch<T>(path, init, esperaMs)`
  (`src/app/core/services/api.service.ts`): pone el token, aplica el timeout y
  traduce los 422 de FastAPI. No uses `HttpClient` ni `fetch` directo.
- **No reintentes POST** (duplicaba registros en Comisiones).
- Después de guardar, no vuelvas a pedir el estado al servidor si la pantalla ya
  lo tiene (hubo carreras entre GET y POST en Suscripción).
- Un dominio nuevo de API o de microfrontend hay que agregarlo al CSP de
  `staticwebapp.config.json` (`connect-src` / `script-src`), o el navegador lo bloquea.

## Diseño (Nova)

- Tailwind 4 sin SCSS. Los tokens y las primitivas están en `src/styles.css`:
  `.alma-btn(-primary|-outline|-ghost)`, `.alma-input`, `.alma-label`,
  `.alma-table`, `.alma-badge`. Úsalos antes de crear estilos nuevos y no pongas
  colores a mano: usa los tokens (`primary`, `muted`, `destructive`…).
- Componentes compartidos: `<nova-dialog>` para diálogos y paneles, page-header,
  alma-checkbox, alma-switch, admin-table, grid-pagination, toast.service. No
  agregues librerías de UI de terceros.
- Movimiento: springs de `src/app/shared/motion` (`snappy`, `smooth`, `bouncy`)
  vía las variables `--spring-*`, y clases `.nova-pop`, `.nova-entra`… No
  inventes duraciones o curvas propias.
- Superficies opacas, sin `backdrop-filter` (rendimiento en Windows).
- **Íconos:** lucide-angular, y cada ícono que uses tiene que estar registrado en
  `src/app/shared/icons.ts` (`ALMA_ICONS`). Si falta, la pantalla queda en blanco.
  Verifica con `npm run check:icons`.

## Textos

- Solo español, sin i18n. **Tuteo** ("Escribe", "Elige", "No tienes acceso").
  Todavía quedan textos en "usted" en Agenda; si tocas uno, pásalo a "tú".
- Para textos visibles al usuario, sigue la guía de comunicación de Skandia
  (skill `skandia-comunicacion`).

## Comandos

```powershell
npm ci
npm start            # localhost:4200, apunta a http://localhost:8000 sin login (usuario mock)
npm run build:dev    # compilación de dev; también build:stg y build:prd
npm run check:icons
```

No hay pruebas unitarias ni linter. La verificación mínima de un cambio es que
`npm run build:dev` y `npm run check:icons` pasen, y revisar la pantalla en local.

## Ramas y despliegue

- Cada push despliega a Static Web Apps: `develop` → dev (devalma.skandia.co),
  `staging` → UAT, `main` → prd.
- El trabajo va en `feat/`, `fix/` o `chore/` desde `develop`, con PR y merge
  commit. A staging y main se promueve con ramas `promo/...`.
- Si el cambio depende de un endpoint nuevo, el backend tiene que llegar al
  ambiente **antes** que el front.
- Commits en español con el formato `tipo(alcance): descripción`, por ejemplo
  `feat(buzon): …`, `fix(ui): …`. Las comillas en textos son «».
- Varias sesiones trabajan en esta carpeta: usa un `git worktree` propio en vez
  de cambiar la rama del checkout compartido.

## Qué puede hacer cada agente

- **Agente que lee (Explore):** puede leer todo. Debe empezar por `app.routes.ts`,
  `app-catalog.ts` y la carpeta de la app en `features/`, y devolver rutas y
  firmas, no archivos completos.
- **Agente `programador`:** implementa en su worktree y corre `build:dev` y
  `check:icons`. No hace commit, push ni merge, no toca `.github/workflows` ni
  los `environment.*.ts` de stg y prd, y no cambia el CSP sin que se lo pidan.
- **Sesión principal:** decide el diseño, revisa el diff y la pantalla, y
  coordina con el cambio del backend.
