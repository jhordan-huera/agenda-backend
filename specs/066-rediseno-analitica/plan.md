# Plan de implementación: Rediseño de la analítica del super admin («Tablero compacto»)

**Rama**: `dev` · **Fecha**: 2026-12-17 · **Spec**: [spec.md](./spec.md)

**Sin migración y sin cambios en la API.**
- **agenda-front:** la página /admin/analytics y `src/features/admin/analytics/`.
- **agenda-backend:** sólo esta spec y la constitución 1.60.0 (también en el front).
- **Al publicar:** sólo el front. No hay paso aparte para el dueño.

## Resumen

La página pasa a la propuesta A del lienzo: encabezado en una franja, una franja de cifras clave en todas las
pestañas y cada pestaña ordenada en filas de tarjetas de la misma altura. «Comparar» queda en una sola tabla, «Por
tipo de negocio» en una tabla de filas que se abren, «Salud y ventas» en dos tarjetas lado a lado, y las donas pasan a
barras. Se suman animaciones cortas que se apagan con «reducir movimiento». Las cifras son las mismas de hoy: no
cambia ningún cálculo. Las decisiones y sus motivos están en [research.md](./research.md) y las vistas calculadas en
[data-model.md](./data-model.md).

## Contexto técnico

- **Lenguaje:** TypeScript 5, React 19, Vite 8.
- **Dependencias:** las que ya están: Tailwind v4, los componentes de `src/components/ui` (Card, Table, Tabs, Select,
  Popover, Tooltip), recharts 3, TanStack Query e Iconoir desde `@/components/icons`. **Ninguna nueva.**
- **Datos:** la foto diaria y la serie de meses de hoy (`useAdminAnalytics`, `useAdminAnalyticsMonths`, con
  `keepPreviousData`).
- **Pruebas:** `tsc`, oxlint, `vite build`, los 20 `check:*` y uno nuevo, `check:analytics-view`; recorrido con
  Playwright en local.
- **Plataforma:** navegadores de computador y de celular (390 px), claro y oscuro.
- **Alcance:** 1 página, 5 pestañas, unos 15 archivos del front.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, `aria-label`, ayudas, código, comprobación y spec en español |
| II. Privacidad | Sí | Las mismas cifras por negocio, por tipo y de la plataforma; el único dato de personas es el contacto del propietario, como hoy |
| III. Decisiones de producto | Sí | Sólo el super admin; sólo negocios activos; 30 días al entrar; la salud es de hoy y no sale con un mes (spec 057); con un mes se quitan las cifras de hoy de «Comparar» |
| IV. Se comprueba en local | Sí | Base local, API local y el build servido en local; nada en Vercel ni contra producción |
| V. Código compartido | Sí | No se tocan tipos compartidos ni `sync:shared` |
| VI. Sencillo y barato | Sí | Sin dependencias ni datos nuevos; se borran 4 archivos de gráficas |
| VII. Diseño | **Con enmienda** | Geist Mono, íconos de la app, colores del tema (el del panel, sus tonos y grises; los de la salud sólo para la salud), claro y oscuro, 390 px sin cortes, foco visible. **Choca** con «las gráficas van sin animación y con Ver como tabla»: se enmienda (abajo) |
| VIII. Módulos con límites | Sí | Todo queda en `features/admin/analytics` y su página |
| Velocidad (2026-11-15) | Sí | La franja y las gráficas guardan su alto mientras cargan (sin saltos); las cifras de ancho fijo; al cambiar de periodo se ve el anterior hasta que llega el nuevo |

**Enmienda (constitución 1.60.0, los dos repos).** El punto de las gráficas del principio VII suma, para la analítica
del super admin: pueden animarse al abrir una pestaña y la franja de cifras puede contar, en menos de un segundo, sin
animar al filtrar u ordenar y sin nada con «reducir movimiento»; y llevan «Ver como tabla» sólo cuando sus cifras no
se ven de otra forma en la misma pestaña. Lo demás del punto sigue igual. Con la enmienda, la comprobación pasa.

## Diseño

### La página (`src/pages/admin/admin-analytics-page.tsx`)

1. **El encabezado (RF-001):** una fila que se parte en el celular.
   - Izquierda: «Analítica», `periodLabel(snapshot)` y un distintivo con `computedLabel` corto («Datos de hoy, 07:20»).
     El distintivo abre un `Popover` con la explicación de hoy («Se preparan una vez al día…»).
   - Derecha: «30 días» y «90 días» y el selector del mes, como hoy.
2. **La franja (RF-002 a RF-004):** `AnalyticsKpis` debajo del encabezado y encima de las pestañas, fuera de ellas.
   Mientras carga, un esqueleto con el mismo alto.
3. **Las pestañas:** las mismas cinco, con `forceMount` como hoy (no se pierden los filtros). Al cambiar de pestaña, el
   panel nuevo recibe `data-entering` durante 900 ms (research §3).
