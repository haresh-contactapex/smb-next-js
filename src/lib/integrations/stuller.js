// Client for Stuller's dealer Product API (https://stuller.docs.buildwithfern.com), used to pull
// catalog data into this store. Requires dealer API credentials from Stuller (not self-serve) --
// see docs/integrations/stuller-api.md. Basic Auth per Stuller's published OpenAPI spec; the spec
// documents no response schema, so field names below come from Stuller's own "Product API -
// Examples" docs and may need adjusting once real credentials are available to test against.

const STULLER_BASE_URL = "https://api.stuller.com";

// Carries the HTTP status a route handler should answer with, so expected failures
// (missing credentials, Stuller auth/rate-limit errors) aren't reported as plain 500s.
export class StullerApiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "StullerApiError";
    this.status = status;
  }
}

function getCredentials() {
  const username = process.env.STULLER_API_USERNAME;
  const password = process.env.STULLER_API_PASSWORD;
  if (!username || !password) {
    throw new StullerApiError(
      "Stuller API credentials aren't configured. Set STULLER_API_USERNAME and STULLER_API_PASSWORD.",
      501
    );
  }
  return { username, password };
}

async function stullerRequest(method, path, { query, body } = {}) {
  const { username, password } = getCredentials();
  const url = new URL(path, STULLER_BASE_URL);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, value);
    }
  }

  const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw new StullerApiError(`Couldn't reach Stuller's API: ${error.message}`, 502);
  }

  if (response.status === 401 || response.status === 403) {
    throw new StullerApiError("Stuller rejected the API credentials.", response.status);
  }
  if (response.status === 429) {
    throw new StullerApiError("Stuller's API rate limit was hit. Try again shortly.", 429);
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new StullerApiError(`Stuller API error ${response.status}: ${text.slice(0, 300)}`, 502);
  }

  return response.json().catch(() => null);
}

// Confirms the configured credentials actually authenticate, without pulling product data.
export async function testStullerConnection() {
  await stullerRequest("GET", "/v2/products", { query: { CategoryIds: 0 } });
  return { connected: true };
}

// Pulls products by one or more category IDs (Stuller's GET /v2/products).
export async function getStullerProductsByCategory(categoryId, { include, filter } = {}) {
  return stullerRequest("GET", "/v2/products", {
    query: { CategoryIds: categoryId, Include: include, Filter: filter },
  });
}

// Pulls specific products by SKU (Stuller's POST /v2/products).
export async function getStullerProductsBySku(skus, { include } = {}) {
  const skuList = Array.isArray(skus) ? skus : [skus];
  return stullerRequest("POST", "/v2/products", {
    body: { SKU: skuList, Include: include || [] },
  });
}

// Advanced/paginated product search (Stuller's POST /v2/products/virtual).
export async function searchStullerProducts({ categoryIds, filter, advancedFilters, include, pageSize } = {}) {
  return stullerRequest("POST", "/v2/products/virtual", {
    body: {
      CategoryIds: categoryIds || [],
      Filter: filter || [],
      AdvancedProductFilters: advancedFilters || [],
      Include: include || [],
      PageSize: pageSize || 100,
    },
  });
}
