import { expect, test } from "vitest";
import { DrawError, errorFacts, failureLog, failureMessage, redact, refusalOf, unavailableMessage, type Refused } from "./draw";

// Made-up keys in the shape of real ones, for the redaction tests. Each is put together from two
// halves so that no key-shaped text sits in the repository for a secret scanner to trip over.
const FAKE_OPENAI_KEY = "sk-" + "proj-abcdefghijklmnopqrstuvwxyz0123456789";
const FAKE_GOOGLE_KEY = "AIza" + "SyA-abcdefghijklmnopqrstuvwxyz012345";
const FAKE_GATEWAY_KEY = "vck" + "_1234567890abcdefghij";

// The errors below are shaped like the real ones: the AI SDK's APICallError
// for OpenAI, the Gemini SDK's own error, and the gateway SDK's GatewayError.

const PROMPT = "PANEL 1 — a secret story about a birthday in a brick plaza";

function openaiError(status: number, body: { type?: string; code?: string | null; message: string }) {
  return Object.assign(new Error(body.message), {
    name: "AI_APICallError",
    statusCode: status,
    url: "https://api.openai.com/v1/images/generations",
    requestBodyValues: { model: "gpt-image-2.6-sunburst", prompt: PROMPT },
    responseHeaders: { authorization: `Bearer ${FAKE_OPENAI_KEY}` },
    responseBody: JSON.stringify({ error: body }),
    data: { error: body },
  });
}

const NO_CREDITS = openaiError(429, {
  type: "insufficient_quota",
  code: "credit_balance_exhausted",
  message: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
});

const OVER_QUOTA = openaiError(429, {
  type: "insufficient_quota",
  code: "insufficient_quota",
  message: "You exceeded your current quota, please check your plan and billing details.",
});

const BAD_KEY = openaiError(401, {
  type: "invalid_request_error",
  code: "invalid_api_key",
  message: "Incorrect API key provided: sk-proj-********************************abcd. You can find your API key at https://platform.openai.com/account/api-keys.",
});

const UNVERIFIED = openaiError(403, {
  type: "invalid_request_error",
  code: null,
  message:
    "Your organization must be verified to use the model `gpt-image-2.6-sunburst`. Please go to: https://platform.openai.com/settings/organization/general and click on Verify Organization.",
});

const NOT_ALLOWED = openaiError(403, {
  type: "invalid_request_error",
  code: "model_not_found",
  message: "Project `proj_AbCdEf123456` does not have access to model `gpt-image-2.6-sunburst`",
});

const BUSY = openaiError(429, {
  type: "requests",
  code: "rate_limit_exceeded",
  message: "Rate limit reached for gpt-image-2.6-sunburst in organization org-AbCdEf1234567890 on images per minute: Limit 5, Used 5. Please try again in 12s.",
});

const BAD_SIZE = openaiError(400, { type: "invalid_request_error", code: "invalid_value", message: "Invalid value: '1024x1537'. Supported values are: '1024x1024', '1024x1536'." });

const GEMINI_FREE = Object.assign(
  new Error("429 Rate limit exceeded for model gemini-nano-banana-2.1 (limit: 0 input tokens per minute on Free Tier). Please upgrade your tier at https://ai.dev/rate-limit."),
  {
    name: "RateLimitError",
    status: 429,
    error: { error: { code: "too_many_requests", message: "Rate limit exceeded for model gemini-nano-banana-2.1 (limit: 0 input tokens per minute on Free Tier). Please upgrade your tier at https://ai.dev/rate-limit." } },
  },
);

const GEMINI_BUSY = Object.assign(new Error("429 Rate limit exceeded for model gemini-nano-banana-2.1 (limit: 10 requests per minute)."), {
  name: "RateLimitError",
  status: 429,
});