4. **La dirección (RF-005):** `?pestana=`, `?dias=`, `?mes=` y `?cifra=`, sin cambios. «Sin cerrar» y «Salud» de la
   franja ponen `?pestana=comparar` y piden a «Comparar» ese orden (hoy lo hacía el resumen, dentro de la pestaña).

### Piezas nuevas

5. **`analytics-view.ts`** (sin React, lo comprueba `check:analytics-view`): `platformKpis`, `compareTotals`,
   `reasonTally`, `salesLines` y `typeRows` ([data-model.md](./data-model.md)). Lo que hoy calcula `summarize` en
   `compare-summary.tsx` pasa aquí.
6. **`analytics-kpis.tsx`:** la franja. Una `Card` con 5 celdas (4 con un mes) en una rejilla de 2 columnas en el
   celular y 5 desde `lg`, separadas por una línea fina. «Sin cerrar» y «Salud» son botones con su `aria-label` («Ver
   en Comparar, de más a menos»). El cambio de citas lleva su flecha y el color del panel; la salud usa sus colores
   sólo si hay alguno en riesgo.
7. **`use-count-up.ts`:** el conteo de la franja (research §3). Con «reducir movimiento», devuelve el valor al
   momento.
8. **`analytics-motion.css`** importado desde la página, o un bloque en `src/index.css` junto a los de hoy: los
   keyframes `analytics-grow-x`, `analytics-grow-y` y `analytics-enter`, las clases que los usan sólo dentro de
   `[data-entering]`, y el bloque de «reducir movimiento».

### Comparar (`compare-tab.tsx`)

9. **La barra de herramientas** en una fila (se parte en el celular): buscar, tipo, plan con sus cifras, «Ordenar por»
   y «Exportar CSV». «Mayor primero» queda como un botón pequeño junto a «Ordenar por», y el sentido también se
   invierte tocando el título de la columna.
10. **`compare-table.tsx`** (nuevo; reemplaza a `compare-ranking.tsx`): la tabla de research §5, con la fila de totales
    (`compareTotals`) cuando hay filtros, la nota de «Pocos datos» al pie, el título fijo al bajar y la columna del
    negocio fija al desplazarse de lado. Tocar una fila abre `BusinessAnalyticsSheet`, como hoy, y el foco vuelve a la
    fila al cerrarla.
11. **Se borran** `compare-ranking.tsx`, `compare-summary.tsx` y `charts/top-businesses-chart.tsx`. `compare-metrics.tsx`
    sigue con las mismas cifras y suma cuáles son columna fija.

### Mes a mes (`charts/months-tab.tsx`)

12. Fila de dos con la misma altura: «Citas por mes» e «Ingresos por mes» (las gráficas de hoy). Debajo, las cuatro
    tasas en una fila (`grid-cols-2 lg:grid-cols-4`); una tasa sin valores dice «Sin datos» con su motivo. Al final,
    **«Mes por mes»**: una tabla con una fila por mes; tocarla elige el mes (`onSelect`, como tocar la gráfica).
    La gráfica de «Negocios y pacientes» y los «Ver como tabla» se quitan.

### Por tipo de negocio (`types-tab.tsx`)

13. Fila de dos con la misma altura: **«Citas por tipo»** (reescribe `charts/category-share-chart.tsx` como barras
    horizontales con `pieSlices`: los 5 mayores y «Otros») y **«Demanda»** (`charts/demand-chart.tsx`, con su selector).
14. **`types-table.tsx`** (nuevo): la tabla de research §6 con `typeRows`, la explicación de «Pocos datos» una vez
    encima y las filas que se abren. Sale `CategoryCard`.

### Salud y ventas (`health-tab.tsx`)

15. **«Cómo están los negocios»** como una franja a lo ancho (barra partida, una línea por grupo, `reasonTally`,
    «Ninguno en riesgo») y debajo **«Listos para subir de plan»** en dos columnas (con `OwnerContact`, que pone sus
    botones al lado o debajo según el ancho). Debajo, **«En riesgo»** a lo ancho sólo si hay alguno. *(Al implementar:
    lado a lado dejaba un hueco; ver el reporte.)* El aviso de «con un mes, la salud es de hoy» sigue arriba. Se borra `charts/health-groups-chart.tsx`
    y la pestaña deja de usar `StatGrid` (lo siguen usando otras páginas).

### Uso y valor (`usage-tab.tsx`)

16. Fila `xl:grid-cols-[3fr_2fr]`: **«Adopción de cada función»** en dos columnas y **«Las citas del periodo»**
    (reescribe `charts/outcome-charts.tsx` como dos barras partidas con leyenda, cifras y %). Debajo, **«Para ventas»**
    en dos columnas con `salesLines` y, al final, las dos tablas con la columna del negocio fija.
17. **Se borra** `charts/donut-chart.tsx`: ya nadie la usa.

### Para todo

