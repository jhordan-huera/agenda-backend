# Especificación: Números de lo pendiente en el menú del super admin

**Carpeta**: `specs/067-numeros-del-menu` (rama de trabajo: `dev`) · **Creada**: 2026-12-20

**Estado**: Publicada (2026-12-20, PR backend #105 y front #99)

**Repos**: agenda-backend (la consulta, su prueba y esta spec) y agenda-front (el menú y la página Planes). Sin
migración. La beta no lo lleva por ahora.

## Pedido

El dueño del producto pidió, el 2026-12-20, sobre una captura del menú de /admin: «quiero que cuando haya … un pago o
algo pendiente me salga el 1 en cada módulo». Aprobó el plan ese mismo día.

## Qué cuenta cada página

| Página | Qué cuenta | Cuándo baja |
|---|---|---|
| Cobros | Comprobantes por revisar y mensualidades atrasadas | Al aprobar, rechazar, anular o marcar como pagado |
| Planes | Solicitudes de cambio de plan sin responder | Al aprobarlas o rechazarlas |
| Resumen | Descuentos por referidos ganados y sin aplicar | Al marcarlos como aplicados |

Las demás páginas no llevan número: en ellas no hay nada que espere una respuesta.

## Requisitos

- **RF-001:** el número sale al lado del nombre de la página, en el globito rojo de la campana. Con más de 9, «9+».
- **RF-002:** sin nada pendiente, no sale número.
- **RF-003:** baja al resolver lo pendiente, no al abrir la página.
- **RF-004:** las mensualidades que siguen en plazo no cuentan. Las cifras son las mismas que muestra cada página.
- **RF-005:** con el menú oculto, el globito va en la esquina del ícono y la ayuda dice qué es. En el celular sale en el
  menú.
- **RF-006:** se pone al día al abrir el panel, al volver a la pestaña, cada 3 minutos con la pestaña visible y al
  momento de resolver algo.
- **RF-007:** las solicitudes de plan sin responder también se aprueban o rechazan en Planes.
- **RF-008:** sólo lo ve el super admin, y la respuesta lleva cifras y nada más.
- **RF-009:** si la API no tiene la ruta o falla, el menú sale sin números y sin error.
- **RF-010:** el lector de pantalla dice qué hay («Cobros, 2 comprobantes por revisar y 1 mensualidad atrasada»).

## Fuera de alcance

El menú del panel de los negocios (por ejemplo, «Agenda» con las citas por cerrar). Se verá después, si el dueño lo pide.
