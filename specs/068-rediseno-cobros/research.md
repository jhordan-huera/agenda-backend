# Decisiones técnicas: Rediseño de «Cobros» del super admin

## 1. Qué muestra cada mes

- **Decisión:** con el mes actual, todo lo pendiente de cualquier mes más lo confirmado y lo anulado en el mes. Con uno
  pasado, lo pendiente cuyo día de pago cae en ese mes más lo confirmado y lo anulado en él.
- **Por qué:** si el mes filtrara todo, una deuda de noviembre desaparecería en diciembre y la página no coincidiría con
  el número del menú (spec 067), que cuenta todos los meses.
- **Descartado:** que el mes cambie sólo «Cobrado». Al elegir noviembre seguiría saliendo lo de diciembre, y el selector
  parecería no funcionar.

## 2. A qué mes pertenece un cobro pagado

- **Decisión:** al de `paid_at`, en la zona del negocio.
- **Por qué:** responde cuánto dinero entró, y la cifra sube en el momento de confirmar. Con el día de pago, un cobro del 28 de
  noviembre confirmado el 2 de diciembre saldría de la vista sin sumar en ninguna cifra visible.
- **Los anulados** van por `updated_at`: anular es el último cambio posible de un cobro.

## 3. Una ruta o dos

- **Decisión:** la misma `GET /admin/billing`, con `month` opcional. La respuesta sólo suma campos: no quita ni cambia ninguno.
- **Por qué:** la API y el front se publican por separado; así el front de hoy sigue funcionando entre una publicación y
  la otra, y no queda una ruta vieja por borrar.
- **Descartado:** `GET /admin/billing/board`. Duplicaría la consulta de los cobros y sus cifras.

## 4. Filtrar en la API o en el navegador

- **Decisión:** la API manda la vista entera del mes (hasta 200 cobros, los pendientes primero) y el navegador filtra.
- **Por qué:** tocar una cifra responde al instante (CE-006) y hay una petición en lugar de una por filtro. Con un cobro
  por negocio al mes, 200 sobra por mucho tiempo.
- Las cifras salen de la base, no de la lista: siguen bien aunque se llegue al tope.

## 5. Cómo se ve el comprobante

- **Decisión:** la foto, con `<img>` y el enlace firmado. El PDF, en otra pestaña.
- **Por qué:** la CSP del front ya permite imágenes del almacenamiento (`img-src`), pero no documentos dentro de la página
  (`frame-src`). Abrirla para los PDF afloja una protección para todo el sitio, también para las páginas de pacientes.
- **HEIC** (fotos de iPhone) sólo lo muestra Safari: si la imagen falla, sale el mismo aviso que con el PDF.
- **Privacidad:** la API responde con `no-store`, el service worker no guarda imágenes de otros sitios y la etiqueta lleva
  `referrerPolicy="no-referrer"`.

## 6. Confirmar sin otra ventana

- **Decisión:** «Confirmar pago» en el panel resuelve el cobro.
- **Por qué:** «Revisar» ya es el paso previo y muestra el negocio, el monto y el comprobante, que es más de lo que decía la
  ventana de hoy. Siguen siendo los dos toques de la spec 029 (CE-002).
- **«Pagado sin comprobante» y «Anular»** conservan su diálogo: piden una nota o un motivo.

## 7. El rechazo

- **Decisión:** una segunda vista del mismo panel. Los tres motivos escriben el texto del campo, que se puede editar.
- **Por qué:** el motivo le llega al propietario por email, así que se lee antes de enviarlo. Una ventana encima del panel
  daría problemas de foco y taparía el comprobante.
- Los tres textos cumplen la validación de hoy (de 3 a 300 caracteres).

## 8. La franja de cifras

- **Decisión:** sacar la celda y la rejilla de `analytics-kpis.tsx` a `features/admin/figure-strip.tsx`.
- **Por qué:** es el mismo diseño que el dueño aprobó en la spec 066; copiarlo dejaría dos versiones que se separan.
- El conteo animado se queda en la analítica: la constitución lo permite sólo ahí.
