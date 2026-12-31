-- AGREGAR "MI EQUIPAMIENTO" (INDUMENTARIA Y E.P.P. DE CADA PERSONA)
-- Ejecutar en el SQL Editor de Supabase, después de tener corrido schema.sql
-- y agregar-permisos-usuario.sql.
--
-- Cada persona carga su propia indumentaria y E.P.P. Lo que carga, modifica
-- o quiere eliminar NO queda firme hasta que lo aprueba una persona con el
-- permiso "Aprobar equipamiento" (se da desde Administración). Si quien carga
-- ya es aprobador, sus propios cambios quedan firmes directamente.
--
-- Cómo está protegido: la base de datos NO deja que nadie modifique ni borre
-- filas directamente. Todos los cambios pasan por las funciones de más abajo
-- (gear_save, gear_request_delete, gear_cancel_pending, gear_review), que
-- verifican quién es quién. Así nadie puede saltearse la aprobación.
-- ============================================================

create table if not exists public.personal_gear (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in (
    'indumentaria_institucional', 'epp_estructural', 'epp_forestal', 'accesorios'
  )),
  name text not null,
  brand text,
  identifier text,
  condition text not null check (condition in ('bueno', 'regular', 'malo')),
  quantity integer not null default 1 check (quantity >= 1),
  ownership text not null check (ownership in ('propio', 'institucional')),
  -- true = ya fue aprobada alguna vez (está "firme").
  is_approved boolean not null default false,
  -- Solicitud pendiente de aprobación: 'alta' (prenda nueva), 'cambio'
  -- (modificación de una ya aprobada) o 'baja' (pedido de eliminarla).
  pending_action text check (pending_action in ('alta', 'cambio', 'baja')),
  -- Para 'cambio': los datos propuestos (category, name, brand, identifier,
  -- condition, quantity, ownership). Los datos vigentes siguen en las columnas.
  pending_data jsonb,
  -- Motivo del último rechazo (se muestra a la persona).
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists personal_gear_owner_idx
  on public.personal_gear(organization_id, owner_id);
create index if not exists personal_gear_pending_idx
  on public.personal_gear(organization_id) where pending_action is not null;

alter table public.personal_gear enable row level security;

-- ¿La persona logueada puede aprobar equipamiento? Es el mismo criterio que
-- usa la pantalla (lib/permissions.ts): si tiene permisos personalizados,
-- tiene que tener marcada la sección "equipamiento_aprobar"; si no los
-- personalizó, solo cuenta si es administrador.
create or replace function public.is_gear_approver()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active
      and (
        (p.allowed_sections is not null and 'equipamiento_aprobar' = any (p.allowed_sections))
        or (p.allowed_sections is null and p.role = 'admin')
      )
  );
$$;

-- VER: cada persona ve lo suyo; los aprobadores ven todo (de su organización).
drop policy if exists "personal_gear_read" on public.personal_gear;
create policy "personal_gear_read" on public.personal_gear
for select to authenticated
using (
  organization_id = public.current_profile_org_id()
  and (owner_id = auth.uid() or public.is_gear_approver())
);

-- CARGAR: cada persona solo puede cargar prendas a su nombre. Si no es
-- aprobadora, la prenda nace "pendiente de aprobación" (alta).
drop policy if exists "personal_gear_insert" on public.personal_gear;
create policy "personal_gear_insert" on public.personal_gear
for insert to authenticated
with check (
  organization_id = public.current_profile_org_id()
  and owner_id = auth.uid()
  and (
    public.is_gear_approver()
    or (
      is_approved = false
      and pending_action = 'alta'
      and pending_data is null
      and review_note is null
      and reviewed_by is null
    )
  )
);

-- Sin políticas de UPDATE ni DELETE a propósito: modificar o borrar solo se
-- puede con las funciones de abajo.

