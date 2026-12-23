import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Routes that unauthenticated visitors are allowed to open. */
const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];

/** Public routes that must work without a session, such as /book/<slug>. */
const PUBLIC_PREFIXES = ["/book", "/api/booking", "/api/ai", "/api/paymongo/create-link"];

/**
 * Refreshes the Supabase auth session cookies on every request and enforces
 * redirects:
 * - unauthenticated users are sent to /login (except auth pages),
 * - authenticated users opening an auth page are sent to the dashboard.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // If Supabase is not configured, let the request through unguarded.
  if (!url || !anonKey) {
    return response;
  }

  const pathname = request.nextUrl.pathname;

  const isAuthPage = AUTH_PAGES.some(
    (page) => pathname === page || pathname.startsWith(`${page}/`)
  );

  const isPublicPage = PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // getUser() validates the JWT and refreshes tokens when needed.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Signed-in users visiting an auth page go to the dashboard.
  if (user && isAuthPage) {
    return redirect(request, "/", response);
  }

  // Signed-out users visiting a protected page go to login.
  if (!user && !isAuthPage && !isPublicPage) {
    return redirect(request, "/login", response);
  }

  return response;
}

function redirect(
  request: NextRequest,
  destination: "/" | "/login",
  current: NextResponse
) {
  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = destination;
  redirectUrl.search = "";
  const redirectResponse = NextResponse.redirect(redirectUrl);
  for (const cookie of current.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  return redirectResponse;
}
