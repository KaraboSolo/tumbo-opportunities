// Admin actions. The caller must be signed in and listed in public.admins.
//
// Body: { action: "set_setting", key, value }
//       { action: "upload_url", filename }                    signed upload URL for a circular PDF
//       { action: "ingest_circular", storage_path, replace? }  start reading a circular
//       { action: "rerun_circular", circular_id, pages? }      re-read chunks (all failed ones if no pages)
//       { action: "publish_circular", circular_id, published }
//       { action: "delete_circular", circular_id }
//       { action: "run_sync" }                                 run the Adzuna sync now
//       { action: "review", id, decision: "approve"|"reject"|"trust", note?, edits? }
//       { action: "update_source", slug, patch }               enabled, status, start_urls, hints, auto_approve, terms_status...
//       { action: "suggestion", id, decision: "add"|"dismiss" }
//       { action: "amendment", id, decision: "dismiss" }
import { adminClient, HttpError, json, requireUser, serve, triggerFunction } from "../_shared/http.ts";

const SETTINGS = new Set(["gov_vacancies_enabled", "ai_paused"]);

async function requireAdmin(req: Request): Promise<string> {
  const userId = await requireUser(req);
  const { data } = await adminClient().from("admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (data) return userId;
  // Also accept app_metadata.role = "admin" (addendum section 3).
  const { data: user } = await adminClient().auth.admin.getUserById(userId);
  if (user.user?.app_metadata?.role === "admin") return userId;
  throw new HttpError(403, "Admins only.");
}

// Fields an admin may correct before approving (addendum section 12, "edit and approve").
const EDITABLE = new Set([
  "type", "title", "organisation", "description", "requirements_text", "location_display", "province", "city",
  "work_mode", "salary_min", "salary_max", "stipend_text", "funding_text", "work_back_obligation", "reference_number",
  "opens_date", "closing_date", "closing_date_text", "intake_year", "eligibility", "how_to_apply", "apply_url",
  "apply_email",
]);
const SOURCE_FIELDS = new Set([
  "enabled", "status", "start_urls", "hints", "auto_approve", "terms_status", "crawl_frequency_hours",
  "max_pages_per_run", "allowed_domains", "apply_domains", "fetch_method",
]);
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

serve(async (req) => {
  await requireAdmin(req);
  const body = await req.json().catch(() => ({}));
  const db = adminClient();

  switch (body.action) {
    case "set_setting": {
      if (!SETTINGS.has(body.key)) throw new HttpError(400, "Unknown setting.");
      const { error } = await db.from("app_settings")
        .upsert({ key: body.key, value: body.value === true, updated_at: new Date().toISOString() });
      if (error) throw error;
      // Turning AI back on: catch up on everything skipped while paused.
      if (body.key === "ai_paused" && body.value !== true) triggerFunction("resume-ai", {});
      return json({ ok: true });
    }

    case "upload_url": {
      const name = String(body.filename ?? "circular.pdf").toLowerCase().replace(/[^a-z0-9.]+/g, "-");
      if (!name.endsWith(".pdf")) throw new HttpError(400, "Please upload a PDF.");
      const path = `${new Date().getFullYear()}/${Date.now()}-${name}`;
      const { data, error } = await db.storage.from("circulars").createSignedUploadUrl(path);
      if (error) throw error;
      return json({ path, token: data.token });
    }

    case "ingest_circular": {
      if (typeof body.storage_path !== "string") throw new HttpError(400, "storage_path is required.");
      // Reading the index happens inside the ingester; it records its own progress.
      triggerFunction("ingest-gov-circular", { storage_path: body.storage_path, replace: body.replace === true });
      return json({ ok: true });
    }

    case "rerun_circular": {
      const id = Number(body.circular_id);
      let pages: number[] = Array.isArray(body.pages) ? body.pages.map(Number) : [];
      if (pages.length === 0) {
        const { data } = await db.from("gov_ingest_chunks").select("first_page")
          .eq("circular_id", id).eq("status", "failed");
        pages = (data ?? []).map((c) => c.first_page);
      }
      // With no pages to redo, the ingester still re-runs its gap check and final pass.
      if (pages.length === 0) await db.from("gov_circulars").update({ status: "processing" }).eq("id", id);
      triggerFunction("ingest-gov-circular", { circular_id: id, rerun_pages: pages });
      return json({ ok: true, pages });
    }

    case "publish_circular": {
      const { error } = await db.from("gov_circulars")
        .update({ published: body.published === true }).eq("id", Number(body.circular_id));
      if (error) throw error;
      return json({ ok: true });
    }

    case "delete_circular": {
      const id = Number(body.circular_id);
      const { data: c } = await db.from("gov_circulars").select("storage_path").eq("id", id).maybeSingle();
      if (!c) throw new HttpError(404, "Circular not found.");
      const { error } = await db.from("gov_circulars").delete().eq("id", id);
      if (error) throw error;
      // Keep the PDF if another circular row still points at it.
      const { count } = await db.from("gov_circulars").select("id", { count: "exact", head: true })
        .eq("storage_path", c.storage_path);
      if (!count) await db.storage.from("circulars").remove([c.storage_path]);
      return json({ ok: true });
    }

    case "run_sync": {
      triggerFunction("adzuna-sync", { mode: "daily" });
      return json({ ok: true });
    }

    case "review": {
      const id = Number(body.id);
      const { data: opp } = await db.from("opportunities").select("id, source_id").eq("id", id).maybeSingle();
      if (!opp) throw new HttpError(404, "Opportunity not found.");
      if (body.decision === "reject") {
        await db.from("opportunities").update({ review_status: "rejected", review_note: String(body.note ?? "").slice(0, 500) || null })
          .eq("id", id);
        return json({ ok: true });
      }
      if (body.decision !== "approve" && body.decision !== "trust") throw new HttpError(400, "Unknown decision.");
      const edits = Object.fromEntries(
        Object.entries(body.edits ?? {}).filter(([k]) => EDITABLE.has(k)),
      );
      // Edited text needs a fresh embedding.
      const { error } = await db.from("opportunities").update({
        ...edits,
        review_status: "approved",
        review_note: null,
        ...(Object.keys(edits).length ? { embedding: null } : {}),
      }).eq("id", id);
      if (error) throw error;
      if (body.decision === "trust") await db.from("sources").update({ auto_approve: true }).eq("id", opp.source_id);
      triggerFunction("embed-opportunities", {});
      return json({ ok: true });
    }

    case "update_source": {
      const patch = Object.fromEntries(Object.entries(body.patch ?? {}).filter(([k]) => SOURCE_FIELDS.has(k)));
      if (Object.keys(patch).length === 0) throw new HttpError(400, "Nothing to update.");
      const { error } = await db.from("sources").update(patch).eq("slug", String(body.slug));
      if (error) throw error;
      return json({ ok: true });
    }

    case "suggestion": {
      const id = Number(body.id);
      const { data: sug } = await db.from("source_suggestions").select("*").eq("id", id).maybeSingle();
      if (!sug) throw new HttpError(404, "Suggestion not found.");
      if (body.decision === "add") {
        const url = new URL(/^https?:\/\//.test(sug.website) ? sug.website : `https://${sug.website}`);
        const host = url.hostname.replace(/^www\./, "");
        const { error } = await db.from("sources").insert({
          slug: slugify(sug.abbreviation || sug.name),
          name: sug.name,
          organisation: sug.name,
          kind: "html_listing",
          start_urls: [url.toString()],
          opp_types: ["learnership", "internship", "bursary"],
          fetch_method: "http",
          crawl_frequency_hours: 168,
          max_pages_per_run: 30,
          allowed_domains: [host],
          is_official: true,
          status: "paused",
          hints: { notes: "Added from the DHET SETA directory. Check the start URL and add link patterns, then mark it active." },
        });
        if (error) throw error;
      }
      await db.from("source_suggestions").update({ status: body.decision === "add" ? "added" : "dismissed" }).eq("id", id);
      return json({ ok: true });
    }

    case "amendment": {
      await db.from("gov_amendments").update({ status: "dismissed" }).eq("id", Number(body.id));
      return json({ ok: true });
    }

    default:
      throw new HttpError(400, "Unknown action.");
  }
});
