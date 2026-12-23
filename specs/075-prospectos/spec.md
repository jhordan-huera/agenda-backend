# Especificación: prospectos en el panel, guardados en un Excel

**Carpeta**: `specs/075-prospectos` (rama de trabajo: `dev`) · **Creada**: 2026-12-23

**Estado**: Publicada (2026-12-23, PR backend #113 y front #108)

**Repos**:
- **agenda-backend:** guarda y entrega el archivo, en el almacenamiento privado. Sin migración ni tablas.
- **agenda-front:** la página «Prospectos» del super admin, que lee y escribe el Excel.
- **La beta:** no lo lleva.

## Pedido

El dueño del producto, el 2026-12-23, después de buscar odontólogos y spas a quienes ofrecer Agenda360:

> como podemos hacer para que estos nuevo odontologos con los que debo contactarme me salgan el sistema y tener un
> historial ahi pero que tanto los contactos como el estado esten en un excel mas no en la base de dato

Se le mostró un dibujo y dos lugares para el archivo: (A) dentro del sistema o (B) Google Sheets. Eligió la A: «hazlo dentro
del sistema, prepara la spec y prográmalo».

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Ver a quién contactar y en qué va cada uno (Prioridad: P1)

**Prueba independiente:** al subir el Excel, la página muestra cada negocio con su estado y su próximo paso.

1. **Dado** que no hay archivo, **entonces** la página ofrece subir uno o empezar con uno vacío.
2. **Dado** un Excel, **entonces** se ve cada negocio con su tipo, zona, estado y próximo paso. Los que tocan hoy o están
   atrasados van primero.
3. **Entonces** se filtra por estado, y se busca por nombre, zona o tipo.
4. **Cuando** toca un negocio, **entonces** se abre su ficha en una ventana centrada, con su historial, lo más nuevo arriba.

### Historia 2 - Escribirle y que quede en el historial (Prioridad: P1)

1. **Cuando** toca «Escribirle por WhatsApp», **entonces** ve el mensaje ya escrito y lo puede cambiar. Al enviarlo se abre
   su propio WhatsApp con ese texto: el sistema no envía nada, ni usa el chip.
2. **Entonces** queda «Le escribí» en el historial y, si estaba «Por contactar», pasa a «Contactado».
3. **Cuando** anota algo (respondió, llamada, demostración o nota), **entonces** queda con la fecha de hoy.
4. **Cuando** cambia el estado, el próximo paso, su fecha o las notas, **entonces** se guarda en el Excel.
5. **Cuando** agrega un negocio, **entonces** es una fila nueva del Excel.

### Historia 3 - El Excel sigue siendo suyo (Prioridad: P1)

1. **Cuando** lo descarga, **entonces** es el mismo archivo, con sus formatos, sus columnas y sus otras hojas, y los cambios
   del panel.
2. **Cuando** sube uno, **entonces** reemplaza al del sistema, después de decirle cuántos negocios y anotaciones trae y cuáles
   del sistema le faltan.
3. **Dado** un archivo sin la hoja o las columnas que hacen falta, o con dos negocios del mismo nombre, **entonces** dice
   qué corregir y no lo guarda.

### Casos límite

- Dos pestañas o dos super admins: si alguien guardó antes, no se pisa. Avisa, recarga y se repite el cambio.
- Un estado escrito a mano que no está en la lista: se ve tal cual, y no se cambia solo.
- Un celular que no es válido: se ve, sin el botón de WhatsApp.
- Un historial de un negocio que ya no está en Prospectos: no se pierde; sigue en el Excel.

## Requisitos *(obligatorio)*

- **RF-001**: Sólo el super admin (403 a los demás).
- **RF-002**: Los contactos, los estados y el historial están sólo en el Excel: ninguna tabla nueva, ni datos de ellos en la
  actividad, que desde el 2026-12-23 no anota nada de los prospectos (spec 076, RF-006).
- **RF-003**: El archivo está en el almacenamiento privado, con las 20 últimas versiones.
- **RF-004**: Guardar sobre una versión vieja se rechaza (409).
- **RF-005**: El panel sólo cambia las celdas que tocó.
- **RF-006**: Hasta 1 MB, y sólo un Excel (.xlsx) de verdad.
- **RF-007**: Los datos de los negocios no van al repositorio, que es público: el modelo vacío sí.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Después de cambiar un estado, el Excel descargado lo tiene, y todo lo demás está igual.
- **CE-002**: Escribirle a un negocio y anotarlo toma tres toques.
- **CE-003**: Ningún cambio se pierde por tener dos pestañas abiertas.

## Fuera de alcance

- Enviar mensajes solos o en masa, y saber si contestó: eso se anota a mano.
- Buscar negocios desde el panel.
- Borrar un negocio desde el panel: se marca «No le interesa» o se quita en el Excel.
