# Reporte final: Rediseño de «Cobros» del super admin («Tablero compacto»)

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-20, PR backend #107 y front #101) · **Fecha**: 2026-12-20

**Repos**: los dos · **Migración**: No

## Resumen

/admin → Cobros muestra arriba cuánto dinero hay por revisar, atrasado, por pagar y cobrado en el mes; cada cifra filtra
la lista al tocarla. Cada cobro ocupa una fila, con lo que hay que resolver primero. «Revisar» abre un panel con el
comprobante, el monto que debe haber llegado y los botones para confirmar o rechazar con un motivo de un toque. Se puede
mirar cualquier mes; en el actual no se esconde ninguna deuda de antes.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Cuánto dinero hay en cada estado | P1 | Hecha | |
| H2 – Una fila por cobro | P1 | Hecha | |
| H3 – Revisar y decidir en el mismo lugar | P1 | Hecha | |
| H4 – Mirar un mes | P2 | Hecha | |
| H5 – Desde el celular | P2 | Hecha | En el celular el panel sube desde abajo (94 % de la pantalla), como los demás paneles de /admin |

## Comprobación

Todo en local: una base PostgreSQL desechable con la demo y 10 cobros de ejemplo en todos los estados, comprobantes de
verdad (foto vertical, foto horizontal, PDF y una HEIC que el navegador no abre), la API y el front compilado en puertos
propios (4100 y 5273). Recorrido con Playwright: Chromium a 1440 × 900 en claro y WebKit a 390 × 844 en oscuro. Las
capturas se revisaron y quedaron fuera del repo.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Cuatro cifras con monto y cantidad | Cumple | $58,48, $19,98, $29,98 y $39,98, iguales a la suma de los cobros de ejemplo |
| RF-002 – «Atrasado» a los 5 días; coincide con el menú | Cumple | El menú dice 4 (2 + 2) y baja a 3 al confirmar uno. `billing-month.test.ts`: «Por revisar» y «Atrasado» = `/admin/pending` |
| RF-003 – Rechazados en «Por pagar»; anulados en ninguna | Cumple | `check:billing-board` y el recorrido |
| RF-004 – Cada cifra filtra y se quita al tocarla otra vez | Cumple | Las cuatro, con `?estado=` y `aria-pressed`; también con el teclado |
| RF-005 – Filas agrupadas y en orden | Cumple | Recorrido y `billing-month.test.ts` (el orden de la API) |
| RF-006 – Una sola acción a la vista | Cumple | «Revisar», «Opciones» (3 opciones en un rechazado) o «Ver» |
| RF-007 – Anulados al pie, con su motivo | Cumple | «1 anulado en diciembre» se abre y muestra «Motivo: Cerró el consultorio» |
| RF-008 – Monto, desglose, comprobante y decisión juntos | Cumple | Captura del panel: $18,49, «Mensualidad $19,99», «1 recomendación −$1,50» y la foto |
| RF-009 – Fotos dentro, PDF aparte | Cumple | La foto se decodifica dentro del panel; el PDF y la HEIC ofrecen abrirse en otra pestaña |
| RF-010 – Confirmar sin otra ventana | Cumple | Queda pagado con «Revisar» y «Confirmar pago» |
| RF-011 – Rechazar con motivo, sin enviar antes de confirmar | Cumple | Sin motivo no envía; un motivo de un toque se edita; «Volver» conserva lo escrito; nada en la base hasta «Rechazar y avisar» |
| RF-012 – Las acciones hacen lo de siempre | Cumple | Email `billing_paid` y `billing_rejected` en cola, entrada en la actividad; «Pagado sin comprobante» con su nota y «Anular» probados. Sin cambios en esas rutas |
| RF-013 – Mes actual con lo pendiente de antes; uno pasado, sólo lo suyo | Cumple | `billing-month.test.ts` con la fecha fija; recorrido con noviembre |
| RF-014 – «Cobrado» por fecha de confirmación | Cumple | `billing-month.test.ts`: el 28 de febrero a las 23:30 de Ecuador es de febrero y a las 00:30 del 1 de marzo, de marzo |
| RF-015 – Dirección con estado y mes; las de antes funcionan | Cumple | Recargar conserva el mes; `?estado=atrasados` y `?estado=rechazados` abren lo que toca; un mes que no existe abre el actual |
| RF-016 – Sólo el super admin; comprobantes privados | Cumple | Un propietario, 403. Enlace firmado de 5 minutos con `no-referrer`; el service worker no lo guarda (la página se probó con él bloqueado, como siempre: no guarda imágenes de la API) |
| RF-017 – 390 px, claro y oscuro, teclado y lector | Cumple | Nada se sale a 390 px, ni con un nombre de 62 letras. El foco vuelve a su fila al cerrar, pasa a la siguiente al resolver y entra en «Anular». Cada estado va en palabras, el punto de color sólo acompaña |
| RF-018 – Colores, letra e íconos de la app, sin animaciones nuevas | Cumple | Sólo los tokens del tema; la franja es la misma pieza de la analítica, sin conteo |
| CE-001 – 8 cobros o más a la vista a 1440 × 900 | Cumple (medido: 8; antes, 3) | Filas de 60 px |
| CE-002 – Confirmar en 2 toques, sin pestaña nueva | Cumple (medido) | Antes, 3 toques y una pestaña |
| CE-003 – A 390 px el primer cobro sube y nada se corta | Cumple (medido: 362 px; antes, 372) | WebKit, oscuro |
| CE-004 – Cifras al centavo, mes actual y pasado | Cumple | Recorrido (diciembre y noviembre) y `billing-month.test.ts`, que suma cada estado y lo compara |
| CE-005 – Todo dato de las tarjetas sigue visible | Cumple | Descuento, motivos, nota, quién y cuándo, en la fila o en el panel |
| CE-006 – Tocar una cifra, al instante y sin cargar | Cumple | El recorrido cuenta las peticiones a la API al tocar cada cifra y al quitarla: ninguna. Se filtra lo que ya está en la pantalla |
| CE-007 – Contraste AA, claro y oscuro, otros colores | Cumple | 135 textos medidos en cada caso (lista, anulados, panel, rechazo y «Anular»), con los colores de Agenda360 y «Azul clásico» |

