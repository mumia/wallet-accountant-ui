// The mock API's Realm Notifications (ADR-0030 in wallet-accountant), Operators
// only. `realmGuard` has answered 404 for a Realm the caller isn't admitted
// to; the mock has one User, so `read` is that Operator's own.
import type { components } from "../api/schema.gen";
import { realmOf, withRealm, type MockDb } from "./db";
import { http } from "./http";
import { operatorRefusal } from "./realm-handlers";

type Problem = components["schemas"]["Problem"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

export function realmNotificationHandlers(db: MockDb) {
  return [
    http.get("/realms/{realm_id}/notifications", ({ params, response }) => {
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const realm = realmOf(db.read(), params.realm_id);
      return response(200).json({ items: realm?.realmNotifications ?? [] });
    }),

    http.post("/realms/{realm_id}/notifications/{notification_id}/read", ({ params, response }) => {
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const state = db.read();
      const notification = realmOf(state, params.realm_id)?.realmNotifications?.find(
        ({ notification_id }) => notification_id === params.notification_id,
      );
      if (notification === undefined) {
        return response(404).json(notFound);
      }
      const read = { ...notification, read: true };
      db.write(
        withRealm(state, params.realm_id, (realm) => ({
          ...realm,
          realmNotifications: (realm.realmNotifications ?? []).map((item) =>
            item.notification_id === read.notification_id ? read : item,
          ),
        })),
      );
      return response(200).json(read);
    }),
  ];
}
