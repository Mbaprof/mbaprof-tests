import { auth } from "@/auth";
import { fetchSheet } from "@/lib/storage";

import { readableSheet } from "../../access";

export const dynamic = "force-dynamic";

// The PDF bytes for the in-site viewer. It only answers the viewer's own
// request (custom header, not a page visit), so opening this address in the
// browser does not show the browser's PDF viewer with its save button.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const fromViewer =
    request.headers.get("x-sheet-viewer") === "1" &&
    request.headers.get("sec-fetch-dest") !== "document";
  if (!fromViewer) return new Response("Not found", { status: 404 });

  const session = await auth();
  if (!session?.user) return new Response("Sign in again", { status: 401 });

  const { id } = await params;
  const found = await readableSheet(id, session.user.id);
  if (!found) return new Response("Not found", { status: 404 });

  const file = await fetchSheet(found.sheet.storagePath);
  if (!file) return new Response("Could not load the sheet", { status: 502 });

  const headers = new Headers({
    "content-type": "application/octet-stream",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  const length = file.headers.get("content-length");
  if (length) headers.set("content-length", length);
  return new Response(file.body, { headers });
}