// What the Gemini SDK really raises for a rejected key (captured from a real call with a made-up key):
// nothing useful in the message or in `error`, and Google's answer in `body`, as a list.
const GEMINI_WRAPPER = '400 API error occurred: {"httpMeta":{"response":{},"request":{}}}';
const GEMINI_BAD_KEY = Object.assign(new Error(GEMINI_WRAPPER), {
  name: "BadRequestError",
  status: 400,
  statusCode: 400,
  error: { httpMeta: { response: {}, request: {} } },
  body: JSON.stringify(
    [
      {
        error: {
          code: 400,
          message: "API key not valid. Please pass a valid API key.",
          status: "INVALID_ARGUMENT",
          details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID", domain: "googleapis.com" }],
        },
      },
    ],
    null,
    2,
  ),
});

// The same wrapper around a free-tier refusal, as Google words it.
const GEMINI_FREE_WRAPPED = Object.assign(new Error('429 API error occurred: {"httpMeta":{"response":{},"request":{}}}'), {
  name: "RateLimitError",
  status: 429,
  error: { httpMeta: { response: {}, request: {} } },
  body: JSON.stringify([
    {
      error: {
        code: 429,
        message:
          "You exceeded your current quota, please check your plan and billing details.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-3-pro-image",
        status: "RESOURCE_EXHAUSTED",
      },
    },
  ]),
});

// What the gateway really answers on the free tier: a 403 inside its "internal server error" class.
const GATEWAY_FREE = Object.assign(
  new Error("Free tier users do not have access to this model. Upgrade to paid credits at https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dtop-up for unrestricted access."),
  { name: "GatewayInternalServerError", type: "internal_server_error", statusCode: 403 },
);

const GATEWAY_BAD_KEY = Object.assign(new Error("Invalid API key."), { name: "GatewayAuthenticationError", type: "authentication_error", statusCode: 401 });

// On the chat path the AI SDK swaps the gateway's own error for this one (captured from a real call):
// no status, no type, and terminal colour codes in the message.
const GATEWAY_UNSIGNED = Object.assign(
  new Error(
    "\u001b[1m\u001b[31mUnauthenticated request to AI Gateway.\u001b[0m\n\nTo authenticate, set the \u001b[33mAI_GATEWAY_API_KEY\u001b[0m environment variable with your API key.\n\nLearn more: \u001b[34mhttps://ai-sdk.dev/unauthenticated-ai-gateway\u001b[0m\n\n",
  ),
  { name: "GatewayAuthenticationError" },
);

const GATEWAY_DOWN = Object.assign(new Error("Internal server error"), { name: "GatewayInternalServerError", type: "internal_server_error", statusCode: 500 });

const refused = (route: Refused["route"], error: unknown): Refused => ({ route, refusal: refusalOf(route, error)!, facts: errorFacts(error) });

test("the facts of a failure are read from the provider's own answer", () => {
  expect(errorFacts(NO_CREDITS)).toEqual({
    status: 429,
    type: "insufficient_quota",
    code: "credit_balance_exhausted",
    message: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
  });
  // The Gemini SDK nests the answer one level down and prefixes its message with the status.
  expect(errorFacts(GEMINI_FREE)).toMatchObject({ status: 429, code: "too_many_requests" });
  expect(errorFacts(GEMINI_FREE).message).toMatch(/^Rate limit exceeded for model/);
  // Only a raw body to go on, and Google's own layout: a numeric code, its name, and the reason in the details.
  expect(errorFacts(GEMINI_BAD_KEY)).toEqual({ status: 400, type: "", code: "API_KEY_INVALID", message: "API key not valid. Please pass a valid API key." });
  expect(errorFacts(GEMINI_FREE_WRAPPED)).toMatchObject({ status: 429, code: "RESOURCE_EXHAUSTED" });
  // The gateway's error carries its type on itself; one wrapped in another is still found.
  expect(errorFacts(GATEWAY_FREE)).toMatchObject({ status: 403, type: "internal_server_error" });
  expect(errorFacts(Object.assign(new Error("Failed after 1 attempt."), { cause: NO_CREDITS }))).toMatchObject({ status: 429, code: "credit_balance_exhausted" });
  // Anything else still gives an answer.
  expect(errorFacts(new Error("fetch failed"))).toEqual({ status: 0, type: "", code: "", message: "fetch failed" });
  expect(errorFacts("nope")).toEqual({ status: 0, type: "", code: "", message: "nope" });
  expect(errorFacts(undefined)).toEqual({ status: 0, type: "", code: "", message: "" });
});

