-- TALLE (opcional) para "Mi equipamiento".
-- Correr UNA vez en Supabase > SQL Editor, DESPUES de agregar-mi-equipamiento.sql.

alter table public.personal_gear add column if not exists size text;

-- La función de guardar cambia de forma (suma el talle): se reemplaza.
drop function if exists public.gear_save(uuid, text, text, text, text, text, integer, text);

create or replace function public.gear_save(
  p_id uuid,
  p_category text,
  p_name text,
  p_brand text,
  p_identifier text,
  p_condition text,
  p_quantity integer,
  p_ownership text,
  p_size text default null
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
      size = nullif(trim(coalesce(p_size, '')), ''),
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
      size = nullif(trim(coalesce(p_size, '')), ''),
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
        'size', nullif(trim(coalesce(p_size, '')), ''),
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
        size = d ->> 'size',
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

revoke all on function public.gear_save(uuid, text, text, text, text, text, integer, text, text) from public;
revoke all on function public.gear_review(uuid, boolean, text) from public;
grant execute on function public.gear_save(uuid, text, text, text, text, text, integer, text, text) to authenticated;
grant execute on function public.gear_review(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
