# Plan de implementación: Rediseño de «Cobros» del super admin («Tablero compacto»)

**Rama**: `dev` · **Fecha**: 2026-12-20 · **Spec**: [spec.md](./spec.md)

**Sin migración, sin variables nuevas y sin dependencias nuevas.** Al publicar, primero el backend y después el front: el
front nuevo necesita los montos y el mes que da la API. El front de hoy sigue funcionando con la API nueva.

## Resumen

La lista de cobros de la API acepta un mes y devuelve, además de la cantidad, la suma en dólares de cada estado. La
página pide una sola vez todo lo de la vista y filtra en el navegador. En lugar de seis filtros y tarjetas, muestra una
franja de cuatro cifras que filtran, una fila por cobro en grupos y un panel lateral con el comprobante y la decisión.
Las acciones (confirmar, rechazar, marcar pagado y anular) son las de hoy y no se tocan en la API.

Las decisiones y sus motivos están en [research.md](./research.md); la respuesta de la API y las reglas de la vista, en
[data-model.md](./data-model.md); cómo probarlo, en [quickstart.md](./quickstart.md).

## Contexto técnico

- **Lenguaje:** TypeScript. Backend con Express 5 y PostgreSQL 16; front con React 19, Vite 8 y TanStack Query.
- **Dependencias:** las que ya están (Sheet, DropdownMenu, Select, Button, EmptyState, íconos de `@/components/icons`).
- **Datos:** `billing_charges` y `billing_receipts`, como están.
- **Pruebas:** `tests/billing.test.ts` en el backend; `check:billing-board` (nueva), lint, build y recorrido con
  Playwright en el front.
- **Tamaño:** unos 3 archivos del backend y 12 del front.

## Comprobación contra la constitución (1.61.0)

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, `aria-label`, código, pruebas y spec |
| II. Privacidad | Sí | Sólo negocios y montos, nada de pacientes; el comprobante sigue con enlace firmado de 5 minutos, sin caché |
| III. Decisiones de producto | Sí, **y se añade una** | No cambian la spec 029 (atrasado a los 5 días, emails, anulación al suspender) ni la 067 (el número del menú). Se anotan las reglas del mes |
| IV. Se comprueba en local | Sí | Base desechable y base local; puertos propios, no 4000, 5173 ni 3000 |
| V. Código compartido | Sí | Tipos y validación se editan en el front y se copian con `sync:shared` |
| VI. Sencillo y barato | Sí | Una petición en lugar de una por filtro; ningún servicio nuevo |
| VII. Diseño | Sí | Colores del tema, Geist Mono, 390 px, claro y oscuro, foco visible. Sin cifras que cuenten ni animaciones nuevas: eso es sólo de la analítica |
| VIII. Módulos con límites | Sí | Lo del front va en `features/admin/billing`. `billing-service.ts` ya pasa de 800 líneas y está en las excepciones del mapa: suma unas 40, y partirlo queda para la fase 2 de la spec 059, que no se mezcla con funciones |

**Enmienda (constitución 1.62.0, en los dos repos).** El principio III suma: «Cobros» del super admin es un «Tablero
compacto»; con el mes actual sale lo pendiente de cualquier mes y con uno pasado sólo lo suyo; «Cobrado» va por la fecha
de confirmación; «Confirmar pago» no pide otra ventana.

## Diseño

### agenda-backend

1. **`GET /admin/billing`** (`adminBillingService.list`) acepta `?month=AAAA-MM`. La ruta es la misma.
   - Con `month` y sin `status`, devuelve los cobros de todos los estados de esa vista, en el orden de
     [data-model.md](./data-model.md).
   - La respuesta suma `amounts` (la suma de cada estado) y `months` (los que tienen cobros), y cada cobro, `daysLate`
     (sus días de atraso). `counts` sigue igual.
   - Recibe la hora como parámetro, como ya hace `billingService.get`: así las pruebas fijan la fecha.
   - Sin `month`, responde como hoy: lo usan el front publicado y las pruebas.
2. **Un mes mal escrito** responde 400, como un estado que no existe.
3. Las demás rutas, los emails, el cron y la actividad no cambian.

### agenda-front

4. **`src/types/index.ts` y `src/lib/validations/admin.ts`:** `amounts` y `months` en `AdminBillingList`,
   `daysLate` en `AdminBillingCharge` y `adminBillingMonthSchema`. Después, `npm run sync:shared` en el backend.
5. **`src/features/admin/billing/billing-board.ts`** (sin React, lo comprueba `check:billing-board`): las cuatro cifras,
   los grupos y su orden, la frase de estado de cada fila, los motivos de un toque y la dirección (`?estado=` y `?mes=`).
