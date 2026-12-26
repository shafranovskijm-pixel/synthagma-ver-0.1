// Internal relay for the winning instant enrollment only.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { materialLink, publicHostname } from "../_shared/landing-material.ts";
import { handleMaterialMail } from "./handler.ts";

serve(req => {
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const origin = Deno.env.get("SUPABASE_URL") ?? "";
  return handleMaterialMail(req, {
    service, origin, materialLink, publicHostname,
    send: async body => {
      const admin = createClient(origin, service, { auth: { autoRefreshToken: false, persistSession: false } });
      const { data, error } = await admin.functions.invoke("send-email", { body });
      return !error && data?.success === true && !data.skipped;
    },
  });
});
