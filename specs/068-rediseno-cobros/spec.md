# Especificación: Rediseño de «Cobros» del super admin («Tablero compacto»)

**Carpeta**: `specs/068-rediseno-cobros` (rama de trabajo: `dev`) · **Creada**: 2026-12-20

**Estado**: Aprobada por el dueño del producto e implementada en `dev` (2026-12-20), sin publicar

**Repos**:
- **agenda-backend:** la lista de cobros por mes y la suma en dólares de cada estado. Sin migración.
- **agenda-front:** la página /admin → Cobros.
- **La beta:** no lo lleva.

**Depende de**: el cobro de las mensualidades (spec 029) y los números del menú (spec 067), publicadas. No cambia cómo
se crea un cobro, lo que ve el propietario ni los emails.

## Pedido

El dueño del producto, el 2026-12-20:

> quiero ver como podemos hacer para mejorar el modulo de cobrar […] para mejorar ese modulo y que se vea bien

Se le mostraron dos propuestas: la A, «Tablero compacto», y la B, «Bandeja de revisión». Eligió la A: «me gusta el
tablero compacto, prepara la spec y el plan».

**Cómo es hoy** (revisado en local con 10 cobros de ejemplo):
- dice cuántos cobros hay en cada estado, pero no cuánto dinero suman;
- cada cobro es una tarjeta de 140 a 230 px de alto con el centro vacío: a 1440 × 900 se ven enteros 3 cobros pagados;
- la etiqueta «En revisión» o «Pagado» de cada tarjeta repite el filtro que ya está elegido;
- el comprobante se abre en otra pestaña, lejos del monto y de los botones;
- «Anulados» y «Rechazados» pesan lo mismo que lo que hay que resolver hoy;
- no se puede mirar un mes;
- en el celular, los filtros ocupan tres filas y los botones de cada cobro, dos.

**Para qué sirve:**
- saber de un vistazo cuánto falta por cobrar y cuánto ya entró;
- confirmar o rechazar un comprobante viéndolo junto al monto esperado;
- ver quién se atrasó sin buscarlo.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Cuánto dinero hay en cada estado (Prioridad: P1)

**Por qué esta prioridad:** es lo primero que se pregunta al abrir la página y hoy no tiene respuesta.

**Prueba independiente:** con cobros de ejemplo en todos los estados, las cuatro cifras coinciden con la suma hecha a
mano, y el número del menú con los de «Por revisar» más «Atrasado».

1. **Dado** /admin → Cobros, **entonces** arriba hay una franja con cuatro cifras, cada una con su monto y cuántos son:
   - **Por revisar:** los que tienen comprobante y esperan la decisión;
   - **Atrasado:** por pagar desde hace 5 días o más, como hoy;
   - **Por pagar:** los que siguen en plazo y los rechazados, que esperan otro comprobante;
   - **Cobrado:** lo confirmado en el mes elegido.
2. **Dado** que toca una cifra, **entonces** la lista muestra sólo esos cobros y la cifra queda marcada. Al tocarla otra
   vez, vuelve la lista completa.
3. **Dado** una cifra en cero, **entonces** dice «$0,00» y «Ninguno», y se puede tocar igual.
4. **Dado** un atraso, **entonces** su monto va en el color de aviso; con cero, en el color normal.
5. **Dado** que confirma o rechaza un cobro, **entonces** las cifras, la lista y el número del menú cambian al momento.

### Historia 2 - Una fila por cobro, primero lo que hay que resolver (Prioridad: P1)

**Por qué esta prioridad:** es la lista de trabajo.

**Prueba independiente:** con los 10 cobros de ejemplo, cada dato que hoy muestra una tarjeta se encuentra en su fila o
al abrirla.

1. **Dado** la lista completa, **entonces** los cobros salen en grupos, en este orden y sólo si tienen alguno:
   - **Necesitan tu revisión**, del día de pago más antiguo al más nuevo;
   - **Esperando el pago**, primero los atrasados y luego los demás, del más antiguo al más nuevo;
   - **Cobrado en (el mes)**, del último confirmado al primero.
2. **Dado** una fila, **entonces** muestra el negocio (con el enlace a su ficha), el día de pago, el estado en palabras,
   el monto y una sola acción a la vista:
   - por revisar: «Comprobante de ayer» y **«Revisar»**;
   - atrasado: «11 días de atraso» y **«Opciones»**;
   - en plazo: «Por pagar», cuándo pasa a atrasado, y **«Opciones»**;
   - rechazado: «Rechazado», que espera otro comprobante, y **«Opciones»**;
   - cobrado: cómo y cuándo se pagó, y **«Ver»**.
3. **Dado** un cobro de un mes distinto al elegido, **entonces** el día de pago lo deja claro («Vencía el 28 nov»).
4. **Dado** «Opciones», **entonces** ofrece «Pagado sin comprobante» y «Anular», con los mismos diálogos de hoy, y «Ver
   el comprobante rechazado» si lo hay.