test("a refusal is told apart by route: credits, key, verification, model, free tier", () => {
  expect(refusalOf("openai", NO_CREDITS)).toBe("credits");
  expect(refusalOf("openai", OVER_QUOTA)).toBe("credits");
  expect(refusalOf("openai", BAD_KEY)).toBe("key");
  expect(refusalOf("openai", UNVERIFIED)).toBe("unverified");
  expect(refusalOf("openai", NOT_ALLOWED)).toBe("model");
  expect(refusalOf("gemini", GEMINI_FREE)).toBe("free-tier");
  expect(refusalOf("gemini", GEMINI_FREE_WRAPPED)).toBe("free-tier");
  expect(refusalOf("gemini", GEMINI_BAD_KEY)).toBe("key");
  expect(refusalOf("gateway", GATEWAY_FREE)).toBe("credits");
  expect(refusalOf("gateway", GATEWAY_BAD_KEY)).toBe("key");
  expect(refusalOf("gateway", GATEWAY_UNSIGNED)).toBe("key");
  // Refused for who is asking, with nothing more known.
  expect(refusalOf("gateway", Object.assign(new Error("Forbidden"), { statusCode: 403, type: "forbidden" }))).toBe("access");
  expect(refusalOf("openai", openaiError(402, { message: "Payment required." }))).toBe("credits");
});

test("a failure that waiting or a different request could fix is not a refusal", () => {
  expect(refusalOf("openai", BUSY)).toBeNull();
  expect(refusalOf("openai", BAD_SIZE)).toBeNull();
  expect(refusalOf("gemini", GEMINI_BUSY)).toBeNull();
  expect(refusalOf("gateway", GATEWAY_DOWN)).toBeNull();
  expect(refusalOf("gateway", new Error("fetch failed"))).toBeNull();
  expect(refusalOf("openai", openaiError(400, { message: "Your request was rejected as a result of our safety system." }))).toBeNull();
});

test("when every route is refused, each is named with its real reason, the person's own key first", () => {
  expect(unavailableMessage("GPT Image 2.6 Sunburst", [refused("openai", NO_CREDITS), refused("gateway", GATEWAY_FREE)])).toBe(
    "GPT Image 2.6 Sunburst could not draw: your OpenAI account is out of credits (add credits at platform.openai.com, Billing), and Vercel AI Gateway needs paid credits too.",
  );
  expect(unavailableMessage("Nano Banana 2.1", [refused("gemini", GEMINI_FREE), refused("gateway", GATEWAY_FREE)])).toBe(
    "Nano Banana 2.1 could not draw: your Gemini key is on the free tier, which cannot draw images (turn on billing in Google AI Studio), and Vercel AI Gateway needs paid credits too.",
  );
  // An artist the gateway alone can reach.
  expect(unavailableMessage("FLUX 3", [refused("gateway", GATEWAY_FREE)])).toBe(
    "FLUX 3 could not draw: Vercel AI Gateway needs paid credits (add them under AI Gateway in your Vercel dashboard).",
  );
});

