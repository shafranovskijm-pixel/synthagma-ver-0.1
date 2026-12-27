import { createSberHttpClient } from "./russian-ca.ts";

// Keep the extra CA roots on a dedicated client. Do not alter the global fetch
// or allow a redirect carrying a bot credential to another origin.
export function maxTransport(request: typeof fetch = fetch, makeClient = createSberHttpClient): typeof fetch {
  let client: Deno.HttpClient | undefined;
  return (input, init) => {
    if (typeof input !== "string" ||
      !/^https:\/\/platform-api2\.max\.ru\/messages\?user_id=[1-9]\d{0,18}&disable_link_preview=true$/.test(input) ||
      !init || !("method" in init) || init.method !== "POST") throw Error("support_max_destination");
    client ??= makeClient();
    return request(input, { ...init, client, redirect: "error", credentials: "omit" });
  };
}
