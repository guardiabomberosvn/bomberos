"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { hasSectionAccess } from "@/lib/permissions";
import { exportToExcel } from "@/lib/export";
import {
  GEAR_CATEGORY_LABELS,
  GEAR_CONDITION_LABELS,
  GEAR_OWNERSHIP_LABELS,
  type GearCategory,
  type GearCondition,
  type GearFields,
  type GearOwnership,
  type PersonalGear,
} from "@/lib/types";

const CATEGORIES: GearCategory[] = [
  "indumentaria_institucional",
  "epp_estructural",
  "epp_forestal",
  "accesorios",
];
const CONDITIONS: GearCondition[] = ["bueno", "regular", "malo"];
const OWNERSHIPS: GearOwnership[] = ["institucional", "propio"];

const CONDITION_STYLES: Record<GearCondition, string> = {
  bueno: "border-green-200 bg-green-50 text-green-800",
  regular: "border-yellow-300 bg-yellow-50 text-yellow-800",
  malo: "border-red-200 bg-red-50 text-red-800",
};

// Campos que se comparan para mostrar qué cambió en un "cambio pendiente".
const FIELD_LABELS: [keyof GearFields, string][] = [
  ["category", "Categoría"],
  ["name", "Prenda"],
  ["brand", "Marca"],
  ["identifier", "Identificación"],
  ["size", "Talle"],
  ["condition", "Estado"],
  ["quantity", "Cantidad"],
  ["ownership", "Propiedad"],
];

function fieldText(fields: GearFields, key: keyof GearFields): string {
  switch (key) {
    case "category":
      return GEAR_CATEGORY_LABELS[fields.category];
    case "condition":
      return GEAR_CONDITION_LABELS[fields.condition];
    case "ownership":
      return GEAR_OWNERSHIP_LABELS[fields.ownership];
    case "quantity":
      return String(fields.quantity);
    case "name":
      return fields.name;
    case "brand":
      return fields.brand || "—";
    case "identifier":
      return fields.identifier || "—";
    case "size":
      return fields.size || "—";
  }
}

function changedFields(current: GearFields, next: GearFields) {
  return FIELD_LABELS.filter(([key]) => fieldText(current, key) !== fieldText(next, key)).map(
    ([key, label]) => ({ label, from: fieldText(current, key), to: fieldText(next, key) })
  );
}

function toFields(g: PersonalGear): GearFields {
  return {
    category: g.category,
    name: g.name,
    brand: g.brand,
    identifier: g.identifier,
    size: g.size,
    condition: g.condition,
    quantity: g.quantity,
    ownership: g.ownership,
  };
}

