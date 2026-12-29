# Especificación: la lista del día de los prospectos

**Carpeta**: `specs/079-lista-diaria-prospectos` (rama de trabajo: `dev`) · **Creada**: 2026-12-29

**Estado**: Aprobada por el dueño del producto (2026-12-29); publicada el mismo día (PR back #129, front #125)

**Repos**:
- **agenda-front:** la lista, su configuración y las reglas para elegir.
- **agenda-backend:** el aviso de la mañana. Migración 075.
- **La beta:** no lo lleva.

**Depende de**: los prospectos (specs 075, 076 y 078), publicados.

## Pedido

El dueño del producto, el 2026-12-29, preguntó si el backend podía enviar solo mensajes a los negocios para ofrecer el servicio. Se
le explicó el riesgo (WhatsApp bloquea los números que envían publicidad no pedida, y ese número también lleva los avisos de los
profesionales) y aprobó otra forma: el sistema prepara la lista de cada día y él envía cada mensaje.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Escribirles a los de hoy, uno por uno (Prioridad: P1)

1. **Dado** prospectos pendientes, **entonces** Prospectos muestra «Lista de hoy» con cuántos seguimientos y nuevos hay.
2. **Cuando** toca «Empezar», **entonces** ve un negocio a la vez con su mensaje, que puede cambiar.
3. **Cuando** toca «Abrir WhatsApp», **entonces** queda anotado como hasta ahora y aparece el siguiente.
4. **Cuando** toca «Saltar hoy», **entonces** pasa al siguiente y ese negocio vuelve mañana.
5. **Cuando** toca «No le interesa», **entonces** se cierra y no vuelve a salir.

### Historia 2 - El aviso de la mañana (Prioridad: P1)

1. **Dado** un día y una hora configurados, **entonces** llega un aviso: «8 prospectos para hoy», «5 seguimientos y 3 nuevos».
2. **Cuando** lo toca, **entonces** se abre la lista.
3. **Dado** que no hay nadie para hoy, **entonces** no llega nada.

### Historia 3 - Cambiar las cantidades y la hora (Prioridad: P2)

1. **En «Configurar» → «Lista del día»:** negocios al día, cuántos nuevos, si avisa, la hora y los días.

### Casos límite

- **Google no contesta:** el aviso se reintenta en cada pasada, hasta 4 horas después de la hora.
- **Los prospectos están en el Excel:** la lista funciona igual; el aviso sale sin cifras, porque la API no lee el Excel.
- **Sin ningún celular con los avisos activados:** llega por ntfy.
- **Dos negocios con el mismo celular:** sale uno solo.

## Requisitos *(obligatorio)*

- **RF-001:** el sistema nunca envía un mensaje a un prospecto: lo envía una persona.
- **RF-002:** primero los nuevos, por prioridad, con sus lugares reservados (5 de 10); después los seguimientos de hoy y atrasados. Si
  faltan nuevos, sus lugares son para los seguimientos. (Cambiado por el dueño el 2026-12-29: antes iban primero los seguimientos y, con
  10 pendientes, no entraba ningún nuevo.)
- **RF-003:** lo que ya se escribió hoy cuenta en el tope del día y en el de nuevos.
- **RF-004:** no salen los cerrados, los que no tienen un celular válido ni los que pidieron BAJA.
- **RF-005:** el aviso sale una vez al día y sólo lleva cifras.
- **RF-006:** las cifras del aviso y las de la pantalla salen de las mismas reglas.
- **RF-007:** las cantidades, la hora y los días se cambian en el panel. Al publicar: 10, 5, a las 9:00 de lunes a sábado.
- **RF-008:** ningún contacto en la base, en los registros ni en la actividad.

## Criterios de éxito *(obligatorio)*

- **CE-001:** escribirle al siguiente toma un toque, más el envío en WhatsApp.
- **CE-002:** del aviso a la lista, un toque.

## Fuera de alcance

La fase 3, detectar las respuestas y pasar solo a «Respondió»: el dueño lo decide después de usar la lista una semana.
