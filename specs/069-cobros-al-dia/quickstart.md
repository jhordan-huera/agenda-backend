# Cómo comprobarlo

1. **Entorno local propio:** PostgreSQL desechable, `migrate` y `seed --reset`, la API en 4100 y `vite preview` en 5273
   con `API_PROXY_TARGET=http://localhost:4100`. Nunca los puertos 4000, 5173 ni 3000, ni datos de producción.
2. **Como producción:** 2 negocios activos con día de pago 7 y 20, sus cobros de noviembre y diciembre pagados por
   transferencia, y 2 anulados de noviembre de negocios suspendidos.
   - Diciembre: «Todo al día», $29,98 cobrado, «El próximo cobro es el 7 ene.», «Próximos cobros» con los dos
     negocios ($14,99 cada uno, total $29,98) y «Cobrado en diciembre» al lado. Ningún «$0,00» en grande.
   - Noviembre: «Todo cobrado en noviembre», sin «Próximos cobros», con la línea de los 2 anulados.
3. **Con algo pendiente:** se sube un comprobante a un cobro. Vuelve la franja con «Por revisar» resaltado y las otras
   dos en «Nada»; al confirmarlo, vuelve «Todo al día» sin recargar.
4. **Con descuento:** se le da a un negocio una recomendación libre; su monto esperado baja y coincide con el del cobro
   que se crea ese día.
5. **Pruebas:** `npm run typecheck` y `node scripts/test.ts billing` en el backend; `npm run check:billing-board`,
   `tsc`, lint y build en el front.
6. **Recorrido:** 1440 × 900 en claro y 390 × 844 en oscuro, contraste AA y nada cortado.
