"use client";

import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ImagePlus, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  DAYS,
  defaultHours,
  type ClinicProfile,
  type OperatingHours,
} from "@/lib/clinic-profile";

type FormState = "idle" | "saving" | "success" | "error";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+\d][\d\s()\-+]*$/;
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TIMEZONES = ["Asia/Manila", "Asia/Singapore", "UTC"];

export function ClinicProfileForm({ clinic }: { clinic: ClinicProfile | null }) {
  const [name, setName] = useState(clinic?.name ?? "");
  const [contactNumber, setContactNumber] = useState(
    clinic?.contact_number ?? ""
  );
  const [email, setEmail] = useState(clinic?.email ?? "");
  const [address, setAddress] = useState(clinic?.address ?? "");
  const [description, setDescription] = useState(clinic?.description ?? "");
  const [logoUrl, setLogoUrl] = useState(clinic?.logo_url ?? "");
  const [slug, setSlug] = useState(clinic?.slug ?? "");
  const [timezone, setTimezone] = useState(
    clinic?.timezone ?? "Asia/Manila"
  );
  const [hours, setHours] = useState<OperatingHours>(
    clinic?.operating_hours ?? defaultHours()
  );
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<FormState>("idle");
  const [message, setMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function validate(): string | null {
    if (!name.trim()) return "Clinic name is required.";
    if (email && !EMAIL_PATTERN.test(email))
      return "Email address does not look valid.";
    if (contactNumber && !PHONE_PATTERN.test(contactNumber))
      return "Contact number may only contain digits, spaces, and + ( ) -";
    const trimmedSlug = slug.trim().toLowerCase();
    if (trimmedSlug && !SLUG_PATTERN.test(trimmedSlug))
      return "Public URL may only use lowercase letters, numbers, and hyphens, e.g. sehat-family-clinic.";
    for (const { key, label } of DAYS) {
      const day = hours[key];
      if (day.closed) continue;
      if (!day.open || !day.close)
        return `Operating hours for ${label} are incomplete.`;
      if (day.open >= day.close)
        return `Opening time for ${label} must be earlier than closing time.`;
    }
    if (file) {
      if (!file.type.startsWith("image/")) return "Logo must be an image file.";
      if (file.size > 2 * 1024 * 1024) return "Logo must be 2 MB or smaller.";
    }
    return null;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      setStatus("error");
      setMessage(validationError);
      return;
    }

    setStatus("saving");
    setMessage("");

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setStatus("error");
      setMessage("You must be signed in to save the clinic profile.");
      return;
    }

    // Upload the logo first when a new file was picked.
    let nextLogoUrl = logoUrl;
    if (file) {
      const extension = file.name.split(".").pop() || "png";
      const path = `${user.id}/${clinic?.id ?? "new"}/logo.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("clinic-logos")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) {
        setStatus("error");
        setMessage(`Logo upload failed: ${uploadError.message}`);
        return;
      }
      nextLogoUrl = supabase.storage.from("clinic-logos").getPublicUrl(path)
        .data.publicUrl;
      setLogoUrl(nextLogoUrl);
    }

    const payload = {
      name: name.trim(),
      contact_number: contactNumber.trim() || null,
      email: email.trim() || null,
      address: address.trim() || null,
      description: description.trim() || null,
      slug: slug.trim().toLowerCase() || null,
      timezone,
      operating_hours: hours,
      ...(nextLogoUrl ? { logo_url: nextLogoUrl } : {}),
    };

    if (clinic) {
      const { error } = await supabase
        .from("clinics")
        .update(payload)
        .eq("id", clinic.id);
      if (error) {
        setStatus("error");
        setMessage(`Saving failed: ${error.message}`);
        return;
      }
    } else {
      const { error } = await supabase
        .from("clinics")
        .insert(payload)
        .select("id")
        .single();
      if (error) {
        setStatus("error");
        setMessage(`Saving failed: ${error.message}`);
        return;
      }
      // Keep future uploads under the real clinic folder.
      window.location.reload();
      return;
    }

    setStatus("success");
    setMessage("Clinic profile saved.");
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  const inputClass =
    "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const labelClass = "text-sm font-medium text-neutral-700";

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {status === "success" && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message}
        </div>
      )}
      {status === "error" && message && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      <div className="space-y-5 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-neutral-900">
          Basic information
        </h2>

        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt="Clinic logo"
                className="h-full w-full object-contain"
              />
            ) : (
              <ImagePlus className="h-6 w-6 text-neutral-300" />
            )}
          </div>
          <div className="flex-1 space-y-2">
            <label className={labelClass} htmlFor="logo">
              Clinic logo
            </label>
            <input
              id="logo"
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-neutral-700 hover:file:bg-neutral-200"
            />
            <p className="text-xs text-neutral-400">
              PNG, JPG, or WebP up to 2 MB. Leave empty to keep the current
              logo.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="name">
              Clinic name <span className="text-red-500">*</span>
            </label>
            <input
              id="name"
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Sehat Family Clinic"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="contactNumber">
              Contact number
            </label>
            <input
              id="contactNumber"
              className={inputClass}
              value={contactNumber}
              onChange={(event) => setContactNumber(event.target.value)}
              placeholder="+62 812 3456 7890"
            />
          </div>
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="email">
              Email address
            </label>
            <input
              id="email"
              type="email"
              className={inputClass}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="clinic@example.com"
            />
          </div>
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="address">
              Clinic address
            </label>
            <input
              id="address"
              className={inputClass}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Street, city, postal code"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="publicSlug">
              Public booking URL
            </label>
            <input
              id="publicSlug"
              className={inputClass}
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              placeholder="sehat-family-clinic"
            />
            {slug.trim() && (
              <p className="text-xs text-neutral-400">
                Your public page: /book/{slug.trim().toLowerCase()}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className={labelClass} htmlFor="clinicTimezone">
              Clinic timezone
            </label>
            <select
              id="clinicTimezone"
              className={inputClass}
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            >
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className={labelClass} htmlFor="description">
            Business description
          </label>
          <textarea
            id="description"
            className={`${inputClass} min-h-24 resize-y`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="A short description of the clinic and its services."
          />
        </div>
      </div>

      <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-neutral-900">
          Operating hours
        </h2>
        <div className="space-y-3">
          {DAYS.map(({ key, label }) => (
            <div
              key={key}
              className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="w-28 shrink-0 text-sm text-neutral-600">
                {label}
              </span>
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <input
                  type="time"
                  aria-label={`${label} opening time`}
                  className={`${inputClass} w-28 disabled:text-neutral-300`}
                  value={hours[key].open}
                  disabled={hours[key].closed}
                  onChange={(event) =>
                    setHours({
                      ...hours,
                      [key]: { ...hours[key], open: event.target.value },
                    })
                  }
                />
                <span className="text-xs text-neutral-400">to</span>
                <input
                  type="time"
                  aria-label={`${label} closing time`}
                  className={`${inputClass} w-28 disabled:text-neutral-300`}
                  value={hours[key].close}
                  disabled={hours[key].closed}
                  onChange={(event) =>
                    setHours({
                      ...hours,
                      [key]: { ...hours[key], close: event.target.value },
                    })
                  }
                />
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm text-neutral-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-neutral-300"
                  checked={hours[key].closed}
                  onChange={(event) =>
                    setHours({
                      ...hours,
                      [key]: { ...hours[key], closed: event.target.checked },
                    })
                  }
                />
                Closed
              </label>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={status === "saving"}
          className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === "saving" && (
            <Loader2 className="h-4 w-4 animate-spin" />
          )}
          {clinic ? "Save changes" : "Create clinic profile"}
        </button>
      </div>
    </form>
  );
}
