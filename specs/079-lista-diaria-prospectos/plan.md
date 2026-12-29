# Plan: la lista del día de los prospectos

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-29

## Constitución

- **II (privacidad):** en la base, sólo configuración y la fecha del último aviso. El aviso y los registros, sin nombres. ✓
- **III:** los mensajes los envía el dueño, nunca el chip. Se amplía la regla de Prospectos (1.78.0). ✓
- **Actividad:** nada de los prospectos se anota. ✓

## Diseño

1. **Reglas compartidas:** `lib/prospects.ts` y `lib/prospect-priority.ts` del front, copiadas al backend con `npm run sync:shared`.
   Ahí está leer la hoja, el próximo paso y `dailyList`.
2. **Migración 075:** `daily` en la configuración, `notified_on` y el tipo de aviso `prospects_today` en la campana.
3. **El aviso:** el cron mira en la base si toca y se lo pide a la API (`POST /api/prospects/daily-notice`, con la cabecera
   `x-cron-secret`). La API lee la hoja, cuenta y avisa. Así `TWO_FACTOR_KEY`, que descifra el enlace de la hoja, no va a GitHub.
4. **Una pestaña abierta desde antes** guarda la configuración sin `daily`: la API conserva la que había.
5. **«Saltar hoy»** vive en el navegador, con una huella del nombre y no el nombre.

## Variable nueva

`PROSPECTS_CRON_SECRET`: 32 caracteres o más, la misma en Lambda y en los secretos de GitHub. Sin ella no sale el aviso; lo demás
funciona igual.

## Pruebas

- `tests/prospects-daily.test.ts`: la configuración, quién entra, cuándo sale, Google caído, el cron y que no haya nombres.
- `check:prospects`: el orden, los topes, los celulares, las BAJA y «Saltar hoy».
