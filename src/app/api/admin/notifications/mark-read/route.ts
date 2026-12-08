import { POST as postNotifications } from "../route";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { id?: unknown } | null;
  const headers = new Headers({ "Content-Type": "application/json" });
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("Cookie", cookie);

  return postNotifications(new Request(request.url, {
    method: "POST",
    headers,
    body: JSON.stringify({ id: body?.id }),
  }));
}
