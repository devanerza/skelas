import crypto from "node:crypto";
import { HttpError } from "../utils/http-error";

const STRIPE_API = "https://api.stripe.com/v1";

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export async function createCheckoutSession(params: {
  institutionId: string;
  plan: "PROFESSIONAL" | "ENTERPRISE";
  priceUsd: number;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; url: string }> {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    throw new HttpError(
      503,
      "Stripe is not configured (set STRIPE_SECRET_KEY)",
      "STRIPE_NOT_CONFIGURED"
    );
  }

  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("success_url", params.successUrl);
  form.set("cancel_url", params.cancelUrl);
  form.set("client_reference_id", params.institutionId);
  form.set("metadata[institutionId]", params.institutionId);
  form.set("metadata[plan]", params.plan);
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", "usd");
  form.set("line_items[0][price_data][unit_amount]", String(Math.round(params.priceUsd * 100)));
  form.set("line_items[0][price_data][recurring][interval]", "month");
  form.set("line_items[0][price_data][product_data][name]", `Skelas ${params.plan}`);

  const response = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });
  const data: any = await response.json();
  if (!response.ok) {
    throw new HttpError(
      502,
      `Stripe error: ${data?.error?.message || response.statusText}`,
      "STRIPE_ERROR"
    );
  }
  return { id: data.id, url: data.url };
}

export function verifyStripeSignature(
  payload: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
  toleranceSeconds = 300
): boolean {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split(",").map((p) => p.trim());
  const timestamp = parts.find((p) => p.startsWith("t="))?.slice(2);
  const signatures = parts
    .filter((p) => p.startsWith("v1="))
    .map((p) => p.slice(3));
  if (!timestamp || signatures.length === 0) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(age) || age > toleranceSeconds) return false;

  const signedPayload = `${timestamp}.${payload.toString()}`;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(signedPayload)
    .digest("hex");

  return signatures.some((sig) => {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}
