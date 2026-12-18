import { NextResponse } from 'next/server';
import getDolarTasa from '@/util/getDolarTasa';

export async function GET() {
  const tasa = await getDolarTasa();
  return NextResponse.json({ tasa }, { headers: { 'Cache-Control': 'public, s-maxage=300' } });
}
