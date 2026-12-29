import { authorizeSuperAdmin, type RequestContext } from "../../core/context.ts";
import { isUuid, many, one, pool } from "../../core/db/pool.ts";
import { AppError } from "../../core/http/errors.ts";
import { DEFAULT_TIMEZONE } from "../../shared/lib/constants/app.ts";
import type { WhatsAppTeamChat, WhatsAppTeamConversation, WhatsAppTeamMessage, WhatsAppTeamMonth } from "../../shared/types/index.ts";
import { prepare, type QueuedMessage } from "./team-pass.ts";
import { maskPhone, normalizePhone } from "./team-phone.ts";

/**
 * Los mensajes del WhatsApp del equipo como un chat (spec 074), en /admin → WhatsApp: cada agenda con lo que se le envió
 * y lo que respondió este mes (la limpieza de la pasada borra lo del anterior). Sólo lectura y sólo el super admin; el número,
 * tapado. Los pacientes van a medias, como en el mensaje.
 */

/** Los mensajes más nuevos que trae una conversación. */
const CONVERSATION_LIMIT = 300;
/** De los que están en cola se arma el texto que saldría; con más, los demás van sin texto. */
const PREVIEW_LIMIT = 30;
/** Lo que se muestra del último mensaje en la lista. */
const LAST_TEXT_LENGTH = 200;

/** La respuesta automática a quien pidió BAJA no sale: en el chat no dice nada. */
const VISIBLE_SQL = `not (m.kind = 'reply' and m.status = 'skipped')`;
const MESSAGE_SQL = `m.id, case when m.kind = 'received' then 'in' else 'out' end as direction, m.kind, m.notice,
                     m.body as text, m.status, m.reason, m.data -> 'buttons' as buttons, coalesce(m.sent_at, m.created_at) as at`;

interface ChatRow {
  professionalId: string;
  professionalName: string;
  avatarUrl: string | null;
  businessId: string;
  businessName: string;
  enabled: boolean;
  userPhone: string | null;
  businessPhone: string | null;
  last: WhatsAppTeamMessage | null;
}

/** Las agendas de los negocios habilitados y las que tienen mensajes; con `professionalId`, sólo esa. */
async function loadChats(professionalId: string | null): Promise<WhatsAppTeamChat[]> {
  const [rows, optOuts] = await Promise.all([
    many<ChatRow>(
      pool,
      `select p.id as "professionalId", p.display_name as "professionalName", p.avatar_url as "avatarUrl",
              b.id as "businessId", b.name as "businessName", b.whatsapp_team and b.status = 'active' and p.is_active as enabled,
              u.phone as "userPhone", b.phone as "businessPhone", to_jsonb(last) as last
         from professionals p
         join businesses b on b.id = p.business_id
         left join users u on u.id = p.user_id
         left join lateral (select ${MESSAGE_SQL} from whatsapp_team_messages m
                             where m.professional_id = p.id and ${VISIBLE_SQL}
                             order by coalesce(m.sent_at, m.created_at) desc, m.id desc limit 1) last on true
        where ($1::uuid is null or p.id = $1::uuid)
          and (last.id is not null or (b.whatsapp_team and b.status = 'active' and p.is_active))
        order by last.at desc nulls last, b.name, p.display_name`,
      [professionalId],
    ),
    many<{ phone: string }>(pool, "select phone from whatsapp_team_opt_outs"),
  ]);
  const optedOut = new Set(optOuts.map((row) => row.phone));
  return rows.map(({ userPhone, businessPhone, last, ...chat }) => {
    const own = normalizePhone(userPhone);
    const phone = own ?? normalizePhone(businessPhone);
    return {
      ...chat,
      phone: phone ? maskPhone(phone) : null,
      toBusinessPhone: !own && phone !== null,
      optedOut: phone !== null && optedOut.has(phone),
      last: last && { ...last, text: last.text?.slice(0, LAST_TEXT_LENGTH) ?? null, at: new Date(last.at).toISOString() },
    };
  });
}

