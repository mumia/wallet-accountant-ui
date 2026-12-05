// The Household's Forecast (`getForecast`), worked out by the backend when
// read. A Scheduled transaction or Occurrence write invalidates it
// (src/features/scheduled/scheduled-query.ts lists its path).
import type { Api } from "../../api/client";

export const forecastQuery = (api: Api["api"], householdId: string) =>
  api.queryOptions("get", "/households/{household_id}/forecast", {
    params: { path: { household_id: householdId } },
  });