6. **`src/features/admin/figure-strip.tsx`:** la franja y su celda salen de `analytics-kpis.tsx` para usarlas en las dos
   páginas. La analítica queda igual a la vista. Aquí las celdas son botones con `aria-pressed`.
7. **`charge-list.tsx`:** los grupos y las filas, con «Revisar», «Opciones» o «Ver», y la línea de anulados. Una fila a lo
   ancho desde `md`; dos líneas en el celular.
8. **`charge-sheet.tsx`:** el panel, con tres vistas: decidir, rechazar (en el mismo panel, sin una ventana encima de
   otra) y sólo ver. A lo ancho en el celular, con los botones fijos abajo. Al cerrarse, el foco vuelve a la fila; si la
   fila ya no está, a la siguiente o al título del grupo.
9. **`receipt-preview.tsx`:** la foto con enlace firmado, el aviso para PDF o foto que el navegador no muestra, el
   comprobante ya borrado y el error con «Reintentar». «Ver en grande» usa `openSignedUrl`, como hoy.
10. **`charge-dialogs.tsx`:** «Pagado sin comprobante» y «Anular», tal como están, fuera de la página.
11. **`src/pages/admin/admin-billing-page.tsx`:** queda con el encabezado, el selector de mes, la franja y la lista.
12. **`use-admin.ts` y `query-keys.ts`:** `useAdminBilling(mes)` y `useBillingReceipt(cobro)`, que pide el enlace sólo con
    el panel abierto y una foto que mostrar.

**No se hace:** ver «Fuera de alcance» en la spec. Tampoco se toca la CSP ni la tarjeta del Resumen.

## Estructura

```text
agenda-backend/
├── specs/068-rediseno-cobros/            spec, plan, research, data-model, quickstart, checklists
├── .specify/memory/constitution.md       1.62.0 (igual en el front)
├── src/services/billing-service.ts       cambia: list
├── src/shared/…                          sync:shared
└── tests/billing.test.ts                 suma el mes y los montos

agenda-front/
├── src/types/index.ts, src/lib/validations/admin.ts             cambian
├── src/lib/data/repository.ts, api-repository.ts                cambian: listBillingCharges
├── src/hooks/queries/use-admin.ts, query-keys.ts                cambian
├── src/pages/admin/admin-billing-page.tsx                       se reduce
├── src/features/admin/figure-strip.tsx                          nuevo, sale de la analítica
├── src/features/admin/analytics/analytics-kpis.tsx              usa figure-strip
├── src/features/admin/billing/
│   ├── billing-board.ts
│   ├── charge-list.tsx
│   ├── charge-sheet.tsx
│   ├── receipt-preview.tsx
│   └── charge-dialogs.tsx
└── scripts/check-billing-board.ts                               nuevo, y en package.json
```

## Pruebas

- **Backend** (`tests/billing.test.ts`), con la fecha fija para no depender del día:
  - los montos de cada estado coinciden con la suma de los cobros;
  - el mes actual trae lo pendiente de meses anteriores, y uno pasado, sólo lo suyo;
  - un cobro de un mes confirmado en el siguiente cuenta en el segundo, también cerca de medianoche en la zona del negocio;
  - `daysLate` en la zona del negocio;
  - `months` sin repetidos y con el actual; un mes mal escrito, 400; un propietario, 403;
  - sin `month`, la respuesta de hoy.
- **Front** (`check:billing-board`): cifras, rechazados en «Por pagar», anulados fuera, orden de los grupos, frases de
  estado (hoy, ayer, 1 día, varios), motivos válidos para la API y direcciones de hoy y nuevas.
- **Recorrido en local**, a 1440 px en claro y a 390 px en oscuro con WebKit: las cinco historias, los criterios CE-001 a
  CE-007, el teclado y los colores «Azul clásico».
- **La analítica**, antes y después de sacar la franja: las mismas capturas.

## Riesgos

- **Confirmar sin una segunda ventana** hace más fácil un toque por error, y un pago confirmado no se deshace desde la
  app. Se reduce con el panel, que ya es un paso previo, el monto en grande y el botón «Confirmar pago» separado de
  «Rechazar».
- **Un enlace del comprobante dura 5 minutos.** Si el panel queda abierto más tiempo, la foto ya cargada sigue a la
  vista; «Ver en grande» pide un enlace nuevo.
- **La franja compartida** toca una página recién rediseñada: se compara con capturas.
- **Si el front sale antes que el backend,** faltarían los montos. Por eso el orden de publicación.
