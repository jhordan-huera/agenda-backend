# Especificación: «Cobros» al día y los próximos cobros

**Carpeta**: `specs/069-cobros-al-dia` (rama de trabajo: `dev`) · **Creada**: 2026-12-22

**Estado**: Aprobada por el dueño del producto e implementada en `dev` (2026-12-22), sin publicar

**Repos**:
- **agenda-backend:** la lista de cobros devuelve también los próximos cobros. Sin migración.
- **agenda-front:** la página /admin → Cobros.
- **La beta:** no lo lleva.

**Depende de**: el rediseño de Cobros (spec 068) y el cobro de las mensualidades (spec 029), publicados. No cambia cómo
se crea un cobro, lo que ve el propietario, los emails ni el número del menú.

## Pedido

El dueño del producto, el 2026-12-22:

> solo tengo 2 negocios pero no me gusta como esta en el modulo de compras

Es /admin → Cobros. Se le mostraron dos propuestas: la A, «Todo al día» con los próximos cobros, y la B, un ajuste
visual. Eligió la A: «haz A».

**Cómo es hoy** (en local, con los mismos cobros que hay en producción: 2 negocios, los dos pagaron diciembre):
- arriba dice «$0,00 · Ninguno» tres veces, en letra grande; lo bueno (todo pagado, $29,98) pesa igual que los ceros;
- «Nada por revisar ni por cobrar.» parece un aviso de error;
- las 2 filas ocupan todo el ancho, con huecos grandes, y más de media pantalla queda vacía;
- cada fila repite «Por transferencia»;
- no dice quién paga después, cuándo ni cuánto.

**Para qué sirve:** con pocos negocios casi nunca hay nada pendiente. Lo útil es saber que todo está al día y qué
viene después.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Ver de un vistazo que todo está al día (Prioridad: P1)

**Por qué esta prioridad:** es lo que el dueño ve casi siempre y lo que no le gusta.

**Prueba independiente:** con los 2 negocios pagados, la página no muestra ningún «$0,00» en grande y lo primero que se
lee es «Todo al día» y lo cobrado en el mes.

1. **Dado** el mes actual sin nada por revisar, atrasado ni por pagar, **entonces** en lugar de las cuatro cifras sale
   una sola tarjeta con:
   - **«Todo al día»**, con una marca de visto bueno;
   - debajo, «Nadie debe nada.» y, si hay negocios que se cobran, la fecha del próximo cobro («El próximo cobro es el
     7 ene.»);
   - a la derecha (abajo en el celular), **lo cobrado en el mes**, en grande;
   - al pie, en letra pequeña: «Por revisar: nada · Atrasado: nada · Por pagar: nada».
2. **Dado** un mes pasado sin nada pendiente, **entonces** la tarjeta dice **«Todo cobrado en noviembre»** y lo cobrado
   en ese mes, sin la línea del próximo cobro.
3. **Dado** que en el mes no se cobró nada todavía, **entonces** el lugar del monto dice «Todavía nada» en gris, en
   lugar de «$0,00».
4. **Dado** la tarjeta, **entonces** nada en ella es un botón: las cifras en cero no filtran nada.
5. **Dado** la dirección con un estado que hoy está vacío (por ejemplo, «atrasados» desde el Resumen), **entonces** se
   abre igual la tarjeta «Todo al día».

### Historia 2 - Quién paga después, cuándo y cuánto (Prioridad: P1)

**Por qué esta prioridad:** es lo que hoy no se ve y lo que da sentido a la página cuando todo está al día.

**Prueba independiente:** con los 2 negocios, la sección muestra a cada uno con su próximo día de pago y su monto, y el
monto coincide al centavo con el que dirá su email de aviso.

