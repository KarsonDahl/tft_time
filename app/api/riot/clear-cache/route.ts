import { NextResponse } from 'next/server';
import { clearRecentMatches, getPuuidMapping } from '@/lib/matchCache';

function buildNameKey(region: string, summoner: string) {
  return `${region.toLowerCase()}:${summoner.toLowerCase()}`;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const summoner = searchParams.get('summoner') ?? '';
  const region = searchParams.get('region') ?? 'na1';
  const puuid = searchParams.get('puuid') ?? '';
  const RECENT_COUNT = 10;

  if (!summoner && !puuid) {
    return NextResponse.json({ error: 'Provide summoner+region or puuid.' }, { status: 400 });
  }

  try {
    let targetPuuid = puuid;

    if (!targetPuuid && summoner) {
      const mapping = await getPuuidMapping(buildNameKey(region, summoner));
      targetPuuid = mapping?.puuid ?? '';
    }

    if (!targetPuuid) {
      return NextResponse.json({ error: 'No matching cached player found.' }, { status: 404 });
    }

    // Only the most recent matches are dropped (their ids stay cached so a
    // fetch-missing run re-downloads them); older matches, rank history and
    // the name mapping are untouched.
    const removed = await clearRecentMatches(targetPuuid, RECENT_COUNT);

    return NextResponse.json({
      ok: true,
      puuid: targetPuuid,
      cleared: removed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
