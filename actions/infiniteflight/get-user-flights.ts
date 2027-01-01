'use server';

import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/db';
import { users } from '@/db/schema';
import {
  getIFLiveries,
  getIFUserFlightsById,
} from '@/lib/if-api';
import { authActionClient } from '@/lib/safe-action';

export const getUserFlightsAction = authActionClient
  .inputSchema(
    z.object({
      page: z.number().int().min(1).default(1),
    })
  )
  .action(async ({ parsedInput, ctx: { userId } }) => {
    const user = await db
      .select({
        infiniteFlightId: users.infiniteFlightId,
      })
      .from(users)
      .where(eq(users.id, userId))
      .get();

    if (!user?.infiniteFlightId) {
      throw new Error(
        'Your Infinite Flight account is not linked. Update your IFC username in Settings first.'
      );
    }

    const [flights, liveries] = await Promise.all([
      getIFUserFlightsById(user.infiniteFlightId, parsedInput.page),
      getIFLiveries(),
    ]);

    const liveryLookup = new Map<
      string,
      { aircraftName: string; liveryName: string }
    >();

    for (const aircraft of liveries.aircraft) {
      for (const livery of aircraft.liveries) {
        liveryLookup.set(livery.id, {
          aircraftName: aircraft.name,
          liveryName: livery.name,
        });
      }
    }

    const enrichedFlights = flights.data.map((flight) => {
      const liveryInfo = flight.liveryId
        ? liveryLookup.get(flight.liveryId)
        : undefined;

      const aircraftInfo = liveries.aircraft.find(
        (aircraft) => aircraft.aircraftID === flight.aircraftId
      );

      return {
        ...flight,
        aircraftName:
          aircraftInfo?.name ?? liveryInfo?.aircraftName ?? null,
        liveryName: liveryInfo?.liveryName ?? null,
      };
    });

    return {
      ...flights,
      data: enrichedFlights,
    };
  });
