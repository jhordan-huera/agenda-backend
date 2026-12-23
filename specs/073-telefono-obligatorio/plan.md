# Plan: el teléfono obligatorio en las cuentas y los negocios

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-22

## Resumen

Los esquemas compartidos usan `requiredPhoneField`, así que el formulario y la API exigen el teléfono a la vez. La
sesión suma `phoneRequired` y `businessPhoneRequired`. Con alguna de las dos, el panel, /admin y el onboarding muestran
«Agrega tu teléfono», que guarda con `PUT /auth/required-phones`. Sin migración.

## Contexto técnico

- **Esquemas** (front `src/lib/validations/`, copiados con `sync:shared`):
  - `auth.ts`: `registerSchema`;
  - `business.ts`: `profileSchema`, `businessProfileSchema`, `onboardingSchema`;
  - `admin.ts`: `adminBusinessSchema`, `businessOwnerSchema`, `adminMemberSchema`, `platformAdminSchema`;
  - `team.ts`: `teamInviteSchema`.
- **Backend:**
  - la sesión se arma en `resolveSession` (`src/services/auth-service.ts`);
  - las cuentas se crean con `createUserAccount` (`src/services/accounts.ts`) y en `signUp`;
  - `assignBusinessOwner` reusa una cuenta existente.
- **Front:**
  - la pantalla modelo es `src/features/auth/new-password-screen.tsx`;
  - la usan `dashboard-layout.tsx`, `admin-layout.tsx` y `onboarding-page.tsx`.

## Constitución

- **I (SDD):** spec, plan y tareas antes del código; reporte al final. ✓
- **III (UI):** regla nueva: el teléfono es obligatorio en las cuentas y los negocios, y quien no lo tiene lo agrega
  al entrar. Versión 1.66.0, igual en los dos repos. ✓
- **Seguridad:** la ruta nueva sólo toca la propia cuenta y, si es propietario, su negocio. Necesita la sesión y,
  antes, la contraseña nueva si es temporal (`requirePasswordChanged`). ✓
- **Auditoría:** las dos acciones nuevas van a la actividad, con su prueba. ✓
- **Puertos de prueba:** 4100 y 5273; los del dueño no se tocan. ✓

## Diseño

### Backend

1. **Esquemas:** `phone: requiredPhoneField` en todos los de la lista. `businessProfileSchema.partial()` sigue
   permitiendo no mandarlo, pero no mandarlo vacío. Esquema nuevo `requiredPhonesSchema {phone?, businessPhone?}`.
2. **Altas:**
   - `createUserAccount` y `signUp` guardan `phone`;
   - `assignBusinessOwner` pone el teléfono a la cuenta existente sólo si no tenía.
3. **Sesión:** `resolveSession` calcula:
   - `phoneRequired = user.phone = ''`;
   - `businessPhoneRequired = rol owner y b.phone = ''`, en la misma consulta de la membresía.
4. **`authService.completePhones(ctx, input)`** en `PUT /auth/required-phones` (con `requirePasswordChanged`). En una
   transacción:
   - si a la cuenta le falta el teléfono, es obligatorio y se guarda;
   - si es propietario y al negocio le falta, también;
   - lo que no falta se ignora, sin pisarlo;
   - audita «Agregó su teléfono» (`user.phone_added`) y «Agregó el teléfono del negocio» (`business.updated`);
   - devuelve la sesión nueva.
5. **Pruebas:**
   - los ayudantes (`tests/helpers/business.mjs`) y las suites que crean cuentas o negocios mandan un teléfono;
   - `tests/required-phone.test.ts` cubre las historias.

### Front

1. **Campos:**
   - el teléfono en el registro y en las altas del super admin (propietario, miembro y super admin);
   - quitar «opcional» en el perfil, los datos del negocio, el onboarding y el alta de un negocio.
2. **`Session`:** `phoneRequired?` y `businessPhoneRequired?`; un backend anterior no los manda y se toman como false.
3. **`src/features/auth/required-phone-screen.tsx`:** misma estructura que `NewPasswordScreen`:
   - «Agrega tu teléfono», con uno o dos campos según lo que falte;
   - «Guardar y continuar», que guarda y refresca la sesión;
   - «Cerrar sesión».
4. **Dónde sale:**
   - `dashboard-layout.tsx`, sin modo soporte;
   - `admin-layout.tsx`;
   - `onboarding-page.tsx`.
   Siempre después de la contraseña temporal.
5. **`authService.completePhones`** en el contrato y en `api-auth-service.ts`.

## Pruebas

- `tests/required-phone.test.ts`:
  - la sesión con y sin las marcas;
  - el propietario, la recepción y el super admin;
  - la ruta valida, no pisa y audita;
  - el modo soporte;
  - cada alta sin teléfono da 400;
  - el perfil y el negocio no se pueden vaciar.
- `npm test` completo (por los ajustes de las suites), `typecheck`, `check:modules`, `api-routes`.
- Front:
  - `tsc -b`, `check:*`, oxlint y build;
  - recorrido en local: una cuenta sin teléfono entra, lo agrega y sigue.

## Publicación

Sin migración. Después de la 071 y la 072: PR dev → main, primero el backend (acepta y exige el teléfono; el front de
hoy no lo manda en el registro ni en las altas, así que se publica junto con el front en seguida).