function formatDate(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Formulario de una prenda (alta y edición)
// ---------------------------------------------------------------------------
interface GearFormValues {
  category: GearCategory;
  name: string;
  brand: string;
  identifier: string;
  size: string;
  condition: GearCondition;
  quantity: string;
  ownership: GearOwnership;
}

const emptyForm: GearFormValues = {
  category: "epp_estructural",
  name: "",
  brand: "",
  identifier: "",
  size: "",
  condition: "bueno",
  quantity: "1",
  ownership: "institucional",
};

function formFromFields(f: GearFields): GearFormValues {
  return {
    category: f.category,
    name: f.name,
    brand: f.brand ?? "",
    identifier: f.identifier ?? "",
    size: f.size ?? "",
    condition: f.condition,
    quantity: String(f.quantity),
    ownership: f.ownership,
  };
}

function GearForm({
  initial,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: GearFormValues;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: GearFormValues) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<GearFormValues>(initial);
  const set = <K extends keyof GearFormValues>(key: K, value: GearFormValues[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const inputClass = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm";
  const labelClass = "mb-1 block text-xs font-medium text-neutral-600";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(form);
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Categoría</label>
          <select
            value={form.category}
            onChange={(e) => set("category", e.target.value as GearCategory)}
            className={inputClass}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {GEAR_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>Nombre de la prenda o equipo</label>
          <input
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Ej: Casco, Botas, Chaquetón"
            required
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Marca</label>
          <input
            value={form.brand}
            onChange={(e) => set("brand", e.target.value)}
            placeholder="Opcional"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Identificación (número, serie)</label>
          <input
            value={form.identifier}
            onChange={(e) => set("identifier", e.target.value)}
            placeholder="Opcional"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Talle (solo si corresponde, ej. calzado)</label>
          <input
            value={form.size}
            onChange={(e) => set("size", e.target.value)}
            placeholder="Opcional"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Estado</label>
          <select
            value={form.condition}
            onChange={(e) => set("condition", e.target.value as GearCondition)}
            className={inputClass}
          >
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {GEAR_CONDITION_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Cantidad</label>
            <input
              type="number"
              min={1}
              value={form.quantity}
              onChange={(e) => set("quantity", e.target.value)}
              required
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Es</label>
            <select
              value={form.ownership}
              onChange={(e) => set("ownership", e.target.value as GearOwnership)}
              className={inputClass}
            >
              {OWNERSHIPS.map((o) => (
                <option key={o} value={o}>
                  {GEAR_OWNERSHIP_LABELS[o]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50"
        >
          {busy ? "Guardando…" : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ConditionBadge({ condition }: { condition: GearCondition }) {
  return (
    <span
      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${CONDITION_STYLES[condition]}`}
    >
      {GEAR_CONDITION_LABELS[condition]}
    </span>
  );
}

// Etiqueta de aprobación de una prenda.
function ApprovalBadge({ gear }: { gear: PersonalGear }) {
  let text = "Aprobado";
  let style = "border-green-200 bg-green-50 text-green-800";
  if (!gear.is_approved && gear.pending_action === "alta") {
    text = "Pendiente de aprobación";
    style = "border-yellow-300 bg-yellow-50 text-yellow-800";
  } else if (!gear.is_approved) {
    text = "Rechazada";
    style = "border-red-200 bg-red-50 text-red-800";
  } else if (gear.pending_action === "cambio") {
    text = "Cambio pendiente de aprobación";
    style = "border-yellow-300 bg-yellow-50 text-yellow-800";
  } else if (gear.pending_action === "baja") {
    text = "Baja pendiente de aprobación";
    style = "border-orange-300 bg-orange-50 text-orange-800";
  }
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}>
      {text}
    </span>
  );
}

type Tab = "mio" | "pendientes" | "todos";

function MiEquipamientoContent() {
  const { profile } = useAuth();
  const isApprover = !!profile && hasSectionAccess(profile, "equipamiento_aprobar");

  const [rows, setRows] = useState<PersonalGear[]>([]);
  const [people, setPeople] = useState<Record<string, { name: string; legajo: string | null }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("mio");
  const [busy, setBusy] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  // Filtros de "Fichas de todos"
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<GearCategory | "todas">("todas");

  const load = async () => {
    const { data, error: loadError } = await supabase
      .from("personal_gear")
      .select("*")
      .order("name");
    if (loadError) setError(loadError.message);
    setRows((data as PersonalGear[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const channel = supabase
      .channel("personal-gear")
      .on("postgres_changes", { event: "*", schema: "public", table: "personal_gear" }, () =>
        load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Los aprobadores necesitan los nombres para saber de quién es cada prenda.
  useEffect(() => {
    if (!isApprover) return;
    supabase
      .from("profiles")
      .select("id, full_name, legajo")
      .then(({ data }) => {
        const map: Record<string, { name: string; legajo: string | null }> = {};
        (data ?? []).forEach((p: { id: string; full_name: string; legajo: string | null }) => {
          map[p.id] = { name: p.full_name, legajo: p.legajo };
        });
        setPeople(map);
      });
  }, [isApprover]);

  const mine = useMemo(
    () => rows.filter((r) => r.owner_id === profile?.id),
    [rows, profile?.id]
  );
  const pending = useMemo(() => rows.filter((r) => r.pending_action !== null), [rows]);
  const pendingMineCount = mine.filter((r) => r.pending_action !== null).length;

  const personName = (id: string) => people[id]?.name ?? "Persona";

  // --- Acciones -------------------------------------------------------------
  const parseForm = (values: GearFormValues) => {
    const quantity = parseInt(values.quantity, 10);
    if (!values.name.trim()) {
      setError("Falta el nombre de la prenda.");
      return null;
    }
    if (!Number.isFinite(quantity) || quantity < 1) {
      setError("La cantidad tiene que ser 1 o más.");
      return null;
    }
    return {
      category: values.category,
      name: values.name.trim(),
      brand: values.brand.trim() || null,
      identifier: values.identifier.trim() || null,
      size: values.size.trim() || null,
      condition: values.condition,
      quantity,
      ownership: values.ownership,
    };
  };

  const handleAdd = async (values: GearFormValues) => {
    if (!profile) return;
    setError(null);
    setInfo(null);
    const fields = parseForm(values);
    if (!fields) return;
    setBusy(true);
    const { error: insertError } = await supabase.from("personal_gear").insert({
      organization_id: profile.organization_id,
      owner_id: profile.id,
      ...fields,
      is_approved: isApprover,
      pending_action: isApprover ? null : "alta",
    });
    setBusy(false);
    if (insertError) {
      setError(insertError.message);
      return;
    }
    setShowAdd(false);
    setInfo(
      isApprover
        ? "Prenda guardada."
        : "Prenda cargada. Queda pendiente hasta que la apruebe un responsable."
    );
    load();
  };

  const handleSave = async (gear: PersonalGear, values: GearFormValues) => {
    setError(null);
    setInfo(null);
    const fields = parseForm(values);
    if (!fields) return;
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("gear_save", {
      p_id: gear.id,
      p_category: fields.category,
      p_name: fields.name,
      p_brand: fields.brand,
      p_identifier: fields.identifier,
      p_size: fields.size,
      p_condition: fields.condition,
      p_quantity: fields.quantity,
      p_ownership: fields.ownership,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setEditingId(null);
    setInfo(
      isApprover || !gear.is_approved
        ? isApprover
          ? "Cambios guardados."
          : "Cambios guardados. La prenda queda pendiente de aprobación."
        : "Cambio enviado. Se aplica cuando lo apruebe un responsable."
    );
    load();
  };

  const handleDelete = async (gear: PersonalGear) => {
    const direct = isApprover || !gear.is_approved;
    const message = direct
      ? `¿Eliminar "${gear.name}"? No se puede deshacer.`
      : `¿Pedir la baja de "${gear.name}"?\n\nSe elimina cuando lo apruebe un responsable.`;
    if (!window.confirm(message)) return;
    setError(null);
    setInfo(null);
    const { error: rpcError } = await supabase.rpc("gear_request_delete", { p_id: gear.id });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setInfo(direct ? "Prenda eliminada." : "Pedido de baja enviado.");
    load();
  };

  const handleCancelPending = async (gear: PersonalGear) => {
    setError(null);
    setInfo(null);
    const { error: rpcError } = await supabase.rpc("gear_cancel_pending", { p_id: gear.id });
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setInfo("Solicitud cancelada.");
    load();
  };

  const handleReview = async (gear: PersonalGear, approve: boolean, note?: string) => {
    setError(null);
    setInfo(null);
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("gear_review", {
      p_id: gear.id,
      p_approve: approve,
      p_note: note ?? null,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setRejectingId(null);
    setRejectNote("");
    setInfo(approve ? "Solicitud aprobada." : "Solicitud rechazada.");
    load();
  };

  // --- Fichas de todos ------------------------------------------------------
  const allFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => categoryFilter === "todas" || r.category === categoryFilter)
      .filter((r) => {
        if (!q) return true;
        const owner = people[r.owner_id];
        return (
          r.name.toLowerCase().includes(q) ||
          (r.brand ?? "").toLowerCase().includes(q) ||
          (r.identifier ?? "").toLowerCase().includes(q) ||
          (owner?.name ?? "").toLowerCase().includes(q) ||
          (owner?.legajo ?? "").toLowerCase().includes(q)
        );
      });
  }, [rows, search, categoryFilter, people]);

  const byPerson = useMemo(() => {
    const map = new Map<string, PersonalGear[]>();
    allFiltered.forEach((r) => {
      const list = map.get(r.owner_id) ?? [];
      list.push(r);
      map.set(r.owner_id, list);
    });
    return Array.from(map.entries()).sort((a, b) =>
      (people[a[0]]?.name ?? "").localeCompare(people[b[0]]?.name ?? "")
    );
  }, [allFiltered, people]);

  const handleExport = async () => {
    const data = [...allFiltered]
      .sort((a, b) => (people[a.owner_id]?.name ?? "").localeCompare(people[b.owner_id]?.name ?? ""))
      .map((r) => ({
        Persona: personName(r.owner_id),
        Legajo: people[r.owner_id]?.legajo ?? "",
        Categoría: GEAR_CATEGORY_LABELS[r.category],
        Prenda: r.name,
        Marca: r.brand ?? "",
        Identificación: r.identifier ?? "",
        Talle: r.size ?? "",
        Cantidad: r.quantity,
        Estado: GEAR_CONDITION_LABELS[r.condition],
        Propiedad: GEAR_OWNERSHIP_LABELS[r.ownership],
        Aprobación: !r.is_approved
          ? r.pending_action === "alta"
            ? "Pendiente de aprobación"
            : "Rechazada"
          : r.pending_action
          ? "Aprobada (con solicitud pendiente)"
          : "Aprobada",
      }));
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    await exportToExcel(
      data,
      `Equipamiento-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      "Equipamiento"
    );
  };

  // --- Tarjeta de una prenda propia ------------------------------------------
  const renderMine = (gear: PersonalGear) => {
    const isEditing = editingId === gear.id;
    const proposed = gear.pending_action === "cambio" ? gear.pending_data : null;
    const diff = proposed ? changedFields(toFields(gear), proposed) : [];
    return (
      <li key={gear.id} className="rounded-xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium text-neutral-900">
              {gear.name}
              <span className="ml-2 text-sm font-normal text-neutral-500">x{gear.quantity}</span>
            </p>
            <p className="text-xs text-neutral-500">
              {[gear.brand, gear.identifier ? `Id: ${gear.identifier}` : null, gear.size ? `Talle: ${gear.size}` : null]
                .filter(Boolean)
                .join(" · ") || "Sin marca ni identificación"}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <ConditionBadge condition={gear.condition} />
              <span className="inline-block rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-xs font-medium text-neutral-600">
                {GEAR_OWNERSHIP_LABELS[gear.ownership]}
              </span>
              <ApprovalBadge gear={gear} />
            </p>
            {gear.review_note && (
              <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
                {gear.is_approved ? "Se rechazó tu último pedido" : "Rechazada"}: {gear.review_note}
                {gear.reviewed_by_name ? ` (${gear.reviewed_by_name})` : ""}
              </p>
            )}
            {proposed && (
              <div className="mt-2 rounded-md bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
                <p className="text-xs font-semibold uppercase tracking-wide">Cambio propuesto</p>
                <ul className="mt-1 list-disc pl-5">
                  {diff.length === 0 ? (
                    <li>Sin diferencias</li>
                  ) : (
                    diff.map((d) => (
                      <li key={d.label}>
                        {d.label}: {d.from} → <strong>{d.to}</strong>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}
            {gear.pending_action === "baja" && (
              <p className="mt-2 rounded-md bg-orange-50 px-3 py-2 text-sm text-orange-900">
                Pediste eliminar esta prenda. Se elimina cuando lo apruebe un responsable.
              </p>
            )}
            {gear.is_approved && gear.reviewed_at && !gear.pending_action && !gear.review_note && (
              <p className="mt-1 text-xs text-neutral-400">
                Aprobado{gear.reviewed_by_name ? ` por ${gear.reviewed_by_name}` : ""} el{" "}
                {formatDate(gear.reviewed_at)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {gear.pending_action !== "baja" && !isEditing && (
              <button
                onClick={() => {
                  setEditingId(gear.id);
                  setShowAdd(false);
                  setError(null);
                  setInfo(null);
                }}
                className="rounded-md border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
              >
                Editar
              </button>
            )}
            {gear.is_approved &&
              (gear.pending_action === "cambio" || gear.pending_action === "baja") && (
                <button
                  onClick={() => handleCancelPending(gear)}
                  className="rounded-md border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
                >
                  Cancelar solicitud
                </button>
              )}
            {gear.pending_action !== "baja" && (
              <button
                onClick={() => handleDelete(gear)}
                className="rounded-md border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                Eliminar
              </button>
            )}
          </div>
        </div>
        {isEditing && (
          <div className="mt-4 border-t border-neutral-100 pt-4">
            <GearForm
              initial={formFromFields(proposed ?? toFields(gear))}
              submitLabel={isApprover ? "Guardar cambios" : "Guardar y enviar a aprobación"}
              busy={busy}
              onSubmit={(values) => handleSave(gear, values)}
              onCancel={() => setEditingId(null)}
            />
          </div>
        )}
      </li>
    );
  };

  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: "mio", label: "Mi equipamiento", show: true },
    { key: "pendientes", label: `Pendientes de aprobar (${pending.length})`, show: isApprover },
    { key: "todos", label: "Fichas de todos", show: isApprover },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Mi equipamiento</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Cargá tu indumentaria y tu E.P.P. con nombre, marca, identificación, estado y cantidad.{" "}
          {isApprover
            ? "Como sos aprobador, lo que cargues o cambies vos queda firme directamente."
            : "Lo que cargues, cambies o quieras eliminar queda pendiente hasta que lo apruebe un responsable."}
        </p>
      </div>

      {tabs.filter((t) => t.show).length > 1 && (
        <div className="flex flex-wrap gap-2">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.key}
                onClick={() => {
                  setTab(t.key);
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  tab === t.key
                    ? "bg-brand text-white shadow-sm"
                    : "border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
      )}

      {error && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      )}
      {info && (
        <div className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{info}</div>
      )}

      {loading ? (
        <p className="text-sm text-neutral-500">Cargando…</p>
      ) : tab === "mio" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-neutral-500">
              {mine.length} prenda{mine.length === 1 ? "" : "s"}
              {pendingMineCount > 0 ? ` · ${pendingMineCount} pendiente${pendingMineCount === 1 ? "" : "s"} de aprobación` : ""}
            </p>
            {!showAdd && (
              <button
                onClick={() => {
                  setShowAdd(true);
                  setEditingId(null);
                  setError(null);
                  setInfo(null);
                }}
                className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
              >
                + Agregar prenda o equipo
              </button>
            )}
          </div>

          {showAdd && (
            <div className="rounded-xl border border-neutral-200 bg-white p-4">
              <p className="mb-3 text-sm font-medium text-neutral-700">Nueva prenda o equipo</p>
              <GearForm
                initial={emptyForm}
                submitLabel={isApprover ? "Guardar" : "Guardar y enviar a aprobación"}
                busy={busy}
                onSubmit={handleAdd}
                onCancel={() => setShowAdd(false)}
              />
            </div>
          )}

          {mine.length === 0 && !showAdd ? (
            <p className="rounded-xl border border-neutral-200 bg-white px-4 py-6 text-center text-sm text-neutral-500">
              Todavía no cargaste nada. Tocá &quot;Agregar prenda o equipo&quot; para empezar.
            </p>
          ) : (
            CATEGORIES.map((category) => {
              const items = mine.filter((r) => r.category === category);
              if (items.length === 0) return null;
              return (
                <section key={category} className="space-y-2">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
                    {GEAR_CATEGORY_LABELS[category]} ({items.length})
                  </h2>
                  <ul className="space-y-2">{items.map(renderMine)}</ul>
                </section>
              );
            })
          )}
        </div>
      ) : tab === "pendientes" ? (
        <div className="space-y-3">
          {pending.length === 0 ? (
            <p className="rounded-xl border border-neutral-200 bg-white px-4 py-6 text-center text-sm text-neutral-500">
              No hay solicitudes pendientes.
            </p>
          ) : (
            pending.map((gear) => {
              const proposed = gear.pending_action === "cambio" ? gear.pending_data : null;
              const diff = proposed ? changedFields(toFields(gear), proposed) : [];
              const actionLabel =
                gear.pending_action === "alta"
                  ? "Prenda nueva"
                  : gear.pending_action === "cambio"
                  ? "Cambio"
                  : "Pide eliminarla";
              const isRejecting = rejectingId === gear.id;
              return (
                <div key={gear.id} className="rounded-xl border border-neutral-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-neutral-500">
                        {personName(gear.owner_id)}
                        {people[gear.owner_id]?.legajo ? ` · Legajo ${people[gear.owner_id].legajo}` : ""}
                      </p>
                      <p className="font-medium text-neutral-900">
                        {gear.name}
                        <span className="ml-2 text-sm font-normal text-neutral-500">
                          x{gear.quantity}
                        </span>
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="inline-block rounded-full border border-yellow-300 bg-yellow-50 px-2 py-0.5 text-xs font-medium text-yellow-800">
                          {actionLabel}
                        </span>
                        <span className="text-xs text-neutral-500">
                          {GEAR_CATEGORY_LABELS[gear.category]}
                        </span>
                      </p>
                      {gear.pending_action === "cambio" && (
                        <ul className="mt-2 list-disc pl-5 text-sm text-neutral-800">
                          {diff.length === 0 ? (
                            <li>Sin diferencias</li>
                          ) : (
                            diff.map((d) => (
                              <li key={d.label}>
                                {d.label}: {d.from} → <strong>{d.to}</strong>
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                      <div className="mt-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
                        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">
                          {gear.pending_action === "cambio" ? "Datos actuales (antes del cambio)" : "Datos de la prenda"}
                        </p>
                        <p>
                          <span className="text-neutral-500">Marca:</span> {gear.brand || "—"}
                          {" · "}
                          <span className="text-neutral-500">Identificación:</span> {gear.identifier || "—"}
                          {gear.size && (
                            <>
                              {" · "}
                              <span className="text-neutral-500">Talle:</span> {gear.size}
                            </>
                          )}
                        </p>
                        <p>
                          <span className="text-neutral-500">Estado:</span> {GEAR_CONDITION_LABELS[gear.condition]}
                          {" · "}
                          <span className="text-neutral-500">Cantidad:</span> {gear.quantity}
                          {" · "}
                          <span className="text-neutral-500">Es:</span> {GEAR_OWNERSHIP_LABELS[gear.ownership]}
                        </p>
                      </div>
                      <p className="mt-2 text-xs text-neutral-500">
                        Solicitado el{" "}
                        {new Date(gear.updated_at).toLocaleString("es-AR", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    {!isRejecting && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleReview(gear, true)}
                          disabled={busy}
                          className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
                        >
                          Aprobar
                        </button>
                        <button
                          onClick={() => {
                            setRejectingId(gear.id);
                            setRejectNote("");
                          }}
                          disabled={busy}
                          className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                  {isRejecting && (
                    <div className="mt-3 space-y-2 border-t border-neutral-100 pt-3">
                      <textarea
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        rows={2}
                        placeholder="Motivo del rechazo (opcional, lo ve la persona)"
                        className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleReview(gear, false, rejectNote)}
                          disabled={busy}
                          className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          Confirmar rechazo
                        </button>
                        <button
                          onClick={() => setRejectingId(null)}
                          className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar persona, legajo, prenda, marca…"
              className="min-w-[220px] flex-1 rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as GearCategory | "todas")}
              className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm"
            >
              <option value="todas">Todas las categorías</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {GEAR_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <button
              onClick={handleExport}
              disabled={allFiltered.length === 0}
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
            >
              Exportar a Excel
            </button>
          </div>

          {byPerson.length === 0 ? (
            <p className="rounded-xl border border-neutral-200 bg-white px-4 py-6 text-center text-sm text-neutral-500">
              No hay equipamiento cargado con ese filtro.
            </p>
          ) : (
            byPerson.map(([ownerId, items]) => (
              <section
                key={ownerId}
                className="overflow-hidden rounded-xl border border-neutral-200 bg-white"
              >
                <div className="border-b border-neutral-100 bg-neutral-50 px-4 py-2">
                  <p className="text-sm font-semibold text-neutral-800">
                    {personName(ownerId)}
                    {people[ownerId]?.legajo && (
                      <span className="ml-2 text-xs font-normal text-neutral-500">
                        Legajo {people[ownerId].legajo}
                      </span>
                    )}
                    <span className="ml-2 text-xs font-normal text-neutral-500">
                      {items.length} prenda{items.length === 1 ? "" : "s"}
                    </span>
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-neutral-100 text-sm">
                    <thead className="text-left text-xs text-neutral-500">
                      <tr>
                        <th className="px-4 py-2 font-medium">Categoría</th>
                        <th className="px-4 py-2 font-medium">Prenda</th>
                        <th className="px-4 py-2 font-medium">Marca</th>
                        <th className="px-4 py-2 font-medium">Identificación</th>
                        <th className="px-4 py-2 font-medium">Cant.</th>
                        <th className="px-4 py-2 font-medium">Estado</th>
                        <th className="px-4 py-2 font-medium">Es</th>
                        <th className="px-4 py-2 font-medium">Aprobación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {items.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2 text-neutral-600">
                            {GEAR_CATEGORY_LABELS[r.category]}
                          </td>
                          <td className="px-4 py-2 font-medium text-neutral-800">
                            {r.name}
                            {r.size && (
                              <span className="ml-2 text-xs font-normal text-neutral-500">Talle {r.size}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-neutral-600">{r.brand || "—"}</td>
                          <td className="px-4 py-2 text-neutral-600">{r.identifier || "—"}</td>
                          <td className="px-4 py-2 text-neutral-600">{r.quantity}</td>
                          <td className="px-4 py-2">
                            <ConditionBadge condition={r.condition} />
                          </td>
                          <td className="px-4 py-2 text-neutral-600">
                            {GEAR_OWNERSHIP_LABELS[r.ownership]}
                          </td>
                          <td className="px-4 py-2">
                            <ApprovalBadge gear={r} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function MiEquipamientoPage() {
  return (
    <ProtectedRoute section="mi_equipamiento">
      <AppShell>
        <MiEquipamientoContent />
      </AppShell>
    </ProtectedRoute>
  );
}
