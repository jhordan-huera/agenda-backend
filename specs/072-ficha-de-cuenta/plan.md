# Plan: la ficha de cada cuenta en /admin → Usuarios

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-22

## Resumen

Tocar una cuenta en /admin → Usuarios abre su ficha en una ventana centrada con el fondo difuminado. La ventana
muestra enseguida lo que ya trae la lista y pide el resto a una ruta nueva, `GET /admin/users/:userId`: último acceso,
sesiones abiertas, verificación en dos pasos, contraseña temporal pendiente y las 5 acciones más recientes. Sin
migración.

## Contexto técnico

- **Backend:** `src/services/admin-service.ts` ya tiene `listUsers` y `listPlatformAdmins`, que calcula
  `lastSignInAt`. La actividad usa `queryAuditLogs` con `ADMIN_AUDIT_QUERY` (`src/services/activity-service.ts`). Las
  rutas del super admin están en `src/routes/platform-routes.ts`.
- **Front:** la página es `src/pages/admin/admin-users-page.tsx`, con `src/features/admin/user-card.tsx`,
  `user-parts.tsx` y `users-table.tsx`. La ventana usa `src/components/ui/dialog.tsx`.
- **Código compartido:** los tipos se editan en el front y se copian con `npm run sync:shared`.

## Constitución

- **I (SDD):** spec, plan y tareas antes del código; reporte al final. ✓
- **II (privacidad):** la actividad de la ficha excluye la historia clínica, como la página «Actividad». ✓
- **III (UI):** regla nueva: la ficha de la cuenta en una ventana centrada con el fondo difuminado. Versión 1.65.0,
  igual en los dos repos. Sin colores nuevos. ✓
- **Seguridad:** sólo el super admin (`authorizeSuperAdmin`); el id se valida antes de consultar. ✓
- **Auditoría:** sólo lectura; no va a la actividad. ✓
- **Puertos de prueba:** 4100 y 5273; los del dueño no se tocan. ✓

## Diseño

### Backend

1. **Tipo nuevo** (front `src/types/index.ts`, luego `sync:shared`): `AdminUserDetail extends AdminUserSummary` con
   `lastSignInAt`, `openSessions`, `twoFactorEnabled`, `passwordChangeRequired` y `recentActivity: AdminAuditLog[]`.
2. **`adminService.getUser(ctx, userId)`**:
   - `authorizeSuperAdmin`; un id que no es uuid o que no existe da 404 («No se encontró la cuenta»);
   - una consulta para la cuenta con los cuatro datos (el `lastSignInAt` igual que `listPlatformAdmins`, que pasa a
     usar la misma expresión);
   - una para sus negocios;
   - `queryAuditLogs` con `l.actor_id = $1` y sin `session` ni `clinical_record`, `limit` 5.
3. **Ruta** `GET /admin/users/:userId` en `platform-routes.ts`; `tests/fixtures/api-routes.txt` la suma.

### Front

1. `getAdminUser(userId)` en el repositorio, `admin.user(id)` en las claves y `useAdminUser(id)` (sólo con id).
   `useSetUserActive` también invalida la ficha.
2. **`DialogContent`** acepta `overlayClassName`; la ficha lo usa para un difuminado más marcado
   (`backdrop-blur-sm` y un fondo algo más oscuro), sin cambiar las demás ventanas.
3. **`src/features/admin/user-detail-dialog.tsx`**:
   - cabecera: foto, nombre, email, estado y «Super admin»;
   - «Contacto»: email y teléfono con «Copiar»;
   - «Negocios»: cada uno con su rol y enlace;
   - «Acceso»: último acceso, sesiones abiertas, verificación en dos pasos, contraseña temporal pendiente y alta;
   - «Actividad reciente»: hasta 5 entradas con su fecha y negocio;
   - abajo, «Cambiar contraseña» y «Desactivar/Reactivar acceso» si no es super admin.
   Lo que trae la lista se ve enseguida; lo demás, con esqueletos mientras carga.
4. **Abrirla**: tocar la tarjeta (botón en el nombre que cubre la tarjeta, sin tapar el menú ni los enlaces de los
   negocios), «Ver ficha» en el menú «…» y tocar la fila en «Lista». Los super admins también la abren.

## Pruebas

- `tests/admin-user-detail.test.ts`: 403 al propietario; 404 con un id que no existe o no es uuid; la ficha de un
  propietario con su negocio y rol, último acceso, sesiones abiertas, sin verificación en dos pasos; la contraseña
  temporal pendiente tras ponerla el soporte; la actividad reciente sin inicios de sesión ni historia clínica, hasta
  5; la ficha de un super admin con la verificación en dos pasos; ver la ficha no deja nada en la actividad.
- `api-routes` con la ruta nueva; `typecheck`; `check:modules`.
- Front: `tsc -b`, los `check:*`, oxlint, el build y un recorrido en local con capturas fuera del repo.

## Publicación

Sin migración. PR dev → main, primero el backend y luego el front.
