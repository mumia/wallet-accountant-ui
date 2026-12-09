import { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { components } from "../../api/schema.gen";
import { defaultNS, resources } from "../../app/i18n";
import { notificationsKey, pollNotificationsSoon } from "../../lib/notifications";
import { extensibleEnum } from "../../test/contract";
import { missingPayment, notificationKinds } from "./notifications-bell";

type Notification = components["schemas"]["Notification"];

describe("Notifications", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("knows every kind of the Household the contract lists", () => {
    // A Realm's kinds are listed in Realm settings, never in the bell (realms spec).
    const realmKinds = ["OPERATOR_PROMOTED", "OPERATOR_DEMOTED", "ADMISSION_REVOKED"];
    expect([...notificationKinds].sort()).toEqual(
      extensibleEnum("Notification")
        .filter((kind) => !realmKinds.includes(kind))
        .sort(),
    );
  });

  it("are reread about 3 s and 10 s after a Statement import", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();

    pollNotificationsSoon(queryClient, "r", "home");
    vi.advanceTimersByTime(2_999);
    expect(invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(7_000);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenLastCalledWith({ queryKey: notificationsKey("r", "home") });
  });
});

describe("a Missing payment Notification", () => {
  const i18n = i18next.createInstance();
  beforeAll(async () => {
    await i18n.init({ lng: "en", defaultNS, resources, interpolation: { escapeValue: false } });
  });

  const salary = "0190f5f2-7c00-7000-8000-000000000f02";
  const notification: Notification = {
    notification_id: "b841d7c6-433e-5012-bdea-319917c1920f",
    kind: "MISSING_PAYMENT",
    scheduled_transaction_id: salary,
    account_id: "0190f5f2-7c00-7000-8000-000000000a01",
    occurrence_date: "2027-02-25",
    expected_amount: { amount: "3000.00", currency: "EUR" },
    name: "Salary",
    created_at: "2027-03-03T00:12:09Z",
    read: false,
  };
  const shell = () => i18n.getFixedT("en", "shell");
  const of = (fields: Partial<Notification>) =>
    missingPayment({ ...notification, ...fields }, shell(), 2027);

  it("names the Scheduled transaction, its signed amount and date, and its Occurrence", () => {
    const shown = of({});
    expect(shown?.occurrence).toBe(`${salary}:2027-02-25`);
    expect(shown?.text).toMatch(/^Salary \(\+€?3,000\.00\) expected on .+ hasn't arrived$/);
    expect(shown?.text).toContain("25");
    expect(shown?.text).not.toContain("2027");
  });

  it("is shown as sent without its fields, or for another kind", () => {
    const nameless = { ...notification };
    delete nameless.name;
    const undated = { ...notification };
    delete undated.occurrence_date;
    expect(missingPayment(nameless, shell(), 2027)).toBeUndefined();
    expect(missingPayment(undated, shell(), 2027)).toBeUndefined();
    expect(of({ kind: "MEMBER_JOINED" })).toBeUndefined();
  });
});
