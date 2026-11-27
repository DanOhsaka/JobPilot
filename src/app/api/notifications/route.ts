import { NextResponse } from "next/server";
import { readStore, updateStore } from "@/lib/store";

export async function GET() {
  const data = await readStore();
  return NextResponse.json({
    notifications: data.notifications,
    unread: data.notifications.filter((n) => !n.read).length,
  });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as { id?: string; markAllRead?: boolean };
  const data = await updateStore((store) => {
    if (body.markAllRead) {
      store.notifications = store.notifications.map((n) => ({ ...n, read: true }));
    } else if (body.id) {
      store.notifications = store.notifications.map((n) =>
        n.id === body.id ? { ...n, read: true } : n
      );
    }
    return store;
  });

  return NextResponse.json({
    notifications: data.notifications,
    unread: data.notifications.filter((n) => !n.read).length,
  });
}
