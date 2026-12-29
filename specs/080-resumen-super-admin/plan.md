# Plan: el Resumen del super admin, como centro de control

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-29

## Constitución

- **II (privacidad):** sólo cifras y nombres de negocios. ✓
- **Gráficas:** colores de la paleta, una frase para los lectores de pantalla y «Ver como tabla» donde las cifras no están escritas. ✓
- **Sin animaciones:** esa excepción es sólo de la analítica. ✓

## Diseño

1. **Servidor:** `billingOverview` en `billing-service.ts` amplía `billing` de `GET /admin/stats` con `paid` (este mes, los mismos días del
   mes pasado y seis meses), `oldest` (el más antiguo por revisar y el más atrasado) y `next` (el próximo cobro). Usa las mismas reglas de Cobros.
2. **Reglas de la pantalla:** `overview.ts`, sin React: lo que hay por resolver, las oportunidades y las series de las mini gráficas.
3. **Piezas:** `overview/` con «Por resolver», las cifras, la tarjeta grande, lo cobrado, las citas por negocio, los planes, las
   oportunidades y la salud.
4. **La tarjeta grande** usa el degradado del panel (`hero`), que ya tiene su versión oscura y su contraste comprobado.
5. **Los prospectos** se cargan aparte, después de la página, para no frenarla.

## Pruebas

- `tests/admin-overview.test.ts`: lo cobrado por mes, los mismos días, lo más antiguo y el próximo.
- `check:overview`: lo que hay por resolver, las oportunidades y las series.
- Recorrido de 320 a 1440 px, en claro y en oscuro.
