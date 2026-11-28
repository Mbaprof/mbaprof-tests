// Thin wrapper over the Supabase Storage REST API (server only: it uses the
// service-role key). Used for question images and for class-sheet PDFs.

// Base URL of the Supabase project: SUPABASE_URL if set, otherwise derived
// from the project ref embedded in the pooled database user name
// (postgres.<ref>).
export function supabaseUrl() {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL.replace(/\/$/, "");
  const match = /postgres(?:ql)?:\/\/postgres\.([a-z0-9]+):/.exec(
    process.env.DATABASE_URL ?? ""
  );
  return match ? `https://${match[1]}.supabase.co` : null;
}

function credentials() {
  const base = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return null;
  return { base, headers: { Authorization: `Bearer ${key}`, apikey: key } };
}

export const storageConfigured = () => credentials() !== null;

// ---- Class sheets ------------------------------------------------------------------

export const SHEETS_BUCKET = "class-sheets";
export const SHEET_MAX_BYTES = 25 * 1024 * 1024;

let bucketReady = false;

// Creates the private PDF-only bucket the first time it is needed.
async function ensureSheetsBucket(base: string, headers: Record<string, string>) {
  if (bucketReady) return true;
  const existing = await fetch(`${base}/storage/v1/bucket/${SHEETS_BUCKET}`, { headers });
  if (existing.ok) {
    bucketReady = true;
    return true;
  }
  const created = await fetch(`${base}/storage/v1/bucket`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      id: SHEETS_BUCKET,
      name: SHEETS_BUCKET,
      public: false,
      file_size_limit: SHEET_MAX_BYTES,
      allowed_mime_types: ["application/pdf"],
    }),
  });
  // 409: another request created it at the same moment.
  if (created.ok || created.status === 409) {
    bucketReady = true;
    return true;
  }
  console.error("Could not create storage bucket:", created.status, await created.text());
  return false;
}

// A one-time URL the admin's browser uploads the PDF to directly, so large
// files never pass through our own server.
export async function createSheetUploadUrl(path: string): Promise<string | null> {
  const c = credentials();
  if (!c || !(await ensureSheetsBucket(c.base, c.headers))) return null;
  const res = await fetch(`${c.base}/storage/v1/object/upload/sign/${SHEETS_BUCKET}/${path}`, {
    method: "POST",
    headers: c.headers,
  });
  if (!res.ok) {
    console.error("Could not sign upload:", res.status, await res.text());
    return null;
  }
  const data = (await res.json()) as { url?: string };
  return data.url ? `${c.base}/storage/v1${data.url}` : null;
}

// Size of a stored object, or null if it is not there.
export async function sheetSize(path: string): Promise<number | null> {
  const c = credentials();
  if (!c) return null;
  const res = await fetch(`${c.base}/storage/v1/object/info/${SHEETS_BUCKET}/${path}`, {
    headers: c.headers,
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { size?: number; metadata?: { size?: number } };
  return data.size ?? data.metadata?.size ?? 0;
}

// A short-lived link to read the PDF. With downloadName the browser saves it.
export async function signedSheetUrl(
  path: string,
  expiresInSeconds = 600,
  downloadName?: string
): Promise<string | null> {
  const c = credentials();
  if (!c) return null;
  const res = await fetch(`${c.base}/storage/v1/object/sign/${SHEETS_BUCKET}/${path}`, {
    method: "POST",
    headers: { ...c.headers, "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });
  if (!res.ok) {
    console.error("Could not sign download:", res.status, await res.text());
    return null;
  }
  const data = (await res.json()) as { signedURL?: string };
  if (!data.signedURL) return null;
  const url = `${c.base}/storage/v1${data.signedURL}`;
  return downloadName ? `${url}&download=${encodeURIComponent(downloadName)}` : url;
}

export async function removeSheets(paths: string[]) {
  const c = credentials();
  if (!c || paths.length === 0) return;
  const res = await fetch(`${c.base}/storage/v1/object/${SHEETS_BUCKET}`, {
    method: "DELETE",
    headers: { ...c.headers, "content-type": "application/json" },
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!res.ok) console.error("Could not delete stored sheets:", res.status, await res.text());
}
