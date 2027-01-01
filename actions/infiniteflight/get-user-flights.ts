'use server';

import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { users } from '@/db/schema';
import { getIFUserFlightsById } from '@/lib/if-api';
import { authActionClient } from '@/lib/safe-action';

export const getUserFlightsAction = authActionClient.action(
  async ({ ctx: { userId } }) => {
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

    const flights = await getIFUserFlightsById(user.infiniteFlightId);

    return flights;
  }
);
