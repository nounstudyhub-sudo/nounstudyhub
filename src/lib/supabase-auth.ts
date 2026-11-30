import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";

export async function deleteSupabaseAuthUser(userId: string) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase account deletion requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  const supabase = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await supabase.auth.admin.deleteUser(userId);
  if (error) throw error;
}
