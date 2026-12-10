import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { subscriptionRequired } from '@/lib/gate-api';

import { backendUrlFor } from '@/lib/proxy-path';
import { clientIp } from '@/lib/ip-rate-limit';
// Use internal backend URL for server-side requests
const API_URL = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';

/**
 * This route is the ONLY authenticated way into the /router/* API.
 *
 * The user id is taken from the NextAuth session here, server-side, and vouched
 * for to the API with ROUTER_INTERNAL_TOKEN. The API refuses any x-user-id that
 * does not arrive with that token, so a browser cannot claim to be another user.
 *
 * nginx must NOT have an /api/router/ location — if it proxies straight to
 * port 4000 it bypasses this route, and the API sees a browser-supplied
 * x-user-id with no token and rejects it.
 *
 * Every answer goes out with nosniff, the sandboxing CSP and no-store, as the
 * account proxy's pass-through does (app/api/account/[...path]/route.ts, M3
 * security review SHOULD-3): it is served on this site's origin to a signed-in
 * browser, so it never relies on the API's own headers for that. Only headers
 * are set; the status and the body are passed on as they are.
 */
async function proxyRequest(request: NextRequest, path: string[], method: string) {
  const res = await forwardRequest(request, path, method);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

async function forwardRequest(
  request: NextRequest,
  path: string[],
  method: string
) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'User authentication required' },
      { status: 401 }
    );
  }

  // Paid-only: the router is the product, so a walled account gets none of it (lib/gate-api.ts).
  const wall = subscriptionRequired(session);
  if (wall) return wall;

  const internalToken = process.env.ROUTER_INTERNAL_TOKEN;
  if (!internalToken) {
    console.error('[API Proxy] ROUTER_INTERNAL_TOKEN is not set');
    return NextResponse.json(
      { error: 'Service misconfigured', message: 'Router API is unavailable' },
      { status: 503 }
    );
  }

  try {
    const url = new URL(request.url);
    const backendUrl = backendUrlFor(API_URL, 'router', path, url.search);
    // A piece that could leave /router/ ("..", an encoded slash, ...) never reaches the API (lib/proxy-path.ts).
    if (!backendUrl) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    console.log('[API Proxy] Request:', {
      method,
      backendUrl,
      userId: session.user.id,
      path: path.join('/')
    });

    const headers: Record<string, string> = {
      'x-user-id': session.user.id,
      'x-internal-token': internalToken,
    };
    // User-run tests of listed hosts (Phase 4 F7): their limits hold across accounts, and one of the links between two
    // accounts is the address they test from, so these paths alone carry the address and agent this proxy vouches for
    // (as the account proxy does). Every other /router/* request is sent exactly as before.
    if (path[0] === 'marketplace' && path[1] === 'tests') {
      headers['x-asl-client-ip'] = clientIp(request);
      headers['x-asl-client-ua'] = (request.headers.get('user-agent') ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, 400);
    }

    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      const contentType = request.headers.get('content-type');
      if (contentType?.includes('application/json')) {
        // A JSON content type with an empty body is "no body", and a body that is not JSON is the
        // caller's mistake (400). request.json() threw on both, which surfaced as a 500
        // ("Unexpected end of JSON input"), found by the 2026-10-19 end-to-end router test.
        const text = await request.text();
        if (text.trim()) {
          try {
            JSON.parse(text);
          } catch {
            return NextResponse.json(
              { error: 'Invalid JSON', message: 'The request body is not valid JSON' },
              { status: 400 }
            );
          }
          headers['Content-Type'] = 'application/json';
          body = text;
        }
      }
    }

    const response = await fetch(backendUrl, {
      method,
      headers,
      body,
    });

    console.log('[API Proxy] Response:', {
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get('content-type')
    });

    const contentType = response.headers.get('content-type');

    // Pass non-JSON bodies straight through — the CSV activity export at
    // /router/monitoring/export/activity is one, and turning it into a 502 here
    // would break the download.
    if (!contentType || !contentType.includes('application/json')) {
      const passthroughHeaders = new Headers();
      if (contentType) passthroughHeaders.set('content-type', contentType);
      const disposition = response.headers.get('content-disposition');
      if (disposition) passthroughHeaders.set('content-disposition', disposition);

      return new NextResponse(await response.arrayBuffer(), {
        status: response.status,
        headers: passthroughHeaders,
      });
    }

    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error('[API Proxy] Error:', error);
    console.error('[API Proxy] Error details:', {
      message: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined
    });
    return NextResponse.json(
      { 
        error: 'Internal Server Error', 
        message: error instanceof Error ? error.message : 'Failed to proxy request',
        details: 'Check server logs for more information'
      },
      { status: 500 }
    );
  }
}

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ path: string[] }> }
) {
  const params = await props.params;
  return proxyRequest(request, params.path, 'GET');
}

export async function POST(
  request: NextRequest,
  props: { params: Promise<{ path: string[] }> }
) {
  const params = await props.params;
  return proxyRequest(request, params.path, 'POST');
}

export async function PUT(
  request: NextRequest,
  props: { params: Promise<{ path: string[] }> }
) {
  const params = await props.params;
  return proxyRequest(request, params.path, 'PUT');
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ path: string[] }> }
) {
  const params = await props.params;
  return proxyRequest(request, params.path, 'DELETE');
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ path: string[] }> }
) {
  const params = await props.params;
  return proxyRequest(request, params.path, 'PATCH');
}
