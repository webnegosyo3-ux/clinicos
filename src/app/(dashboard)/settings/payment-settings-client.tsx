"use client";

import { useRef, useState } from "react";
import {
  AlertCircle, CheckCircle2, ExternalLink,
  Loader2, Upload,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { PaymentConfig } from "@/lib/payments";

export function PaymentSettingsClient({
  clinicId,
  clinicName,
  initialConfig,
}: {
  clinicId: string | null;
  clinicName: string | null;
  initialConfig: PaymentConfig;
}) {
  const [cfg, setCfg] = useState<PaymentConfig>(initialConfig);
  const [gcashFile, setGcashFile] = useState<File | null>(null);
  const [mayaFile, setMayaFile]   = useState<File | null>(null);
  const gcashRef = useRef<HTMLInputElement>(null);
  const mayaRef  = useRef<HTMLInputElement>(null);
  const [saving, setSaving]   = useState(false);
  const [notice, setNotice]   = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function uploadQr(
    file: File,
    folder: "gcash" | "maya",
    clinicId: string
  ): Promise<string | null> {
    const supabase = createClient();
    const ext  = file.name.split(".").pop() ?? "png";
    const path = `${clinicId}/${folder}-qr.${ext}`;
    const { error } = await supabase.storage
      .from("clinic-logos")
      .upload(path, file, { upsert: true, contentType: file.type });
    if (error) return null;
    return supabase.storage.from("clinic-logos").getPublicUrl(path).data.publicUrl;
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!clinicId) return;
    setNotice(null);
    setSaving(true);

    let { gcash_qr_url, maya_qr_url } = cfg;

    if (gcashFile) {
      const url = await uploadQr(gcashFile, "gcash", clinicId);
      if (url) gcash_qr_url = url; else { setNotice({ type: "err", text: "GCash QR upload failed." }); setSaving(false); return; }
    }
    if (mayaFile) {
      const url = await uploadQr(mayaFile, "maya", clinicId);
      if (url) maya_qr_url = url; else { setNotice({ type: "err", text: "Maya QR upload failed." }); setSaving(false); return; }
    }

    const payload = { ...cfg, gcash_qr_url, maya_qr_url };
    const supabase = createClient();
    const { error } = await supabase.from("clinics").update(payload).eq("id", clinicId);
    setSaving(false);

    if (error) { setNotice({ type: "err", text: `Save failed: ${error.message}` }); return; }
    setCfg(payload);
    setGcashFile(null); setMayaFile(null);
    if (gcashRef.current) gcashRef.current.value = "";
    if (mayaRef.current)  mayaRef.current.value  = "";
    setNotice({ type: "ok", text: "Payment settings saved." });
  }

  const ic = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const lc = "text-sm font-medium text-neutral-700";
  const sc = "space-y-5 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6";

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Settings</h1>
        <p className="mt-1 text-sm text-neutral-500">
          {clinicName ? `Configure payment methods for ${clinicName}.` : "Configure payment methods."}
        </p>
      </div>

      {notice && (
        <div className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${notice.type === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {notice.type === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          {notice.text}
        </div>
      )}

      {!clinicId ? (
        <p className="text-sm text-neutral-500">Set up your Clinic Profile first.</p>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">

          {/* GCash */}
          <div className={sc}>
            <div className="flex items-center gap-2">
              <span className="text-lg">📱</span>
              <h2 className="text-sm font-semibold text-neutral-900">GCash</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className={lc} htmlFor="gcashNum">GCash number</label>
                <input id="gcashNum" className={ic} value={cfg.gcash_number ?? ""} onChange={(e) => setCfg({ ...cfg, gcash_number: e.target.value })} placeholder="09XX XXX XXXX" />
              </div>
              <div className="space-y-1.5">
                <label className={lc}>QR code image</label>
                {cfg.gcash_qr_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cfg.gcash_qr_url} alt="GCash QR" className="mb-2 h-24 w-24 rounded-lg border border-neutral-200 object-contain" />
                )}
                <input ref={gcashRef} type="file" accept="image/*" onChange={(e) => setGcashFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-neutral-200" />
                <p className="text-xs text-neutral-400">PNG or JPG, max 2 MB.</p>
              </div>
            </div>
          </div>

          {/* Maya */}
          <div className={sc}>
            <div className="flex items-center gap-2">
              <span className="text-lg">📲</span>
              <h2 className="text-sm font-semibold text-neutral-900">Maya</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className={lc} htmlFor="mayaNum">Maya number</label>
                <input id="mayaNum" className={ic} value={cfg.maya_number ?? ""} onChange={(e) => setCfg({ ...cfg, maya_number: e.target.value })} placeholder="09XX XXX XXXX" />
              </div>
              <div className="space-y-1.5">
                <label className={lc}>QR code image</label>
                {cfg.maya_qr_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cfg.maya_qr_url} alt="Maya QR" className="mb-2 h-24 w-24 rounded-lg border border-neutral-200 object-contain" />
                )}
                <input ref={mayaRef} type="file" accept="image/*" onChange={(e) => setMayaFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-neutral-200" />
                <p className="text-xs text-neutral-400">PNG or JPG, max 2 MB.</p>
              </div>
            </div>
          </div>

          {/* Bank transfer */}
          <div className={sc}>
            <div className="flex items-center gap-2">
              <span className="text-lg">🏦</span>
              <h2 className="text-sm font-semibold text-neutral-900">Bank Transfer</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className={lc} htmlFor="bankName">Bank name</label>
                <input id="bankName" className={ic} value={cfg.bank_name ?? ""} onChange={(e) => setCfg({ ...cfg, bank_name: e.target.value })} placeholder="BDO, BPI…" />
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="bankAccName">Account name</label>
                <input id="bankAccName" className={ic} value={cfg.bank_account_name ?? ""} onChange={(e) => setCfg({ ...cfg, bank_account_name: e.target.value })} placeholder="Juan dela Cruz" />
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="bankAccNum">Account number</label>
                <input id="bankAccNum" className={ic} value={cfg.bank_account_number ?? ""} onChange={(e) => setCfg({ ...cfg, bank_account_number: e.target.value })} placeholder="XXXX-XXXX-XXXX" />
              </div>
            </div>
          </div>

          {/* PayMongo */}
          <div className={sc}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-lg">🔗</span>
                <h2 className="text-sm font-semibold text-neutral-900">PayMongo</h2>
              </div>
              <a href="https://dashboard.paymongo.com" target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900">
                Dashboard <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <label className="flex items-center gap-3 text-sm text-neutral-700">
              <input type="checkbox" className="h-4 w-4 rounded border-neutral-300" checked={cfg.paymongo_enabled}
                onChange={(e) => setCfg({ ...cfg, paymongo_enabled: e.target.checked })} />
              Enable PayMongo payment links
            </label>
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-xs leading-relaxed text-neutral-500 space-y-1">
              <p>To activate PayMongo:</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>Sign up at <strong>paymongo.com</strong> and complete KYC verification.</li>
                <li>Go to <strong>Developers → API Keys</strong>, copy your Secret Key and Public Key.</li>
                <li>Add them to <code>.env.local</code>:
                  <pre className="mt-1 rounded bg-neutral-100 px-2 py-1 font-mono">
{`PAYMONGO_SECRET_KEY=sk_live_xxxx
PAYMONGO_PUBLIC_KEY=pk_live_xxxx
PAYMONGO_WEBHOOK_SECRET=whsec_xxxx`}
                  </pre>
                </li>
                <li>Register your webhook URL in PayMongo dashboard:<br />
                  <code>https://your-domain.com/api/paymongo/webhook</code>
                  <br />Events: <code>payment.paid</code>, <code>payment.failed</code>
                </li>
              </ol>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Save payment settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