1. **Dado** el mes actual, **entonces** hay una sección **«Próximos cobros»** con cada negocio que se cobra:
   - el nombre, con el enlace a su ficha;
   - su próximo día de pago y cuánto falta: «7 ene · en 16 días», «mañana» u «hoy»;
   - **el monto que se espera**: su mensualidad de hoy menos el descuento de las recomendaciones que tiene libres, la
     misma cuenta que el email de aviso de tres días antes;
   - si lleva descuento, una nota corta («con 1 recomendación»).
2. **Dado** la sección, **entonces** va ordenada por fecha, del más cercano al más lejano, y al pie dice el total que se
   espera, con una nota discreta: «Con las mensualidades de hoy».
3. **Dado** más de 5 negocios, **entonces** se ven los 5 más cercanos y «Ver los N», que muestra el resto. El total
   suma todos.
4. **Dado** que todo está al día, **entonces** en el computador «Próximos cobros» y «Cobrado en (el mes)» van lado a
   lado; en el celular, uno debajo del otro, primero «Próximos cobros».
5. **Dado** que hay algo pendiente, **entonces** «Próximos cobros» va debajo de la lista de cobros.
6. **Dado** un mes pasado, **entonces** la sección no sale.
7. **Dado** un negocio que ya tiene el cobro de este mes creado (pagado o pendiente), **entonces** su próximo cobro es
   el del mes siguiente.
8. **Dado** un negocio suspendido, en el plan gratuito, de cortesía o sin día de pago, **entonces** no sale, porque no
   se le cobra.

### Historia 3 - Cuando sí hay algo pendiente (Prioridad: P2)

**Por qué esta prioridad:** pasa unos días al mes; la pantalla de la spec 068 ya resuelve ese caso y sólo se pule.

**Prueba independiente:** con un comprobante por revisar, vuelve la franja de cuatro cifras de hoy; las que están en
cero se ven apagadas y la del comprobante resalta.

1. **Dado** algo por revisar, atrasado o por pagar, **entonces** vuelve la franja de cuatro cifras de la spec 068, con
   sus filtros.
2. **Dado** una cifra en cero en la franja, **entonces** dice «Nada» en gris, sin «$0,00» ni «Ninguno», y se puede
   tocar igual.
3. **Dado** que se resuelve lo último pendiente, **entonces** la franja da paso a la tarjeta «Todo al día» al momento,
   sin recargar.

### Historia 4 - Filas de cobrado más limpias (Prioridad: P3)

**Prueba independiente:** las filas de cobros pagados por transferencia no repiten «Por transferencia».

1. **Dado** un cobro pagado por transferencia, **entonces** la fila dice sólo «Pagado el 20 dic». El panel «Ver» sigue
   diciendo cómo se pagó.
2. **Dado** un cobro pagado sin comprobante, **entonces** la fila sigue diciendo cómo se pagó y su nota, porque es la
   excepción.

### Casos límite

- **Ningún negocio se cobra todavía:** no sale «Próximos cobros» y la tarjeta dice sólo «Nadie debe nada.».
- **Plataforma sin ningún cobro, pero con negocios que se cobran:** sigue el aviso de hoy («Todavía no hay cobros») y
  debajo «Próximos cobros», que dice cuándo llega el primero.
- **Un día de pago que es hoy y cuyo cobro todavía no se creó** (se crea durante el día): sale con «hoy».
- **El monto esperado en $0,00** porque las recomendaciones lo cubren: sale «$0,00 · cubierto con recomendaciones», y
  suma cero al total.
- **Un cambio de plan o de precio antes del día de pago:** la sección muestra el monto nuevo al volver a cargarse; el
  cobro lleva el que valga ese día, como hoy.
- **Nombres largos:** se cortan con puntos suspensivos sin empujar la fecha ni el monto.
- **Claro y oscuro,** y con los colores propios de cada super admin.

## Requisitos *(obligatorio)*

**Todo al día**
- **RF-001**: Si en la vista del mes no hay nada por revisar, atrasado ni por pagar, la página DEBE mostrar la tarjeta
  «Todo al día» (o «Todo cobrado en (el mes)» en uno pasado) en lugar de la franja de cuatro cifras.
