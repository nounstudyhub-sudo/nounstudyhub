import { handleEmailLinkRequest } from "@/lib/auth/request-email-link";

export async function POST(request: Request) {
  return handleEmailLinkRequest(request);
}