/** Los chats, el del último mensaje primero; los que todavía no tienen, al final. */
export async function teamChats(ctx: RequestContext): Promise<WhatsAppTeamChat[]> {
  authorizeSuperAdmin(ctx);
  return loadChats(null);
}

/** Los mensajes de este mes por día (spec 081), en la hora de Ecuador: los que salieron, los que fallaron y los que respondieron. */
export async function teamMonth(ctx: RequestContext): Promise<WhatsAppTeamMonth> {
  authorizeSuperAdmin(ctx);
  const month = `date_trunc('month', now() at time zone $1)`;
  const [days, people] = await Promise.all([
    many<WhatsAppTeamMonth["days"][number]>(
      pool,
      `with days as (select generate_series(${month}::date, (now() at time zone $1)::date, interval '1 day')::date as day),
            m as (
              select (coalesce(sent_at, created_at) at time zone $1)::date as day,
                     count(*) filter (where status = 'sent' and kind <> 'received')::int as sent,
                     count(*) filter (where status = 'failed')::int as failed,
                     count(*) filter (where kind = 'received')::int as received
                from whatsapp_team_messages
               where coalesce(sent_at, created_at) >= ${month} at time zone $1
               group by 1
            )
       select d.day as date, coalesce(m.sent, 0) as sent, coalesce(m.failed, 0) as failed, coalesce(m.received, 0) as received
         from days d left join m on m.day = d.day
        order by d.day`,
      [DEFAULT_TIMEZONE],
    ),
    one<Pick<WhatsAppTeamMonth, "reached" | "replied">>(
      pool,
      `select count(*) filter (where sent)::int as reached, count(*) filter (where sent and received)::int as replied
         from (select bool_or(status = 'sent' and kind <> 'received') as sent, bool_or(kind = 'received') as received
                 from whatsapp_team_messages
                where professional_id is not null and coalesce(sent_at, created_at) >= ${month} at time zone $1
                group by professional_id) people`,
      [DEFAULT_TIMEZONE],
    ),
  ]);
  return { days, ...people! };
}

/** Una conversación, del más viejo al más nuevo y lo que está en cola al final, con el texto que saldría ahora. */
export async function teamConversation(ctx: RequestContext, professionalId: string): Promise<WhatsAppTeamConversation> {
  authorizeSuperAdmin(ctx);
  const [chat] = isUuid(professionalId) ? await loadChats(professionalId) : [];
  if (!chat) throw new AppError("not_found", "No se encontró ese chat.");
  const rows = await many<WhatsAppTeamMessage & Omit<QueuedMessage, "kind" | "notice">>(
    pool,
    `select ${MESSAGE_SQL}, m.professional_id as "professionalId", m.appointment_id as "appointmentId", m.data, m.phone,
            false as old
       from whatsapp_team_messages m
      where m.professional_id = $1 and ${VISIBLE_SQL}
      order by m.status = 'pending' desc, coalesce(m.sent_at, m.created_at) desc, m.id desc
      limit ${CONVERSATION_LIMIT + 1}`,
    [professionalId],
  );
  const shown = rows.slice(0, CONVERSATION_LIMIT).reverse();
  let previews = 0;
  const messages: WhatsAppTeamMessage[] = [];
  for (const { professionalId: owner, appointmentId, data, phone, old, ...message } of shown) {
    if (message.status === "pending" && message.kind !== "received" && previews++ < PREVIEW_LIMIT) {
      const prepared = await prepare({ id: message.id, professionalId: owner, appointmentId, kind: message.kind, notice: message.notice, data, phone, old });
      message.text = typeof prepared === "string" ? null : prepared.text;
      if (typeof prepared !== "string" && prepared.buttons) message.buttons = prepared.buttons.map((button) => button.text);
    }
    messages.push(message);
  }
  return { chat, messages, truncated: rows.length > CONVERSATION_LIMIT };
}
