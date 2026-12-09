import type { ReactNode } from "react";

/** A section of Realm settings: its heading, then its content, in the shell's column. */
export function RealmSettingsPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}