**Pruebas automáticas**: backend, `typecheck`, `check:modules` (informe, sin avisos nuevos) y `npm test`: pasan las 90 suites, incluida la nueva `billing-month`. Se corrieron en tres tandas, porque una sola se pasaba del tiempo que tengo para un comando: 77 en la primera y las 13 restantes en otras dos. `push-notices` y `telegram` fallaron una vez con la máquina cargada por el recorrido, y las dos pasaron enteras al repetirlas solas.
Front, `tsc`, lint, build y las 22 `check:*`, con la nueva `check:billing-board`. La franja de la analítica, idéntica en
HTML y en píxeles a la de antes, a 1440 y a 390 px.

## Cambios respecto al plan

- **Las pruebas del mes van en `tests/billing-month.test.ts`**, una suite nueva, y no en `billing.test.ts`: necesitan la
  tabla de cobros vacía y la fecha fija, y `billing.test.ts` ya pasa de mil líneas.
- **El panel mide 512 px de ancho**, no 448: la foto se ve más grande y la fecha del comprobante cabe junto a «Ver en
  grande».
- **Los errores al confirmar o rechazar se dicen dentro del panel**, no en un aviso flotante, que tapaba los botones para
  reintentar. Por lo mismo, al abrir un cobro se quita el aviso del anterior («Pago confirmado»).
- **Contraste:** el estilo rojo de botón de toda la app queda en 3,8:1 en el modo oscuro. En «Rechazar y avisar» y «Anular
  el cobro» va sin el fondo rojo, con 4,5:1 o más. El resto de la app no se tocó (ver pendientes).
- **En el celular,** las cifras y los márgenes van un poco más juntos para que la lista empiece antes que la de hoy.
- **`BillingStatusBadge`** perdió la variante «Atrasado», que sólo usaba la página de antes.

## Pendientes y riesgos

- **Confirmar no pide otra ventana** (decisión del dueño): un pago confirmado por error no se deshace desde la app.
- **Fuera de esta función:** el botón rojo de la app (`variant="destructive"`) queda en 3,8:1 en el modo oscuro en otras
  pantallas. Arreglarlo cambia todos los botones de borrar y anular, así que va aparte si el dueño lo pide.
- **`push-notices.test.ts` y `telegram.test.ts`** fallaron una vez cada una con la máquina cargada por el recorrido (Telegram, en
  los avisos de una cita nueva), y pasaron al repetirlas solas. Ninguna pasa por Cobros.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | 9189561 | Spec 068: «Cobros» del super admin como «Tablero compacto». |
| agenda-backend | el de este reporte | Spec 068: la API de «Cobros» suma el dinero por estado y filtra por mes. |

## Cómo publicarlo

1. Sin migración ni variables nuevas: no hay pasos previos del dueño del producto.
2. PR `dev` → `main` primero en agenda-backend; cuando la API esté publicada, en agenda-front. La API nueva sigue
   respondiendo como antes al front de hoy.
3. Después: abrir /admin → Cobros y ver que las cifras coinciden con el número del menú.

## Texto para el PR

Spec 068: «Cobros» del super admin como «Tablero compacto»: cuánto hay por revisar, atrasado, por pagar y cobrado; una fila
por cobro; el comprobante y la decisión en un panel; y la vista por mes. Sin migración; primero el backend. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/068-rediseno-cobros/reporte.md
