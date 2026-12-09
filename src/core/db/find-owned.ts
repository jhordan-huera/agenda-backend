import { AppError } from "../http/errors.ts";
import { isUuid, one, type Db } from "./pool.ts";

/**
 * Busca un registro garantizando que pertenece al negocio (aislamiento multi-tenant). Lo usan los módulos de
 * pacientes, servicios, citas y horarios.
 */
export async function findOwned<T>(db: Db, table: string, columns: string, businessId: string, id: string, notFound: string) {
  const row = isUuid(id)
    ? await one<T>(db, `select ${columns} from ${table} where id = $1 and business_id = $2`, [id, businessId])
    : null;
  if (!row) throw new AppError("not_found", notFound);
  return row;
}
