import { updateSession } from "@/lib/supabase/session";

export async function proxy(request: Request) {
  return await updateSession(request as Parameters<typeof updateSession>[0]);
}

export const config = {
  matcher: [
    /*
     * Run on all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico and common static assets
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
