import { db } from '@/db';
import { airline } from '@/db/schema';
import { decrypt } from '@/lib/encryption';
import type { IFUsersResponse, UserStats } from '@/types/if';
import type { LiveriesResponse } from '@/types/shared';

// Cache Infinite Flight user statistics for up to one hour.
const IF_USER_STATS_CACHE_TTL_MS = 60 * 60 * 1000;

const ifUserStatsCache = new Map<
  string,
  { data: UserStats; timestamp: number }
>();

export async function getIFUserStatsById(userId: string): Promise<UserStats> {
  const cached = ifUserStatsCache.get(userId);

  if (cached && Date.now() - cached.timestamp < IF_USER_STATS_CACHE_TTL_MS) {
    return cached.data;
  }

  const airlineData = await db.select().from(airline).get();

  if (!airlineData?.infiniteFlightApiKey) {
    throw new Error('Infinite Flight API key not configured');
  }

  const apiKey = decrypt(airlineData.infiniteFlightApiKey);

  const response = await fetch(
    'https://api.infiniteflight.com/public/v2/users',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ userIds: [userId] }),
      cache: 'no-store',
    }
  );

  if (!response.ok) {
    throw new Error(`Infinite Flight API error (${response.status})`);
  }

  const data: IFUsersResponse = await response.json();

  if (data.errorCode !== 0) {
    throw new Error(`Infinite Flight API error (${data.errorCode})`);
  }

  const user = data.result.find((item) => item.userId === userId);

  if (!user) {
    throw new Error('Infinite Flight user not found');
  }

  ifUserStatsCache.set(userId, {
    data: user,
    timestamp: Date.now(),
  });

  return user;
}

export async function getIFUserStats(
  discourseNames: string[]
): Promise<UserStats[]> {
  try {
    const airlineData = await db.select().from(airline).get();

    if (!airlineData?.infiniteFlightApiKey) {
      throw new Error('Infinite Flight API key not configured');
    }

    const apiKey = decrypt(airlineData.infiniteFlightApiKey);
    const API_URL = 'https://api.infiniteflight.com/public/v2/users';

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        discourseNames,
      }),
    });

    if (!response.ok) {
      throw new Error(
        `Failed to fetch Infinite Flight data (${response.status})`
      );
    }

    const data: IFUsersResponse = await response.json();

    if (data.errorCode !== 0) {
      throw new Error(`Infinite Flight API returned error: ${data.errorCode}`);
    }

    return data.result;
  } catch {
    throw new Error('Failed to fetch Infinite Flight data');
  }
}

export async function getIFUserByDiscourseUsername(
  discourseUsername: string
): Promise<UserStats | null> {
  try {
    const results = await getIFUserStats([discourseUsername]);
    return (
      results.find((user) => user.discourseUsername === discourseUsername) ||
      null
    );
  } catch {
    return null;
  }
}

