# Especificación: configurar los prospectos

**Carpeta**: `specs/078-prospectos-configurables` (rama de trabajo: `dev`) · **Creada**: 2026-12-23

**Estado**: Publicada el 2026-12-23 (PR back #119, front #115)

**Repos**:
- **agenda-backend:** dónde se guarda la configuración, sus reglas y la hoja de Google. Migración 073.
- **agenda-front:** la ventana «Configurar» y todo lo que usa esas listas.
- **La beta:** no lo lleva.

**Depende de**: los prospectos (specs 075 y 076), publicados.

## Pedido

El dueño del producto, el 2026-12-23, sobre la ficha de un prospecto:

> en el estado debe a ver tambien el estado de no respondio ojo todo esto debe estar parametricidao todo no quiero que nada se
> queme en el codigo procede por favor con eso

**Cómo era:** los estados, el próximo paso de cada uno y sus días, lo que se anota, las prioridades y los mensajes por
especialidad estaban escritos en el código del panel, en el de la hoja de Google y en la plantilla de Excel.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Marcar a quien no respondió (Prioridad: P1)

**Prueba independiente:** abrir un negocio contactado, elegir «No respondió» y guardar.

1. **Dado** un negocio, **cuando** abre la lista «Estado», **entonces** está «No respondió», después de «Contactado».
2. **Cuando** lo elige, **entonces** el próximo paso es «Escribirle por última vez», en 7 días. Se puede cambiar.
3. **Cuando** anota «No respondió» en «Anotar algo», **entonces** el estado cambia igual. A un interesado no lo devuelve atrás:
   sólo le pone el próximo paso.
4. **Cuando** después responde, **entonces** pasa a «Respondió».

### Historia 2 - Cambiar las listas sin tocar el código (Prioridad: P1)

**Prueba independiente:** en «Más opciones» → «Configurar», cambiarle el nombre a un estado y guardar.

1. **Dado** «Configurar», **entonces** hay cuatro partes: Estados, Anotar, Prioridad y Mensajes.
2. **En Estados:** agregar, quitar, ordenar y cambiar el nombre, el próximo paso, los días, el color en la hoja, si se resalta y
   si cierra; y con cuál entra un negocio nuevo.
3. **En Anotar:** qué se puede anotar y a qué estado pasa; también lo que se anota solo al escribirle.
4. **En Prioridad:** cuáles hay y en qué orden.
5. **En Mensajes:** el texto para cada especialidad y el de las demás, con `{nombre}` y `{remitente}`.
6. **Cuando** cambia un nombre, **entonces** cambia también en los negocios que lo tienen. El historial queda como se escribió.
7. **Dado** un estado o una prioridad con negocios, **entonces** no se puede quitar, y dice cuántos lo tienen.

### Historia 3 - La hoja de Google sigue al panel (Prioridad: P2)

1. **Dado** el código nuevo pegado en la hoja, **cuando** guarda la configuración, **entonces** la lista de la celda «Estado» y
   sus colores cambian en todas las pestañas. Los colores que puso el dueño en otras columnas siguen.
2. **Dado** el código anterior, **entonces** todo sigue funcionando, y la página ofrece «Actualizar la hoja» con los pasos. El
   enlace y la clave son los mismos.

### Casos límite

- **Un estado escrito a mano en la hoja** que no está en la lista: se ve igual y no se toca.
- **Se corta a mitad de guardar:** volver a guardar termina lo que faltó.
- **Un Excel que subió el dueño:** se leen sus datos, y sus listas internas no se cambian. El que se descarga sale con las de ahora.

## Requisitos *(obligatorio)*

- **RF-001:** «No respondió» está en el estado y en lo que se anota, con su próximo paso.
- **RF-002:** ninguna de esas listas ni los mensajes está en el código: viven en la base y se cambian en el panel.
- **RF-003:** los valores de antes se conservan al publicar; los mensajes, letra por letra.
- **RF-004:** un contacto hace avanzar en el orden de los estados y nunca retroceder.
- **RF-005:** lo que no tiene sentido no se guarda, y dice qué corregir.
- **RF-006:** sólo el super admin. Ningún contacto en la base, y nada en la actividad.
- **RF-007:** publicar no obliga a volver a pegar el código en la hoja.

Siguen fijos los títulos de las columnas y de las hojas: por ellos se encuentran los datos.

## Criterios de éxito *(obligatorio)*

- **CE-001:** marcar «No respondió» toma dos toques y guardar.
- **CE-002:** agregar un estado no necesita publicar nada.
- **CE-003:** después de publicar, todos los negocios tienen el mismo estado, prioridad y notas que antes.

## Supuestos

- «Llamada» y «Demostración» a quien falta contactar ahora lo pasan a «Contactado». Antes sólo le ponían el próximo paso.
- Pasar solo a «No respondió» después de unos días no se pidió: se marca a mano.
