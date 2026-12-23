export type Customer = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  sms_consent: boolean;
  email_consent: boolean;
  created_at: string;
};

const CUSTOMER_COLUMNS =
  "id, full_name, phone, email, sms_consent, email_consent, created_at";

export type CustomerRow = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  sms_consent: boolean | null;
  email_consent: boolean | null;
  created_at: string;
};

export function customerSelect() {
  return CUSTOMER_COLUMNS;
}

export function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    full_name: row.full_name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    sms_consent: row.sms_consent ?? false,
    email_consent: row.email_consent ?? false,
    created_at: row.created_at,
  };
}

export function formatCreatedDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toISOString().slice(0, 10);
}

export const PAGE_SIZE = 10;