export async function getIFLiveries(): Promise<LiveriesResponse> {
  try {
    const IF_LIVERIES_CACHE_TTL_MS = 43_200_000;
    const now = Date.now();

    if (
      ifLiveriesCache &&
      now - ifLiveriesCache.timestamp < IF_LIVERIES_CACHE_TTL_MS
    ) {
      return ifLiveriesCache.data;
    }

    const airlineData = await db.select().from(airline).get();

    if (!airlineData?.infiniteFlightApiKey) {
      throw new Error('Infinite Flight API key not configured');
    }

    const apiKey = decrypt(airlineData.infiniteFlightApiKey);
    const API_URL = `https://api.infiniteflight.com/public/v2/aircraft/liveries?apikey=${apiKey}`;

    const res = await fetch(API_URL, {
      cache: 'force-cache',
      next: { revalidate: 43_200 },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch Infinite Flight data (${res.status})`);
    }

    type LiveryItem = {
      id: string;
      aircraftID: string;
      aircraftName: string;
      liveryName: string;
    };

    type ApiResponse = {
      errorCode: number;
      result: LiveryItem[];
    };

    const data: ApiResponse = await res.json();

    if (data.errorCode !== 0) {
      throw new Error(`Infinite Flight API returned error: ${data.errorCode}`);
    }

    const aircraftMap = new Map<
      string,
      { aircraftID: string; liveries: Array<{ id: string; name: string }> }
    >();

    for (const livery of data.result) {
      if (!aircraftMap.has(livery.aircraftName)) {
        aircraftMap.set(livery.aircraftName, {
          aircraftID: livery.aircraftID,
          liveries: [],
        });
      }

      aircraftMap.get(livery.aircraftName)!.liveries.push({
        id: livery.id,
        name: livery.liveryName,
      });
    }

    const aircraft = [...aircraftMap.entries()].map(
      ([name, { aircraftID, liveries }]) => ({
        name,
        aircraftID,
        liveries,
      })
    );

    const response: LiveriesResponse = { aircraft };

    ifLiveriesCache = {
      data: response,
      timestamp: Date.now(),
    };

    return response;
  } catch {
    throw new Error('Failed to fetch Infinite Flight data');
  }
}

export interface IFSessionInfo {
  maxUsers: number;
  id: string;
  name: string;
  userCount: number;
  type: number;
  worldType: number;
  minimumGradeLevel: number;
  minimumAppVersion: string | null;
  maximumAppVersion: string | null;
}

export interface IFUserFlight {
  id: string;
  created: string;
  userId: string;
  aircraftId: string;
  liveryId: string;
  callsign: string;
  server: string;
  dayTime: number;
  nightTime: number;
  totalTime: number;
  landingCount: number;
  originAirport: string | null;
  destinationAirport: string | null;
  xp: number;
  fuelUsedKg: number | null;
  worldType: number;
}

export interface IFUserFlightsResponse {
  errorCode: number;
  result: {
    pageIndex: number;
    totalPages: number;
    totalCount: number;
    hasPreviousPage: boolean;
    hasNextPage: boolean;
    data: IFUserFlight[];
  };
}

// Infinite Flight user endpoints must not be requested more often than
// once every five minutes. Cached responses expire after one hour.
const IF_USER_FLIGHTS_CACHE_TTL_MS = 60 * 60 * 1000;

const ifUserFlightsCache = new Map<
  string,
  { data: IFUserFlightsResponse['result']; timestamp: number }
>();

export async function getIFUserFlightsById(
  userId: string,
  page = 1
): Promise<IFUserFlightsResponse['result']> {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error('Invalid flight history page');
  }

  const cacheKey = `${userId}:${page}`;
  const cached = ifUserFlightsCache.get(cacheKey);

  if (
    cached &&
    Date.now() - cached.timestamp < IF_USER_FLIGHTS_CACHE_TTL_MS
  ) {
    return cached.data;
  }

  const airlineData = await db.select().from(airline).get();

  if (!airlineData?.infiniteFlightApiKey) {
    throw new Error('Infinite Flight API key not configured');
  }

  const apiKey = decrypt(airlineData.infiniteFlightApiKey);
  const url = `https://api.infiniteflight.com/public/v2/users/${encodeURIComponent(
    userId
  )}/flights?page=${page}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`Infinite Flight API error (${response.status})`);
  }

  const data: IFUserFlightsResponse = await response.json();

  if (data.errorCode !== 0) {
    throw new Error(`Infinite Flight API error (${data.errorCode})`);
  }

  if (!data.result || !Array.isArray(data.result.data)) {
    throw new Error('Invalid Infinite Flight flight history response');
  }

  ifUserFlightsCache.set(cacheKey, {
    data: data.result,
    timestamp: Date.now(),
  });

  return data.result;
}

let ifLiveriesCache: {
  data: LiveriesResponse;
  timestamp: number;
} | null = null;

const IF_SESSION_CACHE_TTL_MS = 30 * 60 * 1000;

let ifSessionCache: {
  session: IFSessionInfo | null;
  timestamp: number;
} | null = null;

export async function getIFSession(): Promise<IFSessionInfo | null> {
  if (
    ifSessionCache &&
    Date.now() - ifSessionCache.timestamp < IF_SESSION_CACHE_TTL_MS
  ) {
    return ifSessionCache.session;
  }

  const airlineData = await db.select().from(airline).get();

  if (!airlineData?.infiniteFlightApiKey) {
    throw new Error('Infinite Flight API key not configured');
  }

  const apiKey = decrypt(airlineData.infiniteFlightApiKey);
  const url = `https://api.infiniteflight.com/public/v2/sessions?apikey=${apiKey}`;

  const res = await fetch(url, { cache: 'no-store' });

  if (!res.ok) {
    throw new Error(`Failed to fetch IF sessions (${res.status})`);
  }

  type SessionsResponse = {
    errorCode: number;
    result: IFSessionInfo[];
  };

  const data: SessionsResponse = await res.json();

  if (data.errorCode !== 0) {
    throw new Error(`Infinite Flight API returned error: ${data.errorCode}`);
  }

  const session = data.result.find((s) => s.worldType === 3) ?? null;

  ifSessionCache = {
    session,
    timestamp: Date.now(),
  };

  return session;
}
