import {
  clerkMiddleware,
  createRouteMatcher,
} from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isLocalTestAuthEnabled } from "@/app/lib/localTestAuth";

const isProtectedRoute = createRouteMatcher([
  "/admin(.*)",
  "/api(.*)",
]);

const isMcpRoute = createRouteMatcher(["/api/mcp(.*)"]);

const isPublicStaticPage = createRouteMatcher([
  "/",
  "/privacy-policy",
  "/robots.txt",
  "/sitemap.xml",
  "/terms-and-conditions",
]);

const isPublicAppShellRoute = createRouteMatcher([
  "/library(.*)",
  "/review(.*)",
]);

const handleClerkMiddleware = clerkMiddleware(async (auth, request) => {
  if (isProtectedRoute(request) && !isLocalTestAuthEnabled()) {
    await auth.protect();
  }
});

export default function proxy(
  ...args: Parameters<typeof handleClerkMiddleware>
) {
  const [request] = args;

  if (process.env.WAXON_LOCAL_VAULT === "1" && (
    request.nextUrl.pathname.startsWith("/api/mcp")
    || request.nextUrl.pathname.includes("/realtime")
    || (request.nextUrl.pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method))
  )) {
    return NextResponse.json({ error: "This service is outside the local database/sign-in profile" }, { status: 503 });
  }

  if (request.nextUrl.pathname === "/") {
    if (isLocalTestAuthEnabled()) {
      return NextResponse.redirect(new URL("/review", request.url));
    }

    if (request.cookies.has("__session")) {
      return NextResponse.redirect(new URL("/review", request.url));
    }
  }

  if (isPublicStaticPage(request) || isPublicAppShellRoute(request)) {
    return NextResponse.next();
  }

  // MCP uses its own revocable bearer credential instead of a browser session.
  if (isMcpRoute(request)) {
    return NextResponse.next();
  }

  if (isLocalTestAuthEnabled() && isProtectedRoute(request)) {
    return NextResponse.next();
  }

  return handleClerkMiddleware(...args);
}

export const config = {
  matcher: [
    "/((?!_next|\\.well-known/workflow/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|avif|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/__clerk/:path*",
    "/(api|trpc)(.*)",
  ],
};
