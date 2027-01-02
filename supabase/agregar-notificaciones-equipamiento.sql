-- AVISO EN LA CAMPANITA: equipamiento por aprobar ("Mi equipamiento").
-- Cuando alguien carga, cambia o pide eliminar una prenda, les aparece un
-- aviso en la campanita SOLO a las personas que pueden aprobar equipamiento
-- (las que tienen tildado "Aprobar equipamiento de todos" en Administración;
-- por defecto, los admin).
--
-- Correr UNA vez en Supabase > SQL Editor, DESPUES de
-- agregar-notificaciones-sistema.sql y agregar-mi-equipamiento.sql.

-- A quién va dirigido el aviso. Vacío = como siempre (toda la organización).
alter table public.notifications add column if not exists audience text;

-- Leer: avisos generales + los de equipamiento solo si sos aprobador.
drop policy if exists "notifications_read" on public.notifications;
create policy "notifications_read" on public.notifications
for select to authenticated
using (
  organization_id = public.current_profile_org_id()
  and (
    audience is null
    or (audience = 'equipamiento_aprobar' and public.is_gear_approver())
  )
);

-- Insertar desde el navegador: solo avisos generales (los de equipamiento
-- los crea únicamente el sistema, con el trigger de abajo).
drop policy if exists "notifications_insert_own_org" on public.notifications;
create policy "notifications_insert_own_org" on public.notifications
for insert to authenticated
with check (
  organization_id = public.current_profile_org_id()
  and audience is null
);

-- Trigger: avisa cuando queda una solicitud nueva pendiente.
create or replace function public.notify_gear_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_what text;
begin
  if new.pending_action is null then
    return new;
  end if;

  -- Solo cuando la solicitud es nueva o cambió (no en cada edición menor).
  if tg_op = 'UPDATE'
     and old.pending_action is not distinct from new.pending_action
     and old.pending_data is not distinct from new.pending_data then
    return new;
  end if;

  select full_name into v_name from public.profiles where id = new.owner_id;

  v_what := case new.pending_action
    when 'alta' then 'Prenda nueva'
    when 'cambio' then 'Cambio'
    else 'Pide eliminarla'
  end;

  insert into public.notifications (organization_id, type, title, body, link, audience)
  values (
    new.organization_id,
    'equipamiento_pendiente',
    'Equipamiento por aprobar: ' || coalesce(v_name, 'Alguien'),
    v_what || ' — ' || new.name,
    '/mi-equipamiento',
    'equipamiento_aprobar'
  );
  return new;
end;
$$;

drop trigger if exists trg_notify_gear_pending on public.personal_gear;
create trigger trg_notify_gear_pending
after insert or update on public.personal_gear
for each row execute function public.notify_gear_pending();

notify pgrst, 'reload schema';