-- Valida los datos de una prenda (lo comparten las funciones).
create or replace function public.gear_validate(
  p_category text,
  p_name text,
  p_condition text,
  p_quantity integer,
  p_ownership text
) returns void
language plpgsql
as $$
begin
  if p_category not in ('indumentaria_institucional', 'epp_estructural', 'epp_forestal', 'accesorios') then
    raise exception 'Categoría inválida.';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Falta el nombre de la prenda.';
  end if;
  if p_condition not in ('bueno', 'regular', 'malo') then
    raise exception 'Estado inválido.';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'La cantidad tiene que ser 1 o más.';
  end if;
  if p_ownership not in ('propio', 'institucional') then
    raise exception 'Tiene que ser propio o institucional.';
  end if;
end;
$$;

-- GUARDAR (cambiar una prenda propia).
--  * Aprobador: el cambio queda firme directamente.
--  * Prenda todavía no aprobada (alta pendiente o rechazada): se corrige y
--    vuelve a quedar "pendiente de aprobación".
--  * Prenda ya aprobada: el cambio queda como "cambio pendiente"; los datos
--    vigentes no se tocan hasta que lo apruebe un aprobador.
create or replace function public.gear_save(
  p_id uuid,
  p_category text,
  p_name text,
  p_brand text,
  p_identifier text,
  p_condition text,
  p_quantity integer,
  p_ownership text
) returns void
language plpgsql
security definer set search_path = public
as $$
declare
  g public.personal_gear;
  me_name text;
begin
  select * into g from public.personal_gear
  where id = p_id and owner_id = auth.uid()
    and organization_id = public.current_profile_org_id();
  if not found then
    raise exception 'No se encontró esa prenda.';
  end if;

  perform public.gear_validate(p_category, p_name, p_condition, p_quantity, p_ownership);

  if public.is_gear_approver() then
    select full_name into me_name from public.profiles where id = auth.uid();
    update public.personal_gear set
      category = p_category,
      name = trim(p_name),
      brand = nullif(trim(coalesce(p_brand, '')), ''),
      identifier = nullif(trim(coalesce(p_identifier, '')), ''),
      condition = p_condition,
      quantity = p_quantity,
      ownership = p_ownership,
      is_approved = true,
      pending_action = null,
      pending_data = null,
      review_note = null,
      reviewed_by = auth.uid(),
      reviewed_by_name = me_name,
      reviewed_at = now(),
      updated_at = now()
    where id = p_id;
  elsif not g.is_approved then
    update public.personal_gear set
      category = p_category,
      name = trim(p_name),
      brand = nullif(trim(coalesce(p_brand, '')), ''),
      identifier = nullif(trim(coalesce(p_identifier, '')), ''),
      condition = p_condition,
      quantity = p_quantity,
      ownership = p_ownership,
      pending_action = 'alta',
      pending_data = null,
      review_note = null,
      updated_at = now()
    where id = p_id;
  else
    update public.personal_gear set
      pending_action = 'cambio',
      pending_data = jsonb_build_object(
        'category', p_category,
        'name', trim(p_name),
        'brand', nullif(trim(coalesce(p_brand, '')), ''),
        'identifier', nullif(trim(coalesce(p_identifier, '')), ''),
        'condition', p_condition,
        'quantity', p_quantity,
        'ownership', p_ownership
      ),
      review_note = null,
      updated_at = now()
    where id = p_id;
  end if;
end;
$$;

