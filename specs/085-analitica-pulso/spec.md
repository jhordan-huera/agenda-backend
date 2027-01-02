# Especificación: el Pulso, la analítica en tres secciones

**Carpeta**: `specs/085-analitica-pulso` (rama de trabajo: `dev`) · **Creada**: 2027-01-01

**Estado**: Aprobada por el dueño del producto (2027-01-01: «me gusta el Pulso, hazlo así por favor»); terminada, sin publicar

**Repos**: agenda-backend (las cifras de cada día) y agenda-front (la página). **Cambia**: la página de las specs 066, 081 y 084.

## Pedido

«Dame mejorando toda la vista de la pantalla de analítica, quiero otro tipo de diseños». De seis maquetas eligió «Pulso»: fondo oscuro y una
sola gráfica grande.

## Escenarios *(obligatorio)*

1. **Cuando** abre Analítica, **entonces** ve el Resumen: cuatro cifras (ganado, registrados, atendidas y online) y la gráfica de la primera,
   acumulada día por día desde el inicio.
2. **Cuando** toca otra cifra, **entonces** la gráfica dibuja esa. **Cuando** pasa por encima, con el dedo o con las flechas, lee ese día.
3. **Cuando** toca un negocio, en la barra, en la tabla o en el selector, **entonces** todo queda con lo suyo.
4. **Cuando** elige «Todo», 30 días, 90 días o un mes, **entonces** vale para todo el Resumen.
5. **Cuando** abre «Negocios» o «Salud y uso», **entonces** encuentra lo que había en las otras cinco pestañas y las cifras clave.

## Requisitos

- **RF-001**: ninguna cifra de antes se pierde.
- **RF-002**: la línea termina en la cifra que se lee arriba, en cualquier periodo.
- **RF-003**: el Resumen va siempre en el oscuro de la paleta del panel, también con la pantalla en claro.
- **RF-004**: se mueve al abrir la sección, no al cambiar de cifra, de negocio o de día, y nunca con «reducir movimiento».
- **RF-005**: se maneja con el teclado y cabe de 280 a 2560 px.
- **RF-006**: sólo cuentas por negocio, nunca quién es cada paciente.