5. **Dado** cobros anulados en el mes, **entonces** al pie hay una línea discreta, «1 anulado en diciembre», que los
   muestra al tocarla, con su motivo. No tienen cifra en la franja.
6. **Dado** que no hay nada por resolver, **entonces** lo dice en una línea («Nada por revisar ni por cobrar») y debajo
   sigue lo cobrado.

### Historia 3 - Revisar el comprobante y decidir en el mismo lugar (Prioridad: P1)

**Por qué esta prioridad:** es la tarea más frecuente y la que hoy obliga a ir y volver entre pestañas.

**Prueba independiente:** con un cobro en revisión, «Revisar» y «Confirmar pago» lo dejan pagado en dos toques, con el
comprobante a la vista y sin salir de la página.

1. **Dado** «Revisar», **entonces** se abre un panel lateral con:
   - el negocio, el mes y, en grande, **el monto que debe haber llegado**;
   - de dónde sale el monto, si hay descuento: la mensualidad y lo que restan las recomendaciones;
   - el comprobante, cuándo se subió y «Ver en grande»;
   - el motivo del rechazo anterior, si lo hubo;
   - **«Confirmar pago»** y **«Rechazar»**, y «Anular» con menos peso.
2. **Dado** un comprobante en foto, **entonces** se ve dentro del panel. **Dado** un PDF, o una foto que el navegador no
   sabe mostrar, **entonces** el panel lo dice y ofrece abrirlo en otra pestaña.
3. **Dado** «Confirmar pago», **entonces** el cobro queda pagado sin otra ventana de confirmación, el panel se cierra y
   al propietario le llega el email de hoy. El botón avisa de ese email antes de tocarlo.
4. **Dado** «Rechazar», **entonces** el mismo panel pide el motivo, con tres de un toque: «No llegó la transferencia»,
   «El monto no coincide» y «No se lee el comprobante». Tocar uno lo escribe y se puede editar; nada se envía hasta
   tocar «Rechazar y avisar». Se puede volver atrás sin perder lo escrito.
5. **Dado** que otra persona ya resolvió ese cobro, **entonces** lo dice y la lista se actualiza.
6. **Dado** «Ver» en un cobro pagado, **entonces** el mismo panel muestra el comprobante, cómo y cuándo se pagó, la nota
   y quién lo confirmó, sin botones de decisión.
7. **Dado** un comprobante que ya se borró (se guardan 3 meses), **entonces** el panel lo dice.

### Historia 4 - Mirar un mes (Prioridad: P2)

**Por qué esta prioridad:** sirve para cerrar el mes y responder «¿cuánto entró en noviembre?»; el trabajo diario se
hace en el mes actual.

**Prueba independiente:** con cobros de dos meses, al elegir el mes pasado salen sólo los suyos; al volver al actual,
reaparece todo lo pendiente.

1. **Dado** que abre la página, **entonces** el mes elegido es el actual y **lo pendiente sale siempre completo, también
   lo de meses anteriores**: una deuda de noviembre no se esconde en diciembre.
2. **Dado** un mes pasado, **entonces** salen lo confirmado en ese mes y lo que sigue sin pagarse de ese mes.
3. **Dado** un cobro de noviembre confirmado el 2 de diciembre, **entonces** cuenta en «Cobrado» de diciembre, que es
   cuando entró el dinero.
4. **Dado** el selector, **entonces** ofrece el mes actual y los meses anteriores que tienen algún cobro.
5. **Dado** la dirección con el estado y el mes, **entonces** sirve para volver atrás, recargar y compartirla. Las
   direcciones de hoy («atrasados», desde el Resumen) siguen abriendo lo mismo.

### Historia 5 - Lo mismo desde el celular (Prioridad: P2)

**Prueba independiente:** a 390 px se revisa y se confirma un cobro sin que nada se corte.

1. **Dado** el celular, **entonces** las cifras van en dos columnas, y cada cobro tiene el negocio y el monto arriba, y
   el estado y su acción abajo.
2. **Dado** «Revisar», **entonces** el panel ocupa la pantalla, con «Confirmar pago» y «Rechazar» siempre a la vista
   abajo aunque el comprobante sea alto.

### Casos límite

- **Ningún cobro todavía** (plataforma nueva): las cifras en cero y una línea que explica cuándo aparece el primero.
- **Un mes en la dirección que no existe o no tiene cobros:** se abre el mes actual.
- **Más de 200 cobros en la vista:** salen primero los pendientes y al pie dice cuántos faltan. Las cifras siempre
  suman todos.
- **El comprobante no carga:** el panel lo dice, con «Reintentar» y «Abrir en otra pestaña». Decidir sigue siendo
  posible.
- **Un cobro con descuento que queda en $0,00:** sale con su monto y no rompe las sumas.
- **Un negocio suspendido:** sus cobros sin pagar se anulan solos, como hoy, y salen en la línea de anulados.
- **Nombres largos:** se parten en dos líneas, sin empujar el monto ni el botón.
- **Claro y oscuro,** y con los colores propios de cada super admin.