-- ELIMINAR una prenda propia.
--  * Aprobador, o prenda que nunca se aprobó: se borra directamente.
--  * Prenda aprobada: queda como "baja pendiente" hasta que la apruebe un
--    aprobador.
create or replace function public.gear_request_delete(p_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  g public.personal_gear;
begin
  select * into g from public.personal_gear
  where id = p_id and owner_id = auth.uid()
    and organization_id = public.current_profile_org_id();
  if not found then
    raise exception 'No se encontró esa prenda.';
  end if;

  if public.is_gear_approver() or not g.is_approved then
    delete from public.personal_gear where id = p_id;
  else
    update public.personal_gear set
      pending_action = 'baja',
      pending_data = null,
      review_note = null,
      updated_at = now()
    where id = p_id;
  end if;
end;
$$;

-- CANCELAR un cambio o una baja pendiente (la prenda sigue como estaba).
create or replace function public.gear_cancel_pending(p_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  update public.personal_gear set
    pending_action = null,
    pending_data = null,
    updated_at = now()
  where id = p_id
    and owner_id = auth.uid()
    and organization_id = public.current_profile_org_id()
    and is_approved
    and pending_action in ('cambio', 'baja');
  if not found then
    raise exception 'No hay nada para cancelar en esa prenda.';
  end if;
end;
$$;

-- APROBAR o RECHAZAR una solicitud pendiente (solo aprobadores).
create or replace function public.gear_review(
  p_id uuid,
  p_approve boolean,
  p_note text default null
) returns void
language plpgsql
security definer set search_path = public
as $$
declare
  g public.personal_gear;
  me_name text;
  d jsonb;
begin
  if not public.is_gear_approver() then
    raise exception 'No tenés permiso para aprobar equipamiento.';
  end if;

  select * into g from public.personal_gear
  where id = p_id
    and organization_id = public.current_profile_org_id()
    and pending_action is not null;
  if not found then
    raise exception 'Esa solicitud ya no está pendiente.';
  end if;

  select full_name into me_name from public.profiles where id = auth.uid();

  if p_approve then
    if g.pending_action = 'alta' then
      update public.personal_gear set
        is_approved = true,
        pending_action = null,
        pending_data = null,
        review_note = null,
        reviewed_by = auth.uid(),
        reviewed_by_name = me_name,
        reviewed_at = now(),
        updated_at = now()
      where id = p_id;
    elsif g.pending_action = 'cambio' then
      d := g.pending_data;
      update public.personal_gear set
        category = d ->> 'category',
        name = d ->> 'name',
        brand = d ->> 'brand',
        identifier = d ->> 'identifier',
        condition = d ->> 'condition',
        quantity = (d ->> 'quantity')::integer,
        ownership = d ->> 'ownership',
        pending_action = null,
        pending_data = null,
        review_note = null,
        reviewed_by = auth.uid(),
        reviewed_by_name = me_name,
        reviewed_at = now(),
        updated_at = now()
      where id = p_id;
    else
      -- baja aprobada: se elimina
      delete from public.personal_gear where id = p_id;
    end if;
  else
    -- Rechazo: una prenda nueva rechazada queda a la vista de la persona
    -- (con el motivo) para que la corrija o la borre; un cambio o una baja
    -- rechazados dejan la prenda como estaba.
    update public.personal_gear set
      pending_action = null,
      pending_data = null,
      review_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Rechazado'),
      reviewed_by = auth.uid(),
      reviewed_by_name = me_name,
      reviewed_at = now(),
      updated_at = now()
    where id = p_id;
  end if;
end;
$$;

-- Solo personas con sesión pueden usar las funciones.
revoke all on function public.is_gear_approver() from public;
revoke all on function public.gear_validate(text, text, text, integer, text) from public;
revoke all on function public.gear_save(uuid, text, text, text, text, text, integer, text) from public;
revoke all on function public.gear_request_delete(uuid) from public;
revoke all on function public.gear_cancel_pending(uuid) from public;
revoke all on function public.gear_review(uuid, boolean, text) from public;
grant execute on function public.is_gear_approver() to authenticated;
grant execute on function public.gear_validate(text, text, text, integer, text) to authenticated;
grant execute on function public.gear_save(uuid, text, text, text, text, text, integer, text) to authenticated;
grant execute on function public.gear_request_delete(uuid) to authenticated;
grant execute on function public.gear_cancel_pending(uuid) to authenticated;
grant execute on function public.gear_review(uuid, boolean, text) to authenticated;

-- Para que la pantalla se actualice sola cuando otra persona hace cambios.
do $$
begin
  begin
    alter publication supabase_realtime add table public.personal_gear;
  exception when duplicate_object then null;
  end;
end $$;

notify pgrst, 'reload schema';