18. **Colores:** los de `useAnalyticsChartColors` (el del panel, sus tonos con `lightnessSteps` y el gris del periodo
    anterior) y `HEALTH_COLORS`; ningún color fijo fuera de esos. Las barras simples usan las variables del tema
    (`bg-primary`, sus tonos) para seguir el panel y el modo.
19. **Textos:** cada tarjeta con título y una línea; lo demás en una ayuda o al pie (research §9).
20. **La constitución 1.60.0** en los dos repos (arriba), con la fecha y la línea del cambio en el historial.

**No se hace:**
- cambiar cálculos, la foto, la API o el cron;
- la hoja del negocio (`BusinessAnalyticsSheet`), su gráfica ni la ficha del negocio;
- el Inicio del super admin ni sus gráficas;
- la propuesta B, el modo «informe» ni descargar en PDF;
- la beta.

## Estructura

```text
specs/066-rediseno-analitica/      (agenda-backend)
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── checklists/requirements.md

agenda-front/
├── src/pages/admin/admin-analytics-page.tsx        cambia
├── src/index.css                                   las animaciones de la analítica
├── scripts/check-analytics-view.ts                 nuevo (y en package.json)
└── src/features/admin/analytics/
    ├── analytics-view.ts                           nuevo
    ├── analytics-kpis.tsx                          nuevo
    ├── use-count-up.ts                             nuevo
    ├── compare-table.tsx                           nuevo
    ├── types-table.tsx                             nuevo
    ├── compare-tab.tsx, compare-metrics.tsx        cambian
    ├── types-tab.tsx, health-tab.tsx, usage-tab.tsx  cambian
    ├── charts/months-tab.tsx, demand-chart.tsx     cambian
    ├── charts/category-share-chart.tsx             pasa a barras
    ├── charts/outcome-charts.tsx                   pasa a barras partidas
    └── (se borran) compare-ranking.tsx, compare-summary.tsx, charts/top-businesses-chart.tsx,
        charts/health-groups-chart.tsx, charts/donut-chart.tsx
```

## Pruebas

- **Front:** `tsc`, lint, build, `npm audit` y los 21 `check:*`.
  - **`check:analytics-view`** (nuevo): las cinco funciones de `analytics-view.ts` con una foto de prueba (citas y
    cambio, «nuevo», varias monedas, online, sin cerrar, salud sin y con mes, totales filtrados, los motivos contados,
    las frases sin ceros y todas en cero, las filas de tipos con y sin pocos datos). Y reglas fijas: ninguna pestaña de
    la analítica importa `ChartTable` ni la dona; las animaciones de la analítica duran menos de 1 s y tienen su bloque
    de «reducir movimiento».
  - **`check:analytics-months`** sigue pasando (la dirección, los meses, `pieSlices`, `demandOf`).
- **Recorrido en local** (Playwright; base local con `analytics:refresh` sin el `.env`, API local y el build servido
  en local; [quickstart.md](./quickstart.md)). Chromium a 1440 px en claro y WebKit a 390 px en oscuro:
  - **CE-001:** en cada pestaña, la diferencia de alto entre tarjetas de una misma fila es de 24 px o menos;
  - **CE-002:** el alto de «Por tipo de negocio» frente al de hoy (hoy 2.025 px);
  - **CE-003:** ningún elemento se sale de la pantalla ni hay desplazamiento de lado en la página;
  - **CE-004:** la franja se ve entera sin bajar a 1440 × 900 en las cinco pestañas;
  - **CE-005 y CE-006:** las cifras de cada pestaña, sacadas del DOM, frente a las mismas del build de antes con la
    misma base;
  - **CE-007:** con `reducedMotion: "reduce"`, `document.getAnimations()` vacío al abrir cada pestaña; sin él, ninguna
    dura más de 1 s;
  - **CE-008:** `check:contrast` y capturas con los colores «Azul clásico» del panel, en claro y oscuro;
  - **CE-009:** el tiempo hasta ver la franja frente al de hoy, con la API 600 ms más lenta, como en la 056.
  - Teclado: recorrer la franja, las pestañas, ordenar por una columna y abrir una fila de tipo.
- **Las capturas** quedan en el scratchpad y no se suben al repo.

## Riesgos

- **La enmienda de la constitución** cambia una regla que vale también para lo que venga: se escribe sólo para la
  analítica del super admin.
- **Las gráficas de la librería dentro de pestañas ocultas** se miden al mostrarse; si al abrir la pestaña se ve un
  salto, se mantiene el alto fijo de hoy en su contenedor (ya lo tienen).
- **Muchos negocios en «Comparar»:** con 50 o más, el título fijo de la tabla y la columna fija se prueban con una
  foto de prueba más grande, simulada en el navegador sin tocar la base.
- **Quitar «Comparar por»:** quien lo buscaba encuentra «Ordenar por» en el mismo sitio, con las mismas cifras.