test("each kind of refusal is said in plain words", () => {
  const one = (route: Refused["route"], error: unknown) => unavailableMessage("The artist", [refused(route, error)]);
  expect(one("openai", BAD_KEY)).toBe("The artist could not draw: OpenAI rejected the API key (check OPENAI_API_KEY).");
  expect(one("openai", UNVERIFIED)).toMatch(/your OpenAI organisation is not verified for image models \(verify it at platform\.openai\.com/);
  expect(one("openai", NOT_ALLOWED)).toMatch(/your OpenAI account is not allowed to use this model/);
  expect(one("gemini", GEMINI_BAD_KEY)).toBe("The artist could not draw: Gemini rejected the API key (check GEMINI_API_KEY).");
  expect(one("gateway", GATEWAY_BAD_KEY)).toMatch(/Vercel AI Gateway did not accept this site's sign-in/);
  // A key problem first: the gateway's line does not say "too", because the two are not the same trouble.
  expect(unavailableMessage("The artist", [refused("openai", BAD_KEY), refused("gateway", GATEWAY_FREE)])).toBe(
    "The artist could not draw: OpenAI rejected the API key (check OPENAI_API_KEY), and Vercel AI Gateway needs paid credits.",
  );
});

test("the reason a person can act on comes before one that only says no", () => {
  const vague = Object.assign(new Error("Forbidden"), { statusCode: 403 });
  const message = unavailableMessage("The artist", [refused("openai", vague), refused("gateway", GATEWAY_FREE)]);
  expect(message.indexOf("Vercel AI Gateway needs paid credits")).toBeLessThan(message.indexOf("OpenAI refused"));
  expect(message).toMatch(/OpenAI refused the request \(HTTP 403: Forbidden\)\.$/);
});

test("what the page shows never carries key material, links or raw JSON, and stays short", () => {
  const leaky = Object.assign(new Error(`{"error":{"message":"Access denied for key ${FAKE_OPENAI_KEY}","code":"denied"}}`), { statusCode: 403 });
  const messages = [
    unavailableMessage("GPT Image 2.6 Sunburst", [refused("openai", NO_CREDITS), refused("gateway", GATEWAY_FREE)]),
    unavailableMessage("GPT Image 2.6 Sunburst", [refused("openai", BAD_KEY), refused("gateway", GATEWAY_BAD_KEY)]),
    unavailableMessage("GPT Image 2.6 Sunburst", [refused("openai", leaky), refused("gateway", leaky)]),
    failureMessage("GPT Image 2.6 Sunburst", "openai", BAD_SIZE),
    failureMessage("GPT Image 2.6 Sunburst", "openai", leaky),
    failureMessage("GPT Image 2.6 Sunburst", "openai", BUSY),
  ];
  for (const message of messages) {
    expect(message).not.toMatch(/sk-|AIza|Bearer|org-|proj_/);
    expect(message).not.toMatch(/[{}]|"error"|https?:/);
    expect(message.length).toBeLessThan(330);
  }
  expect(unavailableMessage("The artist", [])).toBe("The artist could not draw: no way to reach this artist is set up.");
  // An SDK's wrapper with nothing behind it is cut where its JSON starts.
  expect(failureMessage("Nano Banana Pro", "gemini", Object.assign(new Error(GEMINI_WRAPPER), { status: 400 }))).toBe(
    "Nano Banana Pro could not draw this sheet: API error occurred.",
  );
  expect(failureLog("google/gemini-3-pro-image", "gemini", GEMINI_BAD_KEY)).toBe(
    "[draw] google/gemini-3-pro-image via gemini failed: HTTP 400 API_KEY_INVALID: API key not valid. Please pass a valid API key.",
  );
});

test("other failures name the service that really failed, not another one", () => {
  expect(failureMessage("GPT Image 2.6 Sunburst", "openai", BUSY)).toBe("OpenAI's rate limit was reached. Wait a minute and try again.");
  expect(failureMessage("Nano Banana 2.1", "gemini", GEMINI_BUSY)).toBe("Gemini's rate limit was reached. Wait a minute and try again.");
  expect(failureMessage("FLUX 3", "gateway", GATEWAY_DOWN)).toBe("Vercel AI Gateway is having trouble right now (HTTP 500). Wait a minute and try again.");
  expect(failureMessage("FLUX 3", "gateway", new Error("fetch failed"))).toBe("Could not reach Vercel AI Gateway. Check the connection and try again.");
  expect(failureMessage("GPT Image 2.6 Sunburst", "openai", BAD_SIZE)).toBe(
    "GPT Image 2.6 Sunburst could not draw this sheet: Invalid value: '1024x1537'. Supported values are: '1024x1024', '1024x1536'.",
  );
  expect(failureMessage("FLUX 3", "gateway", new Error("The model returned no image."))).toBe("FLUX 3 could not draw this sheet: The model returned no image.");
  // A route that was refused before this one is still mentioned.
  expect(failureMessage("GPT Image 2.6 Sunburst", "gateway", GATEWAY_DOWN, [refused("openai", NO_CREDITS)])).toBe(
    "Vercel AI Gateway is having trouble right now (HTTP 500). Wait a minute and try again. Also: your OpenAI account is out of credits (add credits at platform.openai.com, Billing).",
  );
});

test("a drawing error says for itself whether trying again can help", () => {
  const busy = new DrawError("OpenAI's rate limit was reached.", { status: 429, retryable: true });
  expect(busy).toBeInstanceOf(Error);
  expect(busy).toMatchObject({ name: "DrawError", status: 429, retryable: true, message: "OpenAI's rate limit was reached." });
  expect(new DrawError("No.", { status: 400, retryable: false }).retryable).toBe(false);
});

test("the log line for a failed route gives artist, route, status, code and the provider's words", () => {
  expect(failureLog("openai/gpt-image-2.6-sunburst", "openai", NO_CREDITS)).toBe(
    "[draw] openai/gpt-image-2.6-sunburst via openai failed: HTTP 429 insufficient_quota/credit_balance_exhausted: You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
  );
  expect(failureLog("bfl/flux-3-image", "gateway", GATEWAY_FREE)).toMatch(/^\[draw\] bfl\/flux-3-image via gateway failed: HTTP 403 internal_server_error: Free tier users do not have access/);
  expect(failureLog("bfl/flux-3-image", "gateway", new Error("fetch failed"))).toBe("[draw] bfl/flux-3-image via gateway failed: no HTTP status: fetch failed");
  // Colour codes meant for a terminal are dropped; the error's own name stands in for a missing type.
  expect(failureLog("google/gemini-3-pro-image", "gateway", GATEWAY_UNSIGNED)).toBe(
    "[draw] google/gemini-3-pro-image via gateway failed: no HTTP status GatewayAuthenticationError: Unauthenticated request to AI Gateway. To authenticate, set the AI_GATEWAY_API_KEY environment variable with your API key. Learn more: https://ai-sdk.dev/unauthenticated-ai-gateway",
  );
  expect(unavailableMessage("Nano Banana Pro", [refused("gemini", GEMINI_BAD_KEY), refused("gateway", GATEWAY_UNSIGNED)])).toBe(
    "Nano Banana Pro could not draw: Gemini rejected the API key (check GEMINI_API_KEY), and Vercel AI Gateway did not accept this site's sign-in (check AI_GATEWAY_API_KEY).",
  );
});

test("the log line never carries keys or the prompt, and clips the provider's message", () => {
  const long = openaiError(400, { type: "invalid_request_error", code: "bad", message: `Bad request. ${"x".repeat(900)}` });
  for (const error of [NO_CREDITS, BAD_KEY, NOT_ALLOWED, BUSY, long, GEMINI_BAD_KEY]) {
    const line = failureLog("openai/gpt-image-2.6-sunburst", "openai", error);
    expect(line).not.toContain(PROMPT);
    expect(line).not.toMatch(/secret story/i);
    expect(line).not.toMatch(/sk-|Bearer|AIza/);
    expect(line.length).toBeLessThan(330);
    expect(line).not.toContain("\n");
  }
  expect(failureLog("a/b", "openai", BAD_KEY)).toContain("Incorrect API key provided: [removed].");
});

test("anything that looks like a key or an account id is taken out of text", () => {
  expect(redact(`key ${FAKE_OPENAI_KEY} end`)).toBe("key [removed] end");
  expect(redact("sk-proj-********************************abcd.")).toBe("[removed].");
  expect(redact(FAKE_GOOGLE_KEY)).toBe("[removed]");
  expect(redact("Authorization: Bearer abc.def-ghi_123")).toBe("Authorization: [removed]");
  expect(redact("https://example.com/v1?key=abcdef123456&x=1")).toBe("https://example.com/v1?key=[removed]&x=1");
  expect(redact("organization org-AbCdEf1234567890 and project proj_AbCdEf123456")).toBe("organization [removed] and project [removed]");
  expect(redact(FAKE_GATEWAY_KEY)).toBe("[removed]");
  expect(redact("Limit 5, Used 5. Please try again in 12s.")).toBe("Limit 5, Used 5. Please try again in 12s.");
});