- **RF-002**: La tarjeta DEBE mostrar lo cobrado en el mes como cifra principal, y los tres estados en cero en una sola
  línea pequeña que no filtra.
- **RF-003**: En el mes actual, la tarjeta DEBE decir la fecha del próximo cobro, si hay negocios que se cobran.
- **RF-004**: Si algo queda pendiente, DEBE volver la franja de la spec 068, con las cifras en cero en gris y «Nada».

**Próximos cobros**
- **RF-005**: En el mes actual, la página DEBE mostrar cada negocio que se cobra con su próximo día de pago, cuánto falta
  y el monto que se espera, ordenados por fecha.
- **RF-006**: El monto esperado DEBE calcularse como el del email de aviso: la mensualidad de hoy menos el descuento de
  las recomendaciones libres, sin reservarlas.
- **RF-007**: La sección DEBE mostrar el total esperado y aclarar que es con las mensualidades de hoy.
- **RF-008**: Con más de 5 negocios, DEBE mostrar los 5 más cercanos y dejar ver el resto.
- **RF-009**: Sólo DEBEN salir los negocios que generan cobros: activos, con propietario, con mensualidad y con día de
  pago.

**Las filas**
- **RF-010**: Las filas pagadas por transferencia NO DEBEN repetir el método; las pagadas sin comprobante, sí.

**Para todo**
- **RF-011**: Sólo el super admin DEBE ver los próximos cobros.
- **RF-012**: Todo lo de la spec 068 DEBE seguir igual cuando hay algo pendiente: los filtros, el panel, las acciones,
  el mes, la dirección y el número del menú.
- **RF-013**: DEBE funcionar a 390 px, en claro y en oscuro, con teclado y con lector de pantalla, con los colores, la
  letra y los íconos de la app, y sin animaciones nuevas.

### Entidades clave

No se guarda nada nuevo. El **próximo cobro** se calcula al pedir la página: el negocio, su próximo día de pago sin
cobro creado, la mensualidad de hoy, el descuento de las recomendaciones libres y el monto que resulta.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Con los 2 negocios pagados, la página no muestra ningún «$0,00» en la letra grande de las cifras (hoy, 3).
- **CE-002**: Con los 2 negocios, a 1440 × 900 se ve sin bajar la próxima fecha y el monto de cada negocio, y lo cobrado
  en el mes.
- **CE-003**: El monto esperado de cada negocio coincide al centavo con el del email de aviso de ese mes, también con
  descuento por recomendaciones.
- **CE-004**: A 390 × 844, la tarjeta «Todo al día» y el primer próximo cobro se ven sin bajar, y nada se corta ni se
  desplaza de lado.
- **CE-005**: Con algo pendiente, se cumplen los criterios de la spec 068 (al menos 8 cobros a la vista y 2 toques para
  confirmar).
- **CE-006**: Los textos cumplen el contraste AA en claro y en oscuro, también con otros colores de panel.

## Fuera de alcance

- Avisar o recordar el pago al propietario desde esta página.
- Ingresos esperados de más de un mes, gráficas o proyecciones.
- Cambiar el día de pago o el monto desde la sección (se sigue haciendo en la ficha del negocio).
- La pantalla de pago del propietario, los emails y el Resumen.

## Supuestos

- **Es el «Cobros» del super admin.** El dueño escribió «compras»; se le dijo que se entendía «Cobros» al mostrar las
  propuestas y eligió la A sin corregirlo.
- **«Nadie debe nada» en lugar de «Los 2 negocios pagaron diciembre»,** que decía la vista previa. Esa frase sólo es
  cierta si todos los días de pago del mes ya pasaron; un negocio que paga el 28 no debe nada el 22, pero tampoco pagó
  diciembre todavía.
- **El monto esperado es un cálculo,** no un cobro: no aparta las recomendaciones, que se toman el día del cobro, como
  hoy.
- **Todo en dólares,** como los precios de los planes.
