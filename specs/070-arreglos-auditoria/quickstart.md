# Cómo comprobarlo: arreglos rápidos de la auditoría técnica

En local, con el PostgreSQL de pruebas de `scripts/test.ts` (no toca los puertos 4000, 5173 ni 3000):

```sh
npm run typecheck
npm run check:modules
node scripts/test.ts cron error-reports security telegram concurrency hardening admin
npm test
```

Qué mirar:
- `cron`: «el almacenamiento falla al borrar y la pasada termina» y su `cleanupFailures`.
- `error-reports`: «un rechazo sin manejar no tumba el proceso».
- `security`: «una cookie inventada no abre los 2 MB».
- `telegram`: «la clave equivocada 21 → 429».
- `concurrency`: «una gana y las demás 409».
