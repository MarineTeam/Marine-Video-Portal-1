// Keeps a browser in children's mode on the children's page (kidMode.js, which
// is what actually refuses it everything else).
import { NextResponse } from 'next/server';

// Signing out and in are Auth0's; the theme is the same for everyone.
const OPEN = /^\/(kids|api\/kids|api\/theme|_next|(api\/)?auth\/(login|logout|callback))(\/|$)/;

export async function keepToKids(auth0, request) {
  const { pathname } = request.nextUrl;
  if (OPEN.test(pathname)) return null;
  let kid = null;
  try {
    kid = await auth0.getKid(request);
  } catch {
    return null; // the page or route asked for decides for itself
  }
  if (!kid) return null;
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Not in children’s mode' }, { status: 403 });
  return NextResponse.redirect(new URL('/kids', request.url));
}
