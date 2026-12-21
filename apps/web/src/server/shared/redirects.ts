// Old URLs that no longer have a page, and where they go instead. Search Console found
// /guides/marathon-points (and its trailing-slash form) returning 404, crawled on 2026-12-14.
// The guide that covers marathon points and the cap is /guides/how-much-to-buy.
const redirects = new Map([["/guides/marathon-points", "/guides/how-much-to-buy"]]);

/** A permanent redirect for an old URL, or undefined when the request is not one. */
export function redirectResponse(request: Request): Response | undefined {
  const url = new URL(request.url);
  const to = redirects.get(url.pathname.replace(/\/$/, ""));
  if (to === undefined) return undefined;
  return Response.redirect(new URL(to, url), 301);
}
