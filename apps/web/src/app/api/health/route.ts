export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { status: 'ok', build: process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
