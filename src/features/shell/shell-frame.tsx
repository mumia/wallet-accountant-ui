import type { ReactNode } from "react";

import { MainProvided } from "../../components/main-landmark";
import { RealmRow } from "../../components/realm-row";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../../components/ui/sidebar";
import { UserMenu } from "./user-menu";

/**
 * The frame every signed-in screen in a Realm shares: a left sidebar (a drawer
 * on narrow screens) with the Realm row and `header` on top, `nav` in the
 * middle and the User menu at the bottom; beside it a top bar naming `title`
 * on narrow screens, and the screen. A Household's screens and Realm settings
 * each supply their own header and nav.
 */
export function ShellFrame({
  header,
  nav,
  title,
  children,
}: {
  /** Under the Realm row: the Household switcher and the bell, when there's a Household. */
  header?: ReactNode;
  nav: ReactNode;
  /** What the narrow top bar names. */
  title: string;
  children: ReactNode;
}) {
  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <SidebarRealmRow />
          {header}
        </SidebarHeader>
        <SidebarContent>{nav}</SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <UserMenu />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <span className="truncate font-medium md:hidden">{title}</span>
        </header>
        <div className="flex-1 p-4 md:p-6">
          <MainProvided>{children}</MainProvided>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** The Realm row in the sidebar, which closes the drawer when it leaves for another page. */
function SidebarRealmRow() {
  const { setOpenMobile } = useSidebar();
  return (
    <RealmRow
      className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      onSwitch={() => {
        setOpenMobile(false);
      }}
    />
  );
}
