import { setupServer } from "msw/node";

import { createMockDb } from "../mocks/db";
import { createHandlers } from "../mocks/handlers";

/**
 * The day the test db's fixtures are dated from (Home's Scheduled
 * transactions are relative to today), so tests don't drift with the
 * calendar. A test that reads Occurrences or the Forecast pins `Date` to it.
 */
export const fixtureToday = "2026-11-22";

/** The mock API's data; reset to the default scenario after each test. */
export const mockDb = createMockDb(undefined, () => fixtureToday);

/** The mock API every test runs against; unhandled requests fail the test. */
export const server = setupServer(...createHandlers(mockDb));
