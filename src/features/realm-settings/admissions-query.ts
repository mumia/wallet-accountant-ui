import type { Api } from "../../api/client";

/** `listAdmissions` of `realmId`: everyone admitted to it, oldest first (Operators only). */
export const admissionsQuery = (api: Api["api"], realmId: string) =>
  api.queryOptions("get", "/realms/{realm_id}/admissions", {
    params: { path: { realm_id: realmId } },
  });
