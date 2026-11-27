"use client";

import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AppNotification } from "@/lib/types";

export function NotificationsDrawer({
  open,
  onOpenChange,
  notifications,
  onMarkAllRead,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription>
            Submissions, Gmail alerts, and automation run summaries.
          </SheetDescription>
        </SheetHeader>

        <div className="flex items-center justify-between px-4">
          <p className="text-xs text-slate-500">{notifications.length} total</p>
          <Button size="sm" variant="outline" onClick={onMarkAllRead}>
            Mark all read
          </Button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-4 pb-4">
          {notifications.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500">
              No notifications yet. Run automation to generate activity.
            </p>
          ) : (
            notifications.map((n) => (
              <article
                key={n.id}
                className={`rounded-xl border p-3 ${
                  n.read
                    ? "border-slate-200 bg-white"
                    : "border-teal-700/20 bg-teal-50/70"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">{n.title}</p>
                  {!n.read ? (
                    <span className="mt-1 size-2 shrink-0 rounded-full bg-teal-700" />
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-600">{n.body}</p>
                <p className="mt-2 text-[11px] text-slate-400">
                  {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })} ·{" "}
                  {n.type.replaceAll("_", " ")}
                </p>
              </article>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