## Requisitos *(obligatorio)*

**Las cifras**
- **RF-001**: La página DEBE mostrar «Por revisar», «Atrasado», «Por pagar» y «Cobrado», cada una con su monto total y
  su cantidad.
- **RF-002**: «Atrasado» DEBE seguir la regla de hoy (por pagar desde hace 5 días o más), y «Por revisar» más
  «Atrasado» del mes actual DEBE coincidir con el número del menú.
- **RF-003**: Los rechazados DEBEN contar en «Por pagar»; los anulados, en ninguna cifra.
- **RF-004**: Cada cifra DEBE filtrar la lista al tocarla y quitar el filtro al tocarla de nuevo.

**La lista**
- **RF-005**: Los cobros DEBEN ir en una fila cada uno, agrupados y en el orden de la historia 2.
- **RF-006**: Cada fila DEBE tener una sola acción a la vista; las demás, en «Opciones».
- **RF-007**: Los anulados del mes DEBEN verse desde una línea al pie, con su motivo.

**Revisar**
- **RF-008**: «Revisar» DEBE mostrar en el mismo lugar el monto esperado, su desglose, el comprobante y la decisión.
- **RF-009**: Las fotos DEBEN verse dentro del panel; los PDF DEBEN abrirse en otra pestaña.
- **RF-010**: «Confirmar pago» DEBE resolver el cobro sin otra ventana.
- **RF-011**: «Rechazar» DEBE pedir un motivo, ofrecer los tres de un toque y no enviar nada hasta confirmarlo.
- **RF-012**: Confirmar, rechazar, marcar pagado sin comprobante y anular DEBEN seguir haciendo lo de hoy: los mismos
  emails, los descuentos de referidos y la actividad.

**El mes**
- **RF-013**: Con el mes actual DEBE salir todo lo pendiente, de cualquier mes; con uno pasado, sólo lo pendiente de ese
  mes.
- **RF-014**: «Cobrado» DEBE sumar lo confirmado en el mes elegido, según la fecha en que se confirmó.
- **RF-015**: El estado y el mes DEBEN quedar en la dirección, y las direcciones de hoy DEBEN seguir funcionando.

**Para todo**
- **RF-016**: Sólo el super admin DEBE ver la página y sus cifras. Los comprobantes DEBEN seguir siendo privados, con
  enlaces de pocos minutos, y no guardarse en el aparato.
- **RF-017**: DEBE funcionar a 390 px, en claro y en oscuro, con teclado y con lector de pantalla. Ningún estado se dice
  sólo con color.
- **RF-018**: DEBE usar los colores del panel, la letra y los íconos de la app, sin animaciones nuevas.

### Entidades clave

No hay datos nuevos. Se usan los de hoy:
- **El cobro:** el negocio, el día de pago, el monto y su descuento, el estado, los motivos, cómo y cuándo se pagó, y
  quién lo revisó.
- **El comprobante:** el archivo, su tipo y cuándo se subió. Se borra a los 3 meses.

## Criterios de éxito *(obligatorio)*

- **CE-001**: A 1440 × 900 se ven al menos 8 cobros sin bajar (hoy, 3 pagados).
- **CE-002**: Confirmar un pago viendo el comprobante toma 2 toques y ninguna pestaña nueva (hoy, 3 toques y una pestaña).
- **CE-003**: A 390 × 844, el primer cobro empieza más arriba que hoy (372 px) y nada se corta ni se desplaza de lado.
- **CE-004**: Las cuatro cifras coinciden al centavo con la suma de los cobros, en el mes actual y en uno pasado.
- **CE-005**: Todo dato que hoy muestra una tarjeta sigue visible en su fila, en el panel o en la línea de anulados.
- **CE-006**: Tocar una cifra cambia la lista al instante, sin volver a cargar.
- **CE-007**: Los textos cumplen el contraste AA en claro y en oscuro, también con otros colores de panel.

## Fuera de alcance

- Recordarle el pago al propietario (por email o por WhatsApp) desde esta página.
- Buscar por nombre, exportar y gráficas por mes.
- Pagos parciales, saldos a favor, factura del SRI y cobro con tarjeta (siguen fuera desde la spec 029).
- La tarjeta «Por cobrar» de los negocios (spec 046) y la pantalla de pago del propietario.
- La tarjeta «Cobros de las mensualidades» del Resumen, que sólo conserva su enlace.

## Supuestos

- **Es el «Cobros» del super admin.** Se le dijo al mostrar las propuestas y lo aprobó sin cambiarlo.
- **«Cobrado» es por fecha de confirmación,** no por el mes de la mensualidad: responde cuánto entró ese mes y la cifra
  sube al confirmar.
- **Los PDF se abren aparte** porque la seguridad de la web no deja mostrar documentos de otro sitio dentro de la página.
  Las fotos sí están permitidas. No se afloja esa protección por esto.
- **Todo en dólares,** como los precios de los planes.
