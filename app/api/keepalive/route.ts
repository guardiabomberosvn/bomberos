import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

// "Latido" diario para que la base de datos de Supabase no se pause por
// inactividad. El plan gratuito de Supabase pausa los proyectos que casi no
// se usan durante 7 días; esta rutita hace una consulta mínima a la base y
// Vercel la llama sola una vez por día (ver vercel.json).
//
// No devuelve ningún dato del sistema: solo confirma que la base respondió.

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ ok: false, error: "Falta la configuración." }, { status: 500 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { error } = await admin.from("organizations").select("id").limit(1);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, at: new Date().toISOString() });
}
