// The Household's Forecast (`getForecast`), worked out by the backend when
// read. A Scheduled transaction or Occurrence write invalidates it
// (src/features/scheduled/scheduled-query.ts lists its path).
import type { Api } from "../../api/client";

export const forecastQuery = (api: Api["api"], realmId: string, householdId: string) =>
  api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/forecast", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  });
