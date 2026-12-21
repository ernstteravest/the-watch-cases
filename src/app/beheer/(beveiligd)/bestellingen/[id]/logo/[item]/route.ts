import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/server";

const LOGO_BUCKET = "order-logos";
const LINK_SECONDS = 60;

/**
 * A customer's logo file, through a short-lived private link.
 * ?soort=origineel (default) is the file exactly as uploaded, for printing;
 * ?soort=voorbeeld is the prepared image shown in the configurator.
 * Add &download=1 to save it instead of opening it.
 */
export async function GET(request: Request, { params }: RouteContext<"/beheer/bestellingen/[id]/logo/[item]">) {
  const { db } = await requireAdmin("orders.read");
  const { id, item } = await params;
  if (!z.guid().safeParse(id).success || !z.guid().safeParse(item).success) return new Response("Niet gevonden", { status: 404 });

  // Read with the administrator's own rights: only finds the line with orders.read.
  const { data: line } = await db
    .from("order_items")
    .select("logo_original_path, logo_preview_path, order_id")
    .eq("id", item)
    .eq("order_id", id)
    .maybeSingle();
  const url = new URL(request.url);
  const preview = url.searchParams.get("soort") === "voorbeeld";
  const path = preview ? line?.logo_preview_path : line?.logo_original_path;
  if (!path) return new Response("Niet gevonden", { status: 404 });

  const service = createAdminClient();
  if (!service) return new Response("Niet beschikbaar", { status: 503 });
  const download = url.searchParams.get("download") === "1" ? path.split("/").pop() : undefined;
  const { data, error } = await service.storage.from(LOGO_BUCKET).createSignedUrl(path, LINK_SECONDS, download ? { download } : undefined);
  if (error || !data?.signedUrl) return new Response("Bestand niet gevonden", { status: 404 });

  return new Response(null, {
    status: 303,
    headers: { Location: data.signedUrl, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
